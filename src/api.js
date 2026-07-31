// Camada de API — aponta para o backend GestorPrint (NestJS).
//
// Resolução de tenant: o tenantId NÃO vem mais de variável de ambiente.
// No bootstrap, fazemos GET /api/ecommerce/resolve-tenant?host=<hostname>
// e o backend retorna o tenantId associado àquele domínio (cadastrado pelo
// admin no ERP em Ecommerce → Configurações → Domínio).
//
// Se o domínio não estiver cadastrado, todas as requests bloqueiam e a SPA
// mostra a tela "Loja não encontrada" — sem fallback intencional pra evitar
// servir dados do tenant errado.

import { customerAuthHeaders, clearCustomerSession } from './stores/customer-auth.js'

const BASE = import.meta.env.VITE_API_URL || ''

// ─── Bootstrap do tenant ────────────────────────────────────────────────────
// Resolvido uma vez na carga da SPA, cacheado em memória pelo resto da sessão.
//
// Desde a v2 da auth de tenant, `resolve-tenant` devolve um TOKEN ASSINADO
// (HMAC SHA256) que enviamos em todas as requests subsequentes via header
// `X-Tenant-Token`. Antes, a SPA mandava `?tenantId=N` na query string —
// spoofable. Agora o backend valida assinatura+expiração antes de aceitar.
//
// Backwards-compat: o backend ainda aceita `?tenantId=N` como fallback durante
// a migração — esse SPA passa AMBOS pra evitar quebra entre deploys.

let _tenantId = null
let _tenantToken = null
let _tenantTokenExpiresAt = 0   // epoch ms
let _resolverPromise = null
let _resolverError = null

/**
 * Resolve o tenantId a partir do hostname atual. Idempotente: chamadas
 * concorrentes compartilham a mesma Promise.
 *
 * Re-resolve automaticamente quando o token expira (1h padrão). Cada request
 * espera essa Promise via `ensureTenant()` antes de prosseguir.
 */
function resolveTenant(forceRefresh = false) {
  // Token ainda válido (com 60s de folga pra evitar usar token expirando)
  if (!forceRefresh && _tenantId !== null && _tenantToken && Date.now() < _tenantTokenExpiresAt - 60_000) {
    return Promise.resolve(_tenantId)
  }
  if (_resolverPromise) return _resolverPromise
  _resolverPromise = (async () => {
    const host = window.location.hostname
    try {
      const res = await fetch(`${BASE}/api/ecommerce/resolve-tenant?host=${encodeURIComponent(host)}`, {
        headers: { 'Content-Type': 'application/json' },
      })
      if (!res.ok) {
        _resolverError = res.status === 404
          ? 'Loja não cadastrada para esse domínio.'
          : `Não foi possível identificar a loja (${res.status}).`
        throw new Error(_resolverError)
      }
      const json = await res.json()
      _tenantId = json.tenantId
      _tenantToken = json.tenantToken || null
      // expiresIn vem em segundos. Backend default é 3600s (1h).
      const expiresIn = Number(json.expiresIn) || 3600
      _tenantTokenExpiresAt = Date.now() + expiresIn * 1000
      // Expõe o nome da loja resolvido pra title/branding antes do storeSettings carregar
      window.__STORE_NAME__ = json.storeName || ''
      return _tenantId
    } catch (e) {
      // Permite UI mostrar a tela de erro
      _resolverError = _resolverError || e.message || 'Erro ao identificar a loja.'
      throw e
    } finally {
      // SEMPRE limpa a Promise — senão tentativas seguintes ficam presas
      // numa rejection antiga (quando a primeira chamada falha).
      _resolverPromise = null
    }
  })()
  return _resolverPromise
}

/** Retorna a Promise de resolução. Use no boot da SPA pra esperar antes de renderizar. */
export const ensureTenant = () => resolveTenant()

/** Retorna a mensagem de erro se a resolução falhou (pra mostrar na tela). */
export const getTenantResolveError = () => _resolverError

/** TenantId atual (null antes do bootstrap completar). Use só após `ensureTenant()`. */
export const getTenantId = () => _tenantId

/** Headers comuns pra TODA request à API: token assinado + content-type. */
function tenantHeaders() {
  const h = { 'Content-Type': 'application/json' }
  if (_tenantToken) h['X-Tenant-Token'] = _tenantToken
  return h
}

// ─── Helpers HTTP ────────────────────────────────────────────────────────────

/** Espera o tenant resolver e retorna o ID. Lança se falhou. */
async function tenantOrThrow() {
  const id = await resolveTenant()
  if (!id) throw new Error(_resolverError || 'Tenant não resolvido')
  return id
}

