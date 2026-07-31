<script setup>
import { ref, computed, onMounted, watch, nextTick } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import QRCode from 'qrcode'
import { content } from '../stores/content.js'
import { getOrderStatus, refreshOrderPayment } from '../services/api.js'
import OrderArtwork from '../components/OrderArtwork.vue'

const contact = content.config
const pickup  = content.pickup

const route  = useRoute()
const router = useRouter()

// Recebido via router state ao vir do Checkout
const stateOrder   = window.history.state?.order   || null
const statePayment = window.history.state?.payment || null
const stateMethod  = window.history.state?.method  || null

const order   = ref(stateOrder)
const payment = ref(statePayment)
const method  = ref(stateMethod)
// Pedido completo do backend (carregado quando user acessa /pedido/:id direto,
// sem state). Usado pra obter customer.name/document/phone pro comprovante.
const orderFull = ref(null)

const orderId = computed(() => route.params.id || order.value?.id)

// Suporta tanto o campo antigo (pixCode) quanto o novo (qrCode) do backend
const pixCode = computed(() => payment.value?.qrCode || payment.value?.pixCode || '')
const pixQrImage = computed(() =>
  payment.value?.qrCodeBase64 ? `data:image/png;base64,${payment.value.qrCodeBase64}` : ''
)
const isPix    = computed(() => method.value === 'pix' || !!pixCode.value)
const isBoleto = computed(() => method.value === 'boleto' || !!payment.value?.boletoUrl)
const isCard   = computed(() => method.value === 'card' || (!isPix.value && !isBoleto.value))

const copied = ref(false)
const copyPix = async () => {
  try {
    await navigator.clipboard.writeText(pixCode.value)
    copied.value = true
    setTimeout(() => { copied.value = false }, 2000)
  } catch {}
}

// Polling de status — consulta MP ativamente (webhook pode não ter chegado em dev)
let pollingId = null
const polling = ref(false)
const paymentApproved = ref(false)

const pollStatus = async (manual = false) => {
  if (!orderId.value || polling.value) return
  polling.value = true
  // Tenta primeiro o refresh (vai ao MP); se falhar, cai pro getOrderStatus (só lê banco)
  let data = await refreshOrderPayment(orderId.value)
  if (!data || (!data.paymentStatus && !data.status)) {
    data = await getOrderStatus(orderId.value)
  }
  const status = data?.paymentStatus || data?.status
  if (status === 'APPROVED') {
    paymentApproved.value = true
    order.value = { ...(order.value || {}), status: 'APPROVED' }
    if (pollingId) clearInterval(pollingId)
  }
  polling.value = false
  return status
}

const checkNow = async () => {
  const status = await pollStatus(true)
  if (status !== 'APPROVED') {
    alert('Ainda não recebemos a confirmação do pagamento. Tente novamente em alguns segundos.')
  }
}

// Carrega o pedido completo do backend (com customer.document/phone) — necessário
// pro comprovante de retirada quando user abre /pedido/:id direto pelo link do
// email, sem passar pela state do router.
async function loadOrderFull() {
  if (!orderId.value) return
  try {
    const data = await getOrderStatus(orderId.value)
    if (data) {
      orderFull.value = data
      // Sincroniza paymentApproved a partir do status real
      if (data.paymentStatus === 'APPROVED') paymentApproved.value = true
    }
  } catch (e) {
    console.warn('[order] falha ao carregar detalhes:', e?.message)
  }
}

onMounted(async () => {
  await loadOrderFull()
  if (isPix.value || isBoleto.value) {
    // Polling automático a cada 8s
    pollingId = setInterval(pollStatus, 8000)
  }
})

const fmt = (v) => (v || 0).toFixed(2).replace('.', ',')

const whatsappShare = () => {
  const storeName = contact.storeName || 'a loja'
  const msg = `Fiz meu pedido em ${storeName}! Número: ${orderId.value}`
  window.open(`https://wa.me/${contact.whatsapp}?text=${encodeURIComponent(msg)}`, '_blank')
}

// ─── Comprovante de retirada ────────────────────────────────────────────────
// Pickup é detectado pelo nome do serviço de envio. Mesma heurística do ERP
// (LabelService.buyLabel + EcommerceOrdersView.isPickupOrder).
const isPickupOrder = computed(() => {
  const o = orderFull.value || order.value
  if (!o) return false
  const service = String(o.shipping?.name || o.shippingService || '').toLowerCase()
  const carrier = String(o.shipping?.company || o.shippingCarrier || '').toLowerCase()
  return service.startsWith('retirar') || carrier === 'loja' || carrier.includes('retirar')
})

