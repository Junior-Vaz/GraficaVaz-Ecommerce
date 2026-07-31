<script setup>
import { ref, computed } from 'vue'
import { content } from '../stores/content.js'

// FAQs gerenciáveis no admin (Ecommerce → Conteúdo do site → FAQs)
const faqs = computed(() => content.faqs)

const openFaq = ref(-1)
const toggle = (i) => openFaq.value = openFaq.value === i ? -1 : i
</script>

<template>
  <section class="page">
    <div class="sec-head">
      <div>
        <div class="sh-lbl">Capítulo 07 · dúvidas</div>
        <h2>Perguntas <em>frequentes</em></h2>
      </div>
      <span class="sh-meta">06 respostas rápidas</span>
    </div>

    <div v-if="faqs.length" class="faqs">
      <div
        v-for="(f,i) in faqs" :key="i"
        class="faq"
        :class="{open: openFaq===i}"
        @click="toggle(i)"
      >
        <div class="faq-row">
          <span class="faq-n">N° {{ String(i+1).padStart(2,'0') }}</span>
          <div class="faq-q">{{ f.q }}</div>
          <div class="faq-plus">+</div>
        </div>
        <div class="faq-a">{{ f.a }}</div>
      </div>
    </div>
    <div v-else style="text-align:center;padding:80px 20px">
      <div style="font-size:36px;color:var(--line-soft);margin-bottom:8px">∅</div>
      <p style="font-family:'Instrument Serif',serif;font-size:22px;color:var(--muted);margin:0">
        Nenhuma pergunta cadastrada ainda.
      </p>
    </div>
  </section>
</template>
