<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { content } from '../stores/content.js'
import { addToCart, toggleWishlist, isWished, wishlist } from '../store.js'
import { sanitizeProduct } from '../utils/sanitize'

const contact = content.config
import { apiGetProduct, apiGetProducts, apiGetStoreStats, apiGetStoreSettings, apiGetProductReviews, apiGetFeaturedReviews } from '../api.js'
import { calculateShipping, maskCEP } from '../services/api.js'
import { trackView } from '../stores/recently-viewed.js'
import RecentlyViewed from '../components/RecentlyViewed.vue'
import ShareMenu from '../components/ShareMenu.vue'
import { setMeta, setJsonLd, clearJsonLd, setCanonical } from '../utils/seo.js'

const route  = useRoute()
const router = useRouter()

// Produto carregado (ref pra suportar fetch assíncrono)
const product = ref(null)
const loading = ref(true)

const fmtBR = (n) => Number(n || 0).toFixed(2).replace('.', ',')

// Mapeia produto do backend pro shape esperado pelo template
function mapBackendProduct(p) {
  if (!p) return null
  const photos = Array.isArray(p.photos) && p.photos.length ? p.photos : (p.photo ? [p.photo] : [])
  const price  = Number(p.unitPrice ?? 0)
  // Categoria pode vir como objeto (detalhe) ou string (listagem)
  const cat = typeof p.category === 'object' ? (p.category?.name || 'Outros') : (p.category || p.categoryName || 'Outros')
  return {
    id:           p.slug || String(p.id),
    productId:    Number(p.id),
    slug:         p.slug || null,
    name:         p.name,
    cat,
    from:         fmtBR(price),
    unitPrice:    price,
    img:          photos[0] || 'https://images.unsplash.com/photo-1542435503-956c469947f6?w=800&q=80',
    imgs:         photos.length ? photos : undefined,
    // `desc` é fallback usado em outros lugares (carrinho, share). Na aba
    // "Detalhes" exibimos shortDesc + longDesc separadamente.
    desc:         p.shortDescription || p.longDescription || '',
    shortDesc:    p.shortDescription || '',
    longDesc:     p.longDescription || '',
    pixDiscountPercent: Number(p.pixDiscountPercent ?? 0),
    originalPrice:      p.originalPrice ? Number(p.originalPrice) : null,
    productionDays:     Number(p.productionDays ?? 0),
    tag:          p.tag || (p.featured ? 'Destaque' : ''),
    tagColor:     p.tagColor || 'c',
    stock:        Number(p.stock ?? 0),
    unit:         p.unit || 'un',
    rating:       p.rating || null,
    reviewCount:  Number(p.reviewCount || 0),
    base:         price,
    qtyMin:       1,
    qtyMax:       Math.max(1, Number(p.stock ?? 99)),
    qtyStep:      1,
  }
}

async function loadProduct(slug) {
  loading.value = true
  product.value = null
  try {
    const resp = await apiGetProduct(slug)
    const p = resp?.data || resp
    if (p && (p.id || p.slug)) {
      product.value = mapBackendProduct(p)
      // Registra visita pro carrossel "Você viu recentemente"
      if (product.value) {
        trackView(product.value)
        applySeoForProduct(product.value)
      }
    }
  } catch (e) {
    console.warn('[Produto] Falha na API:', e.message)
  } finally {
    loading.value = false
  }
}

/**
 * Atualiza tags SEO específicas do produto:
 *  - meta description (curta, do shortDesc)
 *  - og:title, og:description, og:image (foto principal absolute URL)
 *  - twitter:card
 *  - canonical link
 *  - JSON-LD Product schema (Google Shopping puxa preço/estoque/⭐)
 */
function applySeoForProduct(p) {
  if (!p) return
  const origin = window.location.origin
  const url    = `${origin}/produto/${p.slug || p.id}`
  const photo  = (p.imgs?.[0] || p.img || '').startsWith('http')
    ? (p.imgs?.[0] || p.img)
    : `${origin}${p.imgs?.[0] || p.img || ''}`
  const desc = (p.shortDesc || p.longDesc || p.desc || '').slice(0, 160)

  setMeta('description',     desc)
  setMeta('og:type',         'product')
  setMeta('og:title',        p.name)
  setMeta('og:description',  desc)
  setMeta('og:url',          url)
  if (photo) setMeta('og:image', photo)
  setMeta('twitter:card',    'summary_large_image')
  setMeta('twitter:title',   p.name)
  setMeta('twitter:description', desc)
  if (photo) setMeta('twitter:image', photo)
  setCanonical(url)

  // JSON-LD Product — formato canônico do schema.org consumido pelo Google
  const price = parseFloat(String(p.from || p.unitPrice || 0).replace(',', '.'))
  const inStock = !outOfStock.value
  const jsonLd = {
    '@context':   'https://schema.org/',
    '@type':      'Product',
    name:         p.name,
    description:  desc || undefined,
    image:        photo || undefined,
    sku:          String(p.productId || p.id),
    brand:        contact.storeName ? { '@type': 'Brand', name: contact.storeName } : undefined,
    offers: {
      '@type':         'Offer',
      url,
      priceCurrency:   'BRL',
      price:           price.toFixed(2),
      availability:    inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
      itemCondition:   'https://schema.org/NewCondition',
      ...(p.originalPrice && p.originalPrice > price ? { highPrice: Number(p.originalPrice).toFixed(2) } : {}),
    },
  }
  // Adiciona aggregateRating só se há reviews reais (senão o Google penaliza)
  if (p.reviewCount > 0 && p.rating) {
    jsonLd.aggregateRating = {
      '@type':       'AggregateRating',
      ratingValue:   Number(p.rating).toFixed(1),
      reviewCount:   p.reviewCount,
      bestRating:    '5',
      worstRating:   '1',
    }
  }
  setJsonLd('product', jsonLd)
}

import { onUnmounted } from 'vue'
onUnmounted(() => {
  // Limpa JSON-LD ao sair da PDP — outras rotas não devem herdar Product schema
  clearJsonLd('product')
})

// Stats reais da loja (substituem +500 e 10/24h hardcoded)
const storeStats = ref({ totalOrders: 0, last24hOrders: 0 })
const storeSettings = ref({ storeName: '', city: '' })

// Reviews — desse produto (na tab Avaliações) + em destaque (na seção "O que nossos clientes dizem")
const reviews = ref([])
const reviewsLoading = ref(false)
const reviewsPage = ref(1)
const reviewsTotal = ref(0)
const reviewsPageSize = 10
const reviewsHasMore = computed(() => reviews.value.length < reviewsTotal.value)
const featuredReviews = ref([])

