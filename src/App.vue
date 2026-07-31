<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { useRoute } from 'vue-router'
import Header from './components/Header.vue'
import Footer from './components/Footer.vue'
import CartDrawer from './components/CartDrawer.vue'
import CookieBanner from './components/CookieBanner.vue'
import PromoBanner from './components/PromoBanner.vue'
import { toast } from './store.js'
import { content, isOpenNow } from './stores/content.js'
const contact = content.config

const route = useRoute()
const scrolled = ref(false)
const onScroll = () => { scrolled.value = window.scrollY > 400 }
onMounted(() => window.addEventListener('scroll', onScroll, { passive: true }))
onUnmounted(() => window.removeEventListener('scroll', onScroll))
const toTop = () => window.scrollTo({ top: 0, behavior: 'smooth' })

// ── Modo férias ─────────────────────────────────────────────────────────────
const vacationReturnsLabel = computed(() => {
  const iso = content.vacation.returnsAt
  if (!iso) return ''
  try {
    const d = new Date(iso + 'T00:00:00')
    return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
  } catch { return '' }
})
</script>

<template>
  <!-- Banner sticky de modo férias — aparece em todas as páginas quando ativo -->
  <div v-if="content.vacation.enabled"
       class="vacation-banner">
    <div class="vacation-banner__inner">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
        <path d="M3 10h18M3 10l1 11h16l1-11M3 10V7a2 2 0 012-2h14a2 2 0 012 2v3M9 7V5a2 2 0 012-2h2a2 2 0 012 2v2"/>
      </svg>
      <div class="vacation-banner__text">
        <strong>Loja em modo férias</strong>
        <span v-if="content.vacation.message"> · {{ content.vacation.message }}</span>
        <span v-if="vacationReturnsLabel"> · Voltamos em {{ vacationReturnsLabel }}</span>
      </div>
    </div>
  </div>

  <PromoBanner />
  <Header />
  <main>
    <router-view v-slot="{ Component }">
      <transition name="fade" mode="out-in">
        <component :is="Component" :key="route.path" />
      </transition>
    </router-view>
  </main>
  <Footer />
  <CartDrawer />
  <CookieBanner />
  <div class="toast" :class="{show: toast.visible}">{{ toast.msg }}</div>

  <button class="backtotop" :class="{show: scrolled}" @click="toTop" aria-label="Voltar ao topo">
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M18 15l-6-6-6 6"/></svg>
  </button>

  <!-- Botões flutuantes — só aparecem quando configurados em ERP → Ecommerce → Configurações -->
  <a
    v-if="contact.instagramUrl"
    class="ig-fab"
    :href="contact.instagramUrl"
    target="_blank" rel="noopener"
    aria-label="Instagram"
  >
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="2" y="2" width="20" height="20" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1.2" fill="currentColor" stroke="none"/></svg>
  </a>

  <a
    v-if="contact.whatsapp"
    class="wa-fab"
    :class="{ 'wa-fab--online': isOpenNow }"
    :href="`https://wa.me/${contact.whatsapp}?text=${encodeURIComponent('Olá! Vim pelo site e gostaria de um orçamento.')}`"
    target="_blank"
    rel="noopener"
    :aria-label="isOpenNow ? 'WhatsApp — online agora' : 'WhatsApp'"
    :title="isOpenNow ? 'Online agora · resposta rápida' : 'Envie sua mensagem'"
  >
    <svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/></svg>
    <!-- Pulsa um pontinho verde quando online — feedback visual sutil de que tem alguém atendendo agora -->
    <span v-if="isOpenNow" class="wa-fab__online-dot" aria-hidden="true"></span>
  </a>
</template>

<style scoped>
.vacation-banner {
  position: sticky;
  top: 0;
  z-index: 60;
  background: linear-gradient(90deg, #f59e0b, #f97316);
  color: white;
  padding: 0.5rem 1rem;
  font-size: 0.8125rem;
  line-height: 1.3;
  box-shadow: 0 1px 0 rgba(0,0,0,0.1);
}
.vacation-banner__inner {
  max-width: 1280px;
  margin: 0 auto;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.625rem;
  text-align: center;
  flex-wrap: wrap;
}
.vacation-banner__text {
  font-weight: 400;
}
.vacation-banner__text strong {
  font-weight: 600;
}
</style>

