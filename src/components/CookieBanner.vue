<script setup>
import { ref } from 'vue'

const accepted = ref(!!localStorage.getItem('gv-cookies'))
const managing = ref(false)

const accept = () => { localStorage.setItem('gv-cookies', 'all'); accepted.value = true }
const reject = () => { localStorage.setItem('gv-cookies', 'none'); accepted.value = true }
</script>

<template>
  <transition name="cookie-slide">
    <div class="cookie-banner" v-if="!accepted">
      <div class="cookie-inner">
        <div class="cookie-icon">🍪</div>
        <div class="cookie-text">
          <strong>Usamos cookies</strong> para melhorar sua experiência e cumprir a
          <strong>LGPD</strong>. Nenhum dado é vendido ou compartilhado com terceiros.
          Continuando, você concorda com nossa política de privacidade.
        </div>
        <div class="cookie-actions">
          <button class="cookie-reject" @click="reject">Apenas essenciais</button>
          <button class="cookie-accept" @click="accept">Aceitar todos</button>
        </div>
      </div>
    </div>
  </transition>
</template>
