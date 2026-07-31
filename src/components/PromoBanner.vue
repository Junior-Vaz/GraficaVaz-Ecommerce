<script setup>
/**
 * Banner promocional global — barra fina no topo de toda página da loja.
 * Configurado em ERP → Ecommerce → Configurações → Banner promocional.
 *
 * UX:
 *  - Cliente pode fechar via "×" (persistido em sessionStorage — volta a mostrar
 *    em nova sessão pra promoções rotativas).
 *  - Se houver link, o banner inteiro vira clicável.
 *  - Se vazio/desativado, não renderiza nada (sem espaço em branco).
 */
import { computed, ref } from 'vue'
import { content } from '../stores/content.js'

// Persiste o "fechar" só por sessão — assim em nova visita o cliente vê de novo
// (caso a promo ainda esteja ativa) sem ficar perseguindo todo dia.
const dismissed = ref(sessionStorage.getItem('gv-promo-dismissed') === '1')
const visible = computed(() => content.promoBanner.enabled && content.promoBanner.text && !dismissed.value)

function dismiss() {
  dismissed.value = true
  sessionStorage.setItem('gv-promo-dismissed', '1')
}

const isExternalLink = computed(() => /^https?:\/\//i.test(content.promoBanner.link || ''))
</script>

<template>
  <div v-if="visible" class="promo-banner" :style="{ background: content.promoBanner.color }">
    <component
      :is="content.promoBanner.link ? 'a' : 'div'"
      v-if="content.promoBanner.link"
      :href="content.promoBanner.link"
      :target="isExternalLink ? '_blank' : '_self'"
      :rel="isExternalLink ? 'noopener noreferrer' : null"
      class="promo-banner-link"
    >
      {{ content.promoBanner.text }}
    </component>
    <span v-else class="promo-banner-text">{{ content.promoBanner.text }}</span>
    <button type="button" class="promo-banner-close" @click="dismiss" aria-label="Fechar">
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
    </button>
  </div>
</template>

<style scoped>
.promo-banner {
  position: relative;
  color: #fff;
  text-align: center;
  font-size: 13px;
  font-weight: 500;
  letter-spacing: 0.01em;
  padding: 10px 44px;
  line-height: 1.4;
}
.promo-banner-link {
  color: #fff;
  text-decoration: none;
  display: inline-block;
}
.promo-banner-link:hover {
  text-decoration: underline;
  text-underline-offset: 3px;
}
.promo-banner-text { display: inline-block; }
.promo-banner-close {
  position: absolute;
  top: 50%;
  right: 12px;
  transform: translateY(-50%);
  width: 24px; height: 24px;
  border: none;
  background: rgba(255,255,255,0.12);
  color: #fff;
  border-radius: 50%;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: background 0.15s;
}
.promo-banner-close:hover { background: rgba(255,255,255,0.25); }

@media (max-width: 640px) {
  .promo-banner { font-size: 12px; padding: 8px 38px; }
  .promo-banner-close { right: 8px; width: 20px; height: 20px; }
}
</style>
