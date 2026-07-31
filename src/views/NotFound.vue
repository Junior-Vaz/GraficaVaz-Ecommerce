<script setup>
import { RouterLink } from 'vue-router'
</script>

<template>
  <section class="nf-page">
    <div class="nf-inner">
      <div class="nf-eyebrow">
        <span class="nf-num">404</span>
        <span>Página não encontrada</span>
      </div>

      <h1 class="nf-title">
        Esta página<br>
        <em>sumiu no papel.</em>
      </h1>

      <p class="nf-desc">
        O endereço que você acessou não existe ou foi movido.<br>
        Tente navegar pelo menu ou volte para o início.
      </p>

      <div class="nf-actions">
        <RouterLink to="/" class="nf-btn-primary">
          Ir para o início <span class="arr"></span>
        </RouterLink>
        <RouterLink to="/catalogo" class="nf-btn-ghost">Ver catálogo</RouterLink>
        <RouterLink to="/contato" class="nf-btn-ghost">Falar conosco</RouterLink>
      </div>
    </div>

    <div class="nf-big">404</div>
  </section>
</template>

<style scoped>
.nf-page {
  min-height: 70vh;
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 80px 40px;
  border-bottom: 1.5px solid var(--line);
  position: relative;
  overflow: hidden;
}

.nf-inner {
  position: relative;
  z-index: 2;
  max-width: 720px;
}

.nf-eyebrow {
  display: flex;
  align-items: center;
  gap: 14px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: var(--muted);
  margin-bottom: 28px;
}

.nf-num {
  background: var(--m);
  color: #fff;
  padding: 4px 12px;
  font-weight: 700;
}

.nf-title {
  font-family: 'Instrument Serif', serif;
  font-weight: 400;
  font-size: clamp(56px, 7vw, 108px);
  line-height: 0.92;
  letter-spacing: -0.025em;
  margin: 0 0 32px;
}

.nf-title em {
  font-style: italic;
  display: block;
}

.nf-desc {
  font-size: 16px;
  line-height: 1.65;
  color: var(--ink-2);
  margin: 0 0 40px;
}

.nf-actions {
  display: flex;
  align-items: center;
  gap: 16px;
  flex-wrap: wrap;
}

.nf-btn-primary {
  display: inline-flex;
  align-items: center;
  gap: 14px;
  background: var(--ink);
  color: var(--paper);
  padding: 18px 28px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 12px;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  font-weight: 500;
  transition: background .15s, transform .15s;
}
.nf-btn-primary:hover { background: var(--m); transform: translateX(4px) }

.arr {
  width: 28px; height: 1.5px;
  background: currentColor;
  position: relative;
  display: inline-block;
}
.arr::after {
  content: "";
  position: absolute;
  right: 0; top: -4px;
  border: 1.5px solid currentColor;
  border-left: none; border-bottom: none;
  width: 9px; height: 9px;
  transform: rotate(45deg);
  transform-origin: right;
}

.nf-btn-ghost {
  display: inline-flex;
  align-items: center;
  padding: 17px 24px;
  border: 1px solid var(--line-soft);
  font-family: 'JetBrains Mono', monospace;
  font-size: 12px;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: var(--ink-2);
  transition: border-color .15s, color .15s;
}
.nf-btn-ghost:hover { border-color: var(--ink); color: var(--ink) }

.nf-big {
  position: absolute;
  right: -20px;
  bottom: -20px;
  font-family: 'Instrument Serif', serif;
  font-style: italic;
  font-size: clamp(160px, 22vw, 360px);
  line-height: 0.8;
  color: var(--paper-2);
  pointer-events: none;
  user-select: none;
  letter-spacing: -0.04em;
  z-index: 1;
}
</style>
