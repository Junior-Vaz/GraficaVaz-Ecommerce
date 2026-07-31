<script setup>
import { ref, computed, reactive, watch, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { cart, cartTotal, clearCart } from '../store.js'
import { content } from '../stores/content.js'
const contact = content.config
import { lookupCEP, calculateShipping, createOrder, processPayment, maskCEP, maskCPF, maskPhone, maskCard, maskExp } from '../services/api.js'
import { customerAuth, isCustomerLogged } from '../stores/customer-auth.js'
import { apiCustomerMe, apiGetStoreSettings, apiValidateCoupon,
  apiCustomerLoyaltySummary, apiCustomerLoyaltyConfig, apiCustomerLoyaltyPreviewRedeem } from '../api.js'

const router = useRouter()

const form = reactive({
  nome: '', email: '', whats: '', cpf: '',
  cep: '', rua: '', numero: '', complemento: '', bairro: '', cidade: '', estado: '',
})

const errors = ref({})
const cepLoading   = ref(false)
const cepError     = ref('')

const shipping       = ref(null)           // opção escolhida
const shippingOpts   = ref([])
const shippingLoading= ref(false)
const shippingError  = ref('')

const paymentMethod  = ref('pix')          // 'pix' | 'card' | 'boleto'

// Número máximo de parcelas no cartão. Bate com o `maxInstallments` configurado
// no Card Brick do Mercado Pago (linha do mountCardBrick mais abaixo) — sempre
// que mudar lá, ajuste aqui pra UI continuar coerente com a oferta real.
const maxInstallments = 12

// Métodos habilitados pela loja (ERP → Configurações → Métodos de pagamento aceitos).
// Backend retorna paymentMethods: { pix, card, boleto } via /api/ecommerce/settings.
// Default = todos true só pra não bloquear render durante carregamento; é
// sobrescrito no onMounted assim que apiGetStoreSettings volta.
const enabledMethods = ref({ pix: true, card: true, boleto: true })
const enabledList    = computed(() => (
  ['pix','card','boleto'].filter(m => enabledMethods.value[m])
))

// Card Brick (Mercado Pago SDK) — tokeniza o cartão localmente, PCI compliant
const mpPublicKey   = ref('')
const mpInstance    = ref(null)
const cardBrick     = ref(null)             // controller do brick montado
const brickReady    = ref(false)
const brickError    = ref('')
const cardFormData  = ref(null)             // dados retornados pelo brick depois do submit interno
const sdkLoading    = ref(false)

const submitting = ref(false)

// ── Cupom ─────────────────────────────────────────────────────
// Validação via backend (substituiu lista hardcoded). Tipos vindos: PERCENT | FIXED | FREE_SHIPPING
const couponInput   = ref('')
const couponCode    = ref('')
const couponType    = ref('')      // PERCENT | FIXED | FREE_SHIPPING
const couponValue   = ref(0)       // pra PERCENT/FIXED — valor cru pra tooltip
const couponDiscount= ref(0)       // valor abatido em reais (calculado pelo backend)
const couponLabel   = ref('')      // descrição amigável
const couponError   = ref('')
const couponLoading = ref(false)

const applyCoupon = async () => {
  couponError.value = ''
  const key = couponInput.value.trim().toUpperCase()
  if (!key) return
  couponLoading.value = true
  try {
    const res = await apiValidateCoupon({
      code: key,
      subtotal: subtotal.value,
      shippingCost: shipping.value?.price || 0,
    })
    couponCode.value     = res.code
    couponType.value     = res.type
    couponDiscount.value = Number(res.discountAmount || 0)
    couponLabel.value    = res.description || ''
    couponInput.value    = res.code
    // Log de debug — fica fácil de rastrear se "não aplicou desconto"
    console.info('[coupon] aplicado', {
      code: res.code, type: res.type,
      discountAmount: couponDiscount.value,
      subtotal: subtotal.value, shippingFee: shipping.value?.price || 0,
    })
  } catch (e) {
    couponError.value    = e.message || 'Cupom inválido'
    couponCode.value     = ''
    couponDiscount.value = 0
    couponType.value     = ''
  } finally { couponLoading.value = false }
}

const removeCoupon = () => {
  couponCode.value     = ''
  couponInput.value    = ''
  couponType.value     = ''
  couponValue.value    = 0
  couponDiscount.value = 0
  couponLabel.value    = ''
  couponError.value    = ''
}

// ── Computados ───────────────────────────────────────────────
const subtotal    = computed(() => cartTotal())
// Frete grátis quando cupom é FREE_SHIPPING
const shippingFee = computed(() => {
  if (couponType.value === 'FREE_SHIPPING') return 0
  return shipping.value?.price || 0
})
// Desconto PIX é POR PRODUTO (cada item tem seu próprio %). Soma o desconto
// de cada linha do carrinho. Configurado no ERP → Catálogo → editar produto → "Desconto no PIX".
// `pixDiscountPctDisplay` calcula o % efetivo do total (média ponderada) só pra
// exibir no resumo — o cálculo real fica em pixDiscount, que soma item por item.
const pixDiscount = computed(() => {
  if (paymentMethod.value !== 'pix') return 0
  return cart.items.reduce((sum, i) => {
    const pct = Math.max(0, Math.min(100, Number(i.pixDiscountPercent || 0)))
    return sum + (i.price * i.qty * pct / 100)
  }, 0)
})
const pixDiscountPctDisplay = computed(() => {
  if (subtotal.value <= 0 || pixDiscount.value <= 0) return 0
  return (pixDiscount.value / subtotal.value) * 100
})
// Algum item do carrinho tem desconto PIX? (pra mostrar/esconder banners)
const hasAnyPixDiscount = computed(() => cart.items.some(i => Number(i.pixDiscountPercent || 0) > 0))
// couponDiscount já é ref preenchido pelo backend; só descontar se não for FREE_SHIPPING
// (pra FREE_SHIPPING o desconto já entra "naturalmente" via shippingFee=0)
const effectiveCouponDiscount = computed(() =>
  couponType.value === 'FREE_SHIPPING' ? 0 : couponDiscount.value
)
// ── Programa de Fidelidade — saldo + resgate ────────────────────────────
// loyaltySummary/Config carregados no onMounted (só pra cliente logado).
// Frontend mostra inputs + chama /preview-redeem pra calcular desconto real.
// Backend valida saldo de novo no createOrder — frontend é só UX.
const loyaltySummary = ref(null)
const loyaltyConfig  = ref(null)
const applyPoints    = ref(0)
const applyCashback  = ref(0)
const loyaltyDiscount = ref(0)
const loyaltyExpanded = ref(false)
const loyaltyError = ref('')
const hasLoyalty = computed(() => !!loyaltySummary.value && loyaltyConfig.value?.enabled)
const maxPoints = computed(() => {
  if (!loyaltySummary.value || !loyaltyConfig.value) return 0
  // Limita pelo saldo + valor do pedido + minRedeemPoints
  const subAfterOther = subtotal.value + shippingFee.value - pixDiscount.value - effectiveCouponDiscount.value
  const fromAmount = Math.floor(Math.max(0, subAfterOther) / loyaltyConfig.value.realsPerPoint)
  const lim = Math.min(loyaltySummary.value.loyaltyPoints, fromAmount)
  return lim >= loyaltyConfig.value.minRedeemPoints ? lim : 0
})
const maxCashback = computed(() => {
  if (!loyaltySummary.value) return 0
  const subAfterOther = subtotal.value + shippingFee.value - pixDiscount.value - effectiveCouponDiscount.value
  return +Math.min(loyaltySummary.value.loyaltyBalance, Math.max(0, subAfterOther)).toFixed(2)
})
// Recalcula desconto via backend toda vez que muda input (debounce não vale a pena —
// é endpoint barato, e UX precisa do feedback imediato). Watcher abaixo.
// Flag pra evitar loop: o próprio backend pode ajustar applyPoints/Cashback,
// o que dispara o watcher de novo. Usamos `recalcGuard` pra cortar o loop.
let recalcGuard = false
async function recalcLoyaltyDiscount() {
  if (recalcGuard) return
  loyaltyError.value = ''
  if (!hasLoyalty.value || (applyPoints.value === 0 && applyCashback.value === 0)) {
    loyaltyDiscount.value = 0
    return
  }
  try {
    const baseAmount = subtotal.value + shippingFee.value - pixDiscount.value - effectiveCouponDiscount.value
    const res = await apiCustomerLoyaltyPreviewRedeem({
      orderAmount: Math.max(0, baseAmount),
      points: applyPoints.value || 0,
      cashback: applyCashback.value || 0,
    })
    if (!res || typeof res.discount !== 'number') {
      loyaltyDiscount.value = 0
      loyaltyError.value = 'Não foi possível calcular o desconto agora.'
      return
    }
    loyaltyDiscount.value = res.discount
    // Backend mostra mensagem se programa estiver desativado/errado
    if (res.message) loyaltyError.value = res.message
    // Backend pode ter ajustado os valores (ex: limitou pelo saldo) — sincroniza
    // sem disparar nova chamada (recalcGuard).
    recalcGuard = true
    if (typeof res.points === 'number')   applyPoints.value   = res.points
    if (typeof res.cashback === 'number') applyCashback.value = res.cashback
    await new Promise((r) => setTimeout(r, 0))   // deixa o watcher consumir + sair
    recalcGuard = false
  } catch (err) {
    loyaltyDiscount.value = 0
    loyaltyError.value = err?.message || 'Erro ao calcular resgate'
    // eslint-disable-next-line no-console
    console.warn('[loyalty] preview falhou:', err)
  }
}
// Watch nos inputs do user — recalcula a cada change
watch([applyPoints, applyCashback], () => recalcLoyaltyDiscount())
// Limpa resgate se outros valores mudarem (cupom novo invalida resgate antigo)
watch([subtotal, shippingFee, effectiveCouponDiscount], () => recalcLoyaltyDiscount())

const total = computed(() => Math.max(0,
  subtotal.value + shippingFee.value - pixDiscount.value - effectiveCouponDiscount.value - loyaltyDiscount.value
))
const fmt = (v) => v.toFixed(2).replace('.', ',')

// ── CEP lookup ───────────────────────────────────────────────
const onCepInput = (e) => { form.cep = maskCEP(e.target.value) }
const doCepLookup = async () => {
  cepError.value = ''
  if (form.cep.replace(/\D/g,'').length !== 8) return
  cepLoading.value = true
  try {
    const addr = await lookupCEP(form.cep)
    form.rua     = addr.rua
    form.bairro  = addr.bairro
    form.cidade  = addr.cidade
    form.estado  = addr.estado
    await loadShipping()
  } catch (e) {
    cepError.value = e.message
  } finally {
    cepLoading.value = false
  }
}

// ── Shipping ─────────────────────────────────────────────────
const loadShipping = async () => {
  if (form.cep.replace(/\D/g,'').length !== 8) return
  shippingLoading.value = true
  shippingError.value = ''
  shipping.value = null
  shippingOpts.value = []
  try {
    const { options } = await calculateShipping({ cep: form.cep, items: cart.items })
    shippingOpts.value = options
  } catch (e) {
    // Propaga a mensagem específica do backend (ex.: "token expirado", "ME fora
    // do ar", "nenhuma transportadora pra esse CEP"). Antes era genérico
    // "Não foi possível calcular" — escondia a causa real do operador da loja.
    shippingError.value = e?.message || 'Não foi possível calcular o frete. Tente novamente.'
  } finally {
    shippingLoading.value = false
  }
}

// ── Validação (sem cartão — Brick valida por conta própria) ─────
const validate = () => {
  const e = {}
  if (!form.nome.trim())   e.nome   = 'Informe seu nome'
  if (!/^\S+@\S+\.\S+$/.test(form.email)) e.email = 'Email inválido'
  if (form.whats.replace(/\D/g,'').length < 10) e.whats = 'WhatsApp inválido'
  if (form.cpf.replace(/\D/g,'').length !== 11) e.cpf = 'CPF inválido'
  if (form.cep.replace(/\D/g,'').length !== 8)  e.cep = 'CEP inválido'
  if (!form.rua.trim())    e.rua    = 'Informe a rua'
  if (!form.numero.trim()) e.numero = 'Informe o número'
  if (!form.bairro.trim()) e.bairro = 'Informe o bairro'
  if (!shipping.value)     e.shipping = 'Escolha o frete'
  errors.value = e
  return Object.keys(e).length === 0
}

// ── Finalizar ────────────────────────────────────────────────
const methodMap = { pix: 'PIX', card: 'CREDIT_CARD', boleto: 'BOLETO' }

/**
 * Cria o pedido. Quando é cartão, recebe `cardData` do Brick (token + payment_method_id +
 * installments + issuer_id). Pra pix/boleto, cardData é null.
 */
const finish = async (cardData = null) => {
  if (!validate()) {
    const firstErr = document.querySelector('.chk-err, .chk-input-err')
    firstErr?.scrollIntoView({ behavior:'smooth', block:'center' })
    return false
  }
  // Carrinho precisa ter productId em cada item
  const items = cart.items
    .filter(i => i.productId)
    .map(i => ({ productId: i.productId, qty: i.qty }))
  if (!items.length) {
    alert('Nenhum produto válido no carrinho. Tente adicionar novamente do catálogo.')
    return false
  }

  submitting.value = true
  try {
    const payload = {
      items,
      customer: {
        name:         form.nome,
        email:        form.email,
        phone:        form.whats.replace(/\D/g,''),
        document:     form.cpf.replace(/\D/g,''),
        documentType: 'CPF',
      },
      shippingAddress: {
        cep:          form.cep.replace(/\D/g,''),
        street:       form.rua,
        number:       form.numero,
        complement:   form.complemento,
        neighborhood: form.bairro,
        city:         form.cidade,
        state:        form.estado,
      },
      shippingService: shipping.value?.name,
      shippingCarrier: shipping.value?.company,
      // IMPORTANTE: enviamos o frete REAL (não o pós-desconto). Pra cupom
      // FREE_SHIPPING, o backend precisa do valor original do frete pra calcular
      // `discountAmount = shippingCost`. Senão o cupom registra desconto=0
      // (matemática do total fica certa, mas histórico do pedido fica errado:
      // mostraria "frete grátis sem motivo" em vez de "frete grátis via cupom X").
      shippingCost:    shipping.value?.price || 0,
      paymentMethod:   methodMap[paymentMethod.value],
      // Cupom (validado de novo no backend pra evitar tampering)
      ...(couponCode.value && { couponCode: couponCode.value }),
      // Programa de fidelidade — envia ID do cliente logado (backend valida saldo
      // pelo JWT, esses campos são preferenciais). Sem storeCustomerId, backend
      // ignora resgate (guest checkout não pode resgatar).
      ...(isCustomerLogged.value && customerAuth.user?.id && { storeCustomerId: customerAuth.user.id }),
      ...(applyPoints.value > 0   && { redeemPoints:   applyPoints.value }),
      ...(applyCashback.value > 0 && { redeemCashback: applyCashback.value }),
      // Cartão — token vem do Card Brick (PCI compliant)
      ...(paymentMethod.value === 'card' && cardData && {
        cardToken:           cardData.token,
        cardPaymentMethodId: cardData.payment_method_id,
        installments:        cardData.installments || 1,
        issuerId:            cardData.issuer_id,
      }),
    }

    // Captura snapshot do carrinho antes de limpar (pra mostrar resumo na confirmação)
    const itemsSnapshot = cart.items.map(i => ({
      qty:   i.qty,
      name:  i.name,
      price: i.price,
      desc:  i.desc,
    }))
    const totalsSnapshot = {
      subtotal: subtotal.value,
      // Frete real (não o pós-cupom). Mantém a matemática "subtotal + frete - desconto = total"
      // legível na tela de confirmação. Se mandasse `shippingFee` (0 pra FREE_SHIPPING),
      // o cliente veria "subtotal 100 + 0 - 20 = 100" e ficaria confuso.
      shipping: shipping.value?.price || 0,
      discount: pixDiscount.value + couponDiscount.value,
      total:    total.value,
    }
    const shippingSnapshot = shipping.value
      ? { name: shipping.value.name, company: shipping.value.company, days: shipping.value.days }
      : null

    let result
    try {
      result = await createOrder(payload)
    } catch (e) {
      // Mostra a mensagem real do backend (ex: "Pagamento desativado: PIX")
      alert(`Não foi possível finalizar o pedido:\n\n${e.message}\n\nSe o problema persistir, fale com a gente pelo WhatsApp.`)
      submitting.value = false
      return
    }

    clearCart()
    router.push({
      path: `/pedido/${result.orderUuid}`,
      state: {
        order: {
          id:       result.orderUuid,
          total:    result.total,
          status:   result.paymentStatus,
          items:    itemsSnapshot,
          totals:   totalsSnapshot,
          shipping: shippingSnapshot,
        },
        payment: result.payment,
        method:  paymentMethod.value,
      },
    })
  } catch (e) {
    alert('Erro ao finalizar pedido: ' + e.message)
  } finally {
    submitting.value = false
  }
}

// ── Mercado Pago SDK loader ─────────────────────────────────────
const loadMpSdk = () => {
  return new Promise((resolve, reject) => {
    if (window.MercadoPago) return resolve(window.MercadoPago)
    if (sdkLoading.value) {
      // Já carregando — espera o script finalizar
      const wait = setInterval(() => {
        if (window.MercadoPago) { clearInterval(wait); resolve(window.MercadoPago) }
      }, 100)
      return
    }
    sdkLoading.value = true
    const s = document.createElement('script')
    s.src = 'https://sdk.mercadopago.com/js/v2'
    s.async = true
    s.onload = () => { sdkLoading.value = false; resolve(window.MercadoPago) }
    s.onerror = () => { sdkLoading.value = false; reject(new Error('Falha ao carregar SDK Mercado Pago')) }
    document.head.appendChild(s)
  })
}

const mountCardBrick = async () => {
  brickError.value = ''
  cardFormData.value = null
  if (!mpPublicKey.value) {
    brickError.value = 'A loja ainda não configurou o cartão (Mercado Pago Public Key). Use PIX ou boleto, ou avise pelo WhatsApp.'
    return
  }
  try {
    const MercadoPago = await loadMpSdk()
    if (!mpInstance.value) {
      mpInstance.value = new MercadoPago(mpPublicKey.value, { locale: 'pt-BR' })
    }
    // Destrói brick anterior (caso o user tenha trocado de aba e voltado)
    if (cardBrick.value) {
      try { cardBrick.value.unmount() } catch {}
      cardBrick.value = null
    }

    const bricksBuilder = mpInstance.value.bricks()
    cardBrick.value = await bricksBuilder.create('cardPayment', 'mp-card-brick-container', {
      initialization: {
        amount: total.value,
        payer:  { email: form.email || undefined },
      },
      customization: {
        visual:        { style: { theme: 'default' } },
        paymentMethods: { maxInstallments },   // const no topo do script — single source of truth
      },
      callbacks: {
        onReady: () => { brickReady.value = true },
        onError: (err) => { brickError.value = err?.message || 'Erro no formulário de cartão' },
        onSubmit: async ({ formData }) => {
          // O Brick disparou — agora rodamos a validação dos demais campos do checkout
          // e enviamos pro backend com o token tokenizado.
          cardFormData.value = formData
          await finish(formData)
          return Promise.resolve()
        },
      },
    })
  } catch (e) {
    brickError.value = e.message || 'Falha ao iniciar formulário de cartão'
  }
}

// Toda vez que o user troca pra "card", monta o brick (e desmonta nos outros casos)
watch(paymentMethod, async (m) => {
  if (m === 'card') {
    await new Promise(r => setTimeout(r, 50))   // espera o DOM renderizar o container
    mountCardBrick()
  } else if (cardBrick.value) {
    try { cardBrick.value.unmount() } catch {}
    cardBrick.value = null
    brickReady.value = false
  }
})

// Re-monta o brick quando o `total` muda (cupom aplicado/removido, frete trocado).
// Sem isso, as parcelas exibidas pelo Brick continuam mostrando o valor antigo
// — o cliente vê "12× R$ 10" enquanto o checkout real cobra parcelas menores.
// O backend cobra o valor correto (calcula próprio total), mas a UI fica enganosa.
let _brickRemountTimer = null
watch(total, () => {
  if (paymentMethod.value !== 'card' || !cardBrick.value) return
  // Debounce — várias mudanças em sequência (digitar cupom, escolher frete) não
  // devem causar 5 remounts. 300ms é folga confortável pro usuário.
  if (_brickRemountTimer) clearTimeout(_brickRemountTimer)
  _brickRemountTimer = setTimeout(() => { mountCardBrick() }, 300)
})

// Re-valida cupom quando subtotal ou frete mudam — pra cupons PERCENT/FREE_SHIPPING
// o valor do desconto depende deles. Sem isso: cliente aplica cupom 20% com
// subtotal=100 (desconto=20), aumenta qty pra subtotal=200, mas discount continua
// 20 na UI (deveria ser 40). O backend recalcula no order create, então cobrança
// fica certa — só a UI fica desatualizada.
let _couponRevalidateTimer = null
watch([subtotal, () => shipping.value?.price], () => {
  if (!couponCode.value) return
  if (_couponRevalidateTimer) clearTimeout(_couponRevalidateTimer)
  _couponRevalidateTimer = setTimeout(async () => {
    // Re-pede ao backend o desconto atualizado. Se cupom virou inválido (ex:
    // pedido mínimo desfeito), removemos com mensagem amigável.
    try {
      const res = await apiValidateCoupon({
        code: couponCode.value,
        subtotal: subtotal.value,
        shippingCost: shipping.value?.price || 0,
      })
      couponDiscount.value = Number(res.discountAmount || 0)
    } catch (e) {
      couponError.value = e.message || 'Cupom não vale mais para esse total'
      removeCoupon()
    }
  }, 400)
})

onMounted(async () => {
  if (!cart.items.length) { router.replace('/catalogo'); return }

  // Regra "Permitir compra sem cadastro" — se OFF e cliente não logado,
  // manda pra /login com retorno pra cá após autenticar.
  if (!content.rules.allowGuestCheckout && !isCustomerLogged.value) {
    router.replace({ path: '/login', query: { redirect: '/checkout', reason: 'guest-disabled' } })
    return
  }

  // Carrega Public Key do MP + métodos habilitados pela loja
  try {
    const settings = await apiGetStoreSettings()
    mpPublicKey.value = settings?.mpPublicKey || ''
    if (settings?.paymentMethods && typeof settings.paymentMethods === 'object') {
      enabledMethods.value = {
        pix:    settings.paymentMethods.pix    !== false,
        card:   settings.paymentMethods.card   !== false,
        boleto: settings.paymentMethods.boleto !== false,
      }
      // Se o método default (pix) foi desativado, escolhe o primeiro habilitado
      if (!enabledMethods.value[paymentMethod.value]) {
        const fallback = enabledList.value[0]
        if (fallback) paymentMethod.value = fallback
      }
    }
  } catch {}

  // Pré-preenche dados se cliente logado + carrega saldo de fidelidade
  if (isCustomerLogged.value) {
    const me = await apiCustomerMe()
    if (me) {
      form.nome = me.name || ''
      form.email = me.email || ''
      form.whats = me.phone || ''
      form.cpf = me.document || ''
      // Endereço padrão (se houver)
      const def = (me.storeAddresses || []).find(a => a.isDefault) || me.storeAddresses?.[0]
      if (def) {
        form.cep = maskCEP(def.cep)
        form.rua = def.street
        form.numero = def.number
        form.complemento = def.complement || ''
        form.bairro = def.neighborhood
        form.cidade = def.city
        form.estado = def.state
        // Carrega frete automático
        await loadShipping()
      }
    }
    // Programa de fidelidade — busca saldo + config em paralelo. Se a feature
    // estiver off no plano da loja, ambos retornam null e a UI não mostra nada.
    try {
      const [sum, cfg] = await Promise.all([
        apiCustomerLoyaltySummary(),
        apiCustomerLoyaltyConfig(),
      ])
      if (cfg?.enabled) {
        loyaltySummary.value = sum
        loyaltyConfig.value  = cfg
      }
    } catch {/* feature off ou sem permissão — UI fica oculta */}
  }
})
</script>

<template>
<div>
  <!-- Breadcrumb / progress -->
  <div class="chk-progress">
    <div class="chk-progress-inner">
      <div class="chk-step done"><span>1</span>Sacola</div>
      <div class="chk-step-line done"></div>
      <div class="chk-step active"><span>2</span>Dados e entrega</div>
      <div class="chk-step-line"></div>
      <div class="chk-step"><span>3</span>Pagamento</div>
      <div class="chk-step-line"></div>
      <div class="chk-step"><span>4</span>Confirmação</div>
    </div>
  </div>

  <div class="chk-layout">

    <!-- FORMS -->
    <div class="chk-forms">

      <!-- Identificação -->
      <section class="chk-section">
        <div class="chk-section-head">
          <span class="chk-num">01</span>
          <div>
            <h2>Identificação</h2>
            <p>Usamos esses dados para emitir nota e entrar em contato sobre o pedido.</p>
          </div>
        </div>
        <div class="chk-grid-2">
          <label class="chk-field chk-col-2">
            <span>Nome completo</span>
            <input type="text" v-model="form.nome" :class="{'chk-input-err': errors.nome}" />
            <small v-if="errors.nome" class="chk-err">{{ errors.nome }}</small>
          </label>
          <label class="chk-field">
            <span>Email</span>
            <input type="email" v-model="form.email" :class="{'chk-input-err': errors.email}" />
            <small v-if="errors.email" class="chk-err">{{ errors.email }}</small>
          </label>
          <label class="chk-field">
            <span>WhatsApp</span>
            <input type="text" :value="form.whats" @input="form.whats = maskPhone($event.target.value)" placeholder="(00) 00000-0000" :class="{'chk-input-err': errors.whats}" />
            <small v-if="errors.whats" class="chk-err">{{ errors.whats }}</small>
          </label>
          <label class="chk-field chk-col-2">
            <span>CPF</span>
            <input type="text" :value="form.cpf" @input="form.cpf = maskCPF($event.target.value)" placeholder="000.000.000-00" :class="{'chk-input-err': errors.cpf}" />
            <small v-if="errors.cpf" class="chk-err">{{ errors.cpf }}</small>
          </label>
        </div>
      </section>

      <!-- Endereço -->
      <section class="chk-section">
        <div class="chk-section-head">
          <span class="chk-num">02</span>
          <div>
            <h2>Endereço de entrega</h2>
            <p>Digite seu CEP para preenchermos o restante automaticamente.</p>
          </div>
        </div>

        <div class="chk-cep-row">
          <label class="chk-field">
            <span>CEP</span>
            <div class="chk-cep-wrap">
              <input type="text" :value="form.cep" @input="onCepInput" @blur="doCepLookup" placeholder="00000-000" :class="{'chk-input-err': errors.cep || cepError}" />
              <span v-if="cepLoading" class="chk-spinner"></span>
            </div>
            <small v-if="errors.cep" class="chk-err">{{ errors.cep }}</small>
            <small v-if="cepError" class="chk-err">{{ cepError }}</small>
          </label>
          <a class="chk-cep-help" href="https://buscacepinter.correios.com.br/app/endereco/index.php" target="_blank" rel="noopener">Não sei meu CEP ↗</a>
        </div>

        <div class="chk-grid-2" v-if="form.rua || form.cep">
          <label class="chk-field chk-col-2">
            <span>Rua</span>
            <input type="text" v-model="form.rua" :class="{'chk-input-err': errors.rua}" />
          </label>
          <label class="chk-field">
            <span>Número</span>
            <input type="text" v-model="form.numero" :class="{'chk-input-err': errors.numero}" />
          </label>
          <label class="chk-field">
            <span>Complemento <em>(opcional)</em></span>
            <input type="text" v-model="form.complemento" />
          </label>
          <label class="chk-field">
            <span>Bairro</span>
            <input type="text" v-model="form.bairro" :class="{'chk-input-err': errors.bairro}" />
          </label>
          <label class="chk-field">
            <span>Cidade / Estado</span>
            <input type="text" :value="`${form.cidade} / ${form.estado}`" disabled />
          </label>
        </div>
      </section>

      <!-- Frete -->
      <section class="chk-section">
        <div class="chk-section-head">
          <span class="chk-num">03</span>
          <div>
            <h2>Forma de entrega</h2>
            <p>Calculamos via Melhor Envio assim que você informar o CEP.</p>
          </div>
        </div>

        <div v-if="!form.cep" class="chk-empty-hint">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>
          Informe o CEP acima para ver as opções de entrega.
        </div>

        <div v-else-if="shippingLoading" class="chk-shipping-loading">
          <div class="chk-spinner"></div>
          Calculando frete para {{ form.cep }}…
        </div>

        <div v-else-if="shippingError" class="chk-shipping-err">
          {{ shippingError }}
          <button @click="loadShipping" class="chk-link-btn">Tentar novamente</button>
        </div>

        <div v-else-if="shippingOpts.length" class="chk-ship-list">
          <label v-for="opt in shippingOpts" :key="opt.id" class="chk-ship-opt" :class="{active: shipping?.id === opt.id}">
            <input type="radio" :value="opt" v-model="shipping" name="ship" />
            <div class="chk-ship-opt-logo">
              <img v-if="opt.companyLogo" :src="opt.companyLogo" :alt="opt.company" />
              <svg v-else width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 21h18M5 21V8l7-5 7 5v13M9 21v-6h6v6"/></svg>
            </div>
            <div class="chk-ship-opt-info">
              <div class="chk-ship-opt-name">{{ opt.name }} <small>· {{ opt.company }}</small></div>
              <div class="chk-ship-opt-days">
                <template v-if="opt.pickup">Retire hoje na loja{{ contact.address ? ` (${contact.address})` : '' }}</template>
                <template v-else>Entrega em até {{ opt.days }} {{ opt.days === 1 ? 'dia útil' : 'dias úteis' }}</template>
              </div>
            </div>
            <div class="chk-ship-opt-price">
              <template v-if="opt.price === 0"><strong style="color:#22863a">Grátis</strong></template>
              <template v-else><strong>R$ {{ fmt(opt.price) }}</strong></template>
            </div>
          </label>
          <small v-if="errors.shipping" class="chk-err">{{ errors.shipping }}</small>
        </div>
      </section>

      <!-- Pagamento -->
      <section class="chk-section">
        <div class="chk-section-head">
          <span class="chk-num">04</span>
          <div>
            <h2>Forma de pagamento</h2>
            <p>
              <template v-if="hasAnyPixDiscount">Pix tem desconto em alguns produtos. </template>
              <template v-if="enabledMethods.card">Cartão parcelamos em até {{ maxInstallments }}× sem juros.</template>
            </p>
          </div>
        </div>

        <div class="chk-pay-tabs" v-if="enabledList.length">
          <button v-if="enabledMethods.pix" class="chk-pay-tab" :class="{active: paymentMethod==='pix'}" @click="paymentMethod='pix'">
            <img src="https://upload.wikimedia.org/wikipedia/commons/thumb/5/50/Pix_%28Brazil%29_logo.svg/3840px-Pix_%28Brazil%29_logo.svg.png" alt="Pix" />
            <div>
              <div>Pix</div>
              <small v-if="hasAnyPixDiscount">Com desconto em alguns itens</small>
              <small v-else>Confirmação instantânea</small>
            </div>
          </button>
          <button v-if="enabledMethods.card" class="chk-pay-tab" :class="{active: paymentMethod==='card'}" @click="paymentMethod='card'">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/></svg>
            <div>
              <div>Cartão</div>
              <small>até {{ maxInstallments }}× sem juros</small>
            </div>
          </button>
          <button v-if="enabledMethods.boleto" class="chk-pay-tab" :class="{active: paymentMethod==='boleto'}" @click="paymentMethod='boleto'">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><line x1="4" y1="4" x2="4" y2="20"/><line x1="7" y1="4" x2="7" y2="20"/><line x1="11" y1="4" x2="11" y2="20"/><line x1="14" y1="4" x2="14" y2="20"/><line x1="18" y1="4" x2="18" y2="20"/><line x1="20" y1="4" x2="20" y2="20"/></svg>
            <div>
              <div>Boleto</div>
              <small>vence em 3 dias</small>
            </div>
          </button>
        </div>

        <!-- Nenhum método de pagamento habilitado pela loja -->
        <div v-else class="chk-pay-pane chk-pay-empty">
          <p><strong>Pagamentos online indisponíveis no momento.</strong> Entre em contato com a loja pelo WhatsApp para finalizar o pedido.</p>
        </div>

        <div v-if="paymentMethod==='pix' && enabledMethods.pix" class="chk-pay-pane">
          <p><strong>Como funciona:</strong> depois de finalizar, você recebe um QR Code e código copia-cola. Pague pelo app do seu banco. Pedido sai para produção assim que o pagamento é confirmado (geralmente em minutos).</p>
        </div>

        <div v-else-if="paymentMethod==='card' && enabledMethods.card" class="chk-pay-pane">
          <div v-if="brickError" class="chk-brick-err">{{ brickError }}</div>
          <p v-if="!brickReady && !brickError" class="chk-brick-loading">
            <span class="chk-spin"></span> Carregando formulário seguro do Mercado Pago…
          </p>
          <p v-if="brickReady" class="chk-brick-info">
            🔒 Seus dados de cartão são processados diretamente pelo Mercado Pago. Não passamos pelos nossos servidores.
          </p>
          <!-- Container onde o Card Brick é montado -->
          <div id="mp-card-brick-container"></div>
        </div>

        <div v-else-if="paymentMethod==='boleto' && enabledMethods.boleto" class="chk-pay-pane">
          <p><strong>Como funciona:</strong> depois de finalizar, geramos o boleto. Vence em 3 dias úteis. Assim que o pagamento compensar (1–2 dias), o pedido entra em produção.</p>
        </div>
      </section>
    </div>

    <!-- RESUMO -->
    <aside class="chk-summary">
      <div class="chk-summary-card">
        <div class="chk-summary-title">Resumo do pedido</div>

        <div class="chk-summary-items">
          <div v-for="(item,i) in cart.items" :key="i" class="chk-sum-item">
            <div class="chk-sum-item-qty">{{ item.qty }}×</div>
            <div class="chk-sum-item-info">
              <div class="chk-sum-item-name">{{ item.name }}</div>
              <div class="chk-sum-item-desc" v-if="item.desc">{{ item.desc }}</div>
            </div>
            <div class="chk-sum-item-price">R$ {{ fmt(item.price * item.qty) }}</div>
          </div>
        </div>

        <div class="chk-sum-divider"></div>

        <!-- Cupom de desconto -->
        <div class="chk-coupon" v-if="!couponCode">
          <div class="chk-coupon-row">
            <input
              v-model="couponInput"
              type="text"
              placeholder="Código de cupom"
              class="chk-coupon-input"
              @keyup.enter="applyCoupon"
              style="text-transform:uppercase"
            />
            <button class="chk-coupon-btn" :disabled="!couponInput.trim() || couponLoading" @click="applyCoupon">
              {{ couponLoading ? '…' : 'Aplicar' }}
            </button>
          </div>
          <small v-if="couponError" class="chk-err">{{ couponError }}</small>
        </div>
        <div class="chk-coupon-applied" v-else>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#22863a" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>
          Cupom <strong>{{ couponCode }}</strong> aplicado
          <button class="chk-coupon-remove" @click="removeCoupon">×</button>
        </div>

        <div class="chk-sum-divider"></div>

        <div class="chk-sum-row">
          <span>Subtotal</span>
          <strong>R$ {{ fmt(subtotal) }}</strong>
        </div>
        <div class="chk-sum-row">
          <span>Frete</span>
          <strong v-if="!shipping && couponType !== 'FREE_SHIPPING'" style="color:var(--muted)">—</strong>
          <strong v-else-if="shippingFee === 0" style="color:#22863a">
            Grátis<template v-if="couponType === 'FREE_SHIPPING'"> · cupom {{ couponCode }}</template>
          </strong>
          <strong v-else>R$ {{ fmt(shippingFee) }}</strong>
        </div>
        <div class="chk-sum-row chk-sum-discount" v-if="pixDiscount">
          <span>Desconto Pix<template v-if="pixDiscountPctDisplay > 0"> ({{ pixDiscountPctDisplay.toFixed(1).replace('.0','') }}%)</template></span>
          <strong>- R$ {{ fmt(pixDiscount) }}</strong>
        </div>
        <!-- Linha de cupom: só aparece pra PERCENT/FIXED. Pra FREE_SHIPPING, o
             desconto já é representado pelo "Grátis · cupom X" na linha do frete
             acima — repetir aqui causava confusão visual ("aplicou 2 vezes?"). -->
        <div class="chk-sum-row chk-sum-discount" v-if="couponDiscount && couponType !== 'FREE_SHIPPING'">
          <span>Cupom {{ couponCode }}</span>
          <strong>- R$ {{ fmt(couponDiscount) }}</strong>
        </div>
        <div class="chk-sum-row chk-sum-discount" v-if="loyaltyDiscount > 0">
          <span>Fidelidade</span>
          <strong>- R$ {{ fmt(loyaltyDiscount) }}</strong>
        </div>

        <!-- Banner de bônus de indicação pendente — só pra clientes que foram
             indicados e ainda não ganharam o bônus. Reforça que finalizar a
             compra libera os pontos. Some depois da 1ª compra paga. -->
        <div v-if="hasLoyalty && loyaltySummary?.pendingReferral"
             style="margin:12px 0;padding:12px 14px;background:linear-gradient(135deg,#ecfccb,#d9f99d);border:1px solid #84cc16;border-radius:8px;display:flex;gap:10px;align-items:center;font-size:12.5px;color:#3f6212;line-height:1.4">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#3f6212" stroke-width="2" style="flex-shrink:0">
            <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
          </svg>
          <div>
            <strong style="display:block;color:#1a2e05">Bônus de indicação te esperando!</strong>
            <span>
              Ao finalizar essa compra você ganha
              <strong v-if="loyaltySummary.pendingReferral.points">{{ loyaltySummary.pendingReferral.points }} pontos</strong><span v-if="loyaltySummary.pendingReferral.points && loyaltySummary.pendingReferral.cashback"> + </span><strong v-if="loyaltySummary.pendingReferral.cashback">R$ {{ fmt(loyaltySummary.pendingReferral.cashback) }} de cashback</strong>
              de presente. Vai cair no seu saldo assim que o pedido for confirmado.
            </span>
          </div>
        </div>

        <!-- Programa de Fidelidade — só renderiza se cliente logado tem feature ativa.
             Usa cor violeta pra diferenciar visualmente do cupom (verde) e PIX (azul). -->
        <div v-if="hasLoyalty" class="chk-loyalty">
          <button @click="loyaltyExpanded = !loyaltyExpanded" type="button" class="chk-loyalty-toggle">
            <span class="chk-loyalty-icon">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z"/></svg>
            </span>
            <span class="chk-loyalty-label">Usar pontos / cashback</span>
            <span class="chk-loyalty-balance">
              {{ loyaltySummary.loyaltyPoints }} pts<span v-if="loyaltySummary.loyaltyBalance > 0"> · R$ {{ fmt(loyaltySummary.loyaltyBalance) }}</span>
            </span>
            <svg :class="['chk-loyalty-arrow', loyaltyExpanded && 'open']" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="6 9 12 15 18 9"/></svg>
          </button>
          <div v-if="loyaltyExpanded" class="chk-loyalty-body">
            <div v-if="maxPoints > 0" class="chk-loyalty-row">
              <label>
                Pontos
                <small>(até {{ maxPoints }})</small>
              </label>
              <input v-model.number="applyPoints" type="number" min="0" :max="maxPoints" placeholder="0" />
              <button v-if="applyPoints !== maxPoints" type="button" @click="applyPoints = maxPoints">Máx</button>
            </div>
            <div v-if="maxCashback > 0" class="chk-loyalty-row">
              <label>
                Cashback
                <small>(até R$ {{ fmt(maxCashback) }})</small>
              </label>
              <input v-model.number="applyCashback" type="number" min="0" step="0.01" :max="maxCashback" placeholder="0,00" />
              <button v-if="applyCashback !== maxCashback" type="button" @click="applyCashback = maxCashback">Máx</button>
            </div>
            <p v-if="maxPoints === 0 && maxCashback === 0" class="chk-loyalty-empty">
              <template v-if="loyaltySummary.loyaltyPoints > 0 || loyaltySummary.loyaltyBalance > 0">
                Saldo abaixo do mínimo de resgate
                <span v-if="loyaltyConfig?.minRedeemPoints"> (mínimo {{ loyaltyConfig.minRedeemPoints }} pts)</span>.
              </template>
              <template v-else>
                Você ainda não tem saldo. Faça uma compra pra começar a acumular!
              </template>
            </p>
            <p v-if="loyaltyError" class="chk-loyalty-empty" style="color:#dc2626">
              {{ loyaltyError }}
            </p>
            <p v-if="loyaltyDiscount > 0" style="margin:0;font-size:12.5px;color:#5b21b6;font-weight:600">
              Desconto aplicado: R$ {{ fmt(loyaltyDiscount) }}
            </p>
          </div>
        </div>

        <div class="chk-sum-divider"></div>

        <div class="chk-sum-total">
          <span>Total</span>
          <div>
            <strong>R$ {{ fmt(total) }}</strong>
            <small v-if="paymentMethod==='card' && total > 30">ou {{ maxInstallments }}× de R$ {{ fmt(total / maxInstallments) }}</small>
          </div>
        </div>

        <!-- Modo férias: bloqueia o checkout com aviso (overrides outros botões) -->
        <div v-if="content.vacation.enabled" role="alert"
             style="display:flex;align-items:flex-start;gap:0.75rem;padding:1rem;background:#fef3c7;border:1px solid #fbbf24;border-radius:0.75rem;color:#78350f">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" style="flex-shrink:0;margin-top:2px">
            <path d="M3 10h18M3 10l1 11h16l1-11M3 10V7a2 2 0 012-2h14a2 2 0 012 2v3M9 7V5a2 2 0 012-2h2a2 2 0 012 2v2"/>
          </svg>
          <div style="line-height:1.4">
            <strong style="display:block;margin-bottom:0.25rem">Loja em modo férias</strong>
            <p style="margin:0;font-size:0.8125rem;color:#92400e">{{ content.vacation.message || 'Estamos temporariamente fora de operação. Volte em breve!' }}</p>
          </div>
        </div>

        <!-- Pra cartão, o botão de pagar é o do próprio Brick (com tokenização). -->
        <button
          v-else-if="paymentMethod !== 'card' && enabledList.length"
          class="chk-finish-btn"
          :disabled="submitting"
          @click="() => finish()"
        >
          <span v-if="!submitting">Finalizar pedido →</span>
          <span v-else>Processando…</span>
        </button>
        <p v-else-if="paymentMethod === 'card' && enabledMethods.card" class="chk-card-hint">
          Use o botão <strong>Pagar</strong> dentro do formulário de cartão acima.
        </p>
        <p v-else-if="!enabledList.length" class="chk-card-hint">
          Nenhum método de pagamento online disponível. Fale com a loja pelo WhatsApp para finalizar.
        </p>

        <div class="chk-sum-secure">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
          Ambiente seguro · dados protegidos
        </div>

        <a :href="`https://wa.me/${contact.whatsapp}?text=${encodeURIComponent('Olá! Estou finalizando um pedido no site e preciso de ajuda.')}`" target="_blank" rel="noopener" class="chk-sum-help">
          Precisa de ajuda? Falar no WhatsApp →
        </a>
      </div>
    </aside>

  </div>
</div>
</template>
