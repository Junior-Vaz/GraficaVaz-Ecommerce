<script setup>
import { ref, computed, onMounted } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { content } from '../stores/content.js'
import { cart } from '../store.js'
import { apiGetProducts, apiGetCategories } from '../api.js'
import { customerAuth, isCustomerLogged } from '../stores/customer-auth.js'

const contact = content.config

const route = useRoute()
const router = useRouter()
const searchQuery = ref('')
const searchFocused = ref(false)

// Carrega catálogo real pra busca/sugestões do header
const services = ref([])
// Categorias reais (com cor cadastrada no ERP) pra menu superior
const menuCats = ref([])

onMounted(async () => {
  // Produtos pra busca
  try {
    const resp = await apiGetProducts()
    const list = Array.isArray(resp) ? resp : (resp?.data || [])
    services.value = list.map(p => ({
      id:   p.slug || String(p.id),
      name: p.name,
      cat:  p.category?.name || 'Outros',
    }))
  } catch { services.value = [] }

  // Categorias visíveis (mesma cor cadastrada no ERP)
  try {
    const resp = await apiGetCategories()
    const list = Array.isArray(resp) ? resp : (resp?.data || [])
    menuCats.value = list.map(c => ({
      label: c.name,
      color: c.color || '#94a3b8',
    }))
  } catch { menuCats.value = [] }
})

const isActive = (path) => route.path === path
const isCatActive = (label) => route.path === '/catalogo' && route.query.cat === label

const suggestions = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  if (q.length < 2) return []
  return services.value.filter(s =>
    s.name.toLowerCase().includes(q) || s.cat.toLowerCase().includes(q)
  ).slice(0, 6)
})

const doSearch = () => {
  if (searchQuery.value.trim()) {
    searchFocused.value = false
    router.push(`/catalogo?q=${encodeURIComponent(searchQuery.value.trim())}`)
  }
}

const goProduct = (s) => {
  searchFocused.value = false
  searchQuery.value = ''
  router.push(`/produto/${s.id}`)
}

const hideSuggestions = () => setTimeout(() => { searchFocused.value = false }, 150)
</script>

