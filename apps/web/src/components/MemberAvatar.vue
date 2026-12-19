<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{ name: string; color: string; size?: number }>()
const initial = computed(() => props.name.trim().charAt(0).toUpperCase())
</script>

<template>
  <span
    class="avatar"
    :style="{ background: color, width: `${size ?? 44}px`, height: `${size ?? 44}px` }"
    aria-hidden="true"
    >{{ initial }}</span
  >
</template>

<style scoped>
.avatar {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  color: #fff;
  font-weight: 600;
}
</style>
