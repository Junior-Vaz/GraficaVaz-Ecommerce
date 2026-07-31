<script setup>
import { ref, computed, onMounted } from 'vue'
import { useRouter, useRoute, RouterLink } from 'vue-router'
import { apiCustomerResetPassword } from '../api.js'

const router = useRouter()
const route  = useRoute()

const token = computed(() => String(route.query.token || ''))
const newPassword = ref('')
const confirm = ref('')
const submitting = ref(false)
const success = ref(false)
const error = ref('')

const submit = async () => {
  error.value = ''
  if (newPassword.value.length < 6) { error.value = 'Senha precisa de pelo menos 6 caracteres'; return }
  if (newPassword.value !== confirm.value) { error.value = 'As senhas não conferem'; return }
  if (!token.value) { error.value = 'Token ausente. Use o link enviado no email.'; return }

  submitting.value = true
  try {
    await apiCustomerResetPassword(token.value, newPassword.value)
    success.value = true
    setTimeout(() => router.replace('/login'), 2500)
  } catch (e) {
    error.value = e.message || 'Não foi possível redefinir a senha'
  } finally {
    submitting.value = false
  }
}

onMounted(() => {
  if (!token.value) error.value = 'Link inválido. Solicite uma nova recuperação.'
})
</script>

<template>
<section class="page">
  <div class="sec-head">
    <div>
      <div class="sh-lbl">Capítulo 09 · nova senha</div>
      <h2>Crie uma <em>nova senha</em></h2>
    </div>
    <span class="sh-meta">Mínimo 6 caracteres</span>
  </div>

  <div class="login-wrap">
    <div class="login-card">

      <div v-if="!success" class="login-form" style="padding-top:36px">
        <p style="margin:0 0 24px;font-size:14px;color:var(--ink-2);line-height:1.6">
          Defina sua nova senha. Vamos usá-la pra entrar da próxima vez.
        </p>

        <form @submit.prevent="submit">
          <div class="field">
            <div class="field-lbl"><span class="field-name">Nova senha</span></div>
            <input type="password" v-model="newPassword" minlength="6" placeholder="••••••••" required />
          </div>

          <div class="field">
            <div class="field-lbl"><span class="field-name">Confirmar senha</span></div>
            <input type="password" v-model="confirm" minlength="6" placeholder="••••••••" required />
          </div>

          <p v-if="error" class="login-err">
            <span class="login-err-tag">erro</span>
            {{ error }}
          </p>

          <button type="submit" class="btn-primary" :class="{loading: submitting}" :disabled="submitting || !token">
            <span v-if="submitting" class="spin"></span>
            {{ submitting ? 'Salvando…' : '— REDEFINIR SENHA —' }}
          </button>

          <div class="login-foot">
            <RouterLink to="/login">← Voltar pro login</RouterLink>
          </div>
        </form>
      </div>

      <div v-else class="login-form" style="padding:48px 38px;text-align:center">
        <div class="rs-check">
          <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="20 6 9 17 4 12"/></svg>
        </div>
        <h3 style="font-family:'Instrument Serif',serif;font-size:26px;margin:18px 0 8px;letter-spacing:-0.02em">
          Senha <em style="font-style:italic">redefinida</em>
        </h3>
        <p style="font-size:14px;color:var(--ink-2);line-height:1.6;margin:0">
          Tudo certo! Estamos te levando pro login…
        </p>
      </div>
    </div>
  </div>
</section>
</template>

<style scoped>
.login-wrap { padding: 60px 40px 100px; display: flex; justify-content: center }
.login-card {
  width: 100%; max-width: 480px;
  background: var(--paper);
  border: 1.5px solid var(--line);
}

.login-form { padding: 32px 38px 28px }
.login-form .field { margin-bottom: 22px }
.login-form .field-lbl { margin-bottom: 8px }
.login-form .field-name {
  font-family: 'Instrument Serif', serif;
  font-size: 18px;
  font-weight: 400;
}
.login-form input {
  width: 100%;
  padding: 13px 14px;
  background: var(--paper);
  border: 1px solid var(--line-soft);
  font-size: 14px;
  outline: none;
}
.login-form input:focus { border-color: var(--ink) }

.login-err {
  display: flex; align-items: center; gap: 10px;
  margin: 0 0 18px;
  padding: 10px 14px;
  border-left: 3px solid var(--m);
  background: var(--paper-2);
  font-size: 13px;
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
}
.login-foot a:hover { color: var(--m); border-color: var(--m) }

.rs-check {
  width: 64px; height: 64px;
  border-radius: 50%;
  background: var(--y);
  color: var(--ink);
  display: inline-flex;
  align-items: center; justify-content: center;
  border: 1.5px solid var(--ink);
}
</style>
