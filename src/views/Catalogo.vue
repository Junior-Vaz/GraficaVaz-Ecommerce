<script setup>
import { ref, computed, watch, onMounted } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { toggleWishlist, isWished, wishlist } from '../store.js'
import { apiGetProducts, apiGetCategories } from '../api.js'
import { content } from '../stores/content.js'
import RecentlyViewed from '../components/RecentlyViewed.vue'

// Helper: produto está esgotado pela regra "Bloquear venda quando estoque zero"?
// Quando blockOutOfStock for false na config da loja, sempre retorna false.
function isOutOfStock(s) {
  if (!content.rules.blockOutOfStock) return false
  const n = Number(s?.stock ?? 0)
  return !(n > 0)
}

// Promoção real (só vale se admin cadastrou originalPrice > preço atual)
function hasPromo(s) {
  const orig = Number(s?.originalPrice || 0)
  const cur  = parseFloat(String(s?.from || '0').replace(',', '.'))
  return orig > cur && cur > 0
}
// % de desconto da promoção (arredondado)
function promoPercent(s) {
  if (!hasPromo(s)) return 0
  const orig = Number(s.originalPrice)
  const cur  = parseFloat(String(s.from).replace(',', '.'))
  return Math.round(((orig - cur) / orig) * 100)
}

// Número máximo de parcelas — bate com Checkout/MP Brick (12×).
const maxInstallments = 12

// Helpers de formato pra usar no template (evita escrever .replace toda hora)
function asNumber(s) {
  return parseFloat(String(s || '0').replace(',', '.'))
}
function fmtCurrency(n) {
  return Number(n || 0).toFixed(2).replace('.', ',')
}

const router = useRouter()
const route  = useRoute()

const activeCat = ref(route.query.cat || 'Todos')
const sortBy    = ref(route.query.sort || 'destaque')
const search    = ref(route.query.q || '')
const ready     = ref(false)

// Dados (preenchidos pela API)
const services   = ref([])
const categories = ref(['Todos'])

// Paginação — "Carregar mais" pra UX simples
const page       = ref(1)
const pageSize   = 24
const total      = ref(0)
const loadingMore = ref(false)
const hasMore    = computed(() => services.value.length < total.value)

// Faixa global de preço — recalculada quando os produtos são carregados
const globalMin = ref(0)
const globalMax = ref(100)
const priceMin  = ref(0)
const priceMax  = ref(100)

const toNum = (s) => parseFloat(String(s ?? '0').replace(',','.'))
const fmtBR = (n) => Number(n || 0).toFixed(2).replace('.', ',')

// Mapeia produto vindo do backend para o shape esperado pelo template
function mapBackendProduct(p) {
  const price = Number(p.unitPrice ?? 0)
  const photos = Array.isArray(p.photos) && p.photos.length ? p.photos : (p.photo ? [p.photo] : [])
  // Categoria pode vir como objeto (do detalhe) ou string (da listagem)
  const cat = typeof p.category === 'object' ? (p.category?.name || 'Outros') : (p.category || p.categoryName || 'Outros')
  return {
    id:           p.slug || String(p.id),
    productId:    Number(p.id),       // ID numérico — usado em wishlist
    slug:         p.slug || null,
    name:         p.name,
    cat,
    from:         fmtBR(price),
    img:          photos[0] || 'https://images.unsplash.com/photo-1542435503-956c469947f6?w=800&q=80',
    imgs:         photos.length ? photos : undefined,
    desc:         p.shortDescription || p.longDescription || '',
    tag:          p.tag || (p.featured ? 'Destaque' : ''),
    tagColor:     p.tagColor || 'c',
    stock:        Number(p.stock ?? 0),
    pixDiscountPercent: Number(p.pixDiscountPercent ?? 0),
    // Preço "de" — só usado quando admin cadastrou e for > unitPrice (validação no template).
    originalPrice: p.originalPrice ? Number(p.originalPrice) : null,
    unit:         p.unit || 'un',
    rating:       p.rating || null,
    reviewCount:  Number(p.reviewCount || 0),
  }
}

