<script setup lang="ts">
import { computed } from 'vue'
import type { IngredientCategory } from '@recettes/shared'
import { CATEGORY_ART } from '@/recipes/categoryArt'

/**
 * Dessin d'un ingrédient, sinon celui de son rayon. Le SVG vient du catalogue,
 * que chacun peut modifier : il est montré comme une image, où aucun script ne
 * s'exécute, et jamais injecté dans la page.
 */
const props = defineProps<{ svg?: string | null; category: IngredientCategory | null }>()

const src = computed(
  () =>
    `data:image/svg+xml,${encodeURIComponent(props.svg || CATEGORY_ART[props.category ?? 'autre'])}`,
)
</script>

<template>
  <img :src="src" alt="" class="art" />
</template>

<style scoped>
.art {
  flex: none;
  display: block;
  width: 36px;
  height: 36px;
  object-fit: contain;
}
</style>