async function loadReviews(productId, reset = true) {
  if (!productId) { reviews.value = []; reviewsTotal.value = 0; return }
  if (reset) reviewsPage.value = 1
  reviewsLoading.value = true
  try {
    const resp = await apiGetProductReviews(productId, reviewsPage.value, reviewsPageSize)
    if (!resp) return
    // Compat com versão antiga (array puro)
    const list = Array.isArray(resp) ? resp : (resp.data || [])
    reviewsTotal.value = Array.isArray(resp) ? list.length : (resp.total || list.length)
    if (reset) reviews.value = list
    else       reviews.value = [...reviews.value, ...list]
  } catch { if (reset) reviews.value = [] }
  finally { reviewsLoading.value = false }
}

async function loadMoreReviews() {
  if (reviewsLoading.value || !reviewsHasMore.value) return
  reviewsPage.value++
  await loadReviews(product.value?.productId || product.value?.id, false)
}

async function loadFeaturedReviews() {
  try {
    const data = await apiGetFeaturedReviews(3)
    featuredReviews.value = Array.isArray(data) ? data : []
  } catch { featuredReviews.value = [] }
}

watch(() => product.value?.productId || product.value?.id, (id) => loadReviews(id, true))
loadFeaturedReviews()

// Cor CMYK rotativa para os avatares dos depoimentos
const inkRotation = ['c', 'm', 'y', 'k']
const reviewInk = (idx) => inkRotation[idx % inkRotation.length]

const loadStoreContext = async () => {
  const [stats, settings] = await Promise.all([apiGetStoreStats(), apiGetStoreSettings()])
  if (stats) storeStats.value = stats
  if (settings) storeSettings.value = settings
}

// Cidade de entrega — pega do endereço de origem da loja
const storeName = computed(() => storeSettings.value?.storeName || 'Loja')
const totalOrdersDisplay = computed(() => {
  const n = storeStats.value.totalOrders
  if (!n) return ''
  if (n < 50) return `${n} pedidos realizados`
  if (n < 100) return '+50 pedidos realizados'
  if (n < 500) return '+100 pedidos realizados'
  if (n < 1000) return '+500 pedidos realizados'
  return `+${Math.floor(n / 1000)}k pedidos realizados`
})

onMounted(async () => {
  loadProduct(route.params.id)
  loadStoreContext()
})
watch(() => route.params.id, (id) => { if (id) loadProduct(id) })

const sizeIdx   = ref(0)
const paperIdx  = ref(0)
const finishIdx = ref(0)
const qty       = ref(null)
const activeImg = ref(0)

// ── Galeria: zoom on hover + lightbox ─────────────────────────────────────
const zoom = ref({ active: false, x: 50, y: 50 })
const lightboxOpen = ref(false)

function onZoomMove(e) {
  const rect = e.currentTarget.getBoundingClientRect()
  const x = ((e.clientX - rect.left) / rect.width) * 100
  const y = ((e.clientY - rect.top)  / rect.height) * 100
  zoom.value.x = Math.max(0, Math.min(100, x))
  zoom.value.y = Math.max(0, Math.min(100, y))
}

function nextImg() {
  if (!productImgs.value.length) return
  activeImg.value = (activeImg.value + 1) % productImgs.value.length
}
function prevImg() {
  if (!productImgs.value.length) return
  activeImg.value = (activeImg.value - 1 + productImgs.value.length) % productImgs.value.length
}

// Lightbox: fecha com Esc, navega com setas teclado
function onLightboxKeydown(e) {
  if (!lightboxOpen.value) return
  if (e.key === 'Escape')    lightboxOpen.value = false
  if (e.key === 'ArrowRight') nextImg()
  if (e.key === 'ArrowLeft')  prevImg()
}
onMounted(() => window.addEventListener('keydown', onLightboxKeydown))
// (cleanup automatico — Vue desmonta junto com a view; pra robustez:
//  poderia ser onUnmounted(removeEventListener), mas a view persiste durante navegação)

// ── Calculadora de frete inline (PDP) ─────────────────────────────────────
// Cliente cola o CEP e vê opções (PAC, SEDEX, etc) sem ir ao checkout.
// Reusa o mesmo endpoint que o checkout (calculateShipping).
//
// Auto-busca quando o CEP completa 8 dígitos. Opções da lista são clicáveis
// e ficam selecionadas — o total embaixo soma produto + frete selecionado.
// CEP + frete escolhido são persistidos em localStorage pra o Checkout
// pegar e pré-selecionar (UX contínua).
//
// Helper local pra ler quantidade — não usa qtyVal porque ele é declarado
// só lá embaixo (TDZ). qty é ref base, declarada bem antes.
function getCurrentQty() {
  return (qty.value ?? product.value?.qtyMin ?? 1) || 1
}

const SHIP_CEP_KEY = 'gv-pdp-cep'
const shipCep        = ref(localStorage.getItem(SHIP_CEP_KEY) || '')
const shipLoading    = ref(false)
const shipError      = ref('')
const shipOptions    = ref([])
const selectedShip   = ref(null)   // opção do array shipOptions

function onShipCepInput(e) {
  shipCep.value = maskCEP(e.target.value)
  shipError.value = ''
  selectedShip.value = null
  shipOptions.value = []
  // Auto-calcula quando completa 8 dígitos
  if ((shipCep.value || '').replace(/\D/g, '').length === 8) {
    calcShippingPdp()
  }
}

function selectShipping(opt) {
  selectedShip.value = opt
  // Persiste pra Checkout pegar
  try {
    localStorage.setItem('gv-pdp-shipping', JSON.stringify({
      cep: shipCep.value,
      service: opt.id || opt.name,
      price: opt.price,
    }))
  } catch {}
}

const calcShippingPdp = async () => {
  shipError.value = ''
  shipOptions.value = []
  selectedShip.value = null
  const cep = (shipCep.value || '').replace(/\D/g, '')
  if (cep.length !== 8) {
    shipError.value = 'Digite um CEP válido (8 dígitos)'
    return
  }
  if (!product.value?.productId) {
    shipError.value = 'Produto inválido'
    return
  }
  shipLoading.value = true
  try {
    const res = await calculateShipping({
      cep,
      items: [{ productId: product.value.productId, qty: getCurrentQty() }],
    })
    if (res.error) {
      shipError.value = res.error
      return
    }
    if (!res.options || !res.options.length) {
      shipError.value = 'Não há opções de envio pra esse CEP'
      return
    }
    shipOptions.value = res.options
    // Auto-seleciona a opção mais barata por default
    const cheapest = [...res.options].sort((a, b) => Number(a.price) - Number(b.price))[0]
    if (cheapest) selectShipping(cheapest)
    // Persiste o CEP pra próximas visitas + Checkout
    try { localStorage.setItem(SHIP_CEP_KEY, shipCep.value) } catch {}
  } catch (e) {
    shipError.value = e?.message || 'Falha ao consultar frete'
  } finally {
    shipLoading.value = false
  }
}

