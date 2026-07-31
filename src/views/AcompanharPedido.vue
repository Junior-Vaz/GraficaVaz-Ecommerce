<script setup>
/**
 * Acompanhar pedido — timeline visual estilo "rota de mapa".
 *
 * Mostra os estágios do pedido em uma linha vertical com indicadores visuais:
 *  - Círculos preenchidos pra estágios completados
 *  - Anel pulsante pro estágio ativo (atual)
 *  - Círculos vazios pra estágios pendentes
 *  - Conector vertical entre eles que se preenche com a cor da marca
 *
 * Os estágios são derivados do `status` + `paymentStatus` do pedido. Pickup
 * (retirada na loja) e envio têm estágios finais diferentes — pickup termina
 * em "Retirado", envio em "Entregue".
 *
 * O componente é Public — não exige login, basta o UUID. Mesmo padrão de
 * acesso da página de comprovante (PedidoConfirmado.vue).
 */
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { useRoute, useRouter, RouterLink } from 'vue-router'
import { content } from '../stores/content.js'
import { getOrderStatus, refreshOrderPayment } from '../services/api.js'
import { getTenantId } from '../api.js'
import OrderArtwork from '../components/OrderArtwork.vue'

// Coordenadas SVG aproximadas das 27 capitais do Brasil dentro de um viewBox
// 1000×1000. Não é projeção cartográfica precisa — é um layout estilizado
// que reflete a topologia geral (Norte em cima, Sul embaixo, NE à direita,
// Centro-Oeste no meio). Bom o suficiente pra o usuário reconhecer "saiu de
// SP, passou em PR, agora tá em SC".
const UF_COORDS = {
  AC: { x: 165, y: 480, name: 'Rio Branco' },
  AL: { x: 800, y: 460, name: 'Maceió' },
  AP: { x: 530, y: 195, name: 'Macapá' },
  AM: { x: 320, y: 360, name: 'Manaus' },
  BA: { x: 720, y: 480, name: 'Salvador' },
  CE: { x: 770, y: 360, name: 'Fortaleza' },
  DF: { x: 575, y: 540, name: 'Brasília' },
  ES: { x: 720, y: 620, name: 'Vitória' },
  GO: { x: 545, y: 565, name: 'Goiânia' },
  MA: { x: 670, y: 340, name: 'São Luís' },
  MT: { x: 460, y: 520, name: 'Cuiabá' },
  MS: { x: 470, y: 640, name: 'Campo Grande' },
  MG: { x: 640, y: 600, name: 'Belo Horizonte' },
  PA: { x: 530, y: 320, name: 'Belém' },
  PB: { x: 830, y: 410, name: 'João Pessoa' },
  PR: { x: 540, y: 740, name: 'Curitiba' },
  PE: { x: 815, y: 435, name: 'Recife' },
  PI: { x: 705, y: 410, name: 'Teresina' },
  RJ: { x: 670, y: 670, name: 'Rio de Janeiro' },
  RN: { x: 825, y: 380, name: 'Natal' },
  RS: { x: 510, y: 830, name: 'Porto Alegre' },
  RO: { x: 295, y: 480, name: 'Porto Velho' },
  RR: { x: 360, y: 215, name: 'Boa Vista' },
  SC: { x: 545, y: 790, name: 'Florianópolis' },
  SP: { x: 595, y: 690, name: 'São Paulo' },
  SE: { x: 790, y: 490, name: 'Aracaju' },
  TO: { x: 595, y: 415, name: 'Palmas' },
}

const contact = content.config
const pickup  = content.pickup

const route  = useRoute()
const router = useRouter()

const orderId = computed(() => route.params.id)
const order   = ref(null)
const tracking = ref(null)        // resposta de /orders/:uuid/tracking
const loading = ref(true)
const refreshing = ref(false)

async function load() {
  if (!orderId.value) return
  try {
    const data = await getOrderStatus(orderId.value)
    if (data) order.value = data
    await loadTracking()
  } finally {
    loading.value = false
  }
}

async function loadTracking() {
  if (!orderId.value) return
  try {
    // Endpoint público: /api/ecommerce/orders/:uuid/tracking?tenantId=X.
    // Não passa pelo getOrderStatus pq é dado adicional (eventos do ME).
    const apiBase = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '')
    const tenantId = getTenantId() || 1
    const res = await fetch(`${apiBase}/api/ecommerce/orders/${orderId.value}/tracking?tenantId=${tenantId}`)
    if (res.ok) {
      tracking.value = await res.json()
    }
  } catch (e) {
    console.warn('[tracking] falha:', e?.message)
  }
}

// Botão "Atualizar status" — força sincronia com MP (igual na PedidoConfirmado)
// + recarrega tracking ME (busca eventos novos).
//
// IMPORTANTE: refreshOrderPayment devolve só { ok, paymentStatus } (status
// agregado, não o pedido inteiro). Por isso SEMPRE re-fazemos getOrderStatus
// depois — senão `order` seria sobrescrito com objeto sem id/shipping/customer
// e a tela quebraria com "#undefined".
async function refreshStatus() {
  if (refreshing.value) return
  refreshing.value = true
  try {
    // Dispara refresh em paralelo com getOrderStatus — o refresh atualiza o
    // banco no backend, getOrderStatus traz o snapshot completo logo depois.
    await refreshOrderPayment(orderId.value).catch(() => null)
    const fresh = await getOrderStatus(orderId.value)
    if (fresh && fresh.id) order.value = fresh
    await loadTracking()
  } finally {
    refreshing.value = false
  }
}