// Status agregado pro comprovante. Mostra "PAGO" quando paymentStatus=APPROVED
// (cliente pode retirar) ou "AGUARDANDO PAGAMENTO" caso contrário.
const isPaid = computed(() => {
  if (paymentApproved.value) return true
  const s = orderFull.value?.paymentStatus || order.value?.status
  return s === 'APPROVED' || s === 'approved'
})

// Dados do cliente — vêm do orderFull (backend) quando user abriu /pedido/:id
// sem passar pela state do router (ex: link do email após X dias).
const customer = computed(() => {
  const c = orderFull.value?.customer || {}
  return {
    name:     c.name     || '—',
    document: c.document || '',
    phone:    c.phone    || '',
  }
})
// Mascara CPF: mostra primeiros 3 e últimos 2 dígitos. ***.456.789-** estilo.
// Atendente confere o documento físico — não precisa do CPF inteiro impresso.
function maskCPF(doc) {
  const d = String(doc || '').replace(/\D/g, '')
  if (d.length !== 11) return doc || '—'
  return `${d.slice(0, 3)}.***.***-${d.slice(9, 11)}`
}

// QR code em data:image/png;base64. Conteúdo: URL completa de /pedido/:uuid —
// atendente escaneia com qualquer leitor de QR e abre o pedido pra confirmar.
// Em produção rola pra abrir no admin (rota protegida); em qualquer caso
// o UUID tá legível pro atendente conferir manualmente.
const qrDataUrl = ref('')
async function renderQr() {
  if (!orderId.value || !isPickupOrder.value) return
  try {
    const url = `${window.location.origin}/pedido/${orderId.value}`
    qrDataUrl.value = await QRCode.toDataURL(url, {
      errorCorrectionLevel: 'M',
      margin: 1,
      width: 200,
      color: { dark: '#0B0B0C', light: '#FFFFFF' },
    })
  } catch (e) {
    console.warn('[voucher] falha ao gerar QR:', e.message)
  }
}
watch(isPickupOrder, (v) => { if (v) renderQr() }, { immediate: true })

// Botão "Imprimir comprovante" — usa window.print(). O CSS @media print
// esconde o resto da página e mantém só o card .voucher-card. Cliente pode
// salvar como PDF no diálogo do browser.
function printVoucher() {
  // Pequeno delay pra garantir render completo (especialmente do QR image)
  nextTick(() => window.print())
}
</script>

