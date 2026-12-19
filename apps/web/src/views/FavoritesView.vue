<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { RouterLink } from 'vue-router'
import { currentMonth, emptyFilters, searchRecipes } from '@recettes/shared'
import RecipeCard from '@/components/RecipeCard.vue'
import { useRecipesStore } from '@/stores/recipes'
import { useSessionStore } from '@/stores/session'

const session = useSessionStore()
const recipes = useRecipesStore()

const favorites = computed(() =>
  session.memberId
    ? searchRecipes(
        recipes.summaries,
        { ...emptyFilters(), favoriteOf: [session.memberId], sort: 'alpha' },
        currentMonth(),
      )
    : [],
)

onMounted(() => {
  void recipes.load()
})
</script>

<template>
  <div class="page favorites">
    <h1 class="favorites__title">Favoris</h1>
    <p v-if="recipes.loading && !recipes.loaded" class="muted">Chargement des recettes…</p>
    <p v-else-if="recipes.error && !recipes.loaded" class="error" role="alert">
      {{ recipes.error }}
    </p>
    <template v-else-if="recipes.loaded">
      <ul v-if="favorites.length" class="favorites__list">
        <li v-for="r in favorites" :key="r.id"><RecipeCard :recipe="r" /></li>
      </ul>
      <div v-else class="card favorites__empty">
        <h2>Pas encore de favori</h2>
        <p class="muted">Ajoute une recette à tes favoris depuis sa fiche, elle apparaîtra ici.</p>
        <RouterLink to="/recherche" class="btn">Parcourir les recettes</RouterLink>
      </div>
    </template>
  </div>
</template>

<style scoped>
.favorites {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.favorites__title {
  font-size: 28px;
  font-weight: 700;
}

.favorites__list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.favorites__empty {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 20px;
}

.favorites__empty h2 {
  font-size: 20px;
}

.favorites__empty p {
  margin: 0;
}

.favorites__empty .btn {
  align-self: flex-start;
}
</style>
