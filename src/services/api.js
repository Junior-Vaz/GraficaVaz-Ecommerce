// Camada de serviço — design pronto para backend futuro.
// Quando o backend estiver pronto, preencher VITE_API_URL no .env e as funções
// passam a chamar a API real. Enquanto isso, retornam dados mockados.

const API_URL  = import.meta.env.VITE_API_URL || ''
const USE_MOCK = !API_URL

const sleep = (ms) => new Promise(r => setTimeout(r, ms))

// ─── CEP (ViaCEP — público, funciona sem backend) ─────────────────────
export async function lookupCEP(cep) {
  const clean = String(cep).replace(/\D/g, '')
  if (clean.length !== 8) throw new Error('CEP inválido')
  const res  = await fetch(`https://viacep.com.br/ws/${clean}/json/`)
  const data = await res.json()
  if (data.erro) throw new Error('CEP não encontrado')
  return {
    cep: data.cep,
    rua: data.logradouro || '',
    bairro: data.bairro || '',
    cidade: data.localidade || '',
    estado: data.uf || '',
    complemento: data.complemento || '',
  }
}

// ─── Frete (Melhor Envios via backend) ────────────────────────────────
// Backend resolve dimensões dos produtos pelo productId — basta enviar
// { destinationCep, items:[{ productId, qty }] }
export async function calculateShipping({ cep, items = [] }) {
  // Remove itens sem productId (carrinhos antigos / mock)
  const validItems = (items || [])
    .filter(i => i.productId)
    .map(i => ({ productId: i.productId, qty: i.qty }))

  if (!validItems.length) {
    return { options: [], error: 'Nenhum produto válido no carrinho' }
  }

  const tenantId = import.meta.env.VITE_TENANT_ID || '1'
  const base = API_URL || ''
  const res = await fetch(`${base}/api/ecommerce/shipping/calculate?tenantId=${tenantId}`, {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify({ destinationCep: cep, items: validItems }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.message || 'Falha ao calcular frete')
  return data
}

// ─── Pedido + Pagamento (atomicamente) ────────────────────────────────
// Cria pedido e processa pagamento numa única chamada ao backend.
// Body esperado:
// {
//   items: [{ productId, qty }],
//   customer: { name, email, phone, document, documentType: 'CPF' | 'CNPJ' },
//   shippingAddress: { cep, street, number, complement, neighborhood, city, state },
//   shippingService, shippingCarrier, shippingCost,
//   paymentMethod: 'PIX' | 'CREDIT_CARD' | 'BOLETO',
//   cardToken?, cardPaymentMethodId?, installments?, issuerId?
// }
const TENANT_ID = import.meta.env.VITE_TENANT_ID || '1'
const API_BASE  = API_URL || ''

export async function createOrderWithPayment(payload) {
  // Inclui Bearer token quando o cliente está logado na loja — backend extrai
  // o storeCustomerId do JWT pra validar a regra "Permitir compra sem cadastro".
  const headers = { 'Content-Type': 'application/json' }
  const token = localStorage.getItem('ec_token') || ''
  if (token) headers['Authorization'] = `Bearer ${token}`

  const res = await fetch(`${API_BASE}/api/ecommerce/orders?tenantId=${TENANT_ID}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.message || 'Falha ao criar pedido')
  return data
}

// Compatibilidade com código antigo — retorna o orderId+payment juntos
export async function createOrder(order) {
  return createOrderWithPayment(order)
}

// processPayment vira no-op — pagamento agora é criado junto com o pedido
export async function processPayment({ orderId }) {
  return { status: 'pending', orderId }
}

export async function getOrderStatus(uuid) {
  const res = await fetch(`${API_BASE}/api/ecommerce/orders/${uuid}?tenantId=${TENANT_ID}`)
  if (!res.ok) return null
  return res.json()
}

/**
 * Força sincronização do status com o Mercado Pago (consulta o MP ativamente).
 * Útil quando o webhook ainda não chegou — comum em dev/localhost onde o MP não
 * consegue alcançar o backend.
 */
export async function refreshOrderPayment(uuid) {
  try {
    const res = await fetch(`${API_BASE}/api/ecommerce/orders/${uuid}/refresh-payment?tenantId=${TENANT_ID}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    })
    if (!res.ok) return null
    return res.json()
  } catch { return null }
}

// ─── Máscaras ─────────────────────────────────────────────────────────
export const maskCEP   = (v) => v.replace(/\D/g,'').replace(/(\d{5})(\d)/,'$1-$2').slice(0,9)
export const maskCPF   = (v) => v.replace(/\D/g,'').replace(/(\d{3})(\d)/,'$1.$2').replace(/(\d{3})(\d)/,'$1.$2').replace(/(\d{3})(\d{1,2})$/,'$1-$2').slice(0,14)
export const maskPhone = (v) => v.replace(/\D/g,'').replace(/(\d{2})(\d)/,'($1) $2').replace(/(\d{5})(\d)/,'$1-$2').slice(0,15)
export const maskCard  = (v) => v.replace(/\D/g,'').replace(/(\d{4})(?=\d)/g,'$1 ').slice(0,19)
export const maskExp   = (v) => v.replace(/\D/g,'').replace(/(\d{2})(\d)/,'$1/$2').slice(0,5)
