<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import {
  SORTS,
  SORT_LABELS,
  countActiveFilters,
  currentMonth,
  emptyFilters,
  filtersFromQuery,
  filtersToQuery,
  searchRecipes,
  type SearchFilters,
  type SortId,
} from '@recettes/shared'
import AppIcon from '@/components/AppIcon.vue'
import RecipeCard from '@/components/RecipeCard.vue'
import { useFilterContext } from '@/composables/useFilterContext'
import { useRecipesStore } from '@/stores/recipes'
import { activeOptions } from '@/utils/filterOptions'
import { pluralRecipes } from '@/utils/format'

const route = useRoute()
const router = useRouter()
const recipes = useRecipesStore()
const ctx = useFilterContext()
const month = currentMonth()

/** Les filtres vivent dans l'adresse : retour arrière et liens partagés fonctionnent. */
const filters = computed(() => filtersFromQuery(route.query))
const results = computed(() => searchRecipes(recipes.summaries, filters.value, month))
const chips = computed(() => activeOptions(filters.value, ctx.value))
const activeCount = computed(() => countActiveFilters(filters.value))

// Le champ texte suit l'adresse, avec un court délai pour ne pas réécrire
// l'historique à chaque lettre.
const text = ref(filters.value.q)
let timer: ReturnType<typeof setTimeout> | undefined

/** Filtres de l'adresse, avec le texte en cours de frappe (pas encore écrit dans l'adresse). */
function current(): SearchFilters {
  return { ...filters.value, q: text.value }
}

function update(f: SearchFilters) {
  clearTimeout(timer)
  void router.replace({ name: 'search', query: filtersToQuery(f) })
}

watch(text, () => {
  clearTimeout(timer)
  timer = setTimeout(() => update(current()), 200)
})
onBeforeUnmount(() => clearTimeout(timer))

const filtersLink = computed(() => ({
  name: 'search-filters',
  query: filtersToQuery({ ...filters.value, q: text.value }),
}))
watch(
  () => filters.value.q,
  (q) => {
    if (q !== text.value.trim()) text.value = q
  },
)

function setSort(event: Event) {
  update({ ...current(), sort: (event.target as HTMLSelectElement).value as SortId })
}

function clearAll() {
  text.value = ''
  update({ ...emptyFilters(), sort: filters.value.sort })
}

onMounted(() => {
  void recipes.load()
})
</script>

<template>
  <div class="page search">
    <h1 class="search__title">Chercher</h1>

    <form class="search__box" role="search" @submit.prevent>
      <AppIcon name="search" :size="20" />
      <input
        v-model="text"
        type="search"
        class="search__input"
        placeholder="Une recette, un ingrédient…"
        aria-label="Rechercher une recette"
        enterkeyhint="search"
      />
    </form>

    <div class="search__chips">
      <RouterLink
        :to="filtersLink"
        class="search__filters"
        :class="{ 'search__filters--on': activeCount > 0 }"
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          aria-hidden="true"
        >
          <path d="M4 6h16M7 12h10M10 18h4" />
        </svg>
        Filtres<template v-if="activeCount"> · {{ activeCount }}</template>
      </RouterLink>
      <button
        v-for="chip in chips"
        :key="chip.key"
        type="button"
        class="search__chip"
        :aria-label="`Retirer le filtre ${chip.label}`"
        @click="update(chip.toggle(current()))"
      >
        {{ chip.label }} <span aria-hidden="true">×</span>
      </button>
    </div>

    <p v-if="recipes.loading && !recipes.loaded" class="muted">Chargement des recettes…</p>
    <div v-else-if="recipes.error && !recipes.loaded" class="card search__empty" role="alert">
      <p>{{ recipes.error }}</p>
      <button type="button" class="btn" @click="recipes.load(true)">Réessayer</button>
    </div>

    <template v-else-if="recipes.loaded">
      <div class="search__bar">
        <span aria-live="polite">{{ pluralRecipes(results.length) }}</span>
        <label class="search__sort">
          Trier :
          <select :value="filters.sort" @change="setSort">
            <option v-for="s in SORTS" :key="s" :value="s">{{ SORT_LABELS[s] }}</option>
          </select>
        </label>
      </div>

      <ul v-if="results.length" class="search__results">
        <li v-for="r in results" :key="r.id"><RecipeCard :recipe="r" /></li>
      </ul>

      <div v-else class="card search__empty">
        <template v-if="recipes.summaries.length">
          <h2>Aucune recette ne correspond</h2>
          <p class="muted">Essaie un autre mot ou retire un filtre.</p>
          <button v-if="activeCount || filters.q" type="button" class="btn" @click="clearAll">
            Tout effacer
          </button>
        </template>
        <template v-else>
          <h2>Pas encore de recette</h2>
          <p class="muted">Ajoute la première, elle apparaîtra ici.</p>
          <RouterLink to="/ajouter" class="btn">Ajouter une recette</RouterLink>
        </template>
      </div>
    </template>
  </div>
</template>

<style scoped>
.search {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.search__title {
  font-size: 28px;
  font-weight: 700;
}

.search__box {
  height: 50px;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 14px;
  border-radius: 14px;
  background: var(--c-surface);
  border: 2px solid var(--c-accent);
  color: var(--c-muted);
}

.search__input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: 0;
  background: transparent;
  font-size: 16px;
  color: var(--c-ink);
}

.search__chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.search__filters,
.search__chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 40px;
  padding: 0 14px;
  border-radius: 20px;
  font-size: 14px;
}

.search__filters {
  font-weight: 500;
  background: var(--c-surface);
  border: 1px solid var(--c-border-strong);
}

.search__filters--on {
  background: var(--c-ink);
  border-color: var(--c-ink);
  color: #fff;
}

.search__chip {
  border: 0;
  background: var(--c-accent-soft);
  cursor: pointer;
}

.search__bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 14px;
  color: var(--c-muted);
}

.search__sort select {
  min-height: 40px;
  border: 0;
  background: transparent;
  font-weight: 600;
  color: var(--c-ink);
  cursor: pointer;
}

.search__results {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.search__empty {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 20px;
}

.search__empty h2 {
  font-size: 20px;
}

.search__empty p {
  margin: 0;
}

.search__empty .btn {
  align-self: flex-start;
}
</style>