// Total com frete (computed) — leitura lazy, então pode referenciar qtyVal
// sem problema (só é avaliado quando usado no template, depois da setup).
const productCurrentTotal = computed(() => {
  if (!product.value) return 0
  if (hasOptions.value) return total.value
  return Number(product.value.unitPrice ?? 0) * getCurrentQty()
})
const totalWithShipping = computed(() => {
  if (!selectedShip.value) return productCurrentTotal.value
  return productCurrentTotal.value + Number(selectedShip.value.price || 0)
})

// Recalcula frete quando muda quantidade — frete depende de peso/volume.
// Watch usa qty (ref base, definida em linha 151) em vez de qtyVal pra evitar TDZ.
watch(() => qty.value, () => {
  if (shipOptions.value.length) calcShippingPdp()
})

// Auto-cálculo na carga: se há CEP salvo do localStorage E o produto já carregou,
// dispara o cálculo automático. UX: cliente que já consultou frete em outro
// produto chega na PDP e já vê o valor pra ele sem precisar digitar de novo.
watch(() => product.value?.productId, (id) => {
  if (!id) return
  const cep = (shipCep.value || '').replace(/\D/g, '')
  if (cep.length === 8 && !shipOptions.value.length && !shipLoading.value) {
    calcShippingPdp()
  }
}, { immediate: true })
const descTab   = ref('detalhes')

const hasOptions = computed(() => !!product.value?.sizes)
const qtyVal     = computed(() => qty.value ?? product.value?.qtyMin ?? 1)

const unitPrice = computed(() => {
  const p = product.value
  if (!p?.base) return 0
  const paperMult = 1 + 0.08 * paperIdx.value
  const bulk = qtyVal.value < 100 ? 1.3 : qtyVal.value < 500 ? 1.1 : qtyVal.value < 2000 ? 1 : 0.9
  return p.base * (p.sizeMult?.[sizeIdx.value] ?? 1) * paperMult * (p.finishMult?.[finishIdx.value] ?? 1) * bulk
})

const total = computed(() => {
  const p = product.value
  if (!p?.base) return 0
  return Math.max(p.base * qtyVal.value * 0.2, unitPrice.value * qtyVal.value)
})

const totalFmt = computed(() => {
  const [m, c] = total.value.toFixed(2).split('.')
  return { main: Number(m).toLocaleString('pt-BR'), cents: c }
})

// Preço "de" REAL — vem do produto (não mais total*1.25 fake). Só mostra se foi
// configurado pelo admin no ERP e for > preço atual (evita "de R$10 por R$15").
const originalUnit = computed(() => Number(product.value?.originalPrice || 0))

// hasPromo é a fonte da verdade — independe de hasOptions/total.
// Considera promoção válida se admin cadastrou originalPrice > unitPrice.
const hasPromo = computed(() => {
  const u = Number(product.value?.unitPrice ?? 0)
  return originalUnit.value > 0 && u > 0 && originalUnit.value > u
})

// % de desconto (pra badge "X% OFF" na galeria)
const promoPercent = computed(() => {
  if (!hasPromo.value) return 0
  const u = Number(product.value?.unitPrice ?? 0)
  return Math.round(((originalUnit.value - u) / originalUnit.value) * 100)
})

// Preço "de" formatado pra exibir riscado.
//  - Com options (configurador de gráfica): proporcional ao total atual
//  - Sem options: direto o originalPrice cadastrado
const originalTotal = computed(() => {
  if (!hasPromo.value || !product.value) return ''
  const u = Number(product.value.unitPrice ?? 0)
  if (hasOptions.value) {
    const orig = (total.value / u) * originalUnit.value
    return orig.toFixed(2).replace('.', ',')
  }
  return originalUnit.value.toFixed(2).replace('.', ',')
})

const savings = computed(() => {
  if (!hasPromo.value || !product.value) return 0
  const u = Number(product.value.unitPrice ?? 0)
  if (u <= 0) return 0
  if (hasOptions.value) {
    return (total.value / u) * originalUnit.value - total.value
  }
  return originalUnit.value - u
})

// Desconto PIX por produto (cada item do catálogo tem seu próprio %).
// Cadastrado no ERP → Catálogo → editar produto → aba Geral → "Desconto no PIX".
// Se 0, a UI esconde o badge de PIX.
const pixDiscountPercent = computed(() => Math.max(0, Math.min(100, product.value?.pixDiscountPercent || 0)))
const hasPixDiscount     = computed(() => pixDiscountPercent.value > 0)
const pixTotal           = computed(() => (total.value * (1 - pixDiscountPercent.value / 100)).toFixed(2).replace('.', ','))

// Número máximo de parcelas — bate com Checkout.vue e MP Brick (12×).
const maxInstallments = 12
const installment     = computed(() => (total.value / maxInstallments).toFixed(2).replace('.', ','))

// Prazo de produção — usa valor cadastrado no produto.
// Fallback automático por quantidade só pra produtos antigos sem campo (compat).
const deliveryDaysCount = computed(() => {
  const cfg = Number(product.value?.productionDays ?? 0)
  if (cfg > 0) return cfg
  // Fallback legado: produtos com quantidade variável (gráfica).
  const q = qtyVal.value
  if (q < 100) return 2
  if (q < 1000) return 3
  if (q < 3000) return 5
  return 7
})
const deliveryDays = computed(() => `${deliveryDaysCount.value} dias úteis`)
const deliveryDate = computed(() => {
  const d = new Date()
  let added = 0
  while (added < deliveryDaysCount.value) {
    d.setDate(d.getDate() + 1)
    if (d.getDay() !== 0 && d.getDay() !== 6) added++
  }
  return d.toLocaleDateString('pt-BR', { weekday:'short', day:'numeric', month:'short' })
})

const productImgs = computed(() => product.value?.imgs || (product.value ? [product.value.img] : []))

const incQty = () => { qty.value = Math.min(product.value.qtyMax, qtyVal.value + product.value.qtyStep) }
const decQty = () => { qty.value = Math.max(product.value.qtyMin, qtyVal.value - product.value.qtyStep) }