// Polling automático quando ainda em PENDING (cliente acabou de pagar PIX/boleto
// e tá olhando essa tela esperando confirmar). Para quando aprova ou rejeita.
let pollingId = null
function maybeStartPolling() {
  if (pollingId) return
  if (order.value?.paymentStatus === 'PENDING') {
    pollingId = setInterval(async () => {
      const data = await getOrderStatus(orderId.value)
      if (data) {
        order.value = data
        if (data.paymentStatus !== 'PENDING' && pollingId) {
          clearInterval(pollingId)
          pollingId = null
        }
      }
    }, 8000)
  }
}

onMounted(async () => {
  await load()
  maybeStartPolling()
})
onUnmounted(() => { if (pollingId) clearInterval(pollingId) })

// ─── Helpers ────────────────────────────────────────────────────────────
const fmtMoney = (v) => `R$ ${(Number(v) || 0).toFixed(2).replace('.', ',')}`
const fmtDate  = (d) => d
  ? new Date(d).toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' })
  : ''
const fmtDateTime = (d) => d
  ? new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
  : ''

// Detecção de pickup — mesma heurística usada em outras telas
const isPickup = computed(() => {
  if (!order.value) return false
  const service = String(order.value.shippingService || '').toLowerCase()
  const carrier = String(order.value.shippingCarrier || '').toLowerCase()
  return service.startsWith('retirar') || carrier === 'loja' || carrier.includes('retirar')
})

// Status de pagamento — usado em vários lugares pra decidir se cliente pode
// avançar pra próximas fases.
const paid = computed(() => order.value?.paymentStatus === 'APPROVED')
const paymentRejected = computed(() => order.value?.paymentStatus === 'REJECTED')

// ─── Stages ──────────────────────────────────────────────────────────────
// Cada stage tem: id, title, description, icon (path SVG), state, date.
// state: 'done' | 'active' | 'pending' | 'failed'
//
// Stages são gerados dinamicamente: pickup tem stage final "Retirado",
// envio tem "Entregue" + step intermediário "Despachado".
const stages = computed(() => {
  if (!order.value) return []

  const o = order.value
  const list = []

  // 1. Pedido recebido — sempre done (pedido existe, então passou daqui)
  list.push({
    id:    'received',
    title: 'Pedido recebido',
    desc:  'Recebemos seu pedido e estamos preparando tudo.',
    icon:  'receipt',
    state: 'done',
    date:  fmtDateTime(o.createdAt),
  })

  // 2. Pagamento — depende do paymentStatus
  if (paymentRejected.value) {
    list.push({
      id:    'payment',
      title: 'Pagamento recusado',
      desc:  'O pagamento não foi confirmado. Fale com a loja pelo WhatsApp.',
      icon:  'x',
      state: 'failed',
    })
    return list   // pedido encerrado aqui
  }

  list.push({
    id:    'payment',
    title: paid.value ? 'Pagamento confirmado' : 'Aguardando pagamento',
    desc:  paid.value
      ? 'Recebemos sua confirmação e seu pedido entrou na fila.'
      : o.paymentMethod === 'PIX'
        ? 'Aguardando você pagar o PIX. O QR Code está na tela de confirmação.'
        : o.paymentMethod === 'BOLETO'
          ? 'Aguardando compensação do boleto (1 a 3 dias úteis).'
          : 'Aguardando confirmação do pagamento.',
    icon:  paid.value ? 'check' : 'clock',
    state: paid.value ? 'done' : 'active',
    date:  paid.value ? fmtDateTime(o.updatedAt || o.createdAt) : '',
  })

  if (!paid.value) return list   // próximos stages só fazem sentido após pagar

  // 3. Em produção
  const inProduction = ['PRODUCTION', 'FINISHED', 'DELIVERED'].includes(o.status)
  list.push({
    id:    'production',
    title: 'Em produção',
    desc:  inProduction
      ? 'Seu pedido está sendo impresso e finalizado.'
      : 'Em breve seu pedido entra em produção.',
    icon:  'printer',
    state: o.status === 'PRODUCTION' ? 'active' : (inProduction ? 'done' : 'pending'),
  })

  // 4. Pronto / Despachado — varia por modalidade
  const isReady = ['FINISHED', 'DELIVERED'].includes(o.status)
  if (isPickup.value) {
    list.push({
      id:    'ready',
      title: isReady ? 'Pronto pra retirada' : 'Aguardando ficar pronto',
      desc:  isReady
        ? `Seu pedido está pronto na loja${pickup.address ? ' — ' + pickup.address : ''}. Apresente o comprovante na hora da retirada.`
        : 'Avisamos por WhatsApp e email assim que estiver pronto pra você buscar.',
      icon:  'store',
      state: o.status === 'FINISHED' ? 'active' : (isReady ? 'done' : 'pending'),
      ...(isReady && pickup.instructions ? { extra: pickup.instructions } : {}),
    })
  } else {
    list.push({
      id:    'shipped',
      title: isReady ? 'Despachado' : 'Aguardando despacho',
      desc:  isReady
        ? `Seu pedido foi enviado via ${o.shippingService || 'transportadora'}.`
        : 'Em breve seu pedido será enviado via transportadora.',
      icon:  'truck',
      state: o.status === 'FINISHED' ? 'active' : (isReady ? 'done' : 'pending'),
      ...(o.trackingCode ? { tracking: { code: o.trackingCode, carrier: o.shippingCarrier } } : {}),
    })
  }

  // 5. Final — Retirado / Entregue
  const isFinal = o.status === 'DELIVERED'
  list.push({
    id:    'final',
    title: isPickup.value
      ? (isFinal ? 'Pedido retirado' : 'Aguardando retirada')
      : (isFinal ? 'Entregue' : 'Aguardando entrega'),
    desc:  isFinal
      ? 'Pedido concluído. Obrigado pela confiança!'
      : isPickup.value
        ? 'Te esperamos na loja!'
        : 'Acompanhe pelo código de rastreio na transportadora.',
    icon:  isPickup.value ? 'check-circle' : 'package',
    state: isFinal ? 'done' : 'pending',
    date:  isFinal ? fmtDateTime(o.deliveryDate || o.updatedAt) : '',
  })

  return list
})

