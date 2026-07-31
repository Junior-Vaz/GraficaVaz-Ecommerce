<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { inkColor } from '../utils/colors.js'
import { content } from '../stores/content.js'
import { apiGetProducts, apiGetFeaturedReviews, apiGetCategories } from '../api.js'
import { sanitizeIcon, sanitizeRich } from '../utils/sanitize'

const router = useRouter()

// Últimos posts do blog — vem do backend
const latestPosts = ref([])
const BASE = import.meta.env.VITE_API_URL || ''
const TENANT_ID = import.meta.env.VITE_TENANT_ID || '1'

async function loadLatestPosts() {
  try {
    const res = await fetch(`${BASE}/api/ecommerce/blog?tenantId=${TENANT_ID}`)
    if (!res.ok) { latestPosts.value = []; return }
    const list = await res.json()
    const posts = Array.isArray(list) ? list : []
    latestPosts.value = posts.slice(0, 3).map(p => ({
      ...p,
      date: p.publishedAt || p.createdAt || p.date,
      img:  p.coverImage  || p.cover || p.img,
    }))
  } catch {
    latestPosts.value = []
  }
}

const fmtDate = (d) => {
  if (!d) return ''
  const date = String(d).length === 10 ? new Date(d + 'T12:00:00') : new Date(d)
  return date.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' })
}

// Produtos reais do backend
const services = ref([])
const featured = computed(() => services.value.filter(s => s.tagColor === 'y').slice(0, 4))

const fmtBR = (n) => Number(n || 0).toFixed(2).replace('.', ',')
function mapBackendProduct(p) {
  const photos = Array.isArray(p.photos) && p.photos.length ? p.photos : []
  return {
    id:       p.slug || String(p.id),
    name:     p.name,
    cat:      p.category?.name || 'Outros',
    from:     fmtBR(p.unitPrice),
    img:      photos[0] || 'https://images.unsplash.com/photo-1542435503-956c469947f6?w=800&q=80',
    desc:     p.shortDescription || '',
    tag:      p.tag || (p.featured ? 'Destaque' : ''),
    tagColor: p.tagColor || 'c',
    ink:      'c',
  }
}
// Categorias em destaque na home — só as que têm storeIcon cadastrado
const cats = ref([])
async function loadCategories() {
  try {
    const data = await apiGetCategories()
    const list = Array.isArray(data) ? data : []
    cats.value = list
      .filter(c => c.storeIcon)            // só com ícone configurado
      .map(c => ({
        label: c.name,
        icon:  c.storeIcon,
        color: c.color,
        from:  c.from || '',
      }))
  } catch { cats.value = [] }
}

// Reviews em destaque (substituem depoimentos hardcoded na seção "O que nossos clientes dizem")
const reviews = ref([])
async function loadReviews() {
  try {
    const data = await apiGetFeaturedReviews(6)
    reviews.value = Array.isArray(data) ? data : []
  } catch { reviews.value = [] }
}

onMounted(async () => {
  try {
    const resp = await apiGetProducts()
    const list = Array.isArray(resp) ? resp : (resp?.data || [])
    services.value = list.map(mapBackendProduct)
  } catch { services.value = [] }
  loadLatestPosts()
  loadReviews()
  loadCategories()
})

const slides = computed(() => content.slides)
// Cor do "ink" do depoimento — distribui as cores CMYK em rotação pelos reviews
const inkRotation = ['c', 'm', 'y', 'k']
const reviewInk = (idx) => inkRotation[idx % inkRotation.length]

const heroIdx = ref(0)
const prev = ref(0)
const dir = ref(1) // 1 = forward, -1 = backward
const paused = ref(false)
const progressKey = ref(0)

let timer = null

const INTERVAL = 7000

const setSlide = (i) => {
  if (i === heroIdx.value) return
  dir.value = i > heroIdx.value ? 1 : -1
  prev.value = heroIdx.value
  heroIdx.value = i
  progressKey.value++
  restartTimer()
}

const next = () => setSlide((heroIdx.value + 1) % slides.value.length)
const back = () => setSlide((heroIdx.value - 1 + slides.value.length) % slides.value.length)

const restartTimer = () => {
  clearInterval(timer)
  if (!paused.value) timer = setInterval(next, INTERVAL)
}

const onPause = () => { paused.value = true; clearInterval(timer) }
const onResume = () => { paused.value = false; restartTimer() }

// Keyboard
const onKey = (e) => {
  if (e.key === 'ArrowRight') next()
  if (e.key === 'ArrowLeft') back()
}

// Touch swipe
let touchX = 0
const onTouchStart = (e) => { touchX = e.touches[0].clientX }
const onTouchEnd = (e) => {
  const dx = e.changedTouches[0].clientX - touchX
  if (Math.abs(dx) > 50) dx < 0 ? next() : back()
}