const handleAddToCart = () => {
  if (outOfStock.value) return  // guard — botão já está disabled, mas defensivo
  const p = product.value
  const opts = hasOptions.value
    ? `${p.sizes[sizeIdx.value]} · ${p.papers[paperIdx.value]} · ${p.finishes[finishIdx.value]} · ${qtyVal.value}un`
    : 'Sob consulta'
  // Pra produtos sem configurador (vindos do backend), usa unitPrice × qty
  const lineTotal = hasOptions.value ? total.value : p.unitPrice * qtyVal.value
  addToCart({
    id:        `${p.id}-${sizeIdx.value}-${paperIdx.value}-${finishIdx.value}-${qtyVal.value}`,
    productId: p.productId,           // crítico pro checkout — backend resolve por ID
    name:      p.name,
    desc:      opts,
    price:     lineTotal,
    qty:       hasOptions.value ? 1 : qtyVal.value,   // unitário×qty pra produtos sem configurador
    pixDiscountPercent: Number(p.pixDiscountPercent || 0),
  })
}

const buyNow = () => {
  if (outOfStock.value) return
  handleAddToCart()
  router.push('/checkout')
}

const sendWhatsApp = () => {
  const p = product.value
  const opts = hasOptions.value
    ? `▸ Tamanho: ${p.sizes[sizeIdx.value]}\n▸ Material: ${p.papers[paperIdx.value]}\n▸ Acabamento: ${p.finishes[finishIdx.value]}\n▸ Quantidade: ${qtyVal.value.toLocaleString('pt-BR')} un\n▸ Estimativa: R$ ${total.value.toFixed(2).replace('.', ',')}`
    : `▸ Produto: ${p.name}\n▸ Preciso de um orçamento personalizado.`
  const msg = `Olá! Gostaria de fazer um pedido:\n\n▸ Produto: ${p.name}\n${opts}\n\nAguardo!`
  window.open(`https://wa.me/${contact.whatsapp}?text=${encodeURIComponent(msg)}`, '_blank')
}

// "Produtos relacionados" — busca produtos da mesma categoria do backend
const relatedRaw = ref([])
async function loadRelated(cat) {
  if (!cat) { relatedRaw.value = []; return }
  try {
    const resp = await apiGetProducts({ category: cat })
    const list = Array.isArray(resp) ? resp : (resp?.data || [])
    relatedRaw.value = list.map(mapBackendProduct)
  } catch { relatedRaw.value = [] }
}
watch(() => product.value?.cat, (cat) => loadRelated(cat))

const related = computed(() =>
  relatedRaw.value.filter(s => s.id !== product.value?.id).slice(0, 4)
)

const stock = computed(() => {
  const h = (product.value?.id || '').split('').reduce((a, c) => a + c.charCodeAt(0), 0)
  return 5 + (h % 12)
})

// Descrição completa renderizada como HTML rico — sanitização defensiva via
// DOMPurify (somente tags semânticas + img + iframe de YouTube/Vimeo passam).
const sanitizedLongDesc = computed(() => sanitizeProduct(product.value?.longDesc || ''))

// Helper pra converter "10,50" → 10.5 (usado no template do v-else dos preços)
function asNumberPdp(s) {
  return parseFloat(String(s || '0').replace(',', '.'))
}

// Helpers pros cards de produtos relacionados (mesma lógica do Catalogo.vue)
function relatedHasPromo(s) {
  const orig = Number(s?.originalPrice || 0)
  const cur  = parseFloat(String(s?.from || '0').replace(',', '.'))
  return orig > cur && cur > 0
}
function relatedPromoPercent(s) {
  if (!relatedHasPromo(s)) return 0
  const orig = Number(s.originalPrice)
  const cur  = parseFloat(String(s.from).replace(',', '.'))
  return Math.round(((orig - cur) / orig) * 100)
}

// Esgotado pela regra "Bloquear venda quando estoque zero" no ERP.
// Usa o stock REAL do produto (não o stock fake acima, esse é só decorativo).
// Quando blockOutOfStock=false na config, sempre retorna false.
const outOfStock = computed(() => {
  if (!content.rules.blockOutOfStock) return false
  return !(Number(product.value?.stock ?? 0) > 0)
})

// ── Indicador de estoque visível ──────────────────────────────────────────
// Cria urgência quando o estoque tá baixo. Só aparece se a regra "Bloquear
// venda quando estoque zero" estiver ativa (senão estoque é informacional).
// Limites:
//   - 0          → já trata em outOfStock (badge "Esgotado")
//   - 1 a 5      → "Últimas N unidades!" (vermelho)
//   - 6 a 10     → "Apenas N em estoque" (âmbar)
//   - 11 a 20    → "Em estoque" (cinza, sutil)
//   - > 20       → não mostra (não cria urgência sem motivo)
const stockStatus = computed(() => {
  if (!content.rules.blockOutOfStock) return null
  const n = Number(product.value?.stock ?? 0)
  if (n <= 0) return null               // outOfStock cuida
  if (n <= 5)  return { level: 'critical', text: n === 1 ? 'Última unidade!' : `Últimas ${n} unidades!` }
  if (n <= 10) return { level: 'low',      text: `Apenas ${n} em estoque` }
  if (n <= 20) return { level: 'normal',   text: 'Em estoque' }
  return null
})

const shareProduct = () => {
  const storeName = contact.storeName || 'a loja'
  const msg = `Vi esse produto em ${storeName}: ${product.value.name} — ${window.location.origin}/produto/${product.value.id}`
  window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank')
}
</script>

