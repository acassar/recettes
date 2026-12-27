<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import type { TrashedRecipeDto } from '@recettes/shared'
import { api } from '@/api/client'
import AppIcon from '@/components/AppIcon.vue'
import { useRecipesStore } from '@/stores/recipes'

const recipes = useRecipesStore()
const items = ref<TrashedRecipeDto[] | null>(null)
const error = ref<string | null>(null)
const restoreError = ref<string | null>(null)

const dateFormat = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long' })

onMounted(async () => {
  try {
    items.value = await api<TrashedRecipeDto[]>('/recipes/trash')
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Une erreur est survenue.'
  }
})

async function restore(item: TrashedRecipeDto) {
  restoreError.value = null
  try {
    await api(`/recipes/${item.id}/restore`, { method: 'POST' })
    // L'accueil et la recherche gardent la liste en mémoire.
    if (recipes.loaded) void recipes.load(true)
    items.value = items.value?.filter((i) => i.id !== item.id) ?? null
  } catch (e) {
    restoreError.value = e instanceof Error ? e.message : 'Une erreur est survenue.'
  }
}
</script>

<template>
  <section class="page trash">
    <h1 class="title-xl">Corbeille</h1>
    <p class="muted">
      Les recettes supprimées restent ici : tu peux les remettre en place à tout moment.
    </p>
    <p v-if="restoreError" class="error" role="alert">{{ restoreError }}</p>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <p v-else-if="!items" class="muted" role="status">Chargement…</p>
    <div v-else-if="!items.length" class="card trash__empty">
      <AppIcon name="trash" :size="24" />
      La corbeille est vide.
    </div>
    <ul v-else class="trash__list">
      <li v-for="item in items" :key="item.id" class="card trash__item">
        <img v-if="item.photoUrl" :src="item.photoUrl" alt="" class="trash__photo" />
        <span v-else class="trash__photo trash__photo--empty" aria-hidden="true">
          <AppIcon name="leaf" :size="20" />
        </span>
        <RouterLink :to="{ name: 'recipe', params: { id: item.id } }" class="trash__title">
          <strong>{{ item.title }}</strong>
          <span class="muted">supprimée le {{ dateFormat.format(new Date(item.deletedAt)) }}</span>
        </RouterLink>
        <button type="button" class="btn btn--ghost" @click="restore(item)">Restaurer</button>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.trash {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.trash > p {
  margin: 0;
}

.trash__empty {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 16px;
  color: var(--c-muted);
}

.trash__list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.trash__item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px;
}

.trash__photo {
  flex: none;
  width: 52px;
  height: 52px;
  border-radius: 10px;
  object-fit: cover;
}

.trash__photo--empty {
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--c-accent-soft);
  color: var(--c-accent);
}

.trash__title {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  font-size: 15px;
}

.trash__title span {
  font-size: 13px;
}
</style>
