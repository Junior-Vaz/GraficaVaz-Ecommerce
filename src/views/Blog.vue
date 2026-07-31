<script setup>
import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'

const router = useRouter()
const activeCategory = ref('Todos')
const blogPosts = ref([])
const loading = ref(true)

const BASE = import.meta.env.VITE_API_URL || ''
const TENANT_ID = import.meta.env.VITE_TENANT_ID || '1'

onMounted(async () => {
  try {
    const res = await fetch(`${BASE}/api/ecommerce/blog?tenantId=${TENANT_ID}`)
    if (res.ok) {
      const data = await res.json()
      const list = Array.isArray(data) ? data : (data?.data || [])
      blogPosts.value = list.map(p => ({
        ...p,
        date: p.publishedAt || p.createdAt,
        img:  p.coverImage  || p.cover || p.img,
      }))
    } else {
      blogPosts.value = []
    }
  } catch {
    blogPosts.value = []
  } finally { loading.value = false }
})

const categories = computed(() => ['Todos', ...new Set(blogPosts.value.map(p => p.category).filter(Boolean))])

const filtered = computed(() =>
  activeCategory.value === 'Todos'
    ? blogPosts.value
    : blogPosts.value.filter(p => p.category === activeCategory.value)
)

const fmtDate = (d) => {
  if (!d) return ''
  const date = String(d).length === 10 ? new Date(d + 'T12:00:00') : new Date(d)
  return date.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' })
}
</script>

<template>
<div>
  <!-- Hero -->
  <div class="blog-hero">
    <div class="blog-hero-inner">
      <div class="blog-hero-label">Blog · Gráfica Vaz</div>
      <h1 class="blog-hero-title">Aprenda mais sobre <em>impressão</em></h1>
      <p class="blog-hero-desc">Dicas técnicas, guias práticos e inspiração para seus projetos gráficos.</p>
    </div>
  </div>

  <!-- Category filter -->
  <div class="blog-cats">
    <button
      v-for="c in categories" :key="c"
      class="blog-cat" :class="{active: activeCategory===c}"
      @click="activeCategory=c"
    >{{ c }}</button>
  </div>

  <!-- Loading -->
  <div v-if="loading" style="text-align:center;padding:80px 20px;color:var(--muted)">
    Carregando…
  </div>

  <!-- Empty state -->
  <div v-else-if="!filtered.length" style="text-align:center;padding:80px 20px">
    <div style="font-size:36px;color:var(--line-soft);margin-bottom:8px">∅</div>
    <p style="font-family:'Instrument Serif',serif;font-size:22px;color:var(--muted);margin:0">
      Ainda não há posts publicados.
    </p>
    <p style="font-size:13px;color:var(--muted);margin-top:8px">
      Volte em breve — estamos preparando conteúdo legal pra você.
    </p>
  </div>

  <!-- Grid -->
  <div v-else class="blog-grid">
    <article
      v-for="post in filtered" :key="post.slug"
      class="blog-card"
      @click="router.push(`/blog/${post.slug}`)"
    >
      <div class="blog-card-img" :style="{backgroundImage:`url(${post.img})`}">
        <span v-if="post.category" class="blog-card-cat">{{ post.category }}</span>
      </div>
      <div class="blog-card-body">
        <h2 class="blog-card-title">{{ post.title }}</h2>
        <p class="blog-card-excerpt">{{ post.excerpt }}</p>
        <div class="blog-card-meta">
          <span>{{ fmtDate(post.date) }}</span>
          <span v-if="post.readTime" class="blog-card-dot">·</span>
          <span v-if="post.readTime">{{ post.readTime }} min de leitura</span>
        </div>
      </div>
    </article>
  </div>
</div>
</template>
