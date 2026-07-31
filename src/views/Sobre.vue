<script setup>
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { content } from '../stores/content.js'
import { sanitizeRich } from '../utils/sanitize'

const router = useRouter()

// Tudo vem de content.about (gerenciado em ERP → Conteúdo do site → Sobre)
const about = computed(() => content.about || {})
const title       = computed(() => about.value.title || 'Sobre')
const subtitle    = computed(() => about.value.subtitle || '')
const lead        = computed(() => about.value.lead || '')
const paragraphs  = computed(() => Array.isArray(about.value.paragraphs) ? about.value.paragraphs : [])
const stats       = computed(() => Array.isArray(about.value.stats)      ? about.value.stats      : [])
const values      = computed(() => Array.isArray(about.value.values)     ? about.value.values     : [])
const timeline    = computed(() => Array.isArray(about.value.timeline)   ? about.value.timeline   : [])
const team        = computed(() => Array.isArray(about.value.team)       ? about.value.team       : [])

// Cor cíclica pros stats sem cor definida (CMYK)
const inkRotation = ['c', 'm', 'y', 'k']
const statInk = (s, i) => s.cor || s.color || inkRotation[i % inkRotation.length]

// Texto institucional só aparece se há lead OU parágrafos OU stats
const hasIntro = computed(() => lead.value || paragraphs.value.length || stats.value.length)
</script>

<template>
  <section class="page">
    <div class="sec-head">
      <div>
        <div class="sh-lbl">Capítulo 02 · {{ subtitle ? subtitle.toLowerCase() : 'origem' }}</div>
        <h2>{{ title }}</h2>
      </div>
      <span v-if="subtitle" class="sh-meta">{{ subtitle }}</span>
    </div>

    <!-- Texto + stats (só se houver conteúdo) -->
    <div v-if="hasIntro" class="about-grid">
      <div v-if="lead || paragraphs.length" class="about-text">
        <p v-if="lead" class="lead" v-html="sanitizeRich(lead)"></p>
        <p v-for="(p, i) in paragraphs" :key="i" v-html="sanitizeRich(p)"></p>
      </div>

      <div v-if="stats.length" class="stats">
        <div v-for="(s, i) in stats" :key="i" class="stat" :class="statInk(s, i)">
          <span class="slbl">{{ s.label }}</span>
          <div class="snum">{{ s.value }}</div>
          <span class="sdesc">{{ s.desc }}</span>
        </div>
      </div>
    </div>

    <!-- Valores -->
    <template v-if="values.length">
      <div class="sec-head" style="margin-top:64px">
        <div>
          <div class="sh-lbl">O que nos guia</div>
          <h2>Nossos <em>valores</em></h2>
        </div>
      </div>
      <div class="about-values">
        <div v-for="(v, i) in values" :key="i" class="about-value">
          <div class="av-icon">{{ v.icon }}</div>
          <div class="av-label">{{ v.label }}</div>
          <p class="av-desc">{{ v.desc }}</p>
        </div>
      </div>
    </template>

    <!-- Timeline -->
    <template v-if="timeline.length">
      <div class="sec-head" style="margin-top:64px">
        <div>
          <div class="sh-lbl">Nossa história</div>
          <h2>Uma linha do <em>tempo</em></h2>
        </div>
      </div>
      <div class="about-timeline">
        <div v-for="(item, i) in timeline" :key="i" class="tl-item" :class="{ right: i % 2 === 1 }">
          <div class="tl-dot"></div>
          <div class="tl-card">
            <div class="tl-year">{{ item.year }}</div>
            <div class="tl-title">{{ item.title }}</div>
            <p class="tl-desc">{{ item.desc }}</p>
          </div>
        </div>
      </div>
    </template>

    <!-- Equipe -->
    <template v-if="team.length">
      <div class="sec-head" style="margin-top:64px">
        <div>
          <div class="sh-lbl">As pessoas por trás</div>
          <h2>Nossa <em>equipe</em></h2>
        </div>
      </div>
      <div class="about-team">
        <div v-for="(p, i) in team" :key="i" class="team-card">
          <div class="team-avatar" :class="p.cor || p.color || inkRotation[i % inkRotation.length]">
            {{ (p.nome || p.name || '?').charAt(0).toUpperCase() }}
          </div>
          <div class="team-name">{{ p.nome || p.name }}</div>
          <div class="team-cargo">{{ p.cargo || p.role }}</div>
          <p class="team-bio">{{ p.bio }}</p>
        </div>
      </div>
    </template>

    <!-- Empty state quando NADA está cadastrado -->
    <div v-if="!hasIntro && !values.length && !timeline.length && !team.length"
      style="text-align:center;padding:80px 20px">
      <div style="font-size:36px;color:var(--line-soft);margin-bottom:8px">∅</div>
      <p style="font-family:'Instrument Serif',serif;font-size:22px;color:var(--muted);margin:0">
        Conteúdo da página "Sobre" ainda não cadastrado.
      </p>
      <p style="font-size:13px;color:var(--muted);margin-top:8px">
        Configure em <strong>ERP → Ecommerce → Conteúdo do site → Sobre</strong>.
      </p>
    </div>

    <!-- CTA -->
    <div class="about-cta">
      <h3>Vamos imprimir juntos?</h3>
      <p>Fale com a gente ou veja nosso catálogo.</p>
      <div style="display:flex;gap:12px;justify-content:center;margin-top:24px;flex-wrap:wrap">
        <button class="btn-primary" @click="router.push('/contato')">Falar conosco →</button>
        <button class="btn-secondary" @click="router.push('/catalogo')">Ver catálogo</button>
      </div>
    </div>
  </section>
</template>
