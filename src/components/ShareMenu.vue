<script setup>
/**
 * Menu de compartilhamento multi-canal — popover com WhatsApp, Facebook, X,
 * Email, Telegram e "Copiar link". Usa Web Share API nativo no mobile quando
 * disponível (compartilha com qualquer app instalado).
 *
 * Props:
 *  - title: nome do produto/conteúdo (vai no texto do compartilhamento)
 *  - url: URL absoluta a compartilhar (default: window.location.href)
 */
import { ref, computed } from 'vue'
import { showToast } from '../store.js'

const props = defineProps({
  title: { type: String, default: '' },
  url:   { type: String, default: '' },
})

const open = ref(false)
const linkCopied = ref(false)

const shareUrl = computed(() => props.url || (typeof window !== 'undefined' ? window.location.href : ''))
const shareText = computed(() => props.title ? `Olha o que eu vi: ${props.title}` : 'Olha o que eu vi')

const links = computed(() => {
  const u = encodeURIComponent(shareUrl.value)
  const t = encodeURIComponent(shareText.value)
  return {
    whatsapp: `https://wa.me/?text=${t}%20${u}`,
    facebook: `https://www.facebook.com/sharer/sharer.php?u=${u}`,
    twitter:  `https://twitter.com/intent/tweet?url=${u}&text=${t}`,
    telegram: `https://t.me/share/url?url=${u}&text=${t}`,
    email:    `mailto:?subject=${t}&body=${t}%20${u}`,
  }
})

// Web Share API (mobile) — abre menu nativo do sistema com todos os apps
const hasNativeShare = typeof navigator !== 'undefined' && !!navigator.share
async function nativeShare() {
  try {
    await navigator.share({ title: props.title, text: shareText.value, url: shareUrl.value })
    open.value = false
  } catch (e) {
    // User cancelou ou erro — silencioso
  }
}

async function copyLink() {
  try {
    await navigator.clipboard.writeText(shareUrl.value)
    linkCopied.value = true
    showToast('Link copiado!')
    setTimeout(() => { linkCopied.value = false }, 2000)
    open.value = false
  } catch {
    showToast('Não foi possível copiar', 'error')
  }
}

function toggle() {
  // No mobile, prefere o menu nativo do sistema (compartilha com qualquer app)
  if (hasNativeShare && /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent)) {
    nativeShare()
    return
  }
  open.value = !open.value
}

function close() { open.value = false }
</script>

<template>
  <div class="share-menu" v-click-outside="close">
    <button type="button" class="share-trigger" @click="toggle" aria-label="Compartilhar">
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>
      Compartilhar
    </button>

    <Transition name="share-pop">
      <div v-if="open" class="share-popover" role="menu">
        <a :href="links.whatsapp" target="_blank" rel="noopener" class="share-item" role="menuitem" @click="close">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="#25D366"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z"/><path d="M12 0C5.373 0 0 5.373 0 12c0 2.125.555 4.122 1.528 5.855L0 24l6.335-1.508A11.95 11.95 0 0 0 12 24c6.627 0 12-5.373 12-12S18.627 0 12 0zm0 21.818a9.818 9.818 0 0 1-5.007-1.371l-.36-.214-3.727.977.995-3.634-.234-.374A9.818 9.818 0 0 1 2.182 12C2.182 6.57 6.57 2.182 12 2.182c5.43 0 9.818 4.388 9.818 9.818 0 5.43-4.388 9.818-9.818 9.818z"/></svg>
          WhatsApp
        </a>
        <a :href="links.facebook" target="_blank" rel="noopener" class="share-item" role="menuitem" @click="close">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="#1877F2"><path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/></svg>
          Facebook
        </a>
        <a :href="links.twitter" target="_blank" rel="noopener" class="share-item" role="menuitem" @click="close">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>
          X (Twitter)
        </a>
        <a :href="links.telegram" target="_blank" rel="noopener" class="share-item" role="menuitem" @click="close">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="#0088cc"><path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.464.141a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z"/></svg>
          Telegram
        </a>
        <a :href="links.email" class="share-item" role="menuitem" @click="close">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>
          Email
        </a>
        <button type="button" class="share-item share-item-btn" role="menuitem" @click="copyLink">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
          {{ linkCopied ? 'Copiado!' : 'Copiar link' }}
        </button>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.share-menu { position: relative; display: inline-block; }
.share-trigger {
  background: transparent;
  border: 1px solid var(--line-soft);
  color: var(--ink);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  padding: 6px 12px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  transition: border-color 0.15s, background 0.15s;
}
.share-trigger:hover { border-color: var(--ink); background: var(--paper-2); }

.share-popover {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  background: #fff;
  border: 1px solid var(--line-soft);
  border-radius: 6px;
  box-shadow: 0 12px 32px rgba(11,11,12,0.12);
  min-width: 180px;
  padding: 4px;
  z-index: 50;
  display: flex;
  flex-direction: column;
}
.share-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 12px;
  font-size: 13px;
  color: var(--ink);
  text-decoration: none;
  background: transparent;
  border: none;
  text-align: left;
  cursor: pointer;
  border-radius: 4px;
  transition: background 0.12s;
  font-family: inherit;
}
.share-item:hover { background: var(--paper-2); }
.share-item-btn { width: 100%; }

.share-pop-enter-active, .share-pop-leave-active { transition: opacity .15s, transform .15s; }
.share-pop-enter-from, .share-pop-leave-to { opacity: 0; transform: translateY(-4px); }
</style>