// ─── Mapa do trajeto ────────────────────────────────────────────────────
// Lista de UFs em ordem cronológica que o pacote passou (eventos do ME).
// Filtrada/dedup pra mostrar só transições de estado (não cada evento dentro
// da mesma cidade). Inclui origem no início e destino no fim quando disponíveis.
const routeStates = computed(() => {
  if (!tracking.value) return []
  const seq = []
  const seen = new Set()
  const pushUf = (uf) => {
    if (!uf || !UF_COORDS[uf]) return
    if (seq[seq.length - 1] === uf) return  // evita duplicados consecutivos
    if (seen.has(uf)) return                 // já passou (volta = bug raro do ME)
    seq.push(uf); seen.add(uf)
  }
  // Origem
  if (tracking.value.originState) pushUf(tracking.value.originState)
  // Eventos do ME na ordem
  for (const ev of tracking.value.events || []) {
    if (ev.state) pushUf(ev.state)
  }
  // Destino (se ainda não chegou lá)
  if (tracking.value.destinationState) pushUf(tracking.value.destinationState)
  return seq
})

// UF onde o pacote está agora (último evento com state). undefined se nada ainda.
const currentUf = computed(() => {
  const events = tracking.value?.events || []
  for (let i = events.length - 1; i >= 0; i--) {
    if (events[i].state) return events[i].state
  }
  return tracking.value?.originState || undefined
})

// Polyline (string SVG `d`) ligando todos os UFs do trajeto. Desenhada com
// curvas Bezier suaves pra ficar elegante, não retas duras.
const routePath = computed(() => {
  const pts = routeStates.value.map(uf => UF_COORDS[uf]).filter(Boolean)
  if (pts.length < 2) return ''
  let d = `M ${pts[0].x} ${pts[0].y}`
  for (let i = 1; i < pts.length; i++) {
    const prev = pts[i - 1], curr = pts[i]
    // Curva quadrática com ponto de controle ligeiramente acima do meio
    const cx = (prev.x + curr.x) / 2
    const cy = (prev.y + curr.y) / 2 - Math.abs(curr.x - prev.x) * 0.15
    d += ` Q ${cx} ${cy} ${curr.x} ${curr.y}`
  }
  return d
})

// Pra animação CSS do "desenho" da rota — calcula o length aproximado
// (heurística). Usado como stroke-dasharray pra revelar a linha gradualmente.
const routeLengthApprox = computed(() => {
  const pts = routeStates.value.map(uf => UF_COORDS[uf]).filter(Boolean)
  let len = 0
  for (let i = 1; i < pts.length; i++) {
    const dx = pts[i].x - pts[i - 1].x
    const dy = pts[i].y - pts[i - 1].y
    len += Math.sqrt(dx * dx + dy * dy) * 1.1   // +10% pra compensar a curva
  }
  return Math.ceil(len)
})

// Progresso global — fração do percurso já completado (0..1)
const progress = computed(() => {
  const total = stages.value.length
  const done  = stages.value.filter(s => s.state === 'done').length
  if (!total) return 0
  // Inclui meio-passo pro stage active
  const active = stages.value.findIndex(s => s.state === 'active')
  return Math.min(1, (done + (active >= 0 ? 0.5 : 0)) / total)
})
</script>

