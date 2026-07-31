<script setup>
import { ref, onMounted } from 'vue'
import { RouterLink } from 'vue-router'
import { content } from '../stores/content.js'
import { apiGetCategories } from '../api.js'

const contact = content.config
const rules   = content.rules

const navLinks = [
  { label: 'Início', to: '/' },
  { label: 'Sobre', to: '/sobre' },
  { label: 'Catálogo', to: '/catalogo' },
  { label: 'Área do cliente', to: '/cliente' },
  { label: 'FAQ', to: '/faq' },
  { label: 'Contato', to: '/contato' },
]

// Links das páginas legais (sempre visíveis no rodapé — exigência LGPD/CDC).
// O conteúdo é editado pelo admin; se ainda estiver vazio a Legal.vue mostra
// uma mensagem amigável pedindo pra contatar a loja.
const legalLinks = [
  { label: 'Política de Trocas',  to: '/politica-de-trocas' },
  { label: 'Privacidade',         to: '/privacidade' },
  { label: 'Termos de Uso',       to: '/termos' },
]

// Categorias visíveis (substitui a lista hardcoded `featured`)
const categories = ref([])
onMounted(async () => {
  try {
    const data = await apiGetCategories()
    const list = Array.isArray(data) ? data : []
    categories.value = list.map(c => c.name).slice(0, 6)
  } catch { categories.value = [] }
})
</script>

