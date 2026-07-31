<script setup>
import { ref, reactive, computed } from 'vue'
import { useRouter, useRoute, RouterLink } from 'vue-router'
import { apiCustomerLogin, apiCustomerRegister } from '../api.js'
import { setCustomerSession } from '../stores/customer-auth.js'
import { showToast, syncWishlistOnLogin } from '../store.js'

const router = useRouter()
const route  = useRoute()
const mode   = ref(route.query.mode === 'register' ? 'register' : 'login')

// Mensagem contextual quando vem redirecionado por uma regra da loja.
// Ex.: Checkout.vue manda pra cá com `?reason=guest-disabled` quando a loja
// desativou "Permitir compra sem cadastro".
const reasonMessage = computed(() => {
  if (route.query.reason === 'guest-disabled') {
    return 'Esta loja exige cadastro pra finalizar a compra. Faça login ou crie sua conta abaixo.'
  }
  return ''
})

// referralCode: código de indicação opcional digitado no signup. Se foi passado
// via query string `?ref=ABC123` (link compartilhado por outro cliente), pré-preenche.
const form = reactive({ name: '', email: '', password: '', phone: '', document: '', referralCode: route.query.ref ? String(route.query.ref).toUpperCase() : '' })
const errors = ref({})
const error = ref('')
const submitting = ref(false)

const validate = () => {
  const e = {}
  if (mode.value === 'register' && !form.name.trim()) e.name = 'Informe seu nome'
  if (!/^\S+@\S+\.\S+$/.test(form.email)) e.email = 'Email inválido'
  if (form.password.length < 6) e.password = 'Mínimo 6 caracteres'
  errors.value = e
  return Object.keys(e).length === 0
}

const submit = async () => {
  error.value = ''
  if (!validate()) return
  submitting.value = true
  try {
    const fn = mode.value === 'login' ? apiCustomerLogin : apiCustomerRegister
    // No registro, anexa storeUrl pra o backend montar o link de verificação no email
    const payload = mode.value === 'register' ? { ...form, storeUrl: window.location.origin } : { ...form }
    const res = await fn(payload)
    setCustomerSession(res)
    // Sincroniza wishlist local com servidor (merge)
    syncWishlistOnLogin().catch(() => {})
    showToast(mode.value === 'login' ? 'Bem-vindo de volta!' : 'Conta criada com sucesso')
    // `redirect` é setado por Checkout.vue quando guest checkout está OFF; `next` é o
    // legado pra outros redirecionamentos. Default → /cliente.
    const next = route.query.redirect || route.query.next || '/cliente'
    router.replace(next)
  } catch (e) {
    error.value = e.message || 'Erro ao processar'
  } finally {
    submitting.value = false
  }
}
</script>

<template>
<section class="page">
  <div class="sec-head">
    <div>
      <div class="sh-lbl">Capítulo 09 · sua conta</div>
      <h2>{{ mode === 'login' ? 'Acessar a' : 'Criar sua' }} <em>{{ mode === 'login' ? 'conta' : 'conta' }}</em></h2>
    </div>
    <span class="sh-meta">Acompanhe pedidos · endereços salvos</span>
  </div>

  <div class="login-wrap">
    <div class="login-card">

      <div v-if="reasonMessage" class="login-reason">
        {{ reasonMessage }}
      </div>

      <div class="login-tabs">
        <button :class="{active: mode === 'login'}" @click="mode = 'login'">
          <span class="tnum">01</span> Entrar
        </button>
        <button :class="{active: mode === 'register'}" @click="mode = 'register'">
          <span class="tnum">02</span> Criar conta
        </button>
      </div>

      <form @submit.prevent="submit" class="login-form">

        <div v-if="mode === 'register'" class="field">
          <div class="field-lbl"><span class="field-name">Nome completo</span></div>
          <input type="text" v-model="form.name" placeholder="Como te chamamos" :class="{error: errors.name}" />
          <span v-if="errors.name" class="field-error">{{ errors.name }}</span>
        </div>

        <div class="field">
          <div class="field-lbl"><span class="field-name">Email</span></div>
          <input type="email" v-model="form.email" placeholder="voce@email.com" :class="{error: errors.email}" />
          <span v-if="errors.email" class="field-error">{{ errors.email }}</span>
        </div>

        <div class="field">
          <div class="field-lbl">
            <span class="field-name">Senha</span>
            <span v-if="mode === 'login'" class="field-hint">esqueceu? <RouterLink to="/recuperar-senha">recuperar</RouterLink></span>
          </div>
          <input type="password" v-model="form.password" placeholder="••••••••" :class="{error: errors.password}" />
          <span v-if="errors.password" class="field-error">{{ errors.password }}</span>
        </div>

        <div v-if="mode === 'register'" class="form-row">
          <div class="field" style="margin:0">
            <div class="field-lbl">
              <span class="field-name">WhatsApp</span>
              <span class="field-hint">opcional</span>
            </div>
            <input type="tel" v-model="form.phone" placeholder="(89) 9 0000-0000" />
          </div>
          <div class="field" style="margin:0">
            <div class="field-lbl">
              <span class="field-name">CPF</span>
              <span class="field-hint">agiliza checkout</span>
            </div>
            <input type="text" v-model="form.document" placeholder="000.000.000-00" />
          </div>
        </div>

        <!-- Código de indicação — opcional, gera bônus pra ambos após 1ª compra paga.
             Pré-preenchido via ?ref=CODIGO (link compartilhado por outro cliente).
             Se inválido, backend ignora silenciosamente — UX intencional pra não
             frustrar quem digitou errado. -->
        <div v-if="mode === 'register'" class="field">
          <div class="field-lbl">
            <span class="field-name">Código de indicação</span>
            <span class="field-hint">opcional</span>
          </div>
          <input type="text" v-model="form.referralCode"
                 placeholder="Recebeu um código de um amigo? Cole aqui"
                 maxlength="10"
                 style="text-transform:uppercase;letter-spacing:0.05em"
                 @input="form.referralCode = form.referralCode.toUpperCase()" />
        </div>

        <p v-if="error" class="login-err">
          <span class="login-err-tag">erro</span>
          {{ error }}
        </p>

        <button type="submit" class="btn-primary" :class="{loading: submitting}" :disabled="submitting">
          <span v-if="submitting" class="spin"></span>
          {{ submitting ? 'Aguarde…' : (mode === 'login' ? '— ENTRAR —' : '— CRIAR CONTA —') }}
        </button>

        <div class="login-foot">
          <p v-if="mode === 'login'">Ainda não tem conta? <a @click="mode = 'register'">Criar agora</a></p>
          <p v-else>Já é cliente? <a @click="mode = 'login'">Fazer login</a></p>
        </div>
      </form>
    </div>
  </div>
