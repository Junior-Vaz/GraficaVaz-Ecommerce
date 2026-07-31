<script setup>
import { ref, computed, onMounted } from 'vue'
import { useRoute, useRouter, RouterLink } from 'vue-router'
import { apiCustomerVerifyEmail } from '../api.js'
import { customerAuth } from '../stores/customer-auth.js'

const route  = useRoute()
const router = useRouter()

const token = computed(() => String(route.query.token || ''))
const status = ref('loading')   // loading | success | error
const message = ref('')

onMounted(async () => {
  if (!token.value) {
    status.value = 'error'
    message.value = 'Link inválido. Volte ao seu email e clique no botão de confirmação.'
    return
  }
  try {
    const res = await apiCustomerVerifyEmail(token.value)
    status.value = 'success'
    message.value = res?.message || 'Email confirmado com sucesso!'
    // Atualiza o cache da sessão se o user está logado
    if (customerAuth.user) customerAuth.user.emailVerified = true
  } catch (e) {
    status.value = 'error'
    message.value = e.message || 'Não foi possível confirmar seu email'
  }
})
</script>

<template>
<section class="page">
  <div class="sec-head">
    <div>
      <div class="sh-lbl">Capítulo 09 · confirmação</div>
      <h2>Verificação <em>de email</em></h2>
    </div>
    <span class="sh-meta">Cadastro de cliente</span>
  </div>

  <div class="ve-wrap">
    <div class="ve-card">
      <div v-if="status === 'loading'" class="ve-loading">
        <div class="spin"></div>
        <p>Confirmando seu email…</p>
      </div>

      <div v-else-if="status === 'success'" class="ve-success">
        <div class="ve-icon">
          <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="20 6 9 17 4 12"/></svg>
        </div>
        <h3>Email <em>confirmado</em></h3>
        <p>{{ message }}</p>
        <RouterLink to="/cliente" class="btn-primary" style="display:inline-flex;width:auto;padding:14px 28px;margin-top:18px">
          IR PRA MINHA CONTA →
        </RouterLink>
      </div>

      <div v-else class="ve-error">
        <div class="ve-icon ve-icon-err">
          <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </div>
        <h3>Não <em>conseguimos</em></h3>
        <p>{{ message }}</p>
        <p class="ve-hint">
          Talvez o link tenha expirado ou já tenha sido usado. Entre na sua conta e peça um novo email de verificação.
        </p>
        <RouterLink to="/login" class="btn-primary" style="display:inline-flex;width:auto;padding:14px 28px;margin-top:18px">
          IR PRO LOGIN →
        </RouterLink>
      </div>
    </div>
  </div>
</section>
</template>

<style scoped>
.ve-wrap { padding: 60px 40px 100px; display: flex; justify-content: center }
.ve-card {
  width: 100%; max-width: 480px;
  background: var(--paper);
  border: 1.5px solid var(--line);
  padding: 48px 38px;
  text-align: center;
}
.ve-loading { color: var(--muted) }
.ve-loading p { margin: 18px 0 0; font-size: 14px }
.spin {
  width: 32px; height: 32px;
  border: 3px solid var(--line-soft);
  border-top-color: var(--ink);
  border-radius: 50%;
  margin: 0 auto;
  animation: spin .7s linear infinite;
}
@keyframes spin { to { transform: rotate(360deg) } }

.ve-icon {
  width: 64px; height: 64px;
  border-radius: 50%;
  background: var(--y);
  color: var(--ink);
  display: inline-flex;
  align-items: center; justify-content: center;
  border: 1.5px solid var(--ink);
  margin-bottom: 14px;
}
.ve-icon-err { background: var(--paper-2); color: var(--m); border-color: var(--m) }

.ve-success h3,
.ve-error h3 {
  font-family: 'Instrument Serif', serif;
  font-size: 28px;
  font-weight: 400;
  letter-spacing: -0.02em;
  margin: 0 0 8px;
}
.ve-success p,
.ve-error p {
  font-size: 14px;
  color: var(--ink-2);
  line-height: 1.6;
  margin: 0;
}
.ve-hint {
  margin-top: 12px !important;
  font-size: 12px !important;
  color: var(--muted) !important;
}
</style>