<template>
  <div class="ap-page">
    <!-- Loading -->
    <div v-if="loading" class="ap-loading">
      <div class="ap-spinner"></div>
      <p>Carregando seu pedido…</p>
    </div>

    <!-- Erro / pedido não encontrado -->
    <div v-else-if="!order" class="ap-empty">
      <h1>Pedido não encontrado</h1>
      <p>Verifique o link ou entre em contato com a loja.</p>
      <RouterLink to="/cliente" class="ap-btn">Voltar pra meus pedidos</RouterLink>
    </div>

    <!-- Conteúdo principal -->
    <template v-else>
      <!-- Voltar + título -->
      <div class="ap-header">
        <RouterLink to="/cliente" class="ap-back">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 12H5M12 19l-7-7 7-7"/></svg>
          Meus pedidos
        </RouterLink>
        <button class="ap-refresh" @click="refreshStatus" :disabled="refreshing" :title="refreshing ? 'Atualizando…' : 'Atualizar status'">
          <svg :class="{ spin: refreshing }" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg>
          {{ refreshing ? 'Atualizando…' : 'Atualizar' }}
        </button>
      </div>

      <!-- Hero card com info principal -->
      <div class="ap-hero">
        <div class="ap-hero-top">
          <div>
            <div class="ap-eyebrow">Pedido</div>
            <h1 class="ap-num">#{{ String(order.id).padStart(5, '0') }}</h1>
            <div class="ap-date">{{ fmtDate(order.createdAt) }}</div>
          </div>
          <div class="ap-mode">
            <span class="ap-mode-icon" :class="isPickup ? 'is-pickup' : 'is-shipping'">
              <svg v-if="isPickup" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 21h18M5 21V7l7-4 7 4v14M9 9h6M9 13h6M9 17h6"/></svg>
              <svg v-else width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="1" y="3" width="15" height="13"/><polygon points="16 8 20 8 23 11 23 16 16 16 16 8"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/></svg>
            </span>
            <div>
              <div class="ap-mode-label">{{ isPickup ? 'Retirada na loja' : 'Envio por transportadora' }}</div>
              <div v-if="isPickup && pickup.address" class="ap-mode-sub">{{ pickup.address }}</div>
              <div v-else-if="!isPickup && order.shippingService" class="ap-mode-sub">{{ order.shippingService }}</div>
            </div>
          </div>
        </div>

        <!-- Barra de progresso global -->
        <div class="ap-progress">
          <div class="ap-progress-bar">
            <div class="ap-progress-fill" :style="{ width: `${progress * 100}%` }"></div>
          </div>
          <div class="ap-progress-meta">
            <span>{{ Math.round(progress * 100) }}% concluído</span>
            <span class="ap-progress-total">{{ fmtMoney(order.amount) }}</span>
          </div>
        </div>
      </div>

      <!-- Mapa do trajeto ─────────────────────────────────────────────────
           Só pra pedidos de envio (não pickup) E quando temos o tracking
           carregado. Renderiza um Brasil estilizado com pins nos estados
           visitados, linha curva conectando, e pulse animado no estado atual. -->
      <section v-if="!isPickup && tracking" class="ap-map-section">
        <div class="ap-map-head">
          <div>
            <div class="ap-eyebrow">Trajeto do pedido</div>
            <h2 class="ap-map-title">
              {{ tracking.awaitingFirstEvent
                  ? 'Aguardando despacho'
                  : tracking.lastUpdate
                    ? `Última atualização ${fmtDateTime(tracking.lastUpdate)}`
                    : 'Acompanhe seu pacote' }}
            </h2>
          </div>
          <div v-if="tracking.trackingCode" class="ap-tracking-pill">
            <span>Rastreio</span>
            <strong>{{ tracking.trackingCode }}</strong>
          </div>
        </div>

        <!-- SVG do Brasil — viewBox fixo 1000×1000, escala responsiva via CSS -->
        <div class="ap-map-frame">
          <svg viewBox="0 0 1000 1000" xmlns="http://www.w3.org/2000/svg" class="ap-brasil" aria-label="Mapa do trajeto">
            <!-- Silhueta simplificada do Brasil (path único). Gerada manualmente
                 pra ser ~reconhecível mantendo poucos pontos. Não é geograficamente
                 precisa, é uma representação editorial. -->
            <path class="ap-brasil-shape" d="M 360 180 Q 380 160 420 175 L 480 195 Q 540 200 580 230 L 600 280 Q 580 320 600 360 L 700 360 Q 760 350 800 380 L 840 420 Q 850 460 830 490 L 800 510 Q 770 520 740 510 L 720 540 Q 700 580 680 620 L 700 650 Q 720 690 700 720 L 640 720 Q 600 750 580 800 L 540 850 Q 500 870 470 850 L 460 800 Q 440 770 420 760 L 380 720 Q 360 680 380 640 L 400 620 Q 410 580 380 560 L 340 540 Q 280 530 260 500 L 240 460 Q 230 420 250 380 L 280 340 Q 300 300 280 260 L 290 220 Q 310 190 360 180 Z" />

            <!-- Linha do trajeto (revela com animação stroke-dasharray) -->
            <path
              v-if="routePath"
              :d="routePath"
              class="ap-route"
              :style="{ '--route-len': routeLengthApprox }"
            />

            <!-- Marker da origem (loja) — sempre destacado em verde-marca -->
            <g v-if="tracking.originState && UF_COORDS[tracking.originState]"
               :transform="`translate(${UF_COORDS[tracking.originState].x}, ${UF_COORDS[tracking.originState].y})`"
               class="ap-marker ap-marker--origin">
              <circle r="14" />
              <circle r="6" fill="white" />
              <text y="-22" class="ap-marker-label">SAIU DE {{ tracking.originState }}</text>
            </g>

            <!-- Marker do destino — silhueta de pino -->
            <g v-if="tracking.destinationState && UF_COORDS[tracking.destinationState]"
               :transform="`translate(${UF_COORDS[tracking.destinationState].x}, ${UF_COORDS[tracking.destinationState].y})`"
               class="ap-marker ap-marker--dest">
              <path d="M 0 -22 Q 14 -22 14 -8 Q 14 4 0 16 Q -14 4 -14 -8 Q -14 -22 0 -22 Z" />
              <circle r="5" cy="-9" fill="white" />
              <text y="32" class="ap-marker-label">DESTINO {{ tracking.destinationState }}</text>
            </g>

            <!-- Pins das paradas intermediárias (excluindo origem/destino) -->
            <g v-for="uf in routeStates.filter(u => u !== tracking.originState && u !== tracking.destinationState)" :key="uf"
               :transform="`translate(${UF_COORDS[uf].x}, ${UF_COORDS[uf].y})`"
               class="ap-marker ap-marker--stop">
              <circle r="7" />
              <circle r="3" fill="white" />
            </g>

            <!-- Pin pulsante no estado ATUAL (último visitado) — visual "você está aqui" -->
            <g v-if="currentUf && UF_COORDS[currentUf] && currentUf !== tracking.destinationState"
               :transform="`translate(${UF_COORDS[currentUf].x}, ${UF_COORDS[currentUf].y})`"
               class="ap-pin-current">
              <circle r="22" class="ap-pin-pulse" />
              <circle r="14" class="ap-pin-pulse ap-pin-pulse-2" />
              <circle r="10" class="ap-pin-core" />
              <circle r="4" fill="white" />
              <text y="-30" class="ap-pin-label">VOCÊ ESTÁ AQUI · {{ currentUf }}</text>
            </g>
          </svg>

          <!-- Empty state quando ainda não tem eventos -->
          <div v-if="tracking.awaitingFirstEvent" class="ap-map-overlay">
            <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
            <p>Seu pedido ainda não foi despachado.<br>Quando sair, o trajeto aparece aqui.</p>
          </div>
          <div v-else-if="tracking.trackingDisabled && !tracking.events.length" class="ap-map-overlay">
            <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 21h18M5 21V7l7-4 7 4v14M9 9h6M9 13h6M9 17h6"/></svg>
            <p>Rastreio em tempo real indisponível pra esse pedido.<br>Acompanhe pelos avisos no email/WhatsApp.</p>
          </div>
        </div>

        <!-- Lista de eventos — sincronizada com o mapa, mostra textual completo -->
        <ul v-if="tracking.events?.length" class="ap-events">
          <li v-for="(ev, i) in [...tracking.events].reverse()" :key="i" :class="{ 'is-latest': i === 0 }">
            <span class="ap-event-dot"></span>
            <div>
              <div class="ap-event-status">{{ ev.status }}</div>
              <div class="ap-event-meta">
                <span v-if="ev.location">{{ ev.location }}</span>
                <span class="ap-event-date">{{ fmtDateTime(ev.date) }}</span>
              </div>
            </div>
          </li>
        </ul>
      </section>

      <!-- Timeline ────────────────────────────────────────────────────── -->
      <div class="ap-timeline">
        <div
          v-for="(s, i) in stages"
          :key="s.id"
          :class="['ap-stage', `is-${s.state}`, { 'is-last': i === stages.length - 1 }]"
        >
          <!-- Linha vertical conectora -->
          <div v-if="i < stages.length - 1" class="ap-line">
            <div class="ap-line-fill" :class="{ filled: s.state === 'done' }"></div>
          </div>

          <!-- Bolinha com ícone -->
          <div class="ap-dot">
            <!-- Anel pulsante pro stage ativo -->
            <span v-if="s.state === 'active'" class="ap-dot-pulse"></span>
            <!-- Ícone — usa <svg> inline pra evitar dep -->
            <svg v-if="s.icon === 'receipt'"      width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/></svg>
            <svg v-else-if="s.icon === 'check'"   width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>
            <svg v-else-if="s.icon === 'clock'"   width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
            <svg v-else-if="s.icon === 'x'"       width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            <svg v-else-if="s.icon === 'printer'" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
            <svg v-else-if="s.icon === 'store'"   width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 21h18M5 21V7l7-4 7 4v14M9 9h6M9 13h6M9 17h6"/></svg>
            <svg v-else-if="s.icon === 'truck'"   width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="1" y="3" width="15" height="13"/><polygon points="16 8 20 8 23 11 23 16 16 16 16 8"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/></svg>
            <svg v-else-if="s.icon === 'package'" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="16.5" y1="9.4" x2="7.5" y2="4.21"/><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>
            <svg v-else-if="s.icon === 'check-circle'" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
          </div>

          <!-- Conteúdo do stage -->
          <div class="ap-stage-body">
            <div class="ap-stage-head">
              <h3>{{ s.title }}</h3>
              <span v-if="s.date" class="ap-stage-date">{{ s.date }}</span>
            </div>
            <p class="ap-stage-desc">{{ s.desc }}</p>

            <!-- Box de tracking pra stage de envio -->
            <div v-if="s.tracking" class="ap-tracking-box">
              <div class="ap-tracking-label">Código de rastreio</div>
              <div class="ap-tracking-code">
                <span class="mono">{{ s.tracking.code }}</span>
                <span v-if="s.tracking.carrier" class="ap-tracking-carrier">via {{ s.tracking.carrier }}</span>
              </div>
            </div>

            <!-- Instruções de retirada extras -->
            <div v-if="s.extra" class="ap-extra-box">{{ s.extra }}</div>
          </div>
        </div>
      </div>

      <!-- Card de envio de arte e observações — entre a timeline e o footer.
           Só aparece quando o pedido foi pago (paymentStatus = APPROVED) — antes
           disso não tem o que produzir, então não tem por que pedir arquivo. -->
      <OrderArtwork
        v-if="paid"
        :order-uuid="orderId"
        :order-status="order.status"
        :initial-notes="order.details?.customerNotes || ''"
        style="margin-bottom: 32px"
      />

      <!-- Ações no final -->
      <div class="ap-footer">
        <RouterLink :to="`/pedido/${orderId}`" class="ap-btn">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
          Ver detalhes do pedido
        </RouterLink>
        <a v-if="contact.whatsapp" :href="`https://wa.me/${contact.whatsapp}?text=${encodeURIComponent(`Olá! Preciso de ajuda com o pedido #${String(order.id).padStart(5, '0')}.`)}`" target="_blank" rel="noopener" class="ap-btn ap-btn--whats">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347"/></svg>
          Falar pelo WhatsApp
        </a>
      </div>
    </template>
  </div>
