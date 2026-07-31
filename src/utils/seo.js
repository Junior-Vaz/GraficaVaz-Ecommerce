/**
 * Helpers SEO — manipulam `<head>` em runtime sem bibliotecas externas.
 *
 * - setMeta(name|property, content) — atualiza ou cria meta tag
 * - setJsonLd(id, payload) — injeta/atualiza um <script type="application/ld+json">
 * - clearJsonLd(id) — remove um JSON-LD anterior (ex.: ao trocar de produto)
 *
 * Por que IDs nos scripts? SPAs trocam de página sem reload, então temos que
 * limpar o JSON-LD antigo antes de injetar o novo do próximo produto. Senão
 * acumulam vários no DOM e o Google fica confuso sobre qual é o ativo.
 */

function getOrCreateMeta(key, value) {
  // `name=` pra meta padrão; `property=` pra Open Graph (og:*)
  const attr = key.startsWith('og:') || key.startsWith('twitter:') ? 'property' : 'name'
  let el = document.querySelector(`meta[${attr}="${key}"]`)
  if (!el) {
    el = document.createElement('meta')
    el.setAttribute(attr, key)
    document.head.appendChild(el)
  }
  el.setAttribute('content', value || '')
  return el
}

export function setMeta(key, value) {
  if (!key) return
  if (value) getOrCreateMeta(key, value)
}

/**
 * Injeta um bloco JSON-LD identificável (data-jsonld="<id>") na <head>.
 * Substitui se já existir com o mesmo ID — evita duplicar.
 */
export function setJsonLd(id, payload) {
  if (!id || !payload) return
  const selector = `script[data-jsonld="${id}"]`
  let el = document.querySelector(selector)
  if (!el) {
    el = document.createElement('script')
    el.setAttribute('type', 'application/ld+json')
    el.setAttribute('data-jsonld', id)
    document.head.appendChild(el)
  }
  el.textContent = JSON.stringify(payload)
}

export function clearJsonLd(id) {
  const el = document.querySelector(`script[data-jsonld="${id}"]`)
  if (el) el.remove()
}

/**
 * Atualiza canonical link <link rel="canonical" href="...">.
 * Importante pra SEO em SPAs (evita conteúdo duplicado).
 */
export function setCanonical(url) {
  let el = document.querySelector('link[rel="canonical"]')
  if (!el) {
    el = document.createElement('link')
    el.setAttribute('rel', 'canonical')
    document.head.appendChild(el)
  }
  el.setAttribute('href', url || window.location.href)
}