</section>
</template>

<style scoped>
.login-wrap { padding: 60px 40px 100px; display: flex; justify-content: center }
.login-card {
  width: 100%; max-width: 540px;
  background: var(--paper);
  border: 1.5px solid var(--line);
  padding: 0;
}
.login-reason {
  background: #fef3c7;
  border-bottom: 1.5px solid #fcd34d;
  color: #92400e;
  padding: 14px 24px;
  font-size: 13px;
  line-height: 1.5;
}

.login-tabs {
  display: flex;
  border-bottom: 1.5px solid var(--line);
}
.login-tabs button {
  flex: 1;
  padding: 22px 16px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: var(--muted);
  background: transparent;
  border: 0;
  border-right: 1px solid var(--line-soft);
  cursor: pointer;
  transition: background .15s, color .15s;
  display: flex; align-items: center; justify-content: center; gap: 10px;
}
.login-tabs button:last-child { border-right: 0 }
.login-tabs button .tnum {
  background: var(--line-soft);
  color: var(--ink);
  padding: 2px 7px;
  font-size: 10px;
  font-weight: 700;
  transition: background .15s;
}
.login-tabs button:hover { color: var(--ink) }
.login-tabs button.active {
  background: var(--ink);
  color: var(--paper);
}
.login-tabs button.active .tnum {
  background: var(--y);
  color: var(--ink);
}

.login-form { padding: 36px 38px 32px }
.login-form .field { margin-bottom: 22px }
.login-form .field-lbl {
  display: flex; justify-content: space-between; align-items: baseline;
  margin-bottom: 8px;
}
.login-form .field-name {
  font-family: 'Instrument Serif', serif;
  font-size: 18px;
  font-weight: 400;
  letter-spacing: -0.01em;
}
.login-form .field-hint {
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--muted);
}
.login-form .field-hint a { color: var(--m); cursor: pointer; text-decoration: underline }

.login-form input {
  width: 100%;
  padding: 13px 14px;
  background: var(--paper);
  border: 1px solid var(--line-soft);
  font-size: 14px;
  outline: none;
  transition: border-color .15s;
}
.login-form input:focus { border-color: var(--ink) }
.login-form input.error { border-color: var(--m) }

.form-row { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-bottom: 22px }

.login-err {
  display: flex; align-items: center; gap: 10px;
  margin: 0 0 18px;
  padding: 10px 14px;
  border-left: 3px solid var(--m);
  background: var(--paper-2);
  font-size: 13px;
  color: var(--ink-2);
}
.login-err-tag {
  font-family: 'JetBrains Mono', monospace;
  font-size: 9px;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  background: var(--m);
  color: var(--paper);
  padding: 3px 7px;
  font-weight: 700;
}

.btn-primary { margin-top: 6px }
.spin {
  width: 12px; height: 12px;
  border: 2px solid rgba(255,255,255,0.3);
  border-top-color: var(--paper);
  border-radius: 50%;
  animation: spin .7s linear infinite;
}
@keyframes spin { to { transform: rotate(360deg) } }

.login-foot {
  margin-top: 22px;
  text-align: center;
  font-size: 13px;
  color: var(--muted);
}
.login-foot a {
  color: var(--ink);
  border-bottom: 1px solid var(--ink);
  padding-bottom: 1px;
  cursor: pointer;
  transition: color .15s, border-color .15s;
}
.login-foot a:hover { color: var(--m); border-color: var(--m) }

@media (max-width: 600px) {
  .login-wrap { padding: 30px 20px 60px }
  .login-form { padding: 28px 22px }
  .form-row { grid-template-columns: 1fr }
}
</style>
