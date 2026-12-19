<script setup lang="ts">
import { RouterView } from 'vue-router'
import BottomNav from '@/components/BottomNav.vue'
</script>

<template>
  <div class="layout">
    <main class="layout__main">
      <RouterView />
    </main>
    <BottomNav />
  </div>
</template>

<style scoped>
.layout {
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
}

.layout__main {
  flex: 1;
  padding-bottom: calc(var(--nav-height) + env(safe-area-inset-bottom));
}
</style>
