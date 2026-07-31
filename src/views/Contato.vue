<script setup>
import { ref } from 'vue'
import { content } from '../stores/content.js'
import { toastMsg } from '../store.js'
import { apiSendContact } from '../api.js'

const contact = content.config

const form = ref({ nome: '', whats: '', email: '', assunto: 'Orçamento — sei o que quero', msg: '' })
const errors = ref({})
const loading = ref(false)

const validate = () => {
  const e = {}
  if (!form.value.nome.trim()) e.nome = 'Informe seu nome'
  if (!form.value.whats.trim()) e.whats = 'Informe seu WhatsApp'
  if (!form.value.msg.trim()) e.msg = 'Escreva sua mensagem'
  errors.value = e
  return Object.keys(e).length === 0
}

// Envio do formulário usa o endpoint /api/ecommerce/contact, que dispara via SMTP
// configurado no ERP (Configurações → Email). Fallback pra WhatsApp se SMTP não
// foi configurado e o cliente preferir conversar no chat.
const sendViaWhatsApp = () => {
  const f = form.value
  const msg = `Olá, vim pelo site!\n\n▸ Nome: ${f.nome}\n▸ WhatsApp: ${f.whats}${f.email ? '\n▸ E-mail: ' + f.email : ''}\n▸ Assunto: ${f.assunto}\n\n${f.msg}`
  if (contact.whatsapp) {
    window.open(`https://wa.me/${contact.whatsapp}?text=${encodeURIComponent(msg)}`, '_blank')
  } else {
    toastMsg('WhatsApp não configurado pela loja.')
  }
}

const submit = async () => {
  if (!validate()) return
  loading.value = true
  try {
    await apiSendContact({
      name:    form.value.nome,
      email:   form.value.email || `${form.value.whats}@whatsapp.local`, // backend exige email
      phone:   form.value.whats,
      subject: form.value.assunto,
      message: form.value.msg,
    })
    toastMsg('Mensagem enviada! Respondemos em até 2h úteis.')
    form.value = { nome: '', whats: '', email: '', assunto: 'Orçamento — sei o que quero', msg: '' }
    errors.value = {}
  } catch (e) {
    // Se o backend falhou (SMTP não configurado, rate limit, etc), oferece WhatsApp como fallback
    toastMsg(e.message || 'Falha no envio. Redirecionando para WhatsApp…')
    sendViaWhatsApp()
  }
  loading.value = false
}
</script>

<template>
  <section class="page">
    <div class="sec-head">
      <div>
        <div class="sh-lbl">Capítulo 08 · fale conosco</div>
        <h2>Onde nos <em>encontrar</em></h2>
      </div>
      <span class="sh-meta">Resposta em até 2h úteis</span>
    </div>

    <div class="contact-grid">
      <div class="contact-card">
        <div class="form-row">
          <div class="field" style="margin:0">
            <div class="field-lbl"><span class="field-name" style="font-size:18px">Seu nome</span></div>
            <input type="text" v-model="form.nome" placeholder="Como te chamamos" :class="{error: errors.nome}" />
            <span v-if="errors.nome" class="field-error">{{ errors.nome }}</span>
          </div>
          <div class="field" style="margin:0">
            <div class="field-lbl"><span class="field-name" style="font-size:18px">WhatsApp</span></div>
            <input type="tel" v-model="form.whats" placeholder="(89) 9 0000-0000" :class="{error: errors.whats}" />
            <span v-if="errors.whats" class="field-error">{{ errors.whats }}</span>
          </div>
        </div>
        <div class="field" style="margin-top:16px">
          <div class="field-lbl">
            <span class="field-name" style="font-size:18px">E-mail</span>
            <span class="field-hint">opcional</span>
          </div>
          <input type="email" v-model="form.email" placeholder="voce@email.com" />
        </div>
        <div class="field">
          <div class="field-lbl"><span class="field-name" style="font-size:18px">Assunto</span></div>
          <select v-model="form.assunto">
            <option>Orçamento — sei o que quero</option>
            <option>Orçamento — preciso de ajuda</option>
            <option>Enviar arquivo para impressão</option>
            <option>Tirar uma dúvida</option>
            <option>Outro assunto</option>
          </select>
        </div>
        <div class="field">
          <div class="field-lbl"><span class="field-name" style="font-size:18px">Mensagem</span></div>
          <textarea rows="5" v-model="form.msg" placeholder="Ex: 200 convites A6, couché 250g, entregar dia 12/06…" :class="{error: errors.msg}"></textarea>
          <span v-if="errors.msg" class="field-error">{{ errors.msg }}</span>
        </div>
        <button class="btn-primary" :class="{loading}" :disabled="loading" @click="submit">
          <span v-if="loading">Enviando…</span>
          <span v-else>Enviar mensagem →</span>
        </button>
      </div>

      <div class="contact-info">
        <h3 v-if="contact.storeName">{{ contact.storeName }}</h3>
        <div v-if="contact.address" class="info-row">
          <span class="info-k">Endereço</span>
          <span class="info-v">{{ contact.address }}</span>
        </div>
        <div v-if="contact.whatsapp" class="info-row">
          <span class="info-k">WhatsApp</span>
          <a class="info-v info-link" :href="`https://wa.me/${contact.whatsapp}`" target="_blank" rel="noopener">
            {{ contact.phoneDisplay || contact.whatsapp }}<br><small>Resposta rápida</small>
          </a>
        </div>
        <div v-if="contact.hours" class="info-row">
          <span class="info-k">Horário</span>
          <span class="info-v">{{ contact.hours }}</span>
        </div>
        <div v-if="contact.instagramUrl" class="info-row">
          <span class="info-k">Instagram</span>
          <a class="info-v info-link" :href="contact.instagramUrl" target="_blank" rel="noopener">
            Instagram<br><small>Veja nossos trabalhos</small>
          </a>
        </div>
        <div v-if="contact.facebookUrl" class="info-row">
          <span class="info-k">Facebook</span>
          <a class="info-v info-link" :href="contact.facebookUrl" target="_blank" rel="noopener">
            Facebook
          </a>
        </div>
        <div v-if="contact.email" class="info-row">
          <span class="info-k">Email</span>
          <a class="info-v info-link" :href="`mailto:${contact.email}`">{{ contact.email }}</a>
        </div>
      </div>
    </div>

    <!-- MAPA — só renderiza se há endereço -->
    <div v-if="contact.address" class="map-wrap">
      <div class="map-label">
        <span class="sh-lbl">Localização</span>
        <strong>{{ contact.address }}</strong>
      </div>
      <iframe
        class="map-frame"
        loading="lazy"
        referrerpolicy="no-referrer-when-downgrade"
        :src="`https://www.google.com/maps?q=${encodeURIComponent(contact.address)}&output=embed`"
        allowfullscreen
      ></iframe>
    </div>
  </section>
</template>
