<script setup>
/**
 * Carrossel "Você viu recentemente" — usa o histórico do localStorage.
 *
 * Aparece em qualquer página que importar o componente. No PDP, passa o
 * `excludeId` do produto atual pra não sugerir o que já está aberto.
 */
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { recentlyViewed } from '../stores/recently-viewed.js'

const props = defineProps({
  excludeId: { type: [String, Number], default: null },
  title:     { type: String, default: 'Você viu recentemente' },
  limit:     { type: Number, default: 8 },
})

const router = useRouter()

const items = computed(() => {
  return recentlyViewed.items
    .filter(i => props.excludeId == null || String(i.id) !== String(props.excludeId))
    .slice(0, props.limit)
})

const goTo = (slug) => router.push(`/produto/${slug}`)
</script>

<template>
  <section v-if="items.length" class="rv-section">
    <div class="rv-head">
      <h3 class="rv-title">{{ title }}</h3>
      <span class="rv-count">{{ items.length }} produto{{ items.length === 1 ? '' : 's' }}</span>
    </div>
    <div class="rv-scroll">
      <div
        v-for="i in items"
        :key="i.id"
        class="rv-card"
        @click="goTo(i.slug || i.id)"
        role="button"
        :aria-label="`Ver ${i.name}`"
      >
        <div class="rv-card-img" :style="{ backgroundImage: `url(${i.photo})` }"></div>
        <div class="rv-card-body">
          <div class="rv-card-name">{{ i.name }}</div>
          <div class="rv-card-price" v-if="i.price">R$ <strong>{{ i.price }}</strong></div>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.rv-section {
  max-width: 1400px;
  margin: 32px auto 0;
  padding: 24px 40px;
  border-top: 1px solid var(--line-soft);
}
.rv-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-bottom: 16px;
}
.rv-title {
  font-family: 'Instrument Serif', serif;
  font-size: 24px;
  font-weight: 400;
  font-style: italic;
  letter-spacing: -0.02em;
  color: var(--ink);
  margin: 0;
}
.rv-count {
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  color: var(--muted);
  text-transform: uppercase;
  letter-spacing: 0.08em;
}
.rv-scroll {
  display: flex;
  gap: 12px;
  overflow-x: auto;
  scroll-snap-type: x mandatory;
  scrollbar-width: thin;
  padding-bottom: 4px;
}
.rv-scroll::-webkit-scrollbar { height: 6px; }
.rv-scroll::-webkit-scrollbar-thumb { background: var(--line-soft); border-radius: 3px; }
.rv-card {
  flex: 0 0 160px;
  scroll-snap-align: start;
  cursor: pointer;
  background: var(--paper);
  border: 1px solid var(--line-soft);
  display: flex;
  flex-direction: column;
  transition: border-color 0.15s, transform 0.15s;
}
.rv-card:hover {
  border-color: var(--ink);
  transform: translateY(-2px);
}
.rv-card-img {
  width: 100%;
  aspect-ratio: 1/1;
  background-size: cover;
  background-position: center;
  background-color: var(--paper-2);
}
.rv-card-body { padding: 10px 12px; }
.rv-card-name {
  font-size: 13px;
  color: var(--ink);
  line-height: 1.3;
  margin-bottom: 4px;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.rv-card-price {
  font-size: 13px;
  color: var(--ink);
  font-weight: 300;
}
.rv-card-price strong { font-weight: 700; }

@media (max-width: 768px) {
  .rv-section { padding: 20px 16px; margin-top: 24px; }
  .rv-title { font-size: 20px; }
  .rv-card { flex: 0 0 140px; }
}
</style>
