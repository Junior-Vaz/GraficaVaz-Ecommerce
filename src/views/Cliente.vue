<script setup>
import { ref, reactive, onMounted, computed } from 'vue'
import { useRouter, RouterLink } from 'vue-router'
import {
  apiCustomerMe, apiCustomerUpdateMe, apiCustomerChangePassword,
  apiCustomerAddresses, apiCustomerCreateAddress, apiCustomerUpdateAddress, apiCustomerDeleteAddress,
  apiCustomerListOrders, apiCustomerCreateReview,
  apiCustomerResendVerification,
  apiCustomerLoyaltySummary, apiCustomerLoyaltyConfig, apiCustomerLoyaltyTransactions, apiCustomerEnsureReferralCode,
} from '../api.js'
import { customerAuth, isCustomerLogged, clearCustomerSession, setCustomerSession } from '../stores/customer-auth.js'
import { showToast, clearLocalWishlist } from '../store.js'

const router = useRouter()
const tab = ref('orders')

// ── Perfil ─────────────────────────────────────────────────────
const profile = ref(null)
const profileForm = reactive({ name: '', phone: '', document: '' })
const passForm = reactive({ current: '', next: '', confirm: '' })

const loadProfile = async () => {
  const me = await apiCustomerMe()
  if (!me) return
  profile.value = me
  profileForm.name = me.name || ''
  profileForm.phone = me.phone || ''
  profileForm.document = me.document || ''
  setCustomerSession({ token: customerAuth.token, customer: me })
}
const saveProfile = async () => {
  try { await apiCustomerUpdateMe(profileForm); showToast('Perfil atualizado'); await loadProfile() }
  catch (e) { showToast(e.message, 'error') }
}
const savePassword = async () => {
  if (passForm.next !== passForm.confirm) { showToast('Senhas não conferem', 'error'); return }
  try {
    await apiCustomerChangePassword({ current: passForm.current, next: passForm.next })
    passForm.current = ''; passForm.next = ''; passForm.confirm = ''
    showToast('Senha alterada')
  } catch (e) { showToast(e.message, 'error') }
}

// ── Endereços ──────────────────────────────────────────────────
const addresses = ref([])
const editingAddr = ref(null)
const addrForm = reactive({ label: '', cep: '', street: '', number: '', complement: '', neighborhood: '', city: '', state: '', isDefault: false })
const cepLooking = ref(false)

const loadAddresses = async () => { addresses.value = (await apiCustomerAddresses()) || [] }

// Whitelist dos campos que o backend aceita — evita vazar id/createdAt/updatedAt
// em payloads (que poderiam dar 500 ou afetar registros errados em update).
const ADDR_FIELDS = ['label', 'cep', 'street', 'number', 'complement', 'neighborhood', 'city', 'state', 'isDefault']
function pickAddrFields(src) {
  const out = {}
  for (const k of ADDR_FIELDS) out[k] = src?.[k] ?? (k === 'isDefault' ? false : '')
  return out
}
function resetAddrForm(initial = {}) {
  // Reseta TUDO antes — incluindo campos que podem ter sido injetados em edits anteriores
  for (const k of Object.keys(addrForm)) delete addrForm[k]
  Object.assign(addrForm, pickAddrFields(initial))
}

const openAddrNew = () => {
  editingAddr.value = 'new'
  resetAddrForm({ isDefault: !addresses.value.length })
}
const openAddrEdit = (a) => {
  editingAddr.value = a.id
  resetAddrForm(a)
}
const closeAddr = () => { editingAddr.value = null }

const lookupCep = async () => {
  const cep = (addrForm.cep || '').replace(/\D/g, '')
  if (cep.length !== 8) return
  cepLooking.value = true
  try {
    const data = await fetch(`https://viacep.com.br/ws/${cep}/json/`).then(r => r.json())
    if (!data.erro) {
      addrForm.street = data.logradouro || addrForm.street
      addrForm.neighborhood = data.bairro || addrForm.neighborhood
      addrForm.city = data.localidade || addrForm.city
      addrForm.state = (data.uf || addrForm.state).toUpperCase()
    }
  } finally { cepLooking.value = false }
}
const saveAddress = async () => {
  try {
    // Garante envio só dos campos esperados — evita vazar id/createdAt/customerId etc
    const payload = pickAddrFields(addrForm)
    if (editingAddr.value === 'new') await apiCustomerCreateAddress(payload)
    else                              await apiCustomerUpdateAddress(editingAddr.value, payload)
    showToast('Endereço salvo'); closeAddr(); await loadAddresses()
  } catch (e) { showToast(e.message, 'error') }
}
const deleteAddress = async (id) => {
  if (!confirm('Remover este endereço?')) return
  try { await apiCustomerDeleteAddress(id); showToast('Endereço removido'); await loadAddresses() }
  catch (e) { showToast(e.message, 'error') }
}

// ── Pedidos (paginados) ────────────────────────────────────────
const orders = ref([])
const ordersPage = ref(1)
const ordersTotal = ref(0)
const ordersLoading = ref(false)
const ordersHasMore = computed(() => orders.value.length < ordersTotal.value)
const ordersPageSize = 10

const loadOrders = async (reset = true) => {
  if (reset) ordersPage.value = 1
  ordersLoading.value = true
  try {
    const resp = await apiCustomerListOrders(ordersPage.value, ordersPageSize)
    if (!resp) { if (reset) orders.value = []; ordersTotal.value = 0; return }
    // Compat com versão antiga que retornava array puro
    const list = Array.isArray(resp) ? resp : (resp.data || [])
    ordersTotal.value = Array.isArray(resp) ? list.length : (resp.total || list.length)
    if (reset) orders.value = list
    else       orders.value = [...orders.value, ...list]
  } finally { ordersLoading.value = false }
}

const loadMoreOrders = async () => {
  if (ordersLoading.value || !ordersHasMore.value) return
  ordersPage.value++
  await loadOrders(false)
}

// ── Modal de avaliação ─────────────────────────────────────────
const reviewing = ref(null)              // { orderId, items: [{ id, name }], productId, rating, title, comment }
const submittingReview = ref(false)

const canReview = (o) => o.status === 'DELIVERED' || o.status === 'FINISHED'

// Detecta pedido de retirada na loja — mesma heurística usada em PedidoConfirmado
// e LabelService. Pickup tem comprovante próprio (sem etiqueta/rastreio).
const isPickupOrder = (o) => {
  const service = String(o?.shippingService || '').toLowerCase()
  const carrier = String(o?.shippingCarrier || '').toLowerCase()
  return service.startsWith('retirar') || carrier === 'loja' || carrier.includes('retirar')
}

