<script setup lang="ts">
/** Écran d'attente pour les parties de l'app qui arrivent dans les prochaines étapes. */
defineProps<{ title: string; text: string }>()
</script>

<template>
  <section class="page soon">
    <h1 class="title-xl">{{ title }}</h1>
    <div class="card soon__card">
      <p class="eyebrow">Bientôt</p>
      <p>{{ text }}</p>
    </div>
  </section>
</template>

<style scoped>
.soon {
  display: flex;
  flex-direction: column;
  gap: 20px;
  padding-top: 32px;
}

.soon__card {
  padding: 16px;
}

.soon__card p {
  margin: 0;
}

.soon__card .eyebrow {
  margin-bottom: 6px;
}
</style>