<template>
<div>
  <div v-if="loading" class="page" style="text-align:center;padding:80px 40px">
    <div style="display:inline-block;width:36px;height:36px;border:3px solid #e2e8f0;border-top-color:#1D9E75;border-radius:50%;animation:spin 0.8s linear infinite"></div>
    <p style="margin-top:16px;color:#64748b">Carregando produto…</p>
  </div>

  <div v-else-if="!product" class="page" style="text-align:center;padding:80px 40px">
    <h2>Produto não encontrado</h2>
    <button class="btn-primary" style="margin-top:24px" @click="router.push('/catalogo')">Ver catálogo</button>
  </div>

  <template v-else>
    <!-- Breadcrumb -->
    <div class="pdp2-breadcrumb">
      <span @click="router.push('/')">Início</span> ›
      <span @click="router.push('/catalogo')">Catálogo</span> ›
      <span @click="router.push(`/catalogo?cat=${product.cat}`)">{{ product.cat }}</span> ›
      <span class="active">{{ product.name }}</span>
    </div>

    <!-- Layout 3 colunas -->
    <div class="pdp2-layout">

      <!-- COL 1: Galeria com zoom on hover + lightbox + setas de navegação -->
      <div class="pdp2-gallery">
        <div
          class="pdp2-main-img"
          :style="{backgroundImage:`url(${productImgs[activeImg]})`}"
          @mousemove="onZoomMove"
          @mouseleave="zoom.active = false"
          @mouseenter="zoom.active = productImgs.length > 0"
          @click="lightboxOpen = true"
          role="button"
          aria-label="Clique pra ampliar"
        >
          <!-- Lente de zoom (só aparece em hover desktop) -->
          <div
            v-if="zoom.active"
            class="pdp2-zoom-lens"
            :style="{
              left: zoom.x + '%',
              top: zoom.y + '%',
              backgroundImage: `url(${productImgs[activeImg]})`,
              backgroundPosition: `${zoom.x}% ${zoom.y}%`
            }"
          ></div>

          <!-- Badge de promoção sobreposto no canto superior esquerdo da imagem -->
          <span v-if="hasPromo" class="pdp2-promo-badge" aria-label="Promoção">
            {{ promoPercent }}% OFF
          </span>
          <!-- Badge de esgotado (prioritário sobre promoção) -->
          <span v-if="outOfStock" class="pdp2-out-badge">Esgotado</span>

          <!-- Setas (só se múltiplas fotos) -->
          <button
            v-if="productImgs.length > 1"
            type="button"
            class="pdp2-gallery-nav prev"
            @click.stop="prevImg"
            aria-label="Imagem anterior"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="15 18 9 12 15 6"/></svg>
          </button>
          <button
            v-if="productImgs.length > 1"
            type="button"
            class="pdp2-gallery-nav next"
            @click.stop="nextImg"
            aria-label="Próxima imagem"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="9 18 15 12 9 6"/></svg>
          </button>

          <!-- Indicador "clique pra ampliar" -->
          <div class="pdp2-zoom-hint" aria-hidden="true">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/></svg>
            Ampliar
          </div>

          <!-- Contador de imagens -->
          <div v-if="productImgs.length > 1" class="pdp2-gallery-count" aria-hidden="true">
            {{ activeImg + 1 }} / {{ productImgs.length }}
          </div>
        </div>

        <div class="pdp2-thumbs" v-if="productImgs.length > 1">
          <div v-for="(img, i) in productImgs" :key="i"
            class="pdp2-thumb" :class="{active: activeImg===i}"
            :style="{backgroundImage:`url(${img})`}"
            @click="activeImg=i"
            role="button"
            :aria-label="`Imagem ${i + 1}`"
            :aria-current="activeImg===i"
          ></div>
        </div>
      </div>

      <!-- Lightbox fullscreen — abre ao clicar na imagem principal -->
      <Teleport to="body">
        <div v-if="lightboxOpen" class="pdp2-lightbox" @click.self="lightboxOpen = false" @keydown.esc="lightboxOpen = false" tabindex="0" ref="lightboxEl">
          <button type="button" class="pdp2-lightbox-close" @click="lightboxOpen = false" aria-label="Fechar">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
          <button v-if="productImgs.length > 1" type="button" class="pdp2-lightbox-nav prev" @click="prevImg" aria-label="Anterior">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="15 18 9 12 15 6"/></svg>
          </button>
          <img :src="productImgs[activeImg]" :alt="product.name" class="pdp2-lightbox-img" />
          <button v-if="productImgs.length > 1" type="button" class="pdp2-lightbox-nav next" @click="nextImg" aria-label="Próxima">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="9 18 15 12 9 6"/></svg>
          </button>
          <div v-if="productImgs.length > 1" class="pdp2-lightbox-count">
            {{ activeImg + 1 }} / {{ productImgs.length }}
          </div>
        </div>
      </Teleport>

      <!-- COL 2: Informações -->
      <div class="pdp2-info">
        <div class="pdp2-sold">
          {{ storeName }}<span v-if="totalOrdersDisplay"> · <strong>{{ totalOrdersDisplay }}</strong></span>
          <div style="display:flex;gap:8px;align-items:center">
            <button class="pdp2-wish-btn" :class="{wished: isWished(product.productId)}" @click="toggleWishlist(product.productId)" :title="isWished(product.productId) ? 'Remover dos favoritos' : 'Salvar'">
              <svg width="14" height="14" viewBox="0 0 24 24" :fill="isWished(product.productId) ? 'currentColor' : 'none'" stroke="currentColor" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>
              {{ isWished(product.productId) ? 'Salvo' : 'Salvar' }}
            </button>
            <ShareMenu :title="product.name" />

          </div>
        </div>
        <div v-if="storeStats.last24hOrders > 0" class="pdp2-activity">
          <span class="pdp2-activity-dot"></span>
          {{ storeStats.last24hOrders }} pedido{{ storeStats.last24hOrders !== 1 ? 's' : '' }} feito{{ storeStats.last24hOrders !== 1 ? 's' : '' }} nas últimas 24h
        </div>

        <span v-if="product.tag" class="pdp2-badge" :class="product.tagColor">{{ product.tag }}</span>

        <h1 class="pdp2-title">{{ product.name }}</h1>

        <!-- Avaliações ficam ocultas até o Sprint Reviews. Quando product.reviewCount > 0, mostra. -->
        <div v-if="product.reviewCount > 0" class="pdp2-rating">
          <span class="pdp2-stars">★★★★★</span>
          <span class="pdp2-score">{{ product.rating?.toFixed(1) || '5.0' }}</span>
          <span class="pdp2-reviews">({{ product.reviewCount }} avaliações)</span>
        </div>

        <!-- Indicador de estoque (urgência) — mostra "Apenas X" / "Últimas N!" quando baixo -->
        <div v-if="stockStatus" class="pdp2-stock" :class="`pdp2-stock-${stockStatus.level}`">
          <span class="pdp2-stock-dot"></span>
          {{ stockStatus.text }}
        </div>

        <div class="pdp2-divider"></div>

        <!-- Preços -->
        <div class="pdp2-prices" v-if="hasOptions">
          <div v-if="hasPromo" class="pdp2-original">R$ {{ originalTotal }}</div>
          <div class="pdp2-main-price">
            R$ <strong>{{ totalFmt.main }}</strong><sup>,{{ totalFmt.cents }}</sup>
            <span v-if="hasPromo" class="pdp2-savings">você economiza R$ {{ savings.toFixed(2).replace('.', ',') }}</span>
          </div>
          <div class="pdp2-pix" v-if="hasPixDiscount">
            <img src="https://upload.wikimedia.org/wikipedia/commons/thumb/5/50/Pix_%28Brazil%29_logo.svg/3840px-Pix_%28Brazil%29_logo.svg.png" alt="Pix" class="pdp2-pix-logo" />
            <span>R$ {{ pixTotal }} <strong>{{ pixDiscountPercent }}% OFF no Pix</strong></span>
          </div>
          <div class="pdp2-parcel" v-if="total > 30">
            ou {{ maxInstallments }}× R$ {{ installment }} sem juros
          </div>
          <div class="pdp2-unit-price">≈ R$ {{ (total / qtyVal).toFixed(2).replace('.', ',') }} por unidade</div>
        </div>
        <div class="pdp2-prices" v-else>
          <div v-if="hasPromo" class="pdp2-original">R$ {{ originalTotal }}</div>
          <div v-else class="pdp2-from-label">A partir de</div>
          <div class="pdp2-main-price">
            R$ <strong>{{ product.from }}</strong>
            <span v-if="hasPromo" class="pdp2-savings">você economiza R$ {{ savings.toFixed(2).replace('.', ',') }}</span>
          </div>
          <div class="pdp2-pix" v-if="hasPixDiscount">
            <img src="https://upload.wikimedia.org/wikipedia/commons/thumb/5/50/Pix_%28Brazil%29_logo.svg/3840px-Pix_%28Brazil%29_logo.svg.png" alt="Pix" class="pdp2-pix-logo" />
            <span><strong>{{ pixDiscountPercent }}% OFF no Pix</strong></span>
          </div>
          <div class="pdp2-parcel" v-if="asNumberPdp(product.from) > 30">
            ou {{ maxInstallments }}× R$ {{ (asNumberPdp(product.from) / maxInstallments).toFixed(2).replace('.', ',') }} sem juros
          </div>
        </div>

        <div class="pdp2-divider"></div>

        <!-- Opções -->
        <template v-if="hasOptions">
          <div class="pdp2-opt-group">
            <div class="pdp2-opt-label">Tamanho: <strong>{{ product.sizes[sizeIdx] }}</strong></div>
            <div class="pdp2-opts">
              <button v-for="(s,i) in product.sizes" :key="i"
                class="pdp2-opt" :class="{active: sizeIdx===i}" @click="sizeIdx=i">{{ s }}</button>
            </div>
          </div>

          <div class="pdp2-opt-group">
            <div class="pdp2-opt-label">Material: <strong>{{ product.papers[paperIdx] }}</strong></div>
            <div class="pdp2-opts">
              <button v-for="(p,i) in product.papers" :key="i"
                class="pdp2-opt" :class="{active: paperIdx===i}" @click="paperIdx=i">{{ p }}</button>
            </div>
          </div>

          <div class="pdp2-opt-group">
            <div class="pdp2-opt-label">Acabamento: <strong>{{ product.finishes[finishIdx] }}</strong></div>
            <div class="pdp2-opts">
              <button v-for="(f,i) in product.finishes" :key="i"
                class="pdp2-opt" :class="{active: finishIdx===i}" @click="finishIdx=i">{{ f }}</button>
            </div>
          </div>

          <div class="pdp2-opt-group">
            <div class="pdp2-opt-label">Quantidade:</div>
            <div class="pdp2-qty">
              <button class="pdp2-qty-btn" @click="decQty">−</button>
              <input class="pdp2-qty-input" type="number"
                :min="product.qtyMin" :max="product.qtyMax" :step="product.qtyStep" :value="qtyVal"
                @change="qty = Math.min(product.qtyMax, Math.max(product.qtyMin, Number($event.target.value)))" />
              <button class="pdp2-qty-btn" @click="incQty">+</button>
              <span class="pdp2-qty-hint">mín {{ product.qtyMin.toLocaleString('pt-BR') }} · máx {{ product.qtyMax.toLocaleString('pt-BR') }}</span>
            </div>
          </div>
        </template>

        <!-- Tabs descrição -->
        <div class="pdp2-tabs">
          <button :class="{active: descTab==='detalhes'}" @click="descTab='detalhes'">Detalhes</button>
          <button :class="{active: descTab==='specs'}" @click="descTab='specs'">Especificações</button>
          <button :class="{active: descTab==='reviews'}" @click="descTab='reviews'">
            Avaliações <span v-if="reviews.length" class="pdp2-tab-count">{{ reviews.length }}</span>
          </button>
        </div>

        <div class="pdp2-desc-block">
          <template v-if="descTab==='detalhes'">
            <!-- Resumo curto (shortDescription) — exibido nas abas como overview.
                 A descrição completa fica em uma seção separada abaixo (igual ML/Magalu)
                 pra dar destaque + permitir mídia rica (imagens, vídeos). -->
            <p v-if="product.shortDesc" class="pdp2-desc pdp2-desc-lead">{{ product.shortDesc }}</p>
            <p v-if="!product.shortDesc" class="pdp2-desc pdp2-desc-empty">
              {{ product.longDesc ? 'Veja a descrição completa abaixo.' : 'Sem descrição cadastrada.' }}
            </p>
          </template>
          <template v-else-if="descTab==='specs'">
            <ul class="pdp2-specs" v-if="hasOptions">
              <li><strong>Tamanhos:</strong> {{ product.sizes.join(', ') }}</li>
              <li><strong>Materiais:</strong> {{ product.papers.join(', ') }}</li>
              <li><strong>Acabamentos:</strong> {{ product.finishes.join(', ') }}</li>
              <li><strong>Qtd. mínima:</strong> {{ product.qtyMin.toLocaleString('pt-BR') }} un</li>
              <li><strong>Qtd. máxima:</strong> {{ product.qtyMax.toLocaleString('pt-BR') }} un</li>
            </ul>
            <p class="pdp2-desc" v-else>Consulte-nos pelo WhatsApp para especificações completas.</p>
          </template>
          <template v-else-if="descTab==='reviews'">
            <div v-if="reviewsLoading" class="pdp2-rev-loading">Carregando avaliações…</div>
            <div v-else-if="!reviews.length" class="pdp2-rev-empty">
              <p>Esse produto ainda não tem avaliações.</p>
              <p class="pdp2-rev-empty-sub">Seja o primeiro a comprar e avaliar!</p>
            </div>
            <div v-else class="pdp2-reviews">
              <article v-for="r in reviews" :key="r.id" class="pdp2-rev">
                <header class="pdp2-rev-head">
                  <span class="pdp2-rev-stars">{{ '★★★★★'.slice(0, r.rating) }}<span class="pdp2-rev-stars-empty">{{ '★★★★★'.slice(r.rating) }}</span></span>
                  <span class="pdp2-rev-author">{{ r.customerName }}</span>
                  <span class="pdp2-rev-date">{{ new Date(r.createdAt).toLocaleDateString('pt-BR', { day:'numeric', month:'short', year:'numeric' }) }}</span>
                </header>
                <h4 v-if="r.title" class="pdp2-rev-title">{{ r.title }}</h4>
                <p v-if="r.comment" class="pdp2-rev-comment">{{ r.comment }}</p>
                <div v-if="r.photos?.length" class="pdp2-rev-photos">
                  <img v-for="(p, i) in r.photos" :key="i" :src="p" alt="" />
                </div>
              </article>

              <!-- Carregar mais avaliações -->
              <div v-if="reviewsHasMore" style="text-align:center;padding:18px 0">
                <button class="btn-primary" :disabled="reviewsLoading" @click="loadMoreReviews"
                  style="display:inline-flex;width:auto;padding:12px 24px">
                  {{ reviewsLoading ? 'Carregando…' : `— VER MAIS (${reviewsTotal - reviews.length}) —` }}
                </button>
              </div>
            </div>
          </template>
        </div>
      </div>

      <!-- COL 3: Sidebar de compra -->
      <div class="pdp2-sidebar">
        <div class="pdp2-sidebar-card">
          <!-- Calculadora de frete inline — auto-calcula ao completar CEP,
               opções clicáveis (radio), pré-seleciona a mais barata. -->
          <div class="pdp2-ship">
            <div class="pdp2-ship-head">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="1" y="3" width="15" height="13"/><polygon points="16 8 20 8 23 11 23 16 16 16 16 8"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/></svg>
              <strong>Calcular frete e prazo</strong>
            </div>
            <div class="pdp2-ship-row">
              <input
                :value="shipCep"
                @input="onShipCepInput"
                @keydown.enter.prevent="calcShippingPdp"
                type="text"
                inputmode="numeric"
                placeholder="00000-000"
                maxlength="9"
                class="pdp2-ship-input"
              />
              <button type="button" class="pdp2-ship-btn" :disabled="shipLoading" @click="calcShippingPdp">
                <span v-if="!shipLoading">Calcular</span>
                <span v-else class="pdp2-ship-spin"></span>
              </button>
            </div>
            <a href="https://buscacepinter.correios.com.br/app/endereco/index.php" target="_blank" rel="noopener" class="pdp2-ship-help">Não sei o CEP</a>

            <div v-if="shipError" class="pdp2-ship-err">{{ shipError }}</div>

            <!-- Opções de frete — clicáveis, com radio behavior. Mais barata pré-selecionada. -->
            <ul v-if="shipOptions.length" class="pdp2-ship-list">
              <li
                v-for="opt in shipOptions"
                :key="opt.id || opt.name"
                class="pdp2-ship-opt"
                :class="{ selected: selectedShip && (selectedShip.id || selectedShip.name) === (opt.id || opt.name) }"
                role="button"
                :aria-pressed="selectedShip && (selectedShip.id || selectedShip.name) === (opt.id || opt.name)"
                @click="selectShipping(opt)"
              >
                <span class="pdp2-ship-opt-radio" aria-hidden="true"></span>
                <div class="pdp2-ship-opt-info">
                  <span class="pdp2-ship-opt-name">{{ opt.carrier ? `${opt.carrier} · ${opt.name}` : opt.name }}</span>
                  <span class="pdp2-ship-opt-eta">{{ opt.deliveryDays || opt.eta || '—' }} dia(s) úteis</span>
                </div>
                <strong class="pdp2-ship-opt-price">R$ {{ Number(opt.price).toFixed(2).replace('.', ',') }}</strong>
              </li>
            </ul>

            <!-- Total com frete — só aparece quando o cliente tem opção selecionada -->
            <div v-if="selectedShip" class="pdp2-ship-total">
              <div class="pdp2-ship-total-row">
                <span>Produto</span>
                <span>R$ {{ productCurrentTotal.toFixed(2).replace('.', ',') }}</span>
              </div>
              <div class="pdp2-ship-total-row">
                <span>Frete · {{ selectedShip.name }}</span>
                <span>R$ {{ Number(selectedShip.price).toFixed(2).replace('.', ',') }}</span>
              </div>
              <div class="pdp2-ship-total-row pdp2-ship-total-final">
                <strong>Total</strong>
                <strong>R$ {{ totalWithShipping.toFixed(2).replace('.', ',') }}</strong>
              </div>
            </div>
          </div>

          <!-- Prazo de produção (gráfica) -->
          <div class="pdp2-delivery" v-if="deliveryDaysCount > 0">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#22863a" stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg>
            Pronto até <strong>{{ deliveryDate }}</strong> ({{ deliveryDays }})
          </div>

          <div class="pdp2-sidebar-divider"></div>

          <!-- Preço resumido -->
          <div class="pdp2-sidebar-price" v-if="hasOptions">
            <div style="font-size:13px;color:var(--muted);margin-bottom:4px">Total estimado</div>
            <div class="pdp2-sb-total">R$ {{ totalFmt.main }}<span>,{{ totalFmt.cents }}</span></div>
            <div class="pdp2-sb-pix">
              <img src="https://upload.wikimedia.org/wikipedia/commons/thumb/5/50/Pix_%28Brazil%29_logo.svg/3840px-Pix_%28Brazil%29_logo.svg.png" alt="Pix" style="width:22px;height:13px;object-fit:contain" />
              R$ {{ pixTotal }} no Pix
            </div>
          </div>

          <!-- CTAs — desabilitados quando esgotado (regra storeConfig.blockOutOfStock).
               WhatsApp continua liberado pra cliente perguntar se há previsão. -->
          <button class="pdp2-cta-buy" :disabled="outOfStock" @click="buyNow">
            <span v-if="outOfStock">Produto esgotado</span>
            <span v-else>Comprar agora</span>
          </button>
          <button v-if="hasOptions && !outOfStock" class="pdp2-cta-cart" @click="handleAddToCart">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>
            Adicionar à sacola
          </button>
          <button class="pdp2-cta-whats" @click="sendWhatsApp">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z"/><path d="M12 0C5.373 0 0 5.373 0 12c0 2.125.555 4.122 1.528 5.855L0 24l6.335-1.508A11.95 11.95 0 0 0 12 24c6.627 0 12-5.373 12-12S18.627 0 12 0zm0 21.818a9.818 9.818 0 0 1-5.007-1.371l-.36-.214-3.727.977.995-3.634-.234-.374A9.818 9.818 0 0 1 2.182 12C2.182 6.57 6.57 2.182 12 2.182c5.43 0 9.818 4.388 9.818 9.818 0 5.43-4.388 9.818-9.818 9.818z"/></svg>
            Pedir pelo WhatsApp
          </button>

          <div class="pdp2-sidebar-divider"></div>

          <!-- Garantias / benefícios — texto genérico de ecommerce, válido pra qualquer loja -->
          <div class="pdp2-guarantees">
            <div class="pdp2-guarantee">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#22863a" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
              Compra com garantia
            </div>
            <div class="pdp2-guarantee">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#22863a" stroke-width="2"><rect x="1" y="3" width="15" height="13"/><polygon points="16 8 20 8 23 11 23 16 16 16 16 8"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/></svg>
              Entrega para todo o Brasil
            </div>
            <div class="pdp2-guarantee">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#22863a" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
              Suporte rápido pelo WhatsApp
            </div>
          </div>

          <div class="pdp2-sidebar-divider"></div>

          <!-- Selos de segurança -->
          <div class="pdp2-seals">
            <div class="pdp2-seal">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
              Compra 100% segura
            </div>
            <div class="pdp2-seal">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
              Dados protegidos
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Descrição completa do produto — seção dedicada (igual ML/Magalu) com
         suporte a HTML rico (parágrafos, imagens, vídeos do YouTube). O HTML
         é sanitizado via `sanitizeProduct` antes de renderizar — só permite
         tags semânticas + img + iframe de domínios trusted (YouTube/Vimeo). -->
    <section v-if="product.longDesc" class="pdp2-fulldesc">
      <h2 class="pdp2-fulldesc-title">Descrição do produto</h2>
      <div class="pdp2-fulldesc-content" v-html="sanitizedLongDesc"></div>
    </section>

    <!-- Depoimentos — agora reviews reais. Some quando não há nenhum. -->
    <div v-if="featuredReviews.length" class="pdp2-dep-section">
      <div class="pdp2-related-title">O que nossos clientes dizem</div>
      <div class="pdp2-dep-grid">
        <div v-for="(r, i) in featuredReviews" :key="r.id" class="pdp2-dep-card">
          <div class="pdp2-dep-stars">
            {{ '★★★★★'.slice(0, r.rating) }}<span class="pdp2-dep-stars-empty">{{ '★★★★★'.slice(r.rating) }}</span>
          </div>
          <p class="pdp2-dep-text">"{{ r.comment }}"</p>
          <div class="pdp2-dep-author">
            <div class="pdp2-dep-avatar" :class="reviewInk(i)">{{ (r.customerName || '?')[0] }}</div>
            <div>
              <div class="pdp2-dep-name">{{ r.customerName }}</div>
              <div class="pdp2-dep-cargo" v-if="r.productName">comprou {{ r.productName }}</div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Visto recentemente — só aparece se há histórico além do produto atual -->
    <RecentlyViewed :exclude-id="product.id" />

    <!-- Relacionados -->
    <div v-if="related.length" class="pdp2-related">
      <div class="pdp2-related-title">Você também pode gostar</div>
      <div class="shop-grid" style="padding:0 0 32px">
        <div v-for="s in related" :key="s.id" class="shop-card" @click="router.push(`/produto/${s.id}`)">
          <div class="shop-card-img">
            <div class="shop-card-photo" v-lazy-bg="s.img"></div>
            <span v-if="relatedHasPromo(s)" class="shop-card-badge shop-card-badge-promo">{{ relatedPromoPercent(s) }}% OFF</span>
            <span v-else-if="s.tag" class="shop-card-badge" :class="s.tagColor">{{ s.tag }}</span>
          </div>
          <div class="shop-card-body">
            <div class="shop-card-name">{{ s.name }}</div>
            <div v-if="contact.storeName" class="shop-card-brand">{{ contact.storeName }}</div>
            <div v-if="s.reviewCount > 0" class="shop-card-rating">
              <span class="scard-stars">{{ '★★★★★'.slice(0, Math.round(s.rating || 5)) }}<span class="scard-stars-empty">{{ '★★★★★'.slice(Math.round(s.rating || 5)) }}</span></span>
              <span class="scard-rcount">{{ (s.rating || 0).toFixed(1) }}</span>
              <span class="scard-rcount-num">({{ s.reviewCount }})</span>
            </div>
            <div class="shop-card-prices">
              <div v-if="relatedHasPromo(s)" class="scard-original">R$ {{ Number(s.originalPrice).toFixed(2).replace('.', ',') }}</div>
              <div class="scard-main">R$ <strong>{{ s.from }}</strong></div>
              <div v-if="s.pixDiscountPercent > 0" class="scard-pix">
                <img src="https://upload.wikimedia.org/wikipedia/commons/thumb/5/50/Pix_%28Brazil%29_logo.svg/3840px-Pix_%28Brazil%29_logo.svg.png" alt="Pix" class="scard-pix-logo" />
                {{ s.pixDiscountPercent }}% OFF no Pix
              </div>
            </div>
            <div class="scard-delivery">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14M12 5l7 7-7 7"/></svg>
              Frete calculado no checkout
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Sticky CTA mobile — barra fixa no bottom em telas pequenas.
         Só aparece quando o usuário rolou pra baixo do CTA original (sidebar
         de compra fica fora da viewport no mobile). Garante que o botão
         "Comprar" esteja sempre acessível com 1 toque. -->
    <Teleport to="body">
      <div v-if="product" class="pdp2-sticky-cta">
        <div class="pdp2-sticky-info">
          <div class="pdp2-sticky-name">{{ product.name }}</div>
          <div class="pdp2-sticky-price">
            <span v-if="hasOptions">R$ <strong>{{ totalFmt.main }}</strong>,{{ totalFmt.cents }}</span>
            <span v-else>R$ <strong>{{ product.from }}</strong></span>
          </div>
        </div>
        <button
          class="pdp2-sticky-btn"
          :disabled="outOfStock"
          @click="buyNow"
        >
          <span v-if="outOfStock">Esgotado</span>
          <span v-else>Comprar</span>
        </button>
      </div>
    </Teleport>
  </template>
</div>
</template>