</template>

<style scoped>
.ap-page {
  max-width: 760px;
  margin: 0 auto;
  padding: 32px 20px 80px;
}

/* Loading + empty */
.ap-loading, .ap-empty {
  text-align: center;
  padding: 80px 20px;
  color: var(--muted);
}
.ap-spinner {
  width: 36px; height: 36px;
  border: 2.5px solid var(--line-soft);
  border-top-color: var(--ink);
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
  margin: 0 auto 16px;
}
.ap-empty h1 { font-family: 'Instrument Serif', serif; font-size: 28px; color: var(--ink); margin: 0 0 10px }
.ap-empty p { margin: 0 0 20px }

/* Header */
.ap-header {
  display: flex; align-items: center; justify-content: space-between;
  margin-bottom: 28px;
}
.ap-back, .ap-refresh {
  display: inline-flex; align-items: center; gap: 8px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px; letter-spacing: 0.12em; text-transform: uppercase; font-weight: 600;
  color: var(--muted);
  background: none; border: none; padding: 0;
  cursor: pointer; transition: color .15s;
}
.ap-back:hover, .ap-refresh:hover { color: var(--ink) }
.ap-refresh:disabled { opacity: 0.5 }
.ap-refresh .spin { animation: spin 0.8s linear infinite }

/* Hero card */
.ap-hero {
  background: var(--paper);
  border: 1.5px solid var(--ink);
  padding: 32px;
  margin-bottom: 36px;
  box-shadow: 6px 6px 0 var(--line-soft);
}
.ap-hero-top {
  display: flex; justify-content: space-between; align-items: flex-start;
  gap: 24px; flex-wrap: wrap;
  padding-bottom: 24px;
  margin-bottom: 24px;
  border-bottom: 1.5px dashed var(--line-soft);
}
.ap-eyebrow {
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px; letter-spacing: 0.16em; text-transform: uppercase; font-weight: 600;
  color: var(--muted);
  margin-bottom: 4px;
}
.ap-num {
  font-family: 'Instrument Serif', serif;
  font-size: 44px; font-weight: 400;
  margin: 0 0 6px;
  line-height: 1;
  color: var(--ink);
}
.ap-date {
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px; letter-spacing: 0.1em;
  color: var(--muted);
  text-transform: capitalize;
}

