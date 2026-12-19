<script setup lang="ts">
import ComingSoon from '@/components/ComingSoon.vue'

defineProps<{ id: string }>()
</script>

<template>
  <ComingSoon title="Recette" text="La fiche recette arrive à la prochaine étape." />
</template>