<template>
  <footer>
    <div class="foot-grid">
      <div class="foot-brand">
        <RouterLink class="brand" to="/" style="color:var(--paper)">
          <!-- Logo real do tenant. Footer é dark (.foot-brand sobre fundo --ink),
               então a logo precisa ter contraste — admin que sobe logo branca
               ou com fundo transparente. -->
          <img
            v-if="contact.logoUrl"
            :src="contact.logoUrl"
            :alt="contact.storeName || 'Logo'"
            class="brand-logo"
            loading="lazy"
          />
          <span v-else class="brand-mark" style="border-color:rgba(246,243,237,0.2)"><i></i><i></i><i></i><i></i></span>
          <div>
            <div class="brand-name">{{ contact.storeName || 'Loja' }}</div>
            <div v-if="contact.address" class="brand-sub" style="color:rgba(246,243,237,0.5)">{{ contact.address }}</div>
          </div>
        </RouterLink>
        <p v-if="contact.storeDescription">{{ contact.storeDescription }}</p>
      </div>

      <div class="foot-col">
        <h5>Navegar</h5>
        <RouterLink v-for="l in navLinks" :key="l.to" :to="l.to">{{ l.label }}</RouterLink>
      </div>

      <div class="foot-col" v-if="categories.length">
        <h5>Categorias</h5>
        <RouterLink v-for="c in categories" :key="c" :to="`/catalogo?cat=${encodeURIComponent(c)}`">{{ c }}</RouterLink>
      </div>

      <div class="foot-col">
        <h5>Contato</h5>
        <a v-if="contact.whatsapp" :href="`tel:${contact.whatsapp}`">{{ contact.phoneDisplay || contact.whatsapp }}</a>
        <a v-if="contact.whatsapp" :href="`https://wa.me/${contact.whatsapp}`" target="_blank" rel="noopener">WhatsApp</a>
        <a v-if="contact.address" :href="`https://maps.google.com/?q=${encodeURIComponent(contact.address)}`" target="_blank" rel="noopener">{{ contact.address }}</a>
        <a v-if="contact.instagramUrl" :href="contact.instagramUrl" target="_blank" rel="noopener">Instagram</a>
        <a v-if="contact.facebookUrl" :href="contact.facebookUrl" target="_blank" rel="noopener">Facebook</a>
        <span v-if="contact.hours">{{ contact.hours }}</span>
      </div>

      <!-- Páginas legais — exigência básica LGPD/CDC. Sempre visíveis. -->
      <div class="foot-col">
        <h5>Documentos</h5>
        <RouterLink v-for="l in legalLinks" :key="l.to" :to="l.to">{{ l.label }}</RouterLink>
      </div>
    </div>

    <!-- Política de troca/devolução — vem de storeConfig.returnDays no ERP -->
    <div v-if="rules.returnDays > 0" class="foot-policy">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 12a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3L21 8M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9 9 0 0 1-6-2.3L3 16M3 21v-5h5"/></svg>
      <span>Trocas e devoluções em até <strong>{{ rules.returnDays }} dias</strong> corridos · CDC art. 49</span>
    </div>

    <div class="foot-big">papel &amp; tinta</div>
    <div class="foot-bottom">
      <span>© {{ new Date().getFullYear() }} {{ contact.storeName || 'Loja' }} · todos os direitos reservados</span>
      <div class="foot-pay">
        <!-- Pix -->
        <img class="foot-pay-icon" src="https://upload.wikimedia.org/wikipedia/commons/thumb/5/50/Pix_%28Brazil%29_logo.svg/3840px-Pix_%28Brazil%29_logo.svg.png" alt="Pix" />
        <!-- Visa -->
        <svg class="foot-pay-icon" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg" title="Visa"><rect width="48" height="48" rx="4" fill="#1A1F71"/><path d="M19.8 31H16.5l2.1-13h3.3L19.8 31zm11.7-12.7c-.6-.2-1.6-.5-2.9-.5-3.2 0-5.5 1.7-5.5 4.1 0 1.8 1.6 2.8 2.8 3.4 1.2.6 1.7 1 1.7 1.5 0 .8-1 1.2-2 1.2-1.3 0-2-.2-3-.7l-.4-.2-.5 2.9c.8.4 2.2.7 3.7.7 3.4 0 5.7-1.7 5.7-4.3 0-1.4-.9-2.5-2.8-3.4-1.2-.6-1.9-1-1.9-1.6 0-.5.6-1.1 1.9-1.1 1.1 0 1.9.2 2.5.5l.3.1.4-2.6zm8.2-.3h-2.5c-.8 0-1.3.2-1.7 1l-4.7 11.9h3.4l.7-1.9h4.1l.4 1.9H43L39.7 18zm-4 8.3l1.3-3.5.7 3.5h-2zm-18.4-8.3l-3.2 8.9-.3-1.7c-.6-2-2.5-4.1-4.7-5.2l2.9 11H16l4.9-13h-3.4z" fill="white"/><path d="M11.4 18H6l-.1.4c4.2 1.1 7 3.7 8.2 6.8l-1.2-6c-.2-.9-.8-1.2-1.5-1.2z" fill="#F9A533"/></svg>
        <!-- Mastercard -->
        <svg class="foot-pay-icon" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg" title="Mastercard"><rect width="48" height="48" rx="4" fill="#252525"/><circle cx="18" cy="24" r="10" fill="#EB001B"/><circle cx="30" cy="24" r="10" fill="#F79E1B"/><path d="M24 15.7a10 10 0 0 1 0 16.6A10 10 0 0 1 24 15.7z" fill="#FF5F00"/></svg>
        <!-- Elo -->
        <svg class="foot-pay-icon" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg" title="Elo"><rect width="48" height="48" rx="4" fill="#000"/><text x="7" y="30" font-family="Arial Black,sans-serif" font-weight="900" font-size="16" fill="#FFD000">elo</text></svg>
        <!-- Dinheiro -->
        <svg class="foot-pay-icon" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg" title="Dinheiro"><rect width="48" height="48" rx="4" fill="#22863a"/><rect x="6" y="14" width="36" height="20" rx="2" fill="none" stroke="white" stroke-width="2"/><circle cx="24" cy="24" r="5" fill="none" stroke="white" stroke-width="2"/><circle cx="10" cy="24" r="2" fill="white"/><circle cx="38" cy="24" r="2" fill="white"/></svg>
      </div>
    </div>
  </footer>
</template>
