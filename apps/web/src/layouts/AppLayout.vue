<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue'
import { RouterView } from 'vue-router'
import BottomNav from '@/components/BottomNav.vue'
import { useSessionStore } from '@/stores/session'

const session = useSessionStore()

/** L'app installée reste ouverte longtemps : au retour, on relit les noms des groupes. */
function onVisible() {
  if (document.visibilityState === 'visible') void session.refreshGroups()
}
onMounted(() => document.addEventListener('visibilitychange', onVisible))
onBeforeUnmount(() => document.removeEventListener('visibilitychange', onVisible))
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
  min-height: 100svh;
  display: flex;
  flex-direction: column;
}

.layout__main {
  flex: 1;
  padding-bottom: calc(var(--nav-height) + var(--safe-bottom-max) + var(--timers-height));
}
</style>