<template>
<div class="conf-page">

  <div class="conf-hero">
    <div class="conf-check">
      <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>
    </div>
    <h1 class="conf-title">Pedido recebido com sucesso!</h1>
    <p class="conf-sub">Seu pedido foi registrado. Em breve você recebe atualizações no WhatsApp.</p>
    <div class="conf-order-id">Pedido <strong>#{{ orderId }}</strong></div>
  </div>

  <div class="conf-body">

    <!-- Pagamento confirmado -->
    <div v-if="paymentApproved" class="conf-card" style="background:#ecfdf5;border:1px solid #a7f3d0">
      <div style="display:flex;align-items:center;gap:14px">
        <div style="width:48px;height:48px;border-radius:50%;background:#10b981;color:#fff;display:flex;align-items:center;justify-content:center;flex-shrink:0">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"/></svg>
        </div>
        <div>
          <h2 style="margin:0;color:#065f46">Pagamento confirmado!</h2>
          <p style="margin:4px 0 0;color:#047857;font-size:14px">Seu pedido entrou na fila de produção.</p>
        </div>
      </div>
    </div>

    <!-- Instruções de pagamento Pix -->
    <div v-if="!paymentApproved && isPix && pixCode" class="conf-card conf-pix">
      <div class="conf-card-head">
        <img src="https://upload.wikimedia.org/wikipedia/commons/thumb/5/50/Pix_%28Brazil%29_logo.svg/3840px-Pix_%28Brazil%29_logo.svg.png" alt="Pix" style="width:50px" />
        <div>
          <h2>Pague com Pix para finalizar</h2>
          <p>Escaneie o QR Code ou copie o código abaixo e pague pelo app do seu banco. O pedido entra em produção assim que o pagamento é confirmado.</p>
        </div>
      </div>

      <div v-if="pixQrImage" style="display:flex;justify-content:center;margin:18px 0">
        <img :src="pixQrImage" alt="QR Code Pix" style="width:220px;height:220px;border:1px solid #e5e7eb;padding:10px;background:#fff" />
      </div>

      <div class="conf-pix-code">
        <input type="text" readonly :value="pixCode" />
        <button class="conf-copy" @click="copyPix">
          <span v-if="!copied">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
            Copiar código
          </span>
          <span v-else>✓ Copiado!</span>
        </button>
      </div>

      <div class="conf-pix-hint">
        Código válido por 30 minutos. Esta tela atualiza automaticamente quando o pagamento for confirmado.
      </div>

      <button @click="checkNow" :disabled="polling"
        style="margin-top:16px;width:100%;padding:12px;background:#fff;border:1.5px solid #0f172a;color:#0f172a;font-weight:500;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:8px;font-size:14px">
        <span v-if="polling" style="width:14px;height:14px;border:2px solid #cbd5e1;border-top-color:#0f172a;border-radius:50%;animation:spin .7s linear infinite"></span>
        <svg v-else width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg>
        {{ polling ? 'Verificando...' : 'Já paguei! Verificar agora' }}
      </button>
    </div>

    <!-- Boleto -->
    <div v-else-if="payment?.boletoUrl" class="conf-card">
      <h2>Boleto gerado</h2>
      <p>Seu boleto vence em 3 dias. Baixe ou copie o código de barras.</p>
      <div class="conf-pix-code">
        <input type="text" readonly :value="payment.barcode" />
        <a :href="payment.boletoUrl" class="conf-copy" target="_blank" rel="noopener">Abrir boleto</a>
      </div>
    </div>

    <!-- Cartão aprovado -->
    <div v-else-if="payment?.status === 'approved'" class="conf-card">
      <h2>Pagamento aprovado 🎉</h2>
      <p>Transação <strong>{{ payment.transactionId }}</strong>. O pedido já entrou na fila de produção.</p>
    </div>

    <!-- Comprovante de retirada (apenas pra pedidos pickup) ─────────────
         Card destacado com layout otimizado pra impressão. Atendente pede
         pra ver na hora da retirada; cliente pode imprimir ou salvar PDF
         pelo browser (window.print → "Salvar como PDF"). -->
    <div v-if="isPickupOrder" class="voucher-wrap">
      <div class="voucher-actions no-print">
        <button class="btn-primary" @click="printVoucher">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
          Imprimir comprovante
        </button>
        <span class="voucher-hint">Apresente este comprovante na loja junto com um documento com foto.</span>
      </div>

      <div class="voucher-card">
        <div class="voucher-head">
          <div class="voucher-brand">
            <img v-if="contact.logoUrl" :src="contact.logoUrl" :alt="contact.storeName" class="voucher-logo" />
            <div>
              <div class="voucher-store">{{ contact.storeName || 'Loja' }}</div>
              <div v-if="pickup.address" class="voucher-store-addr">{{ pickup.address }}</div>
            </div>
          </div>
          <div class="voucher-doc-label">COMPROVANTE DE RETIRADA</div>
        </div>

        <div class="voucher-body">
          <div class="voucher-num-block">
            <div class="voucher-label">Pedido</div>
            <div class="voucher-num">#{{ orderId }}</div>
            <div :class="['voucher-status', isPaid ? 'is-paid' : 'is-pending']">
              <svg v-if="isPaid" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"/></svg>
              <svg v-else width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
              {{ isPaid ? 'PAGO' : 'AGUARDANDO PAGAMENTO' }}
            </div>
          </div>

          <div v-if="qrDataUrl" class="voucher-qr">
            <img :src="qrDataUrl" alt="QR Code do pedido" />
            <div class="voucher-qr-hint">Escaneie pra abrir o pedido</div>
          </div>
        </div>

        <div class="voucher-info-grid">
          <div>
            <div class="voucher-label">Cliente</div>
            <div class="voucher-value">{{ customer.name }}</div>
          </div>
          <div v-if="customer.document">
            <div class="voucher-label">CPF</div>
            <div class="voucher-value mono">{{ maskCPF(customer.document) }}</div>
          </div>
          <div v-if="customer.phone">
            <div class="voucher-label">WhatsApp</div>
            <div class="voucher-value mono">{{ customer.phone }}</div>
          </div>
        </div>

        <div v-if="order?.items?.length || orderFull?.details?.items?.length" class="voucher-items">
          <div class="voucher-label">Itens</div>
          <div v-for="(it, i) in (order?.items || orderFull?.details?.items || [])" :key="i" class="voucher-item-row">
            <span class="voucher-item-name">{{ it.qty }}× {{ it.name }}</span>
            <span class="voucher-item-price">R$ {{ fmt((it.price ?? it.unitPrice ?? 0) * (it.qty || 1)) }}</span>
          </div>
          <div class="voucher-total-row">
            <span>Total pago</span>
            <strong>R$ {{ fmt(order?.totals?.total || orderFull?.amount || 0) }}</strong>
          </div>
        </div>

        <div v-if="pickup.instructions" class="voucher-instructions">
          <div class="voucher-label">Como retirar</div>
          <div>{{ pickup.instructions }}</div>
        </div>

        <div class="voucher-foot">
          <div>Apresente este comprovante junto com um documento com foto na hora da retirada.</div>
          <div v-if="!isPaid" class="voucher-warn">
            ⚠ A retirada só será liberada após confirmação do pagamento.
          </div>
        </div>
      </div>
    </div>

    <!-- Envio de arte + observações — só após pagamento aprovado.
         Substitui a antiga referência inexistente à "Área do Cliente". O
         próprio componente OrderArtwork tem sua moldura (.oa-card) — não
         precisa envolver em .conf-card aqui. -->
    <OrderArtwork
      v-if="isPaid"
      :order-uuid="orderId"
      :order-status="orderFull?.status || 'PENDING'"
      :initial-notes="orderFull?.details?.customerNotes || ''"
    />

    <!-- Próximos passos — só pra pedidos com transportadora (pickup tem instruções no voucher) -->
    <div v-if="!isPickupOrder" class="conf-card">
      <h2>Próximos passos</h2>
      <ol class="conf-steps">
        <li>
          <strong>Envie sua arte</strong>
          <p>Suba o arquivo de impressão no card "Sua arte" acima — ou mande pelo WhatsApp da loja.</p>
        </li>
        <li>
          <strong>Aprovação da prova digital</strong>
          <p>Você recebe uma prova digital em até 6h úteis para aprovar antes de imprimir.</p>
        </li>
        <li>
          <strong>Produção</strong>
          <p>Assim que a arte for aprovada, o pedido entra na produção no prazo do frete escolhido.</p>
        </li>
        <li>
          <strong>Entrega</strong>
          <p>Enviamos o código de rastreio pelo WhatsApp assim que o pedido sair para entrega.</p>
        </li>
      </ol>
    </div>

    <!-- Resumo do pedido -->
    <div v-if="order && (order.items?.length || order.total)" class="conf-card">
      <h2>Resumo</h2>
      <div v-if="order.items?.length" class="conf-summary-items">
        <div v-for="(it, i) in order.items" :key="i" class="conf-sum-row">
          <span>{{ it.qty }}× {{ it.name }}</span>
          <strong>R$ {{ fmt((it.price || 0) * (it.qty || 1)) }}</strong>
        </div>
      </div>
      <div class="conf-summary-totals">
        <div v-if="order.totals?.subtotal" class="conf-sum-row">
          <span>Subtotal</span><strong>R$ {{ fmt(order.totals.subtotal) }}</strong>
        </div>
        <div v-if="order.totals?.shipping || order.shipping?.name" class="conf-sum-row">
          <span>Frete{{ order.shipping?.name ? ` (${order.shipping.name})` : '' }}</span>
          <strong>R$ {{ fmt(order.totals?.shipping || 0) }}</strong>
        </div>
        <div v-if="order.totals?.discount" class="conf-sum-row">
          <span>Desconto Pix</span><strong>- R$ {{ fmt(order.totals.discount) }}</strong>
        </div>
        <div class="conf-sum-row conf-sum-total">
          <span>Total</span>
          <strong>R$ {{ fmt(order.totals?.total || order.total || 0) }}</strong>
        </div>
      </div>
    </div>

    <!-- CTAs (escondidos no print pra não sujar o comprovante impresso) -->
    <div class="conf-ctas no-print">
      <button class="btn-primary" @click="whatsappShare">Avisar no WhatsApp</button>
      <button class="btn-secondary" @click="router.push('/')">Voltar para o início</button>
    </div>

    <!-- Fallback se acesso direto -->
    <div v-if="!order && !payment" class="conf-empty no-print">
      <p>Não encontramos detalhes para este pedido. Se você já comprou, acompanhe pelo WhatsApp — enviamos atualizações por lá.</p>
    </div>

  </div>