// Quando uma request retorna 400 com mensagem de "Tenant não identificado",
// significa que o token expirou OU o backend foi atualizado e não aceita mais
// query string. Nesse caso, refazemos resolve-tenant uma vez e tentamos de
// novo. Sem retry inifinito — só uma tentativa.
async function maybeRefreshOnTenantError(res) {
  if (res.status !== 400) return false
  try {
    const j = await res.clone().json()
    if (j?.message && /tenant/i.test(j.message)) {
      await resolveTenant(true)   // força refresh
      return true
    }
  } catch { /* not JSON */ }
  return false
}

const get = async (path, opts = {}) => {
  try {
    const tenantId = await tenantOrThrow()
    const sep = path.includes('?') ? '&' : '?'
    // Mantemos `?tenantId=` como fallback legacy; o backend prefere o header.
    const url = `${BASE}${path}${sep}tenantId=${tenantId}`
    const doFetch = () => fetch(url, {
      headers: { ...tenantHeaders(), ...(opts.headers || {}) },
    })
    let res = await doFetch()
    if (await maybeRefreshOnTenantError(res)) res = await doFetch()
    if (!res.ok) {
      console.warn(`API ${path} → ${res.status}`)
      return null
    }
    return res.json()
  } catch (e) {
    console.warn(`API ${path} falhou:`, e.message)
    return null
  }
}

const post = async (path, body, opts = {}) => {
  try {
    const tenantId = await tenantOrThrow()
    const sep = path.includes('?') ? '&' : '?'
    const url = `${BASE}${path}${sep}tenantId=${tenantId}`
    const doFetch = () => fetch(url, {
      method: 'POST',
      headers: { ...tenantHeaders(), ...(opts.headers || {}) },
      body: JSON.stringify(body),
    })
    let res = await doFetch()
    if (await maybeRefreshOnTenantError(res)) res = await doFetch()
    if (!res.ok) {
      const err = await res.json().catch(() => ({}))
      throw new Error(err.message || `API ${path} → ${res.status}`)
    }
    return res.json()
  } catch (e) {
    console.warn(`API ${path} falhou:`, e.message)
    throw e
  }
}

// ── Produtos (catálogo público) ──────────────────────────
/**
 * Lista produtos visíveis na loja, paginado.
 * Aceita: { category, search, page, pageSize }
 * Retorna: { data, total, page, pageSize }
 */
export const apiGetProducts = (filters = {}) => {
  const qs = new URLSearchParams()
  if (filters.category) qs.set('category', filters.category)
  if (filters.search)   qs.set('search',   filters.search)
  if (filters.page)     qs.set('page',     filters.page)
  if (filters.pageSize) qs.set('pageSize', filters.pageSize)
  const q = qs.toString()
  return get(`/api/ecommerce/products${q ? `?${q}` : ''}`)
}

/** Detalhe de um produto pelo slug (ex: "cartao-de-visita-100un") */
export const apiGetProduct = (slug) => get(`/api/ecommerce/products/${encodeURIComponent(slug)}`)

// ── Categorias ────────────────────────────────────────────
export const apiGetCategories = () => get('/api/ecommerce/categories')

// ── Conteúdo do site ──────────────────────────────────────
// Sprint 7 — slides, depoimentos, FAQs, blog
export const apiGetSiteContent = () => get('/api/ecommerce/site')

// ── Stats da loja (substitui dados hardcoded no PDP) ──────
// Retorna { totalOrders, last24hOrders }
export const apiGetStoreStats = () => get('/api/ecommerce/store-stats')

// ── Settings públicas da loja (storeName, paymentMethods, …)
export const apiGetStoreSettings = () => get('/api/ecommerce/store-settings')

// ── Orçamento / Calculadora ───────────────────────────────
export const apiGetQuoteConfig = () => get('/api/ecommerce/quote-config')

// ── Frete (Melhor Envios) ─────────────────────────────────
export const apiCalculateShipping = (body) => post('/api/ecommerce/shipping/calculate', body)

// ── Contato (substitui EmailJS) ────────────────────────────
export const apiSendContact = (body) => post('/api/ecommerce/contact', body)

// ── Auth do cliente ───────────────────────────────────────
// Sprint 2 — auth do cliente final (token JWT separado: ec_token)
export const apiCustomerRegister = (body) => post('/api/ecommerce/auth/register', body)
export const apiCustomerLogin = (body) => post('/api/ecommerce/auth/login', body)