const openReviewModal = (order) => {
  // Pega os produtos do pedido (do details.items)
  const items = (order.details?.items) || []
  // Tentar parse do productDescription se details não tiver — fallback bobo
  if (!items.length) {
    showToast('Não conseguimos identificar os produtos desse pedido', 'error')
    return
  }
  reviewing.value = {
    orderId: order.id,
    items,
    productId: items[0]?.id || null,
    rating: 5,
    title: '',
    comment: '',
  }
}

const closeReview = () => { reviewing.value = null }

const submitReview = async () => {
  if (!reviewing.value?.productId) return
  submittingReview.value = true
  try {
    await apiCustomerCreateReview({
      productId: reviewing.value.productId,
      rating:    reviewing.value.rating,
      title:     reviewing.value.title || undefined,
      comment:   reviewing.value.comment || undefined,
    })
    showToast('Obrigado pela avaliação!', 'success')
    closeReview()
  } catch (e) {
    showToast(e.message || 'Erro ao enviar avaliação', 'error')
  } finally {
    submittingReview.value = false
  }
}

const fmtMoney = (v) => `R$ ${(Number(v) || 0).toFixed(2).replace('.', ',')}`
const fmtDate  = (d) => new Date(d).toLocaleDateString('pt-BR', { day:'2-digit', month:'short', year:'numeric' })

// Cor do badge segue paleta CMYK da SPA
const statusLabel = (o) => {
  if (o.paymentStatus === 'PENDING')  return { l: 'Aguardando pagamento', cls: 'st-pending' }
  if (o.paymentStatus === 'REJECTED') return { l: 'Pagamento recusado',   cls: 'st-rejected' }
  if (o.status === 'DELIVERED')       return { l: 'Entregue',             cls: 'st-delivered' }
  if (o.status === 'FINISHED')        return { l: 'Pronto pra envio',     cls: 'st-ready' }
  if (o.status === 'PRODUCTION')      return { l: 'Em produção',          cls: 'st-production' }
  return { l: 'Confirmado', cls: 'st-confirmed' }
}

// ── Verificação de email ───────────────────────────────────────
const resendingVerify = ref(false)
const resendVerify = async () => {
  if (resendingVerify.value) return
  resendingVerify.value = true
  try {
    const res = await apiCustomerResendVerification()
    if (res?.alreadyVerified) showToast('Email já está verificado', 'info')
    else                       showToast('Email enviado! Confira sua caixa de entrada.', 'success')
  } catch (e) {
    showToast(e.message || 'Erro ao reenviar', 'error')
  } finally {
    resendingVerify.value = false
  }
}

// ── Logout ─────────────────────────────────────────────────────
const doLogout = () => {
  clearCustomerSession()
  clearLocalWishlist()        // wishlist server fica preservada pra próximo login
  showToast('Sessão encerrada')
  router.replace('/login')
}

// ── Programa de Fidelidade ─────────────────────────────────────
// Carregado lazy quando o user abre a tab "Fidelidade". Se a feature estiver
// off (config.enabled=false ou plano sem hasLoyalty), os endpoints retornam
// null e a UI mostra estado vazio sem quebrar.
const loyaltySummary = ref(null)
const loyaltyConfig  = ref(null)
const loyaltyTx      = ref([])
const loyaltyLoaded  = ref(false)

const loadLoyalty = async () => {
  if (loyaltyLoaded.value) return
  try {
    const [sum, cfg, txRes] = await Promise.all([
      apiCustomerLoyaltySummary(),
      apiCustomerLoyaltyConfig(),
      apiCustomerLoyaltyTransactions(1, 30),
    ])
    loyaltySummary.value = sum
    loyaltyConfig.value  = cfg
    loyaltyTx.value      = txRes?.items || []
  } catch {/* */}
  finally { loyaltyLoaded.value = true }
}

const generateReferral = async () => {
  try {
    const res = await apiCustomerEnsureReferralCode()
    if (loyaltySummary.value) loyaltySummary.value.referralCode = res?.code
  } catch (e) { showToast('Erro ao gerar código', 'error') }
}

const copyReferralLink = async () => {
  if (!loyaltySummary.value?.referralCode) return
  const link = `${window.location.origin}/login?mode=register&ref=${loyaltySummary.value.referralCode}`
  try {
    await navigator.clipboard.writeText(link)
    showToast('Link de indicação copiado!')
  } catch { showToast('Não foi possível copiar', 'error') }
}

const tierColor = (name) => {
  switch ((name || '').toUpperCase()) {
    case 'BRONZE':   return '#b45309'
    case 'SILVER':   return '#475569'
    case 'GOLD':     return '#b45309'
    case 'PLATINUM': return '#7c3aed'
    default:         return '#64748b'
  }
}

const txTypeLabel = (type) => ({
  EARN: 'Ganho', REDEEM: 'Resgate', EXPIRE: 'Expirado',
  BONUS: 'Bônus', REFERRAL: 'Indicação', ADJUST: 'Ajuste',
}[type] || type)

const fmtBR = (v) => Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

onMounted(async () => {
  if (!isCustomerLogged.value) {
    router.replace({ path: '/login', query: { next: '/cliente' } })
    return
  }
  await Promise.all([loadProfile(), loadAddresses(), loadOrders()])
})

// Lazy-load da fidelidade na primeira vez que a tab é aberta — economiza
// requests pra clientes que não usam o feature ou loja sem programa.
import { watch } from 'vue'
watch(tab, (newTab) => { if (newTab === 'loyalty') loadLoyalty() })

const userName = computed(() => profile.value?.name || customerAuth.user?.name || 'Cliente')
const tabLabel = computed(() => ({ orders: 'Meus pedidos', addresses: 'Endereços', profile: 'Perfil', loyalty: 'Fidelidade' })[tab.value])
</script>

