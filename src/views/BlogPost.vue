<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { content } from '../stores/content.js'
import { sanitizeRich } from '../utils/sanitize'
const contact = content.config

const route  = useRoute()
const router = useRouter()

const post = ref(null)
const allPosts = ref([])
const loading = ref(true)

const BASE = import.meta.env.VITE_API_URL || ''
const TENANT_ID = import.meta.env.VITE_TENANT_ID || '1'

const loadPost = async (slug) => {
  loading.value = true
  post.value = null
  try {
    const res = await fetch(`${BASE}/api/ecommerce/blog/${encodeURIComponent(slug)}?tenantId=${TENANT_ID}`)
    if (res.ok) {
      const data = await res.json()
      post.value = { ...data, img: data.coverImage || data.cover || data.img, date: data.publishedAt || data.createdAt }
    }
  } catch {}

  // Carrega lista pra "relacionados"
  try {
    const listRes = await fetch(`${BASE}/api/ecommerce/blog?tenantId=${TENANT_ID}`)
    if (listRes.ok) {
      const list = await listRes.json()
      allPosts.value = Array.isArray(list) ? list : []
    }
  } catch {
    allPosts.value = []
  }
  loading.value = false
}

onMounted(() => loadPost(route.params.slug))
watch(() => route.params.slug, (s) => { if (s) loadPost(s) })

const related = computed(() =>
  allPosts.value.filter(p => p.slug !== post.value?.slug).slice(0, 3)
)

const fmtDate = (d) => {
  if (!d) return ''
  const date = String(d).length === 10 ? new Date(d + 'T12:00:00') : new Date(d)
  return date.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' })
}

const shareWhatsApp = () => {
  if (!post.value) return
  const msg = `Olha esse artigo: ${post.value.title} — ${window.location.href}`
  window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank')
}
</script>

<template>
<div>
  <div v-if="!post" style="text-align:center;padding:80px 40px">
    <h2>Post não encontrado</h2>
    <button class="btn-primary" style="margin-top:24px" @click="router.push('/blog')">Ver blog</button>
  </div>

  <template v-else>
    <!-- Breadcrumb -->
    <div class="pdp2-breadcrumb">
      <span @click="router.push('/')">Início</span> ›
      <span @click="router.push('/blog')">Blog</span> ›
      <span class="active">{{ post.title }}</span>
    </div>

    <!-- Featured image -->
    <div class="bpost-hero" :style="{backgroundImage:`url(${post.img})`}"></div>

    <!-- Layout -->
    <div class="bpost-layout">

      <!-- Article -->
      <article class="bpost-article">
        <div class="bpost-meta">
          <span class="bpost-cat">{{ post.category }}</span>
          <span>{{ fmtDate(post.date) }}</span>
          <span>·</span>
          <span>{{ post.readTime }} min de leitura</span>
        </div>
        <h1 class="bpost-title">{{ post.title }}</h1>
        <div class="bpost-author">Por {{ post.author }}</div>
        <div class="bpost-divider"></div>
        <div class="bpost-content" v-html="sanitizeRich(post.content)"></div>
        <div class="bpost-share">
          <span>Compartilhar:</span>
          <button class="bpost-share-wa" @click="shareWhatsApp">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z"/><path d="M12 0C5.373 0 0 5.373 0 12c0 2.125.555 4.122 1.528 5.855L0 24l6.335-1.508A11.95 11.95 0 0 0 12 24c6.627 0 12-5.373 12-12S18.627 0 12 0zm0 21.818a9.818 9.818 0 0 1-5.007-1.371l-.36-.214-3.727.977.995-3.634-.234-.374A9.818 9.818 0 0 1 2.182 12C2.182 6.57 6.57 2.182 12 2.182c5.43 0 9.818 4.388 9.818 9.818 0 5.43-4.388 9.818-9.818 9.818z"/></svg>
            Compartilhar no WhatsApp
          </button>
        </div>
      </article>

      <!-- Sidebar -->
      <aside class="bpost-sidebar">
        <div class="bpost-sb-cta">
          <div class="bpost-sb-cta-title">Precisa imprimir?</div>
          <p>Fale com a gente pelo WhatsApp e receba um orçamento em minutos.</p>
          <a
            :href="`https://wa.me/${contact.whatsapp}?text=${encodeURIComponent('Olá! Vi o blog e gostaria de um orçamento.')}`"
            target="_blank" rel="noopener"
            class="bpost-sb-wa"
          >Pedir orçamento →</a>
        </div>

        <div class="bpost-sb-related">
          <div class="bpost-sb-title">Leia também</div>
          <div
            v-for="r in related" :key="r.slug"
            class="bpost-sb-item"
            @click="router.push(`/blog/${r.slug}`)"
          >
            <div class="bpost-sb-item-img" :style="{backgroundImage:`url(${r.img})`}"></div>
            <div>
              <div class="bpost-sb-item-title">{{ r.title }}</div>
              <div class="bpost-sb-item-meta">{{ r.readTime }} min de leitura</div>
            </div>
          </div>
        </div>
      </aside>

    </div>
  </template>
</div>
</template>