// Recalcula min/max globais com base nos produtos carregados
function recomputePriceRange() {
  const prices = services.value.map(s => toNum(s.from)).filter(n => !isNaN(n))
  if (!prices.length) { globalMin.value = 0; globalMax.value = 100 }
  else {
    globalMin.value = Math.floor(Math.min(...prices))
    globalMax.value = Math.max(globalMin.value + 1, Math.ceil(Math.max(...prices)))
  }
  priceMin.value = globalMin.value
  priceMax.value = globalMax.value
}

async function loadCatalog(reset = true) {
  if (reset) page.value = 1
  try {
    const filters = { page: page.value, pageSize }
    if (activeCat.value && activeCat.value !== 'Todos') filters.category = activeCat.value
    if (search.value.trim()) filters.search = search.value.trim()

    const [prodResp, catsResp] = await Promise.all([
      apiGetProducts(filters),
      reset ? apiGetCategories() : Promise.resolve(null),
    ])

    const products = Array.isArray(prodResp) ? prodResp : (prodResp?.data || [])
    total.value = prodResp?.total ?? products.length
    if (reset) services.value = products.map(mapBackendProduct)
    else       services.value = [...services.value, ...products.map(mapBackendProduct)]

    if (catsResp) {
      const cats = Array.isArray(catsResp) ? catsResp : (catsResp?.data || [])
      const names = cats.map(c => c.name).filter(Boolean)
      categories.value = ['Todos', ...names]
    }
  } catch (e) {
    console.warn('[Catalogo] API indisponível:', e.message)
    if (reset) { services.value = []; categories.value = ['Todos'] }
  } finally {
    if (reset) recomputePriceRange()
    ready.value = true
  }
}

async function loadMore() {
  if (loadingMore.value || !hasMore.value) return
  loadingMore.value = true
  page.value++
  try { await loadCatalog(false) }
  finally { loadingMore.value = false }
}

// Recarrega do zero quando muda categoria/busca (debounce no search já existe)
watch([activeCat, search], () => loadCatalog(true), { flush: 'post' })

onMounted(loadCatalog)

watch(() => route.query.cat,  (cat) => { activeCat.value = cat || 'Todos' })
watch(() => route.query.q,    (q)   => { search.value = q || '' })
watch(() => route.query.sort, (s)   => { sortBy.value = s || 'destaque' })

watch(sortBy, (s) => {
  const q = { ...route.query }
  if (s === 'destaque') delete q.sort; else q.sort = s
  router.replace({ query: q })
})

const filtered = computed(() => {
  let list = activeCat.value === 'Todos'
    ? services.value
    : services.value.filter(s => s.cat === activeCat.value)
  if (search.value.trim()) {
    const q = search.value.toLowerCase()
    list = list.filter(s =>
      s.name.toLowerCase().includes(q) ||
      (s.desc || '').toLowerCase().includes(q)
    )
  }
  list = list.filter(s => {
    const p = toNum(s.from)
    return p >= priceMin.value && p <= priceMax.value
  })
  if (sortBy.value === 'preco-asc')  return [...list].sort((a,b) => toNum(a.from) - toNum(b.from))
  if (sortBy.value === 'preco-desc') return [...list].sort((a,b) => toNum(b.from) - toNum(a.from))
  if (sortBy.value === 'nome')       return [...list].sort((a,b) => a.name.localeCompare(b.name))
  return list
})

const setCat = (c) => {
  activeCat.value = c
  router.replace({ query: c === 'Todos' ? {} : { cat: c } })
}

const catCounts = computed(() => {
  const map = {}
  for (const c of categories.value) {
    map[c] = c === 'Todos'
      ? services.value.length
      : services.value.filter(s => s.cat === c).length
  }
  return map
})

const resetPrice = () => { priceMin.value = globalMin.value; priceMax.value = globalMax.value }
const priceChanged = computed(() =>
  priceMin.value !== globalMin.value || priceMax.value !== globalMax.value
)
</script>

