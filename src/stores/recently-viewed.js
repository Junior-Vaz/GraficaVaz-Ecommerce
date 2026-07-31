/**
 * Histórico de produtos visitados pelo cliente — armazenado no localStorage.
 *
 * Comportamento:
 *  - Cada produto visitado é adicionado no topo da lista (max 12).
 *  - Se o mesmo produto for visitado de novo, é movido pro topo.
 *  - O produto atual (slug em foco) não aparece no carrossel — sem auto-promo.
 *
 * Schema de cada entry:
 *   { id, slug, name, price, photo, addedAt }
 *
 * Por que ID + slug + name + price + photo?
 *  - Não precisa refetch do backend pra renderizar o carrossel (UX rápido).
 *  - Se preço mudar, vai ficar desatualizado até o cliente revisitar — aceitável
 *    pra esse caso de uso (info "sticky", não transacional).
 */
import { reactive } from 'vue'

const STORAGE_KEY = 'gv-recently-viewed'
const MAX_ITEMS = 12

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]')
    return Array.isArray(raw) ? raw : []
  } catch { return [] }
}

function save(items) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(items)) } catch {}
}

export const recentlyViewed = reactive({ items: load() })

/**
 * Adiciona/move um produto pro topo da lista. Chamar quando o cliente abre
 * a página de detalhe de um produto.
 */
export function trackView(product) {
  if (!product || !product.id) return
  const entry = {
    id:    product.id,             // pode ser slug ou id numérico — o que veio do mapBackendProduct
    slug:  product.slug || product.id,
    name:  product.name,
    price: product.from || product.price || '',
    photo: product.img || (product.imgs?.[0]) || '',
    addedAt: Date.now(),
  }
  // Remove duplicata anterior (caso tenha visitado antes) e move pro topo
  const filtered = recentlyViewed.items.filter(i => String(i.id) !== String(entry.id))
  filtered.unshift(entry)
  recentlyViewed.items = filtered.slice(0, MAX_ITEMS)
  save(recentlyViewed.items)
}

/**
 * Lista pra exibir, excluindo um ID específico (geralmente o produto atual,
 * pra não sugerir o que o cliente já está vendo).
 */
export function getRecent(excludeId, limit = 6) {
  return recentlyViewed.items
    .filter(i => String(i.id) !== String(excludeId))
    .slice(0, limit)
}

export function clearRecent() {
  recentlyViewed.items = []
  save([])
}