// Recuperação de senha (não exige auth)
export const apiCustomerForgotPassword = (email) => {
  // Anexa storeUrl pra o backend montar o link no email
  const storeUrl = window.location.origin
  return post('/api/ecommerce/auth/forgot-password', { email, storeUrl })
}
export const apiCustomerResetPassword = (token, newPassword) =>
  post('/api/ecommerce/auth/reset-password', { token, newPassword })

// Verificação de email
export const apiCustomerVerifyEmail = (token) =>
  post('/api/ecommerce/auth/verify-email', { token })
export const apiCustomerResendVerification = () =>
  authedRequest('/api/ecommerce/customer/resend-verification', 'POST', { storeUrl: window.location.origin })

// Helpers autenticados — injeta Bearer token + X-Tenant-Token e expira
// sessão se 401. Response vazia (204) → null em vez de "Unexpected end of JSON".
const authedGet = async (path) => {
  const tenantId = await tenantOrThrow()
  const sep = path.includes('?') ? '&' : '?'
  const url = `${BASE}${path}${sep}tenantId=${tenantId}`
  try {
    const doFetch = () => fetch(url, { headers: { ...tenantHeaders(), ...customerAuthHeaders() } })
    let res = await doFetch()
    if (await maybeRefreshOnTenantError(res)) res = await doFetch()
    if (res.status === 401) { clearCustomerSession(); return null }
    if (!res.ok) return null
    const text = await res.text()
    if (!text) return null
    try { return JSON.parse(text) } catch { return null }
  } catch { return null }
}
const authedRequest = async (path, method, body) => {
  await tenantOrThrow() // garante tenant resolvido
  const doFetch = () => fetch(`${BASE}${path}`, {
    method,
    headers: { ...tenantHeaders(), ...customerAuthHeaders() },
    body: body ? JSON.stringify(body) : undefined,
  })
  let res = await doFetch()
  if (await maybeRefreshOnTenantError(res)) res = await doFetch()
  if (res.status === 401) { clearCustomerSession(); throw new Error('Sessão expirada') }
  const text = await res.text()
  let data = {}
  if (text) { try { data = JSON.parse(text) } catch { data = {} } }
  if (!res.ok) throw new Error(data.message || `${method} ${path} → ${res.status}`)
  return data
}

// Perfil
export const apiCustomerMe              = ()      => authedGet('/api/ecommerce/customer/me')
export const apiCustomerUpdateMe        = (body)  => authedRequest('/api/ecommerce/customer/me', 'PATCH', body)
export const apiCustomerChangePassword  = (body)  => authedRequest('/api/ecommerce/customer/change-password', 'POST', body)

// Endereços
export const apiCustomerAddresses       = ()      => authedGet('/api/ecommerce/customer/addresses')
export const apiCustomerCreateAddress   = (body)  => authedRequest('/api/ecommerce/customer/addresses', 'POST', body)
export const apiCustomerUpdateAddress   = (id, body) => authedRequest(`/api/ecommerce/customer/addresses/${id}`, 'PUT', body)
export const apiCustomerDeleteAddress   = (id)    => authedRequest(`/api/ecommerce/customer/addresses/${id}`, 'DELETE')

// Pedidos (paginado: { data, total, page, pageSize })
export const apiCustomerListOrders      = (page = 1, pageSize = 10) => authedGet(`/api/ecommerce/customer/orders?page=${page}&pageSize=${pageSize}`)
export const apiCustomerGetOrder        = (uuid)   => authedGet(`/api/ecommerce/customer/orders/${uuid}`)

// Reviews — paginado: { data, total, page, pageSize }
export const apiGetProductReviews       = (productId, page = 1, pageSize = 10) => get(`/api/ecommerce/products/${productId}/reviews?page=${page}&pageSize=${pageSize}`)
export const apiGetFeaturedReviews      = (limit = 6) => get(`/api/ecommerce/reviews/featured?limit=${limit}`)

// ── Programa de Fidelidade ────────────────────────────────────
// Endpoints autenticados via ec_token. Backend valida customerId pelo JWT
// (req.customer.sub) — frontend não precisa passar id, sempre é "me".
// Tudo retorna null em 401/erro (silentOn403 implícito do authedGet) — UI
// usa optional chaining pra evitar quebrar se feature off.
export const apiCustomerLoyaltySummary       = ()       => authedGet('/api/ecommerce/loyalty/me/summary')
export const apiCustomerLoyaltyConfig        = ()       => authedGet('/api/ecommerce/loyalty/me/config')
export const apiCustomerLoyaltyTransactions  = (page = 1, pageSize = 20) => authedGet(`/api/ecommerce/loyalty/me/transactions?page=${page}&pageSize=${pageSize}`)
export const apiCustomerEnsureReferralCode   = ()       => authedRequest('/api/ecommerce/loyalty/me/referral-code', 'POST')
export const apiCustomerLoyaltyPreviewRedeem = (body)   => authedRequest('/api/ecommerce/loyalty/preview-redeem', 'POST', body)

