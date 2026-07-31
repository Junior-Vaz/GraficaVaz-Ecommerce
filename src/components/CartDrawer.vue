<script setup>
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { cart, removeFromCart, clearCart, checkoutCart, cartTotal } from '../store.js'

const router = useRouter()
const goCheckout = () => { cart.open = false; router.push('/checkout') }
const continueShopping = () => { cart.open = false }
const fmt = (v) => v.toFixed(2).replace('.', ',')

// Permite editar quantidade direto no drawer (sem precisar voltar pro produto).
function changeQty(item, delta) {
  const next = (item.qty || 1) + delta
  if (next < 1) return
  item.qty = next
}

// Total formatado pra mostrar no header / subtotal
const total = computed(() => cartTotal())
</script>

<template>
  <transition name="drawer">
    <div class="cart-overlay" v-if="cart.open" @click.self="cart.open = false">
      <div class="cart-drawer">
        <div class="cd-head">
          <div>
            <div class="sh-lbl">Sua sacola</div>
            <div class="cd-count">{{ cart.items.length }} {{ cart.items.length === 1 ? 'item' : 'itens' }}</div>
          </div>
          <button class="cd-close" @click="cart.open = false">×</button>
        </div>

        <div class="cd-empty" v-if="!cart.items.length">
          <div class="cd-empty-icon">◻</div>
          <p>Sua sacola está vazia.</p>
          <small>Adicione produtos no catálogo para solicitar orçamento.</small>
        </div>

        <div class="cd-list" v-else>
          <div class="cd-item" v-for="(item, i) in cart.items" :key="item.id || item.name">
            <!-- Foto do produto pra reconhecimento visual rápido -->
            <div v-if="item.img || item.photo" class="cd-item-img" :style="{ backgroundImage: `url(${item.img || item.photo})` }"></div>
            <div v-else class="cd-item-img cd-item-img-placeholder">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
            </div>
            <div class="cd-item-info">
              <div class="cd-item-name">{{ item.name }}</div>
              <div v-if="item.desc" class="cd-item-desc">{{ item.desc }}</div>
              <div class="cd-item-row">
                <!-- Stepper de quantidade — editar direto no drawer (UX moderna) -->
                <div class="cd-item-qty-stepper">
                  <button type="button" @click="changeQty(item, -1)" :disabled="item.qty <= 1" aria-label="Diminuir">−</button>
                  <span>{{ item.qty }}</span>
                  <button type="button" @click="changeQty(item, +1)" aria-label="Aumentar">+</button>
                </div>
                <strong class="cd-item-price">R$ {{ fmt(Number(item.price || 0) * (item.qty || 1)) }}</strong>
              </div>
            </div>
            <button class="cd-remove" @click="removeFromCart(i)" title="Remover" aria-label="Remover">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-2 14a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L5 6"/></svg>
            </button>
          </div>
        </div>

        <div class="cd-foot" v-if="cart.items.length">
          <div class="cd-subtotal">
            <span>Subtotal</span>
            <strong>R$ {{ fmt(total) }}</strong>
          </div>
          <p class="cd-note">Frete e descontos calculados no checkout.</p>
          <button class="cd-cta" @click="goCheckout">Finalizar compra →</button>
          <button class="cd-cta-sec" @click="continueShopping">Continuar comprando</button>
          <button class="cd-cta-tertiary" @click="checkoutCart">Pedir pelo WhatsApp</button>
          <button class="cd-clear" @click="clearCart">Limpar sacola</button>
        </div>
      </div>
    </div>
  </transition>
</template>