.ap-mode { display: flex; align-items: flex-start; gap: 14px; max-width: 280px }
.ap-mode-icon {
  width: 48px; height: 48px;
  border: 1.5px solid var(--ink);
  display: flex; align-items: center; justify-content: center;
  flex-shrink: 0;
  background: var(--paper-2);
  color: var(--ink);
}
.ap-mode-icon.is-pickup { background: #ecfdf5; color: #065f46; border-color: #065f46 }
.ap-mode-label {
  font-family: 'Instrument Serif', serif;
  font-size: 17px; line-height: 1.2;
  margin-bottom: 3px;
}
.ap-mode-sub {
  font-size: 12px; color: var(--muted);
  line-height: 1.4;
}

/* Progress bar */
.ap-progress { display: flex; flex-direction: column; gap: 8px }
.ap-progress-bar {
  height: 6px;
  background: var(--paper-2);
  border: 1px solid var(--line-soft);
  position: relative;
  overflow: hidden;
}
.ap-progress-fill {
  height: 100%;
  background: linear-gradient(90deg, var(--ink) 0%, var(--brand, #1D9E75) 100%);
  transition: width .6s cubic-bezier(.4, 0, .2, 1);
}
.ap-progress-meta {
  display: flex; justify-content: space-between;
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px; letter-spacing: 0.1em; text-transform: uppercase;
  color: var(--muted);
}
.ap-progress-total { color: var(--ink); font-weight: 700 }

/* Timeline ───────────────────────────────────────────────────────────── */
.ap-timeline {
  position: relative;
  margin-bottom: 32px;
}
.ap-stage {
  position: relative;
  display: grid;
  grid-template-columns: 56px 1fr;
  gap: 18px;
  padding-bottom: 32px;
}
.ap-stage.is-last { padding-bottom: 0 }

/* Linha vertical entre stages */
.ap-line {
  position: absolute;
  left: 27px;
  top: 56px;
  bottom: -8px;
  width: 2px;
  background: var(--line-soft);
}
.ap-line-fill {
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, var(--ink) 0%, var(--brand, #1D9E75) 100%);
  transform: scaleY(0);
  transform-origin: top;
  transition: transform .6s cubic-bezier(.4, 0, .2, 1);
}
.ap-line-fill.filled { transform: scaleY(1) }

/* Bolinha (dot) com ícone */
.ap-dot {
  position: relative;
  width: 56px; height: 56px;
  border-radius: 50%;
  background: var(--paper);
  border: 2px solid var(--line-soft);
  display: flex; align-items: center; justify-content: center;
  color: var(--line-soft);
  z-index: 1;
  transition: all .3s;
}
.is-done .ap-dot {
  background: var(--ink);
  border-color: var(--ink);
  color: var(--paper);
}
.is-active .ap-dot {
  background: var(--paper);
  border-color: var(--brand, #1D9E75);
  color: var(--brand, #1D9E75);
  border-width: 2.5px;
}
.is-failed .ap-dot {
  background: #fee2e2;
  border-color: #991b1b;
  color: #991b1b;
}
.ap-dot-pulse {
  position: absolute;
  inset: -2px;
  border-radius: 50%;
  border: 2px solid var(--brand, #1D9E75);
  animation: ap-pulse 2s ease-out infinite;
}
@keyframes ap-pulse {
  0%   { transform: scale(1);   opacity: 0.8 }
  100% { transform: scale(1.4); opacity: 0   }
}

/* Conteúdo do stage */
.ap-stage-body {
  padding-top: 4px;
  min-width: 0;
}
.ap-stage-head {
  display: flex; align-items: baseline; justify-content: space-between;
  gap: 12px; flex-wrap: wrap;
  margin-bottom: 6px;
}
.ap-stage-body h3 {
  font-family: 'Instrument Serif', serif;
  font-size: 22px; font-weight: 400;
  margin: 0;
  line-height: 1.2;
  color: var(--ink);
}
.is-pending .ap-stage-body h3 { color: var(--muted) }
.is-failed  .ap-stage-body h3 { color: #991b1b }
.ap-stage-date {
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px; letter-spacing: 0.1em; text-transform: uppercase;
  color: var(--muted);
  white-space: nowrap;
}
.ap-stage-desc {
  margin: 0; line-height: 1.6;
  color: var(--ink-2);
  font-size: 14px;
}
.is-pending .ap-stage-desc { color: var(--muted); font-style: italic }

.ap-tracking-box {
  margin-top: 14px;
  padding: 12px 14px;
  background: var(--paper-2);
  border: 1.5px solid var(--line-soft);
  border-radius: 4px;
}
.ap-tracking-label {
  font-family: 'JetBrains Mono', monospace;
  font-size: 9px; letter-spacing: 0.16em; text-transform: uppercase; font-weight: 600;
  color: var(--muted);
  margin-bottom: 6px;
}
.ap-tracking-code { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap }
.ap-tracking-code .mono {
  font-family: 'JetBrains Mono', monospace;
  font-size: 16px; font-weight: 700; letter-spacing: 0.04em;
  color: var(--ink);
}
.ap-tracking-carrier {
  font-size: 11px; color: var(--muted);
}

.ap-extra-box {
  margin-top: 14px;
  padding: 14px 16px;
  border-left: 3px solid var(--brand, #1D9E75);
  background: var(--paper-2);
  font-size: 13px; line-height: 1.6;
  color: var(--ink-2);
}

/* Footer */
.ap-footer {
  display: flex; gap: 10px; flex-wrap: wrap;
  padding-top: 24px;
  border-top: 1px dashed var(--line-soft);
}
.ap-btn {
  display: inline-flex; align-items: center; gap: 8px;
  padding: 11px 18px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px; letter-spacing: 0.12em; text-transform: uppercase; font-weight: 600;
  background: var(--paper);
  color: var(--ink);
  border: 1.5px solid var(--ink);
  border-radius: 4px;
  cursor: pointer;
  text-decoration: none;
  transition: background .15s, color .15s;
}
.ap-btn:hover {
  background: var(--ink);
  color: var(--paper);
}
.ap-btn--whats {
  background: #25D366; color: #fff; border-color: #25D366;
}
.ap-btn--whats:hover { background: #128c7e; border-color: #128c7e }

@keyframes spin { to { transform: rotate(360deg) } }

/* ─── Mapa do trajeto ───────────────────────────────────────────────── */
.ap-map-section {
  background: var(--paper);
  border: 1.5px solid var(--ink);
  padding: 28px;
  margin-bottom: 36px;
  box-shadow: 6px 6px 0 var(--line-soft);
}
.ap-map-head {
  display: flex; justify-content: space-between; align-items: flex-start;
  gap: 16px; flex-wrap: wrap;
  margin-bottom: 24px;
}
.ap-map-title {
  font-family: 'Instrument Serif', serif;
  font-size: 22px; font-weight: 400; line-height: 1.2;
  margin: 0;
  color: var(--ink);
}
.ap-tracking-pill {
  display: flex; flex-direction: column; align-items: flex-end; gap: 2px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px; letter-spacing: 0.16em; text-transform: uppercase;
  color: var(--muted);
}
.ap-tracking-pill strong {
  font-size: 14px; font-weight: 700; letter-spacing: 0.04em;
  color: var(--ink);
  text-transform: none;
}

.ap-map-frame {
  position: relative;
  background: var(--paper-2);
  border: 1px solid var(--line-soft);
  overflow: hidden;
  margin-bottom: 24px;
}
.ap-brasil {
  width: 100%; height: auto;
  display: block;
  max-height: 480px;
  aspect-ratio: 1 / 1;
}

/* Silhueta — preenchimento muito sutil, contorno claro */
.ap-brasil-shape {
  fill: var(--paper);
  stroke: var(--line-soft);
  stroke-width: 1.5;
  stroke-linejoin: round;
}

/* Linha do trajeto — animação de revelação ao carregar */
.ap-route {
  fill: none;
  stroke: var(--brand, #1D9E75);
  stroke-width: 3;
  stroke-linecap: round;
  stroke-dasharray: var(--route-len);
  stroke-dashoffset: var(--route-len);
  animation: ap-draw 1.6s cubic-bezier(.4, 0, .2, 1) .3s forwards;
  opacity: 0.85;
}
@keyframes ap-draw { to { stroke-dashoffset: 0 } }

/* Markers (origem, destino, paradas intermediárias) */
.ap-marker { cursor: default }
.ap-marker--origin circle { fill: var(--brand, #1D9E75); stroke: white; stroke-width: 2 }
.ap-marker--dest path     { fill: var(--ink); }
.ap-marker--stop circle   { fill: var(--brand, #1D9E75); opacity: 0.65 }
.ap-marker-label {
  font-family: 'JetBrains Mono', monospace;
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-anchor: middle;
  fill: var(--ink);
}

/* Pin "você está aqui" — pulsa em 2 anéis */
.ap-pin-core {
  fill: var(--m, #D6246F);
  stroke: white;
  stroke-width: 2.5;
}
.ap-pin-pulse {
  fill: var(--m, #D6246F);
  opacity: 0;
  animation: ap-radar 2.2s ease-out infinite;
}
.ap-pin-pulse-2 { animation-delay: 1.1s }
@keyframes ap-radar {
  0%   { transform: scale(0.5); opacity: 0.7 }
  100% { transform: scale(1.6); opacity: 0   }
}
.ap-pin-current circle { transform-origin: center }
.ap-pin-label {
  font-family: 'JetBrains Mono', monospace;
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-anchor: middle;
  fill: var(--m, #D6246F);
}

/* Empty state overlay quando sem eventos */
.ap-map-overlay {
  position: absolute;
  inset: 0;
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  gap: 14px;
  background: rgba(246, 245, 242, 0.92);
  color: var(--muted);
  text-align: center;
  font-size: 13px; line-height: 1.5;
  padding: 24px;
}
.ap-map-overlay p { margin: 0 }

/* Lista de eventos textuais — abaixo do mapa */
.ap-events {
  list-style: none; padding: 0; margin: 0;
  display: flex; flex-direction: column; gap: 14px;
}
.ap-events li {
  display: grid;
  grid-template-columns: 16px 1fr;
  gap: 14px;
  padding: 12px 14px;
  background: var(--paper-2);
  border: 1px solid var(--line-soft);
  border-radius: 4px;
  position: relative;
  transition: border-color .15s;
}
.ap-events li.is-latest {
  border-color: var(--brand, #1D9E75);
  background: linear-gradient(90deg, rgba(29, 158, 117, 0.06) 0%, var(--paper-2) 60%);
}
.ap-event-dot {
  width: 10px; height: 10px;
  border-radius: 50%;
  background: var(--line-soft);
  margin-top: 5px;
}
.is-latest .ap-event-dot {
  background: var(--brand, #1D9E75);
  box-shadow: 0 0 0 4px rgba(29, 158, 117, 0.2);
}
.ap-event-status {
  font-family: 'Instrument Serif', serif;
  font-size: 17px;
  line-height: 1.3;
  color: var(--ink);
  margin-bottom: 2px;
}
.ap-event-meta {
  display: flex; gap: 8px; flex-wrap: wrap;
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px; letter-spacing: 0.06em;
  color: var(--muted);
}
.ap-event-date::before { content: '· '; }

@media (max-width: 640px) {
  .ap-page { padding: 20px 16px 60px }
  .ap-map-section { padding: 18px; box-shadow: 4px 4px 0 var(--line-soft) }
  .ap-map-title { font-size: 18px }
  .ap-marker-label, .ap-pin-label { font-size: 18px }   /* SVG escala — texto precisa ser grande */
  .ap-hero { padding: 24px 20px; box-shadow: 4px 4px 0 var(--line-soft) }
  .ap-num { font-size: 36px }
  .ap-mode { max-width: 100%; flex: 1 }
  .ap-stage { grid-template-columns: 44px 1fr; gap: 14px; padding-bottom: 24px }
  .ap-line { left: 21px; top: 44px }
  .ap-dot { width: 44px; height: 44px }
  .ap-stage-body h3 { font-size: 19px }
  .ap-footer .ap-btn { flex: 1; justify-content: center }
}
</style>