// Wishlist (cliente logado)
export const apiCustomerWishlist          = ()           => authedGet('/api/ecommerce/customer/wishlist')
export const apiCustomerAddToWishlist     = (productId)  => authedRequest(`/api/ecommerce/customer/wishlist/${productId}`, 'POST')
export const apiCustomerRemoveFromWishlist= (productId)  => authedRequest(`/api/ecommerce/customer/wishlist/${productId}`, 'DELETE')
export const apiCustomerSyncWishlist      = (productIds) => authedRequest('/api/ecommerce/customer/wishlist/sync', 'POST', { productIds })
export const apiCustomerCreateReview    = (body)   => authedRequest('/api/ecommerce/customer/reviews', 'POST', body)
export const apiCustomerListReviews     = ()       => authedGet('/api/ecommerce/customer/reviews')
export const apiCustomerDeleteReview    = (id)     => authedRequest(`/api/ecommerce/customer/reviews/${id}`, 'DELETE')

// ── Pedidos do site (público — checkout) ──────────────────
export const apiCreateOrder = (body) => post('/api/ecommerce/orders', body)

// ── Cupons ────────────────────────────────────────────────
export const apiValidateCoupon = (body) => post('/api/ecommerce/coupons/validate', body)

// ── Anexos do pedido (cliente envia arte/arquivos pelo link público) ──
// Endpoints protegidos pelo UUID do pedido. Não usa Bearer token — quem
// tem o link consegue gerenciar (mesmo padrão de PedidoConfirmado.vue).
export const apiListOrderAttachments = (uuid) =>
  get(`/api/ecommerce/orders/${encodeURIComponent(uuid)}/attachments`)

/** Upload multipart de UM arquivo. `onProgress(percent)` opcional pra UI. */
export async function apiUploadOrderAttachment(uuid, file, onProgress) {
  const tenantId = await tenantOrThrow()
  const url = `${BASE}/api/ecommerce/orders/${encodeURIComponent(uuid)}/attachments?tenantId=${tenantId}`
  const fd = new FormData()
  fd.append('file', file)

  // Usa XHR pra ter progress (fetch ainda não tem upload progress nativo)
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', url)
    // X-Tenant-Token pra autenticar o tenant (substitui spoof do query string)
    if (_tenantToken) xhr.setRequestHeader('X-Tenant-Token', _tenantToken)
    if (typeof onProgress === 'function') {
      xhr.upload.addEventListener('progress', (e) => {
        if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100))
      })
    }
    xhr.onload = () => {
      // Aceita 200 e 201 (multer pode devolver qualquer um conforme NestJS version)
      if (xhr.status >= 200 && xhr.status < 300) {
        try { resolve(JSON.parse(xhr.responseText || '{}')) } catch { resolve({}) }
      } else {
        let msg = `Falha no upload (${xhr.status})`
        try { msg = JSON.parse(xhr.responseText)?.message || msg } catch {}
        reject(new Error(msg))
      }
    }
    xhr.onerror = () => reject(new Error('Falha de rede no upload'))
    xhr.send(fd)
  })
}

export async function apiDeleteOrderAttachment(uuid, attachmentId) {
  const tenantId = await tenantOrThrow()
  const res = await fetch(
    `${BASE}/api/ecommerce/orders/${encodeURIComponent(uuid)}/attachments/${attachmentId}?tenantId=${tenantId}`,
    { method: 'DELETE', headers: tenantHeaders() },
  )
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.message || `DELETE → ${res.status}`)
  }
  return res.json().catch(() => ({ ok: true }))
}

/** Atualiza Order.details.customerNotes (texto livre do cliente). */
export async function apiUpdateOrderNotes(uuid, notes) {
  const tenantId = await tenantOrThrow()
  const res = await fetch(
    `${BASE}/api/ecommerce/orders/${encodeURIComponent(uuid)}/notes?tenantId=${tenantId}`,
    {
      method:  'PATCH',
      headers: tenantHeaders(),
      body:    JSON.stringify({ notes: String(notes ?? '') }),
    },
  )
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.message || `PATCH → ${res.status}`)
  }
  return res.json()
}
