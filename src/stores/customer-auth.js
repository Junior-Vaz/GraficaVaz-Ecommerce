// Store reativa de auth do cliente final (separada do auth do admin).
// Token persiste em localStorage com a chave `ec_token`.
import { reactive, computed } from 'vue'

const TOKEN_KEY = 'ec_token'
const USER_KEY  = 'ec_user'

const _readUser = () => {
  try { return JSON.parse(localStorage.getItem(USER_KEY) || 'null') } catch { return null }
}

export const customerAuth = reactive({
  token: localStorage.getItem(TOKEN_KEY) || '',
  user:  _readUser(),
})

export const isCustomerLogged = computed(() => !!customerAuth.token)

export function setCustomerSession({ token, customer }) {
  customerAuth.token = token
  customerAuth.user  = customer
  localStorage.setItem(TOKEN_KEY, token)
  localStorage.setItem(USER_KEY,  JSON.stringify(customer))
}

export function clearCustomerSession() {
  customerAuth.token = ''
  customerAuth.user  = null
  localStorage.removeItem(TOKEN_KEY)
  localStorage.removeItem(USER_KEY)
}

export function customerAuthHeaders() {
  return customerAuth.token ? { Authorization: `Bearer ${customerAuth.token}` } : {}
}