<template>
<section class="page" v-if="isCustomerLogged">
  <div class="sec-head">
    <div>
      <div class="sh-lbl">Capítulo 09 · {{ tabLabel.toLowerCase() }}</div>
      <h2>Olá, <em>{{ userName.split(' ')[0] }}</em></h2>
    </div>
    <button class="ca-logout" @click="doLogout">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
      Sair
    </button>
  </div>

  <!-- Banner: email não verificado -->
  <div v-if="profile && profile.emailVerified === false" class="ca-verify-banner">
    <div class="ca-verify-icon">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>
    </div>
    <div class="ca-verify-text">
      <strong>Email não verificado</strong>
      <span>Confirme {{ profile.email }} pra receber atualizações dos pedidos. Olha sua caixa de entrada (e o spam).</span>
    </div>
    <button @click="resendVerify" :disabled="resendingVerify" class="ca-verify-btn">
      <span v-if="resendingVerify" class="ca-verify-spin"></span>
      {{ resendingVerify ? 'Enviando…' : 'Reenviar email' }}
    </button>
  </div>

  <!-- Tabs -->
  <div class="ca-tabs">
    <button :class="{active: tab === 'orders'}"    @click="tab = 'orders'">
      <span class="tnum">01</span> Meus pedidos
    </button>
    <button :class="{active: tab === 'addresses'}" @click="tab = 'addresses'">
      <span class="tnum">02</span> Endereços
    </button>
    <button :class="{active: tab === 'profile'}"   @click="tab = 'profile'">
      <span class="tnum">03</span> Perfil
    </button>
    <button :class="{active: tab === 'loyalty'}"   @click="tab = 'loyalty'">
      <span class="tnum">04</span> Fidelidade
    </button>
  </div>

  <!-- Pedidos -->
  <section v-if="tab === 'orders'" class="ca-section">
    <div v-if="!orders.length" class="ca-empty">
      <div class="ca-empty-icon">∅</div>
      <p>Você ainda não tem pedidos.</p>
      <RouterLink to="/catalogo" class="btn-primary" style="display:inline-flex;width:auto;padding:14px 24px">— VER CATÁLOGO —</RouterLink>
    </div>

    <div v-else class="ca-orders">
      <article v-for="o in orders" :key="o.id" class="oc">
        <!-- Topo: número + data à esquerda, status à direita -->
        <div class="oc-top">
          <div class="oc-id">
            <span class="oc-num">#{{ String(o.id).padStart(5, '0') }}</span>
            <span class="oc-date">{{ fmtDate(o.createdAt) }}</span>
          </div>
          <span class="oc-status" :class="statusLabel(o).cls">
            <span class="oc-status-dot"></span>
            {{ statusLabel(o).l }}
          </span>
        </div>

        <!-- Corpo: descrição + valor lado a lado -->
        <div class="oc-body">
          <div class="oc-summary">
            <p class="oc-desc">{{ o.productDescription }}</p>
            <div class="oc-meta-row">
              <!-- Modo de entrega — deixa claro logo de cara -->
              <span v-if="isPickupOrder(o)" class="oc-chip oc-chip--pickup">
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 21h18M5 21V7l7-4 7 4v14M9 9h6M9 13h6M9 17h6"/></svg>
                Retirada na loja
              </span>
              <span v-else class="oc-chip">
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="1" y="3" width="15" height="13"/><polygon points="16 8 20 8 23 11 23 16 16 16 16 8"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/></svg>
                {{ o.shippingService || 'Envio' }}
              </span>
              <span v-if="o.paymentMethod" class="oc-chip oc-chip--ghost">{{ o.paymentMethod }}</span>
              <span v-if="o.trackingCode && !isPickupOrder(o)" class="oc-chip oc-chip--ghost mono">
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 11l3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>
                {{ o.trackingCode }}
              </span>
            </div>
          </div>
          <div class="oc-total">
            <span class="oc-total-lbl">Total</span>
            <strong>{{ fmtMoney(o.amount) }}</strong>
          </div>
        </div>

        <!-- Ações — sempre na ordem: Acompanhar (primária) + secundárias -->
        <div class="oc-actions">
          <RouterLink :to="`/pedido/${o.uuid}/acompanhar`" class="oc-btn oc-btn--primary">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="10" r="3"/><path d="M12 2a8 8 0 0 0-8 8c0 6 8 12 8 12s8-6 8-12a8 8 0 0 0-8-8z"/></svg>
            Acompanhar pedido
          </RouterLink>
          <RouterLink v-if="isPickupOrder(o)" :to="`/pedido/${o.uuid}`" class="oc-btn">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
            Comprovante
          </RouterLink>
          <button v-if="canReview(o)" @click="openReviewModal(o)" class="oc-btn">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" stroke="none"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
            Avaliar
          </button>
        </div>
      </article>

      <!-- Carregar mais — paginação -->
      <div v-if="ordersHasMore" style="text-align:center;padding:24px 0">
        <button class="btn-primary" :disabled="ordersLoading" @click="loadMoreOrders" style="display:inline-flex;width:auto;padding:14px 28px">
          {{ ordersLoading ? 'Carregando...' : `— CARREGAR MAIS (${ordersTotal - orders.length}) —` }}
        </button>
        <p style="font-family:'JetBrains Mono',monospace;font-size:11px;color:var(--muted);margin-top:10px;letter-spacing:0.1em;text-transform:uppercase">
          {{ orders.length }} de {{ ordersTotal }} pedidos
        </p>
      </div>
    </div>
  </section>

  <!-- Modal de avaliação -->
  <div v-if="reviewing" class="ca-review-overlay" @click.self="closeReview">
    <div class="ca-review-modal">
      <header class="ca-review-head">
        <h3>Avaliar pedido <strong>#{{ String(reviewing.orderId).padStart(5, '0') }}</strong></h3>
        <button @click="closeReview" class="ca-review-close" aria-label="Fechar">×</button>
      </header>

      <div class="ca-review-body">
        <div v-if="reviewing.items.length > 1" class="ca-rev-field">
          <label>Qual produto?</label>
          <select v-model="reviewing.productId">
            <option v-for="it in reviewing.items" :key="it.id" :value="it.id">
              {{ it.name }} ({{ it.qty }}×)
            </option>
          </select>
        </div>
        <div v-else class="ca-rev-product">
          <span class="ca-rev-product-lbl">Produto</span>
          <strong>{{ reviewing.items[0]?.name }}</strong>
        </div>

        <div class="ca-rev-field">
          <label>Sua nota</label>
          <div class="ca-rev-stars">
            <button v-for="n in 5" :key="n" type="button"
              @click="reviewing.rating = n"
              :class="{ filled: n <= reviewing.rating }">★</button>
            <span class="ca-rev-rating-text">{{ reviewing.rating }}/5</span>
          </div>
        </div>

        <div class="ca-rev-field">
          <label>Título <span class="ca-rev-opt">(opcional)</span></label>
          <input type="text" v-model="reviewing.title" maxlength="100" placeholder="Ex: Qualidade incrível!" />
        </div>

        <div class="ca-rev-field">
          <label>Comentário <span class="ca-rev-opt">(opcional)</span></label>
          <textarea v-model="reviewing.comment" rows="4" maxlength="1000"
            placeholder="Conte o que achou — ajuda outros clientes a decidirem"></textarea>
        </div>
      </div>

      <footer class="ca-review-foot">
        <button @click="closeReview" class="btn-ghost">— CANCELAR —</button>
        <button @click="submitReview" :disabled="submittingReview || !reviewing.productId" class="btn-primary" style="width:auto;padding:14px 28px">
          <span v-if="submittingReview" class="spin"></span>
          {{ submittingReview ? 'Enviando…' : '— ENVIAR AVALIAÇÃO —' }}
        </button>
      </footer>
    </div>
  </div>

  <!-- Endereços -->
  <section v-else-if="tab === 'addresses'" class="ca-section">
    <div class="ca-addr-head">
      <h3>Endereços salvos</h3>
      <button v-if="!editingAddr" @click="openAddrNew" class="ca-add-btn">
        <span class="plus">+</span> Novo endereço
      </button>
    </div>

    <div v-if="!editingAddr">
      <div v-if="!addresses.length" class="ca-empty">
        <div class="ca-empty-icon">∅</div>
        <p>Nenhum endereço cadastrado.</p>
      </div>
      <div v-else class="ca-addresses">
        <div v-for="a in addresses" :key="a.id" class="ca-addr">
          <div class="ca-addr-info">
            <div class="ca-addr-row">
              <span v-if="a.label" class="ca-addr-label">{{ a.label }}</span>
              <span v-if="a.isDefault" class="ca-addr-default">PADRÃO</span>
            </div>
            <div class="ca-addr-line">{{ a.street }}, {{ a.number }}<span v-if="a.complement"> — {{ a.complement }}</span></div>
            <div class="ca-addr-line muted">{{ a.neighborhood }} · {{ a.city }}/{{ a.state }} · {{ a.cep }}</div>
          </div>
          <div class="ca-addr-actions">
            <button @click="openAddrEdit(a)">Editar</button>
            <button @click="deleteAddress(a.id)" class="danger">Excluir</button>
          </div>
        </div>
      </div>
    </div>

    <!-- Form de endereço -->
    <div v-else class="ca-form-block">
      <div class="form-row">
        <div class="field" style="margin:0">
          <div class="field-lbl"><span class="field-name">Apelido</span><span class="field-hint">opcional</span></div>
          <input type="text" v-model="addrForm.label" placeholder="Casa, Trabalho..." />
        </div>
        <div class="field" style="margin:0">
          <div class="field-lbl"><span class="field-name">CEP</span></div>
          <div class="ca-cep-wrap">
            <input type="text" v-model="addrForm.cep" maxlength="9" @blur="lookupCep" placeholder="00000-000" />
            <span v-if="cepLooking" class="ca-cep-spin"></span>
          </div>
        </div>
      </div>
      <div class="field">
        <div class="field-lbl"><span class="field-name">Rua</span></div>
        <input type="text" v-model="addrForm.street" />
      </div>
      <div class="form-row">
        <div class="field" style="margin:0">
          <div class="field-lbl"><span class="field-name">Número</span></div>
          <input type="text" v-model="addrForm.number" />
        </div>
        <div class="field" style="margin:0">
          <div class="field-lbl"><span class="field-name">Complemento</span></div>
          <input type="text" v-model="addrForm.complement" />
        </div>
      </div>
      <div class="field">
        <div class="field-lbl"><span class="field-name">Bairro</span></div>
        <input type="text" v-model="addrForm.neighborhood" />
      </div>
      <div class="form-row">
        <div class="field" style="margin:0">
          <div class="field-lbl"><span class="field-name">Cidade</span></div>
          <input type="text" v-model="addrForm.city" />
        </div>
        <div class="field" style="margin:0">
          <div class="field-lbl"><span class="field-name">UF</span></div>
          <input type="text" v-model="addrForm.state" maxlength="2" style="text-transform:uppercase" />
        </div>
      </div>
      <label class="ca-default-chk">
        <input type="checkbox" v-model="addrForm.isDefault" />
        <span>Tornar este o endereço padrão</span>
      </label>
      <div class="ca-form-actions">
        <button @click="closeAddr" class="btn-ghost">— CANCELAR —</button>
        <button @click="saveAddress" class="btn-primary" style="width:auto;padding:14px 28px">— SALVAR —</button>
      </div>
    </div>
  </section>

  <!-- Perfil -->
  <section v-else-if="tab === 'profile'" class="ca-section">
    <h3>Dados pessoais</h3>
    <div class="ca-form-block">
      <div class="field">
        <div class="field-lbl"><span class="field-name">Nome completo</span></div>
        <input type="text" v-model="profileForm.name" />
      </div>
      <div class="form-row">
        <div class="field" style="margin:0">
          <div class="field-lbl"><span class="field-name">WhatsApp</span></div>
          <input type="tel" v-model="profileForm.phone" />
        </div>
        <div class="field" style="margin:0">
          <div class="field-lbl"><span class="field-name">CPF/CNPJ</span></div>
          <input type="text" v-model="profileForm.document" />
        </div>
      </div>
      <div class="ca-form-actions">
        <button @click="saveProfile" class="btn-primary" style="width:auto;padding:14px 28px">— SALVAR PERFIL —</button>
      </div>
    </div>

    <h3 style="margin-top: 60px">Alterar senha</h3>
    <div class="ca-form-block">
      <div class="field">
        <div class="field-lbl"><span class="field-name">Senha atual</span></div>
        <input type="password" v-model="passForm.current" />
      </div>
      <div class="form-row">
        <div class="field" style="margin:0">
          <div class="field-lbl"><span class="field-name">Nova senha</span></div>
          <input type="password" v-model="passForm.next" minlength="6" />
        </div>
        <div class="field" style="margin:0">
          <div class="field-lbl"><span class="field-name">Confirmar</span></div>
          <input type="password" v-model="passForm.confirm" minlength="6" />
        </div>
      </div>
      <div class="ca-form-actions">
        <button @click="savePassword" class="btn-primary" style="width:auto;padding:14px 28px">— ALTERAR SENHA —</button>
      </div>
    </div>
  </section>

  <!-- Fidelidade — saldo, tier, referral e extrato. Lazy-loaded ao abrir a tab. -->
  <section v-else-if="tab === 'loyalty'" class="ca-section">
    <div v-if="!loyaltyLoaded" class="ca-empty">
      <div class="ca-empty-icon" style="font-size:32px;color:#7c3aed">♥</div>
      <p style="color:var(--muted);font-size:13px">Carregando seu saldo…</p>
    </div>

    <div v-else-if="!loyaltyConfig?.enabled" class="ca-empty">
      <div class="ca-empty-icon">∅</div>
      <p>Esta loja ainda não tem programa de fidelidade ativo.</p>
    </div>

    <div v-else style="display:flex;flex-direction:column;gap:24px">
      <!-- KPIs -->
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px">
        <div class="ca-form-block" style="background:linear-gradient(135deg,#ecfccb,#d9f99d);border-color:#84cc16">
          <div style="font-size:11px;font-weight:700;color:#3f6212;letter-spacing:.06em;text-transform:uppercase">Pontos</div>
          <div style="font-size:32px;font-weight:800;color:#1a2e05;margin-top:4px;line-height:1">{{ loyaltySummary?.loyaltyPoints?.toLocaleString('pt-BR') || 0 }}</div>
          <div style="font-size:12px;color:#3f6212;margin-top:4px">≈ R$ {{ fmtBR(loyaltySummary?.pointsValue) }}</div>
        </div>
        <div class="ca-form-block" style="background:linear-gradient(135deg,#dbeafe,#bfdbfe);border-color:#3b82f6">
          <div style="font-size:11px;font-weight:700;color:#1e3a8a;letter-spacing:.06em;text-transform:uppercase">Cashback</div>
          <div style="font-size:32px;font-weight:800;color:#172554;margin-top:4px;line-height:1">R$ {{ fmtBR(loyaltySummary?.loyaltyBalance) }}</div>
          <div style="font-size:12px;color:#1e3a8a;margin-top:4px">disponível</div>
        </div>
      </div>

      <!-- Tier -->
      <div v-if="loyaltySummary?.loyaltyTier" class="ca-form-block">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap">
          <div>
            <div style="font-size:11px;font-weight:700;color:var(--muted);letter-spacing:.06em;text-transform:uppercase">Seu nível</div>
            <div style="display:flex;align-items:center;gap:10px;margin-top:6px">
              <span style="display:inline-flex;align-items:center;padding:6px 14px;border:2px solid;border-radius:9999px;font-size:14px;font-weight:700;letter-spacing:.05em" :style="{ color: tierColor(loyaltySummary.loyaltyTier), borderColor: tierColor(loyaltySummary.loyaltyTier) }">
                {{ loyaltySummary.loyaltyTier }}
              </span>
              <span v-if="loyaltySummary.tierConfig?.discount" style="font-size:12.5px;color:var(--muted)">
                {{ loyaltySummary.tierConfig.discount }}% off · {{ loyaltySummary.tierConfig.pointsMultiplier }}× pontos
              </span>
            </div>
          </div>
          <div style="text-align:right">
            <div style="font-size:11px;font-weight:700;color:var(--muted);letter-spacing:.06em;text-transform:uppercase">Compras 12 meses</div>
            <div style="font-size:18px;font-weight:700;margin-top:4px">R$ {{ fmtBR(loyaltySummary.loyaltySpend12m) }}</div>
          </div>
        </div>
      </div>

      <!-- Indicação -->
      <div class="ca-form-block" style="background:linear-gradient(135deg,#faf5ff,#f3e8ff);border-color:#c4b5fd">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap">
          <div style="min-width:0">
            <div style="font-size:11px;font-weight:700;color:#5b21b6;letter-spacing:.06em;text-transform:uppercase">Indique e ganhe</div>
            <p style="margin:6px 0 8px;font-size:12.5px;color:#6d28d9">
              Compartilhe seu código. Quando alguém comprar pela 1ª vez, ambos ganham
              <strong v-if="loyaltyConfig?.referralBonusPoints">{{ loyaltyConfig.referralBonusPoints }} pontos</strong><span v-if="loyaltyConfig?.referralBonusPoints && loyaltyConfig?.referralBonusCashback"> + </span><strong v-if="loyaltyConfig?.referralBonusCashback">R$ {{ fmtBR(loyaltyConfig.referralBonusCashback) }} de cashback</strong>.
            </p>
            <code v-if="loyaltySummary?.referralCode" style="font-family:'JetBrains Mono',monospace;font-size:18px;font-weight:700;letter-spacing:.12em;color:#4c1d95;background:#fff;padding:6px 12px;border-radius:4px;border:1px dashed #c4b5fd">{{ loyaltySummary.referralCode }}</code>
            <span v-else style="font-size:13px;color:#6d28d9;font-style:italic">Você ainda não tem código.</span>
          </div>
          <div style="display:flex;gap:8px;flex-shrink:0">
            <button v-if="!loyaltySummary?.referralCode" @click="generateReferral" type="button" style="padding:10px 18px;background:#7c3aed;color:#fff;border:none;border-radius:6px;font-size:13px;font-weight:600;cursor:pointer">
              Gerar código
            </button>
            <button v-else @click="copyReferralLink" type="button" style="padding:10px 18px;background:#7c3aed;color:#fff;border:none;border-radius:6px;font-size:13px;font-weight:600;cursor:pointer">
              Copiar link
            </button>
          </div>
        </div>
      </div>

      <!-- Extrato -->
      <div class="ca-form-block">
        <div style="font-size:11px;font-weight:700;color:var(--muted);letter-spacing:.06em;text-transform:uppercase;margin-bottom:12px">Histórico</div>
        <div v-if="!loyaltyTx.length" style="text-align:center;padding:24px;color:var(--muted);font-size:13px">
          Sem movimentações ainda. Faça uma compra pra começar a acumular!
        </div>
        <div v-else style="display:flex;flex-direction:column">
          <div v-for="tx in loyaltyTx" :key="tx.id" style="display:flex;align-items:center;gap:12px;padding:10px 0;border-bottom:1px solid var(--line)">
            <span style="display:inline-block;padding:3px 8px;border-radius:3px;font-size:10px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;background:var(--line);color:var(--ink);flex-shrink:0;min-width:65px;text-align:center">
              {{ txTypeLabel(tx.type) }}
            </span>
            <div style="flex:1;min-width:0">
              <div style="font-size:13px;color:var(--ink)">{{ tx.reason || '—' }}</div>
              <div style="font-size:11px;color:var(--muted);margin-top:2px">
                {{ new Date(tx.createdAt).toLocaleDateString('pt-BR') }}
                <span v-if="tx.expiresAt"> · expira em {{ new Date(tx.expiresAt).toLocaleDateString('pt-BR') }}</span>
              </div>
            </div>
            <div style="text-align:right;flex-shrink:0">
              <div v-if="tx.points !== 0" :style="{ fontSize: '13px', fontWeight: 700, color: tx.points > 0 ? '#22863a' : '#dc2626' }">
                {{ tx.points > 0 ? '+' : '' }}{{ tx.points.toLocaleString('pt-BR') }} pts
              </div>
              <div v-if="tx.cashback !== 0" :style="{ fontSize: '13px', fontWeight: 700, color: tx.cashback > 0 ? '#3b82f6' : '#dc2626' }">
                {{ tx.cashback > 0 ? '+' : '' }}R$ {{ fmtBR(tx.cashback) }}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>
