<script setup>
import { content } from '../stores/content.js'
defineProps({ size: { type: Number, default: 44 } })
const contact = content.config
</script>

<template>
  <div class="brand">
    <div class="brand-mark" :style="{ width: size+'px', height: size+'px' }">
      <span class="m" :style="{ fontSize: (size*0.5)+'px' }">{{ (contact.storeName || '?').charAt(0).toUpperCase() }}</span>
    </div>
    <div>
      <div class="brand-name">{{ contact.storeName || 'Loja' }}</div>
      <div v-if="contact.address" class="brand-sub">{{ contact.address }}</div>
    </div>
  </div>
</template>
