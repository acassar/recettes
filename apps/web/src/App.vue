<script setup lang="ts">
import { RouterView, useRoute } from 'vue-router'
import UpdateBanner from '@/components/UpdateBanner.vue'

const route = useRoute()
</script>

<template>
  <!-- Pas pendant la saisie d'une recette : recharger la ferait perdre. Le bandeau attend la sortie. -->
  <UpdateBanner v-if="!route.meta.form" />
  <RouterView />
</template>
