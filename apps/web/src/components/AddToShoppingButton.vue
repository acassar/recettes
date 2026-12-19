<script setup lang="ts">
import { ref } from 'vue'
import { RouterLink } from 'vue-router'
import AppIcon from '@/components/AppIcon.vue'
import { useShoppingStore } from '@/stores/shopping'

/**
 * « Ajouter aux courses » : ajoute les ingrédients d'une recette à la liste du
 * groupe, pour le nombre de parts choisi (sinon celui de la recette). Cliquer
 * de nouveau met à jour les parts sans doubler les quantités.
 */
const props = defineProps<{ recipeId: string; servings?: number }>()

const shopping = useShoppingStore()
const state = ref<'idle' | 'saving' | 'done'>('idle')
const error = ref<string | null>(null)

async function add() {
  state.value = 'saving'
  error.value = null
  try {
    await shopping.addRecipe(props.recipeId, props.servings)
    state.value = 'done'
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Une erreur est survenue.'
    state.value = 'idle'
  }
}
</script>

<template>
  <div class="add-shop">
    <button type="button" class="btn add-shop__btn" :disabled="state === 'saving'" @click="add">
      <AppIcon :name="state === 'done' ? 'check' : 'cart'" :size="18" />
      {{ state === 'done' ? 'Dans la liste de courses' : 'Ajouter aux courses' }}
    </button>
    <p v-if="state === 'done'" class="add-shop__note" role="status">
      Ingrédients ajoutés.
      <RouterLink :to="{ name: 'shopping' }" class="add-shop__link">Voir la liste</RouterLink>
    </p>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
  </div>
</template>

<style scoped>
.add-shop {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.add-shop__btn {
  width: 100%;
}

.add-shop__note {
  margin: 0;
  font-size: 14px;
  color: var(--c-muted);
}

.add-shop__link {
  color: var(--c-accent);
  font-weight: 600;
  text-decoration: underline;
}
</style>
