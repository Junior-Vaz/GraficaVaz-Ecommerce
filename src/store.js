import { reactive } from 'vue'

export const cart = reactive({ items: [], open: false })

// ── Wishlist ─────────────────────────────────────────────────
// Comportamento híbrido:
//  - Visitante: lista mora em localStorage (chave gv-wishlist)
//  - Logado: lista mora no backend; localStorage funciona como cache
// Os IDs aqui são `productId` numérico (não slug). Items adicionados via slug
// são resolvidos quando o produto é mapeado no Catalogo/Produto.
const _wl = () => {
  try {
    const raw = JSON.parse(localStorage.getItem('gv-wishlist') || '[]')
    // Filtra entries inválidos — versões antigas guardavam slugs (strings) em vez de productId numérico
    return Array.isArray(raw) ? raw.filter(v => Number.isFinite(v) && v > 0) : []
  } catch { return [] }
}
const _saveLocal = (items) => localStorage.setItem('gv-wishlist', JSON.stringify(items))

export const wishlist = reactive({ items: _wl() })
// Re-salva imediatamente caso tenha removido entries inválidos
_saveLocal(wishlist.items)

// Lazy import pra evitar circular dep (store.js → api.js → store.js)
async function _api() {
  const m = await import('./api.js')
  return m
}
async function _isLogged() {
  const m = await import('./stores/customer-auth.js')
  return m.isCustomerLogged.value
}

export async function toggleWishlist(productId) {
  if (productId == null) return
  const idx = wishlist.items.indexOf(productId)
  const adding = idx < 0
  if (adding) wishlist.items.push(productId)
  else        wishlist.items.splice(idx, 1)
  _saveLocal(wishlist.items)

  // Se logado, sincroniza com backend (não bloqueia UI — fire-and-forget)
  try {
    if (!(await _isLogged())) return
    const api = await _api()
    if (adding) await api.apiCustomerAddToWishlist(productId)
    else        await api.apiCustomerRemoveFromWishlist(productId)
  } catch (e) {
    console.warn('[wishlist] sync com backend falhou:', e.message)
  }
}

export const isWished = (id) => wishlist.items.includes(id)

/** Carrega wishlist do servidor após login + faz merge com itens locais */
export async function syncWishlistOnLogin() {
  try {
    const api = await _api()
    // Manda IDs locais pra merge no servidor
    const local = wishlist.items.filter(i => Number.isFinite(i))
    const synced = await api.apiCustomerSyncWishlist(local)
    if (Array.isArray(synced)) {
      const ids = synced.map(s => s.productId).filter(Boolean)
      wishlist.items = ids
      _saveLocal(ids)
    }
  } catch (e) {
    console.warn('[wishlist] failed to sync on login:', e.message)
  }
}

/** Limpa wishlist local no logout (servidor mantém pra próximo login) */
export function clearLocalWishlist() {
  wishlist.items = []
  _saveLocal([])
}

export function addToCart(item) {
  const existing = cart.items.find(i => i.id === item.id)
  if (existing) { existing.qty += item.qty } else { cart.items.push({ ...item }) }
  cart.open = true
  showToast(`"${item.name}" adicionado à sacola`)
}

export function removeFromCart(index) {
  cart.items.splice(index, 1)
}

export function clearCart() {
  cart.items = []
}

export async function checkoutCart() {
  if (!cart.items.length) return
  // Lazy import pra evitar dependência circular store.js ↔ stores/content.js
  const { content } = await import('./stores/content.js')
  const whatsapp = content.config.whatsapp
  if (!whatsapp) {
    showToast('WhatsApp da loja não configurado', 'error')
    return
  }
  const lines = cart.items.map(i => `▸ ${i.name} — ${i.desc ?? ''} (${i.qty}×) ≈ R$ ${(i.price * i.qty).toFixed(2).replace('.', ',')}`).join('\n')
  const msg = `Olá! Gostaria de solicitar um orçamento:\n\n${lines}\n\nAguardo!`
  window.open(`https://wa.me/${whatsapp}?text=${encodeURIComponent(msg)}`, '_blank')
}

export const cartTotal = () => cart.items.reduce((sum, i) => sum + i.price * i.qty, 0)

export const toast = reactive({ visible: false, msg: '', type: 'success' })

export function showToast(msg, type = 'success', duration = 3000) {
  toast.msg = msg
  toast.type = type
  toast.visible = true
  setTimeout(() => { toast.visible = false }, duration)
}

export const toastMsg = showToast
