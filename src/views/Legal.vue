<script setup>
/**
 * Legal.vue — renderiza Política de Troca, Privacidade ou Termos de Uso.
 *
 * Conteúdo vem do banco (SiteContent.legal) e é editado pelo admin no ERP em
 * Ecommerce → Conteúdo do site → Páginas legais. A prop `kind` é injetada
 * pela rota (returns | privacy | terms) e decide qual sub-objeto exibir.
 *
 * O body é HTML, sanitizado com sanitizeRich (mesmo preset usado em blog/sobre)
 * antes de ir pro v-html — admin malicioso não consegue injetar <script>.
 */
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { useRoute } from 'vue-router'
import { apiGetSiteContent } from '../api.js'
import { sanitizeRich } from '../utils/sanitize.ts'
import { setMeta, setCanonical } from '../utils/seo.js'

const props = defineProps({
  kind: { type: String, required: true },  // 'returns' | 'privacy' | 'terms'
})

const route = useRoute()
const loading = ref(true)
const legal = ref(null)

// Fallbacks de UI quando o admin ainda não preencheu — não quebra a navegação,
// só mostra um aviso amigável. Cada kind tem um título default.
const FALLBACK_TITLES = {
  returns: 'Política de Troca e Devolução',
  privacy: 'Política de Privacidade',
  terms:   'Termos de Uso',
}

const page = computed(() => {
  const data = legal.value?.[props.kind] || {}
  const title = data.title || FALLBACK_TITLES[props.kind] || 'Página legal'
  const body  = data.body  || ''
  return { title, body }
})

const safeBody = computed(() => sanitizeRich(page.value.body))

async function load() {
  loading.value = true
  try {
    const data = await apiGetSiteContent()
    legal.value = data?.legal || {}
  } finally {
    loading.value = false
  }
}

// SEO — meta description e canonical específicos por página legal.
function applySeo() {
  const desc = page.value.body
    ? page.value.body.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160)
    : ''
  setMeta('description', desc)
  setMeta('og:title', page.value.title)
  setMeta('og:type', 'article')
  if (desc) setMeta('og:description', desc)
  setCanonical(`${window.location.origin}${route.path}`)
}

watch(() => page.value.title, () => {
  if (!loading.value) applySeo()
}, { immediate: false })

onMounted(async () => {
  await load()
  applySeo()
})

onUnmounted(() => {
  // Limpa só o que injetamos especificamente (o canonical fica útil pra próxima rota)
})
</script>

<template>
  <main class="legal-wrap">
    <article class="legal-card">
      <header class="legal-head">
        <p class="legal-eyebrow">Documento da loja</p>
        <h1 class="legal-title">{{ page.title }}</h1>
      </header>

      <div v-if="loading" class="legal-loading">
        <div class="legal-spinner"></div>
        <p>Carregando…</p>
      </div>

      <div v-else-if="!page.body" class="legal-empty">
        <p>
          Este documento ainda não foi publicado.
          <a href="/contato">Entre em contato</a> com a loja para mais informações.
        </p>
      </div>

      <div v-else class="legal-body" v-html="safeBody"></div>

      <footer class="legal-foot">
        <a href="/">← Voltar para a loja</a>
      </footer>
    </article>
  </main>
</template>

<style scoped>
.legal-wrap{max-width:840px;margin:0 auto;padding:48px 24px 80px}
.legal-card{background:var(--paper);border:1.5px solid var(--line);box-shadow:6px 6px 0 var(--line);padding:48px 56px}
.legal-head{padding-bottom:24px;margin-bottom:32px;border-bottom:1.5px solid var(--line)}
.legal-eyebrow{font-size:12px;color:#64748b;text-transform:uppercase;letter-spacing:.08em;margin:0 0 8px}
.legal-title{font-size:28px;font-weight:700;color:var(--ink);margin:0;line-height:1.2}
.legal-loading{padding:48px 0;text-align:center;color:#64748b;font-size:14px}
.legal-spinner{width:24px;height:24px;border:2px solid #e2e8f0;border-top-color:var(--ink);border-radius:50%;margin:0 auto 12px;animation:spin 1s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}
.legal-empty{padding:48px 0;text-align:center;color:#64748b;font-size:14px}
.legal-empty a{color:var(--ink);text-decoration:underline;text-underline-offset:3px}
/* Tipografia do conteúdo — replica padrão de páginas longas (blog, sobre) */
.legal-body{font-size:15px;line-height:1.7;color:#334155}
.legal-body :deep(h2){font-size:22px;font-weight:700;color:var(--ink);margin:32px 0 12px;line-height:1.3}
.legal-body :deep(h3){font-size:17px;font-weight:600;color:var(--ink);margin:24px 0 10px}
.legal-body :deep(h4){font-size:15px;font-weight:600;color:var(--ink);margin:20px 0 8px}
.legal-body :deep(p){margin:0 0 14px}
.legal-body :deep(ul),.legal-body :deep(ol){margin:0 0 14px;padding-left:24px}
.legal-body :deep(li){margin-bottom:6px}
.legal-body :deep(a){color:var(--ink);text-decoration:underline;text-underline-offset:3px;font-weight:500}
.legal-body :deep(strong){color:var(--ink);font-weight:600}
.legal-body :deep(blockquote){border-left:3px solid var(--ink);padding-left:16px;margin:18px 0;color:#475569;font-style:italic}
.legal-body :deep(hr){border:none;border-top:1px solid var(--line);margin:24px 0}
.legal-foot{margin-top:48px;padding-top:24px;border-top:1.5px solid var(--line)}
.legal-foot a{font-size:14px;color:#64748b;text-decoration:none}
.legal-foot a:hover{color:var(--ink);text-decoration:underline}

@media (max-width:640px){
  .legal-wrap{padding:24px 16px 64px}
  .legal-card{padding:28px 20px;box-shadow:4px 4px 0 var(--line)}
  .legal-title{font-size:22px}
  .legal-body{font-size:14px}
  .legal-body :deep(h2){font-size:18px}
}
</style>