</div>
</template>

<style scoped>
/* ─── Comprovante de retirada ───────────────────────────────────────────── */
.voucher-wrap{margin:24px 0}
.voucher-actions{display:flex;align-items:center;gap:14px;flex-wrap:wrap;margin-bottom:16px}
.voucher-actions .btn-primary{padding:10px 18px;display:inline-flex;align-items:center;gap:8px;font-size:14px}
.voucher-hint{font-size:12px;color:#64748b;flex:1;min-width:200px}

.voucher-card{
  background:#FFFFFF;
  border:2px solid #0B0B0C;
  padding:32px;
  font-family:'Inter',-apple-system,sans-serif;
  color:#0B0B0C;
}
.voucher-head{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;padding-bottom:20px;border-bottom:1.5px dashed #0B0B0C}
.voucher-brand{display:flex;align-items:center;gap:12px}
.voucher-logo{height:48px;width:auto;max-width:160px;object-fit:contain}
.voucher-store{font-family:'Instrument Serif',serif;font-size:22px;line-height:1.1}
.voucher-store-addr{font-size:11px;color:#64748b;margin-top:2px;max-width:260px}
.voucher-doc-label{font-family:'JetBrains Mono',monospace;font-size:10px;letter-spacing:0.18em;color:#0B0B0C;background:#F6F5F2;padding:6px 10px;border:1px solid #0B0B0C;text-transform:uppercase;white-space:nowrap}

.voucher-body{display:flex;justify-content:space-between;align-items:flex-start;gap:24px;padding:24px 0;border-bottom:1px solid #e5e7eb}
.voucher-num-block{flex:1}
.voucher-label{font-family:'JetBrains Mono',monospace;font-size:10px;letter-spacing:0.14em;color:#64748b;text-transform:uppercase;margin-bottom:4px}
.voucher-num{font-family:'Instrument Serif',serif;font-size:48px;line-height:1;font-weight:400}
.voucher-status{display:inline-flex;align-items:center;gap:6px;margin-top:14px;padding:6px 12px;font-size:12px;font-weight:600;letter-spacing:0.04em;border-radius:4px}
.voucher-status.is-paid{background:#ecfdf5;color:#065f46;border:1px solid #a7f3d0}
.voucher-status.is-pending{background:#fef3c7;color:#92400e;border:1px solid #fde68a}

.voucher-qr{text-align:center}
.voucher-qr img{display:block;width:140px;height:140px;border:1px solid #e5e7eb}
.voucher-qr-hint{font-size:10px;color:#64748b;margin-top:6px;font-family:'JetBrains Mono',monospace}

.voucher-info-grid{display:grid;grid-template-columns:1fr 1fr 1fr;gap:16px;padding:20px 0;border-bottom:1px solid #e5e7eb}
.voucher-value{font-size:15px;font-weight:500;line-height:1.3}
.voucher-value.mono{font-family:'JetBrains Mono',monospace;font-size:13px}

.voucher-items{padding:20px 0;border-bottom:1px solid #e5e7eb}
.voucher-items .voucher-label{margin-bottom:10px}
.voucher-item-row{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;padding:6px 0;font-size:13px}
.voucher-item-name{flex:1}
.voucher-item-price{font-family:'JetBrains Mono',monospace;font-size:12px;white-space:nowrap}
.voucher-total-row{display:flex;justify-content:space-between;margin-top:12px;padding-top:12px;border-top:1.5px solid #0B0B0C;font-size:16px;font-weight:600}

.voucher-instructions{padding:20px 0;border-bottom:1px solid #e5e7eb;font-size:14px;line-height:1.5;color:#0B0B0C}
.voucher-instructions .voucher-label{margin-bottom:6px}

.voucher-foot{padding-top:20px;font-size:11px;color:#64748b;line-height:1.5;text-align:center}
.voucher-warn{margin-top:10px;color:#92400e;font-weight:500}

@media (max-width:640px){
  .voucher-card{padding:20px}
  .voucher-head{flex-direction:column;gap:12px}
  .voucher-body{flex-direction:column;align-items:center;text-align:center}
  .voucher-num{font-size:36px}
  .voucher-info-grid{grid-template-columns:1fr;gap:12px}
}

/* ─── Print ──────────────────────────────────────────────────────────────
   Esconde tudo da página exceto o voucher-card. Margens reduzidas pra o
   comprovante caber em A4 sem cortar. */
@media print {
  /* :deep porque scoped não bate em elementos fora do componente.
     Apenas .voucher-card permanece visível. */
  .no-print { display: none !important; }
  .conf-page :deep(.conf-hero),
  .conf-page :deep(.conf-card) { display: none !important; }
  .conf-page { padding: 0 !important; }
  .voucher-wrap { margin: 0 !important; }
  .voucher-card {
    border: 1.5px solid #000 !important;
    padding: 18mm !important;
    box-shadow: none !important;
    page-break-inside: avoid;
  }
  /* Força cores fiéis no print (alguns browsers desabilitam por economia de tinta) */
  * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
  body { background: #fff !important; }
}
</style>