</section>
</template>

<style scoped>
/* logout button no header da seção */
.ca-logout {
  display: inline-flex; align-items: center; gap: 8px;
  background: transparent;
  color: var(--ink);
  border: 1.5px solid var(--line);
  padding: 8px 16px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  cursor: pointer;
  transition: background .15s, color .15s, border-color .15s;
}
.ca-logout:hover { background: var(--m); color: var(--paper); border-color: var(--m) }

/* Banner de verificação de email */
.ca-verify-banner {
  display: flex; align-items: center; gap: 14px;
  margin: 0 0 24px;
  padding: 14px 18px;
  background: #fff7ed;
  border: 1px solid #fed7aa;
  border-left: 3px solid #f59e0b;
}
.ca-verify-icon { flex-shrink: 0; color: #c2410c; display: flex }
.ca-verify-text { flex: 1; display: flex; flex-direction: column; gap: 2px }
.ca-verify-text strong {
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: #9a3412;
}
.ca-verify-text span { font-size: 13px; color: #7c2d12; line-height: 1.5 }
.ca-verify-btn {
  flex-shrink: 0;
  background: var(--ink);
  color: var(--paper);
  border: 0;
  padding: 9px 18px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  font-weight: 500;
  cursor: pointer;
  display: inline-flex;
  align-items: center; gap: 8px;
  transition: background .15s;
}
.ca-verify-btn:hover:not(:disabled) { background: var(--m) }
.ca-verify-btn:disabled { opacity: .6; cursor: not-allowed }
.ca-verify-spin {
  width: 11px; height: 11px;
  border: 2px solid rgba(255,255,255,0.3);
  border-top-color: var(--paper);
  border-radius: 50%;
  animation: spin .7s linear infinite;
}
@keyframes spin { to { transform: rotate(360deg) } }
@media (max-width: 600px) {
  .ca-verify-banner { flex-direction: column; align-items: flex-start }
  .ca-verify-btn { align-self: stretch; justify-content: center }
}

/* Tabs (mesmo padrão visual do Login) */
.ca-tabs {
  display: flex;
  border-bottom: 1.5px solid var(--line);
  margin: 0 40px;
}
.ca-tabs button {
  padding: 18px 24px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: var(--muted);
  background: transparent;
  border: 0;
  border-right: 1px solid var(--line-soft);
  cursor: pointer;
  transition: background .15s, color .15s;
  display: inline-flex; align-items: center; gap: 10px;
}
.ca-tabs button:hover { color: var(--ink) }
.ca-tabs button.active { background: var(--ink); color: var(--paper) }
.ca-tabs button .tnum {
  background: var(--line-soft);
  color: var(--ink);
  padding: 2px 7px;
  font-size: 10px;
  font-weight: 700;
}
.ca-tabs button.active .tnum { background: var(--y) }

.ca-section { padding: 40px }
.ca-section h3 {
  font-family: 'Instrument Serif', serif;
  font-weight: 400;
  font-size: 28px;
  letter-spacing: -0.02em;
  margin: 0 0 24px;
}

/* Empty state */
.ca-empty {
  text-align: center;
  padding: 80px 40px;
  border: 1.5px dashed var(--line-soft);
}
.ca-empty-icon {
  font-size: 36px;
  color: var(--line-soft);
  margin-bottom: 8px;
}
.ca-empty p {
  font-family: 'Instrument Serif', serif;
  font-size: 22px;
  color: var(--muted);
  margin: 0 0 22px;
}

/* Pedidos */
/* ─── Cards de pedido (oc = order card) ──────────────────────────────────
   Redesign do zero. Sem fundos pretos, sem CTAs gigantes flutuantes — layout
   editorial limpo: top (id+status), body (desc+chips à esquerda, total à direita),
   actions abaixo. Cards individuais com sombra sutil, hover suave. */
.ca-orders { display: flex; flex-direction: column; gap: 16px }

.oc {
  background: var(--paper);
  border: 1.5px solid var(--line-soft);
  padding: 22px 24px;
  display: flex; flex-direction: column; gap: 18px;
  transition: border-color .18s, box-shadow .18s, transform .18s;
}
.oc:hover {
  border-color: var(--ink);
  box-shadow: 4px 4px 0 var(--line-soft);
  transform: translate(-1px, -1px);
}

/* Topo */
.oc-top {
  display: flex; justify-content: space-between; align-items: center;
  gap: 12px; flex-wrap: wrap;
  padding-bottom: 14px;
  border-bottom: 1px dashed var(--line-soft);
}
.oc-id { display: flex; align-items: baseline; gap: 14px; flex-wrap: wrap }
.oc-num {
  font-family: 'JetBrains Mono', monospace;
  font-size: 13px; font-weight: 700; letter-spacing: 0.08em;
  color: var(--ink);
}
.oc-date {
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px; letter-spacing: 0.14em;
  text-transform: uppercase; color: var(--muted);
}

/* Status como pílula com bolinha — visual moderno, fácil de escanear */
.oc-status {
  display: inline-flex; align-items: center; gap: 7px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px; letter-spacing: 0.14em; text-transform: uppercase; font-weight: 600;
  padding: 5px 11px 5px 9px;
  border: 1px solid currentColor;
  border-radius: 999px;
  white-space: nowrap;
}
.oc-status-dot {
  width: 6px; height: 6px; border-radius: 50%;
  background: currentColor;
  box-shadow: 0 0 0 0 currentColor;
}
.oc-status.st-pending { color: #92580b; background: #fef3c7; border-color: #fde68a }
.oc-status.st-pending .oc-status-dot { animation: oc-pulse 1.6s ease-in-out infinite }
.oc-status.st-rejected   { color: #991b1b; background: #fee2e2; border-color: #fecaca }
.oc-status.st-confirmed  { color: #1e40af; background: #dbeafe; border-color: #bfdbfe }
.oc-status.st-production { color: #92400e; background: #fef3c7; border-color: #fde68a }
.oc-status.st-ready      { color: #065f46; background: #d1fae5; border-color: #a7f3d0 }
.oc-status.st-delivered  { color: #065f46; background: #064e3b; border-color: #064e3b }
.oc-status.st-delivered  { color: #d1fae5 }
@keyframes oc-pulse {
  0%   { box-shadow: 0 0 0 0 rgba(146,88,11,0.5) }
  70%  { box-shadow: 0 0 0 6px rgba(146,88,11,0) }
  100% { box-shadow: 0 0 0 0 rgba(146,88,11,0) }
}

/* Corpo */
.oc-body {
  display: flex; align-items: flex-start; justify-content: space-between;
  gap: 28px; flex-wrap: wrap;
}
.oc-summary { flex: 1; min-width: 260px }
.oc-desc {
  font-family: 'Instrument Serif', serif;
  font-size: 19px; line-height: 1.35;
  color: var(--ink); margin: 0 0 12px;
}

.oc-meta-row {
  display: flex; flex-wrap: wrap; gap: 6px;
}
.oc-chip {
  display: inline-flex; align-items: center; gap: 5px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px; letter-spacing: 0.06em; text-transform: uppercase; font-weight: 500;
  padding: 4px 9px;
  background: var(--paper-2);
  color: var(--ink-2);
  border: 1px solid var(--line-soft);
  border-radius: 3px;
}
.oc-chip.oc-chip--ghost { background: transparent }
.oc-chip.oc-chip--pickup {
  background: #ecfdf5; color: #065f46; border-color: #a7f3d0;
}
.oc-chip.mono { letter-spacing: 0; text-transform: none }

/* Total à direita — destaque tipográfico, fonte serif grande */
.oc-total {
  display: flex; flex-direction: column; align-items: flex-end; gap: 2px;
  text-align: right;
  flex-shrink: 0;
}
.oc-total-lbl {
  font-family: 'JetBrains Mono', monospace;
  font-size: 9px; letter-spacing: 0.18em; text-transform: uppercase;
  color: var(--muted);
}
.oc-total strong {
  font-family: 'Instrument Serif', serif;
  font-weight: 400;
  font-size: 26px;
  color: var(--ink);
  line-height: 1;
}

/* Ações */
.oc-actions {
  display: flex; gap: 8px; flex-wrap: wrap;
  padding-top: 16px;
  border-top: 1px dashed var(--line-soft);
}
.oc-btn {
  display: inline-flex; align-items: center; gap: 8px;
  padding: 9px 14px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px; letter-spacing: 0.1em; text-transform: uppercase; font-weight: 600;
  background: var(--paper);
  color: var(--ink);
  border: 1.5px solid var(--line-soft);
  border-radius: 4px;
  cursor: pointer;
  transition: border-color .15s, background .15s, color .15s;
}
.oc-btn:hover {
  border-color: var(--ink);
  background: var(--paper-2);
}
.oc-btn--primary {
  background: var(--ink);
  color: var(--paper);
  border-color: var(--ink);
}
.oc-btn--primary:hover {
  background: var(--brand, #1D9E75);
  border-color: var(--brand, #1D9E75);
  color: #fff;
}

@media (max-width: 640px) {
  .oc { padding: 18px 16px; gap: 14px }
  .oc-body { flex-direction: column; gap: 14px }
  .oc-total { align-items: flex-start; flex-direction: row; align-items: baseline; gap: 8px }
  .oc-total strong { font-size: 22px }
  .oc-desc { font-size: 17px }
  .oc-actions .oc-btn { flex: 1; justify-content: center; min-width: calc(50% - 4px) }
}

.ca-order-review-btn {
  display: inline-flex; align-items: center; gap: 6px;
  background: var(--y);
  color: var(--ink);
  border: 1.5px solid var(--ink);
  padding: 6px 14px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  font-weight: 700;
  cursor: pointer;
  transition: background .15s, color .15s;
}
.ca-order-review-btn:hover { background: var(--ink); color: var(--y) }

/* Modal de avaliação */
.ca-review-overlay {
  position: fixed; inset: 0;
  background: rgba(11,11,12,0.55);
  display: flex; align-items: center; justify-content: center;
  padding: 20px;
  z-index: 100;
}
.ca-review-modal {
  background: var(--paper);
  border: 1.5px solid var(--ink);
  width: 100%; max-width: 540px;
  max-height: 90vh; overflow-y: auto;
}
.ca-review-head {
  display: flex; justify-content: space-between; align-items: center;
  padding: 22px 28px;
  border-bottom: 1.5px solid var(--line);
  background: var(--paper);
  position: sticky; top: 0; z-index: 1;
}
.ca-review-head h3 {
  margin: 0;
  font-family: 'Instrument Serif', serif;
  font-size: 22px;
  font-weight: 400;
  letter-spacing: -0.02em;
}
.ca-review-head h3 strong {
  font-family: 'JetBrains Mono', monospace;
  font-size: 14px;
  font-weight: 700;
  color: var(--ink);
  letter-spacing: 0.06em;
}
.ca-review-close {
  background: transparent; border: 0;
  font-size: 22px; line-height: 1;
  color: var(--muted);
  width: 28px; height: 28px;
  cursor: pointer;
}
.ca-review-close:hover { color: var(--m) }

.ca-review-body { padding: 24px 28px; display: flex; flex-direction: column; gap: 18px }
.ca-rev-field { display: flex; flex-direction: column; gap: 6px }
.ca-rev-field label {
  font-family: 'Instrument Serif', serif;
  font-size: 16px;
  letter-spacing: -0.01em;
}
.ca-rev-opt {
  font-family: 'JetBrains Mono', monospace;
  font-size: 9px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--muted);
  font-weight: 400;
  margin-left: 6px;
}
.ca-rev-field input,
.ca-rev-field select,
.ca-rev-field textarea {
  width: 100%;
  padding: 11px 13px;
  background: var(--paper);
  border: 1px solid var(--line-soft);
  font-size: 14px;
  outline: none;
  transition: border-color .15s;
  font-family: inherit;
  resize: vertical;
}
.ca-rev-field input:focus,
.ca-rev-field select:focus,
.ca-rev-field textarea:focus { border-color: var(--ink) }

.ca-rev-product {
  background: var(--paper-2);
  padding: 12px 14px;
  border: 1px solid var(--line-soft);
}
.ca-rev-product-lbl {
  display: block;
  font-family: 'JetBrains Mono', monospace;
  font-size: 9px;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: var(--muted);
  margin-bottom: 4px;
}
.ca-rev-product strong {
  font-family: 'Instrument Serif', serif;
  font-size: 18px;
  font-weight: 400;
}

.ca-rev-stars {
  display: flex; align-items: center; gap: 6px;
  font-family: 'JetBrains Mono', monospace;
}
.ca-rev-stars button {
  background: transparent; border: 0;
  font-size: 32px; line-height: 1;
  color: var(--line-soft);
  cursor: pointer;
  transition: color .15s, transform .1s;
  padding: 0;
}
.ca-rev-stars button:hover { transform: scale(1.1) }
.ca-rev-stars button.filled { color: #E6B80A }
.ca-rev-rating-text {
  margin-left: 12px;
  font-size: 11px;
  letter-spacing: 0.1em;
  color: var(--muted);
}

.ca-review-foot {
  display: flex; justify-content: flex-end; gap: 10px;
  padding: 18px 28px;
  border-top: 1px dashed var(--line-soft);
  background: var(--paper);
  position: sticky; bottom: 0;
}

/* Endereços */
.ca-addr-head {
  display: flex; justify-content: space-between; align-items: center;
  margin-bottom: 24px;
}
.ca-addr-head h3 { margin: 0 }
.ca-add-btn {
  display: inline-flex; align-items: center; gap: 10px;
  background: var(--ink);
  color: var(--paper);
  padding: 12px 20px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  border: 0;
  cursor: pointer;
  transition: background .15s;
}
.ca-add-btn:hover { background: var(--m) }
.ca-add-btn .plus { background: var(--y); color: var(--ink); padding: 0 6px; font-weight: 700 }

.ca-addresses { display: flex; flex-direction: column; gap: 0 }
.ca-addr {
  display: flex; justify-content: space-between; gap: 24px;
  padding: 22px 26px;
  border: 1.5px solid var(--line-soft);
  margin-bottom: -1.5px;
  transition: border-color .15s;
}
.ca-addr:hover { border-color: var(--ink) }
.ca-addr-row { display: flex; gap: 10px; align-items: center; margin-bottom: 8px }
.ca-addr-label {
  font-family: 'Instrument Serif', serif;
  font-size: 18px;
  font-weight: 400;
}
.ca-addr-default {
  font-family: 'JetBrains Mono', monospace;
  font-size: 9px;
  letter-spacing: 0.18em;
  background: var(--y);
  color: var(--ink);
  padding: 3px 8px;
  font-weight: 700;
}
.ca-addr-line { font-size: 14px; color: var(--ink-2); line-height: 1.6 }
.ca-addr-line.muted {
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  letter-spacing: 0.06em;
  color: var(--muted);
  text-transform: uppercase;
}
.ca-addr-actions { display: flex; flex-direction: column; gap: 6px }
.ca-addr-actions button {
  background: transparent;
  border: 1px solid var(--line-soft);
  padding: 6px 14px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--ink-2);
  cursor: pointer;
  transition: background .15s, color .15s, border-color .15s;
}
.ca-addr-actions button:hover { background: var(--ink); color: var(--paper); border-color: var(--ink) }
.ca-addr-actions button.danger { color: var(--m); border-color: var(--m) }
.ca-addr-actions button.danger:hover { background: var(--m); color: var(--paper) }

/* Form blocks */
.ca-form-block {
  background: var(--paper-2);
  border: 1.5px solid var(--line-soft);
  padding: 28px 30px;
}
.ca-form-block .field { margin-bottom: 18px }
.ca-form-block .field-lbl {
  display: flex; justify-content: space-between; align-items: baseline;
  margin-bottom: 6px;
}
.ca-form-block .field-name {
  font-family: 'Instrument Serif', serif;
  font-size: 16px;
  font-weight: 400;
  letter-spacing: -0.01em;
}
.ca-form-block .field-hint {
  font-family: 'JetBrains Mono', monospace;
  font-size: 9px;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: var(--muted);
}
.ca-form-block input {
  width: 100%;
  padding: 12px 14px;
  background: var(--paper);
  border: 1px solid var(--line-soft);
  font-size: 14px;
  outline: none;
  transition: border-color .15s;
}
.ca-form-block input:focus { border-color: var(--ink) }

.form-row { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 18px }

.ca-cep-wrap { position: relative }
.ca-cep-spin {
  position: absolute; right: 14px; top: 50%; transform: translateY(-50%);
  width: 12px; height: 12px;
  border: 2px solid var(--line-soft);
  border-top-color: var(--ink);
  border-radius: 50%;
  animation: spin .7s linear infinite;
}
@keyframes spin { to { transform: translateY(-50%) rotate(360deg) } }

.ca-default-chk {
  display: inline-flex; align-items: center; gap: 10px;
  font-size: 13px;
  color: var(--ink-2);
  cursor: pointer;
  margin: 6px 0 18px;
}
.ca-default-chk input { margin: 0 }

.ca-form-actions {
  display: flex; justify-content: flex-end; gap: 10px;
  margin-top: 14px;
  padding-top: 18px;
  border-top: 1px dashed var(--line-soft);
}
.btn-ghost {
  background: transparent;
  color: var(--ink);
  border: 1.5px solid var(--line);
  padding: 14px 24px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 12px;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  cursor: pointer;
  transition: background .15s, color .15s;
}
.btn-ghost:hover { background: var(--ink); color: var(--paper) }

@media (max-width: 720px) {
  .ca-tabs { margin: 0 20px; overflow-x: auto }
  .ca-tabs button { padding: 14px 16px; flex-shrink: 0 }
  .ca-section { padding: 28px 20px }
  .form-row { grid-template-columns: 1fr }
  .ca-order-foot { flex-direction: column; align-items: flex-start; gap: 12px }
  .ca-order-link { margin-left: 0 }
  .ca-addr { flex-direction: column }
  .ca-addr-actions { flex-direction: row }
}
</style>