<template>
  <!-- ANNOUNCE -->
  <div class="announce">
    <span><span class="dot">●</span> GV · 2008—2026</span>
    <div class="announce-mid">
      <div class="announce-slides">
        <span>Arte revisada antes de imprimir</span>
        <span>Prazo de 48h na maioria dos produtos</span>
        <span class="pay-row">
          Aceitamos
          <img class="pay-icon" src="https://upload.wikimedia.org/wikipedia/commons/thumb/5/50/Pix_%28Brazil%29_logo.svg/3840px-Pix_%28Brazil%29_logo.svg.png" alt="Pix" />
          <svg class="pay-icon" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg" title="Visa"><rect width="48" height="48" rx="6" fill="#1A1F71"/><path d="M19.8 31H16.5l2.1-13h3.3L19.8 31zm11.7-12.7c-.6-.2-1.6-.5-2.9-.5-3.2 0-5.5 1.7-5.5 4.1 0 1.8 1.6 2.8 2.8 3.4 1.2.6 1.7 1 1.7 1.5 0 .8-1 1.2-2 1.2-1.3 0-2-.2-3-.7l-.4-.2-.5 2.9c.8.4 2.2.7 3.7.7 3.4 0 5.7-1.7 5.7-4.3 0-1.4-.9-2.5-2.8-3.4-1.2-.6-1.9-1-1.9-1.6 0-.5.6-1.1 1.9-1.1 1.1 0 1.9.2 2.5.5l.3.1.4-2.6zm8.2-.3h-2.5c-.8 0-1.3.2-1.7 1l-4.7 11.9h3.4l.7-1.9h4.1l.4 1.9H43L39.7 18zm-4 8.3l1.3-3.5.7 3.5h-2zm-18.4-8.3l-3.2 8.9-.3-1.7c-.6-2-2.5-4.1-4.7-5.2l2.9 11H16l4.9-13h-3.4z" fill="white"/><path d="M11.4 18H6l-.1.4c4.2 1.1 7 3.7 8.2 6.8l-1.2-6c-.2-.9-.8-1.2-1.5-1.2z" fill="#F9A533"/></svg>
          <svg class="pay-icon" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg" title="Mastercard"><rect width="48" height="48" rx="6" fill="#252525"/><circle cx="18" cy="24" r="10" fill="#EB001B"/><circle cx="30" cy="24" r="10" fill="#F79E1B"/><path d="M24 15.7a10 10 0 0 1 0 16.6A10 10 0 0 1 24 15.7z" fill="#FF5F00"/></svg>
          <svg class="pay-icon" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg" title="Elo"><rect width="48" height="48" rx="6" fill="#000"/><text x="7" y="30" font-family="Arial Black,sans-serif" font-weight="900" font-size="16" fill="#FFD000">elo</text></svg>
          Crédito até 3×
        </span>
        <span>Arte revisada antes de imprimir</span>
        <span>Prazo de 48h na maioria dos produtos</span>
      </div>
    </div>
    <span v-if="contact.address">{{ contact.address }}</span>
    <span v-else-if="contact.storeName">{{ contact.storeName }}</span>
  </div>

  <!-- HEADER -->
  <div class="header">
    <div class="header-top">
      <RouterLink class="brand" to="/">
        <!-- Logo real do tenant (Settings.logoUrl no ERP). Quando vazio, mostra
             a marca de 4 quadrados CMYK como placeholder genérico — não amarra
             a SPA a nenhum tenant específico. -->
        <img
          v-if="contact.logoUrl"
          :src="contact.logoUrl"
          :alt="contact.storeName || 'Logo'"
          class="brand-logo"
          loading="eager"
        />
        <span v-else class="brand-mark"><i></i><i></i><i></i><i></i></span>
        <div>
          <div class="brand-name">{{ contact.storeName || 'Loja' }}</div>
          <div v-if="contact.address" class="brand-sub">{{ contact.address }}</div>
        </div>
      </RouterLink>

      <div class="search" style="position:relative">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
        <input
          v-model="searchQuery"
          type="text"
          placeholder="Buscar cartão, banner, convite…"
          @keyup.enter="doSearch"
          @focus="searchFocused = true"
          @blur="hideSuggestions"
        />
        <button @click="doSearch">Buscar</button>
        <!-- Autocomplete dropdown -->
        <div class="search-dropdown" v-if="searchFocused && suggestions.length">
          <div
            v-for="s in suggestions" :key="s.id"
            class="search-suggestion"
            @mousedown.prevent="goProduct(s)"
          >
            <div class="ss-img" :style="{backgroundImage:`url(${s.img})`}"></div>
            <div class="ss-info">
              <div class="ss-name">{{ s.name }}</div>
              <div class="ss-cat">{{ s.cat }} · a partir de R$ {{ s.from }}</div>
            </div>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 19 19 5M9 5h10v10"/></svg>
          </div>
        </div>
      </div>

      <div class="header-actions">
        <a :href="contact.instagramUrl" target="_blank" rel="noopener" class="social-link" title="Instagram">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="2" y="2" width="20" height="20" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none"/></svg>
        </a>
        <a :href="contact.facebookUrl" target="_blank" rel="noopener" class="social-link" title="Facebook">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z"/></svg>
        </a>
        <span class="sep"></span>
        <RouterLink v-if="isCustomerLogged" class="link" to="/cliente">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8"/></svg>
          {{ customerAuth.user?.name?.split(' ')[0] || 'Minha conta' }}
        </RouterLink>
        <RouterLink v-else class="link" to="/login">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><polyline points="10 17 15 12 10 7"/><line x1="15" y1="12" x2="3" y2="12"/></svg>
          Entrar
        </RouterLink>
        <span class="sep"></span>
        <button class="cart" :class="{active: cart.items.length}" @click="cart.open = true">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>
          Sacola
          <b :class="{has: cart.items.length}">{{ cart.items.length }}</b>
        </button>
      </div>
    </div>

    <nav class="catnav">
      <RouterLink to="/" :class="{active: isActive('/')}" active-class="" exact-active-class="">Início</RouterLink>
      <RouterLink
        v-for="c in menuCats" :key="c.label"
        :to="`/catalogo?cat=${c.label}`"
        :class="{active: isCatActive(c.label)}"
        active-class="" exact-active-class=""
      >
        <span class="chip" :style="{background: c.color}"></span>{{ c.label }}
      </RouterLink>
      <RouterLink to="/blog" :class="{active: route.path.startsWith('/blog')}" active-class="" exact-active-class="">Blog</RouterLink>
      <RouterLink to="/faq" :class="{active: isActive('/faq')}" active-class="" exact-active-class="">FAQ</RouterLink>
      <RouterLink to="/sobre" :class="{active: isActive('/sobre')}" active-class="" exact-active-class="">Sobre</RouterLink>
      <RouterLink to="/contato" :class="{active: isActive('/contato')}" active-class="" exact-active-class="">Contato</RouterLink>
      <a :href="`tel:${contact.whatsapp}`" class="catnav-phone">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.69 12a19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 3.6 1.23h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L7.91 8.82a16 16 0 0 0 6 6l.86-1.86a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 21.23 15z"/></svg>
        {{ contact.phoneDisplay }}
      </a>
    </nav>
  </div>
</template>