onMounted(() => {
  restartTimer()
  window.addEventListener('keydown', onKey)
})
onUnmounted(() => {
  clearInterval(timer)
  window.removeEventListener('keydown', onKey)
})
</script>

<template>
<div>
  <!-- HERO — só renderiza quando há slides cadastrados (admin → Site → Slides).
       Sem slides, mostra placeholder mínimo pra loja não ficar quebrada. -->
  <div
    v-if="slides.length > 0"
    class="hero"
    @mouseenter="onPause"
    @mouseleave="onResume"
    @touchstart.passive="onTouchStart"
    @touchend.passive="onTouchEnd"
  >
    <!-- Background image -->
    <transition name="img-fade">
      <div class="hero-img" :key="heroIdx" v-lazy-bg="slides[heroIdx].img"></div>
    </transition>
    <div class="hero-overlay"></div>

    <!-- Progress bar -->
    <div class="hero-progress" v-if="!paused">
      <div class="hero-progress-bar" :key="progressKey"></div>
    </div>

    <!-- Stamp top-right -->
    <div class="hero-stamp">{{ slides[heroIdx].stamp }}</div>

    <!-- Content -->
    <div class="hero-content">
      <div class="hero-eyebrow">
        <span class="num">N° 01</span>
        <span>Destaque da semana · {{ slides[heroIdx].tag }}</span>
      </div>

      <transition :name="dir > 0 ? 'slide-up' : 'slide-down'" mode="out-in">
        <div class="hero-title" :key="heroIdx">
          <h1>
            <span v-html="sanitizeRich(slides[heroIdx].line1)"></span>
            <em v-html="sanitizeRich(slides[heroIdx].line2)"></em>
          </h1>
        </div>
      </transition>

      <transition name="fade-soft" mode="out-in">
        <p class="hero-desc" :key="heroIdx">{{ slides[heroIdx].desc }}</p>
      </transition>

      <div class="hero-foot">
        <div class="hero-ctas">
          <RouterLink class="hero-cta" to="/catalogo">
            Fazer orçamento <span class="arr"></span>
          </RouterLink>
          <RouterLink class="hero-cta-sec" to="/catalogo">Ver catálogo</RouterLink>
        </div>

        <div class="hero-nav">
          <button class="hero-nav-btn" @click="back" aria-label="Slide anterior">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M15 18l-6-6 6-6"/></svg>
          </button>
          <div class="hero-counter">
            <span class="hc-cur">{{ String(heroIdx + 1).padStart(2, '0') }}</span>
            <span class="hc-sep">/</span>
            <span class="hc-total">{{ String(slides.length).padStart(2, '0') }}</span>
          </div>
          <button class="hero-nav-btn" @click="next" aria-label="Próximo slide">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M9 18l6-6-6-6"/></svg>
          </button>
        </div>
      </div>
    </div>

    <!-- Bottom-right overlays -->
    <transition name="tag-pop" mode="out-in">
      <div class="hero-tag" :key="heroIdx">{{ slides[heroIdx].overlayText }}</div>
    </transition>
    <div class="hero-dots">
      <i v-for="(s,i) in slides" :key="i" :class="{active: heroIdx===i}" @click="setSlide(i)"></i>
    </div>
    <transition name="fade-soft" mode="out-in">
      <div class="hero-corner" :key="heroIdx">A partir de <b>R$ {{ slides[heroIdx].from }}</b></div>
    </transition>
  </div>

  <!-- VALUE STRIP -->
  <div class="values">
    <div class="value">
      <div><div class="vn">N° 01</div><h4>Entrega em 48h</h4><p>Na maioria dos produtos · frete grátis acima de R$ 199.</p></div>
    </div>
    <div class="value">
      <div><div class="vn">N° 02</div><h4>Arte revisada</h4><p>Sangria, cor, resolução — conferimos antes de imprimir.</p></div>
    </div>
    <div class="value">
      <div><div class="vn">N° 03</div><h4>Desde 2008</h4><p>18 anos de casa · 2,4 mil clientes fiéis no Piauí.</p></div>
    </div>
    <div class="value">
      <div><div class="vn">N° 04</div><h4>PIX & cartão</h4><p>Crédito em até 3× sem juros · parcelamos pedidos maiores.</p></div>
    </div>
  </div>

  <!-- CATEGORIAS — some quando nenhuma categoria tem ícone configurado -->
  <template v-if="cats.length">
  <div class="sec-head">
    <div>
      <div class="sh-lbl">Catálogo · {{ String(cats.length).padStart(2, '0') }} {{ cats.length === 1 ? 'família' : 'famílias' }}</div>
      <h2>Escolha por <em>categoria</em></h2>
    </div>
    <RouterLink to="/catalogo" class="link">Ver catálogo completo →</RouterLink>
  </div>
  <div class="cat-grid">
    <RouterLink
      v-for="(c,i) in cats" :key="c.label"
      :to="`/catalogo?cat=${encodeURIComponent(c.label)}`"
      class="cat-tile"
    >
      <div class="ct-num">{{ String(i+1).padStart(2,'0') }} / {{ String(cats.length).padStart(2, '0') }}</div>
      <div class="ct-icon" v-html="sanitizeIcon(c.icon)"></div>
      <h4>{{ c.label }}</h4>
      <div v-if="c.from" class="ct-from">
        <span>A partir de</span>
        <b>R$ {{ c.from }}</b>
      </div>
      <svg class="ct-arrow" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M5 19 19 5M9 5h10v10"/></svg>
    </RouterLink>
  </div>
  </template>

  <!-- PROMO STRIP -->
  <div class="promo-strip">
    <div>
      <div class="ps-lbl">Novidade da casa · vestuário</div>
      <h3>Camiseta personalizada com sua arte, <em>pronta em 72 horas.</em></h3>
    </div>
    <RouterLink class="ps-cta" to="/catalogo">Pedir agora →</RouterLink>
  </div>

  <!-- PRODUTOS EM DESTAQUE -->
  <div class="sec-head">
    <div>
      <div class="sh-lbl">Mais pedidos · top 4</div>
      <h2>Pedidos da <em>semana</em></h2>
    </div>
    <RouterLink to="/catalogo" class="link">Todos os produtos →</RouterLink>
  </div>
  <div class="prod-grid">
    <RouterLink
      v-for="(s,i) in services.slice(0,4)" :key="s.name"
      :to="`/produto/${s.id}`"
      class="product"
    >
      <div class="product-head">
        <span class="product-num">N° {{ String(i+1).padStart(2,'0') }}</span>
        <span class="product-tag" :class="s.tagColor">{{ s.tag }}</span>
      </div>
      <div class="product-visual">
        <div class="pv-img" v-lazy-bg="s.img"></div>
        <span class="pv-ink" :style="{background:inkColor(s.ink)}"></span>
      </div>
      <div class="product-body">
        <span class="product-cat">{{ s.cat }}</span>
        <div class="product-name">{{ s.name }}</div>
        <div class="product-desc">{{ s.desc }}</div>
      </div>
      <div class="product-foot">
        <div><small>A partir de</small><b>R$ {{ s.from }}</b></div>
        <span class="product-cta">Pedir →</span>
      </div>
    </RouterLink>
  </div>

  <!-- BLOG (some quando não há posts publicados) -->
  <template v-if="latestPosts.length">
  <div class="sec-head">
    <div>
      <div class="sh-lbl">Blog · últimos artigos</div>
      <h2>Aprenda mais sobre <em>impressão</em></h2>
    </div>
    <RouterLink to="/blog" class="link">Ver todos os artigos →</RouterLink>
  </div>
  <div class="home-blog-grid">
    <div v-for="post in latestPosts" :key="post.slug" class="home-blog-card" @click="router.push(`/blog/${post.slug}`)">
      <div class="home-blog-img" :style="{backgroundImage:`url(${post.img})`}">
        <span v-if="post.category" class="home-blog-cat">{{ post.category }}</span>
      </div>
      <div class="home-blog-body">
        <div class="home-blog-title">{{ post.title }}</div>
        <div class="home-blog-meta">
          <span>{{ fmtDate(post.date) }}</span>
          <span v-if="post.readTime"> · {{ post.readTime }} min</span>
        </div>
      </div>
    </div>
  </div>
  </template>

  <!-- DEPOIMENTOS — agora reviews reais (some quando não há) -->
  <template v-if="reviews.length">
  <div class="sec-head">
    <div>
      <div class="sh-lbl">Clientes · o que dizem</div>
      <h2>Quem já <em>comprou</em></h2>
    </div>
    <RouterLink to="/catalogo" class="link">Ver catálogo →</RouterLink>
  </div>
  <div class="dep-grid">
    <div v-for="(r, i) in reviews" :key="r.id" class="dep-card">
      <div class="dep-ink" :style="{background: inkColor(reviewInk(i))}"></div>
      <div class="dep-stars" :title="`${r.rating}/5`">
        {{ '★★★★★'.slice(0, r.rating) }}<span class="dep-stars-empty">{{ '★★★★★'.slice(r.rating) }}</span>
      </div>
      <blockquote class="dep-quote">"{{ r.comment }}"</blockquote>
      <div class="dep-author">
        <strong>{{ r.customerName }}</strong>
        <span v-if="r.productName">comprou {{ r.productName }}</span>
      </div>
    </div>
  </div>
  </template>
</div>
</template>