<template>
<div class="shop">

  <!-- SIDEBAR -->
  <aside class="shop-sidebar">
    <div class="shop-sidebar-section">
      <div class="shop-sidebar-title">Buscar</div>
      <div class="shop-search">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
        <input v-model="search" type="text" placeholder="Buscar produto…" />
      </div>
    </div>

    <div class="shop-sidebar-section">
      <div class="shop-sidebar-title">
        Faixa de preço
        <button v-if="priceChanged" class="price-reset" @click="resetPrice">Limpar</button>
      </div>
      <div class="price-range">
        <div class="price-range-vals">
          <span>R$ {{ priceMin }}</span>
          <span>R$ {{ priceMax }}</span>
        </div>
        <div class="price-range-track">
          <div class="price-range-fill" :style="{
            left: ((priceMin - globalMin)/(globalMax - globalMin)*100)+'%',
            width: ((priceMax - priceMin)/(globalMax - globalMin)*100)+'%'
          }"></div>
          <input type="range" class="price-slider" :min="globalMin" :max="globalMax" v-model.number="priceMin"
            @input="priceMin = Math.min(priceMin, priceMax - 1)" />
          <input type="range" class="price-slider" :min="globalMin" :max="globalMax" v-model.number="priceMax"
            @input="priceMax = Math.max(priceMax, priceMin + 1)" />
        </div>
      </div>
    </div>

    <div class="shop-sidebar-section">
      <div class="shop-sidebar-title">Categorias</div>
      <ul class="shop-cats">
        <li v-for="c in categories" :key="c"
          class="shop-cat"
          :class="{active: activeCat === c}"
          @click="setCat(c)"
        >
          <span>{{ c }}</span>
          <span class="shop-cat-count">{{ catCounts[c] }}</span>
        </li>
      </ul>
    </div>

    <div class="shop-sidebar-section">
      <div class="shop-sidebar-title">Formas de pagamento</div>
      <div class="shop-pay-list">
        <div class="shop-pay-item">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="1" y="4" width="22" height="16" rx="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg>
          PIX com desconto
        </div>
        <div class="shop-pay-item">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="1" y="4" width="22" height="16" rx="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg>
          Débito e crédito
        </div>
        <div class="shop-pay-item">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="1" y="4" width="22" height="16" rx="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg>
          Parcelamento em até 3×
        </div>
      </div>
    </div>

    <div class="shop-sidebar-section shop-sidebar-info">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
      <div>
        <strong>Dúvidas?</strong>
        <p>Fale pelo WhatsApp — respondemos em minutos.</p>
      </div>
    </div>
  </aside>

  <!-- MAIN -->
  <main class="shop-main">

    <!-- Toolbar -->
    <div class="shop-toolbar">
      <div class="shop-toolbar-left">
        <span class="shop-count">
          <strong>{{ filtered.length }}</strong> produto{{ filtered.length !== 1 ? 's' : '' }}
          <span v-if="activeCat !== 'Todos'"> em <em>{{ activeCat }}</em></span>
        </span>
        <button v-if="activeCat !== 'Todos' || search || priceChanged" class="shop-clear" @click="() => { setCat('Todos'); search = ''; resetPrice() }">
          × Limpar filtros
        </button>
      </div>
      <div class="shop-toolbar-right">
        <label class="shop-sort-label">Ordenar:</label>
        <select v-model="sortBy" class="shop-sort">
          <option value="destaque">Destaque</option>
          <option value="nome">Nome A–Z</option>
          <option value="preco-asc">Menor preço</option>
          <option value="preco-desc">Maior preço</option>
        </select>
      </div>
    </div>

    <!-- Skeleton -->
    <div class="shop-grid" v-if="!ready">
      <div v-for="n in 8" :key="n" class="shop-card shop-skeleton">
        <div class="skel-img"></div>
        <div class="skel-body">
          <div class="skel-line w80"></div>
          <div class="skel-line w50"></div>
          <div class="skel-line w60"></div>
          <div class="skel-line w40"></div>
        </div>
      </div>
    </div>

    <!-- Grid -->
    <div class="shop-grid" v-else-if="filtered.length">
      <div
        v-for="s in filtered" :key="s.id"
        class="shop-card"
        :class="{ 'shop-card-out': isOutOfStock(s) }"
        @click="router.push(`/produto/${s.id}`)"
      >
        <!-- Imagem -->
        <div class="shop-card-img">
          <div class="shop-card-photo" v-lazy-bg="s.img"></div>
          <span v-if="isOutOfStock(s)" class="shop-card-badge shop-card-badge-out">Esgotado</span>
          <span v-else-if="hasPromo(s)" class="shop-card-badge shop-card-badge-promo">{{ promoPercent(s) }}% OFF</span>
          <span v-else-if="s.tag" class="shop-card-badge" :class="s.tagColor">{{ s.tag }}</span>
          <button class="shop-card-wish" :class="{wished: isWished(s.productId)}" @click.stop="toggleWishlist(s.productId)" :title="isWished(s.productId) ? 'Remover dos favoritos' : 'Salvar nos favoritos'">
            <svg width="15" height="15" viewBox="0 0 24 24" :fill="isWished(s.productId) ? 'currentColor' : 'none'" stroke="currentColor" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>
          </button>
        </div>

        <!-- Corpo -->
        <div class="shop-card-body">
          <div class="shop-card-name">{{ s.name }}</div>
          <div v-if="content.config.storeName" class="shop-card-brand">{{ content.config.storeName }}</div>

          <!-- Avaliação — só aparece quando há reviews reais publicados -->
          <div v-if="s.reviewCount > 0" class="shop-card-rating">
            <span class="scard-stars">{{ '★★★★★'.slice(0, Math.round(s.rating || 5)) }}<span class="scard-stars-empty">{{ '★★★★★'.slice(Math.round(s.rating || 5)) }}</span></span>
            <span class="scard-rcount">{{ (s.rating || 0).toFixed(1) }}</span>
            <span class="scard-rcount-num">({{ s.reviewCount }})</span>
          </div>

          <!-- Preços — só mostra "de" se tem promoção REAL cadastrada (originalPrice > preço atual).
               Antes era hardcoded * 1.25 (mentira). Parcelamento agora bate com Checkout (12×). -->
          <div class="shop-card-prices">
            <div v-if="hasPromo(s)" class="scard-original">R$ {{ fmtCurrency(s.originalPrice) }}</div>
            <div class="scard-main">R$ <strong>{{ s.from }}</strong></div>
            <div class="scard-pix" v-if="s.pixDiscountPercent > 0">
              <img src="https://upload.wikimedia.org/wikipedia/commons/thumb/5/50/Pix_%28Brazil%29_logo.svg/3840px-Pix_%28Brazil%29_logo.svg.png" alt="Pix" class="scard-pix-logo" />
              {{ s.pixDiscountPercent }}% OFF no Pix
            </div>
            <div class="scard-parcel" v-if="asNumber(s.from) > 30">
              ou {{ maxInstallments }}× R$ {{ fmtCurrency(asNumber(s.from) / maxInstallments) }} sem juros
            </div>
          </div>

          <!-- Entrega -->
          <div class="scard-delivery">
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14M12 5l7 7-7 7"/></svg>
            Frete calculado no checkout
          </div>
        </div>
      </div>
    </div>

    <!-- Empty state -->
    <div v-else-if="ready" class="shop-empty">
      <div class="shop-empty-icon">∅</div>
      <p>Nenhum produto encontrado para "<strong>{{ search }}</strong>"</p>
      <button class="btn-primary" @click="() => { setCat('Todos'); search = '' }">Ver todos os produtos</button>
    </div>

    <!-- Carregar mais — paginação -->
    <div v-if="hasMore && filtered.length" class="shop-load-more">
      <button class="btn-primary" :disabled="loadingMore" @click="loadMore">
        {{ loadingMore ? 'Carregando...' : `Carregar mais (${total - services.length} restantes)` }}
      </button>
      <p class="shop-load-count">{{ services.length }} de {{ total }} produtos</p>
    </div>
    <p v-else-if="filtered.length && total > pageSize" class="shop-load-count" style="text-align:center;padding:30px 0">
      Mostrando todos os {{ total }} produtos
    </p>

    <!-- Visto recentemente — só aparece se há histórico no localStorage -->
    <RecentlyViewed />

  </main>
</div>
</template>
