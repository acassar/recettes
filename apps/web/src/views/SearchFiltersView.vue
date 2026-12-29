<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import {
  currentMonth,
  emptyFilters,
  filtersFromQuery,
  filtersToQuery,
  normalizeText,
  searchRecipes,
  type SearchFilters,
} from '@recettes/shared'
import { useFilterContext } from '@/composables/useFilterContext'
import { useHoldUpdate } from '@/pwa/update'
import { useRecipesStore } from '@/stores/recipes'
import { filterSections, ingredientOptions, type FilterOption } from '@/utils/filterOptions'
import { pluralRecipes } from '@/utils/format'

/**
 * Écran des filtres : on coche librement, le bouton du bas montre en direct
 * combien de recettes correspondent, et n'applique qu'au clic.
 */
const route = useRoute()
const router = useRouter()
const recipes = useRecipesStore()
const ctx = useFilterContext()
const month = currentMonth()

const draft = ref<SearchFilters>(filtersFromQuery(route.query))
const applied = JSON.stringify(draft.value)
useHoldUpdate(() => JSON.stringify(draft.value) !== applied)
const sections = computed(() => filterSections(ctx.value))
const chosenIngredients = computed(() => ingredientOptions(draft.value, ctx.value))
const count = computed(() => searchRecipes(recipes.summaries, draft.value, month).length)
const backLink = computed(() => ({ name: 'search', query: route.query }))

function toggle(option: FilterOption) {
  draft.value = option.toggle(draft.value)
}

function reset() {
  // Le texte cherché et le tri ne sont pas des filtres : on les garde.
  draft.value = { ...emptyFilters(), q: draft.value.q, sort: draft.value.sort }
}

function apply() {
  void router.push({ name: 'search', query: filtersToQuery(draft.value) })
}

// Ingrédients avec / sans : saisie avec suggestions parmi ceux des recettes du groupe.
const ingredientText = ref('')
const suggestions = computed(() => {
  const terms = normalizeText(ingredientText.value).split(/\s+/).filter(Boolean)
  if (terms.length === 0) return []
  const chosen = new Set([...draft.value.withIngredients, ...draft.value.withoutIngredients])
  return recipes.usedIngredients
    .filter((i) => !chosen.has(i.id))
    .filter((i) => {
      // Chaque mot tapé doit commencer un mot du nom : « pomme d » trouve « Pomme de terre ».
      const words = normalizeText(i.name).split(/\s+/)
      return terms.every((t) => words.some((w) => w.startsWith(t)))
    })
    .slice(0, 6)
})

function addIngredient(id: string, mode: 'with' | 'without') {
  const key = mode === 'with' ? 'withIngredients' : 'withoutIngredients'
  draft.value = { ...draft.value, [key]: [...draft.value[key], id] }
  ingredientText.value = ''
}

onMounted(() => {
  void recipes.load()
})
</script>

<template>
  <div class="filters">
    <header class="filters__top">
      <RouterLink :to="backLink" class="filters__icon" aria-label="Fermer sans appliquer">
        <svg
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          aria-hidden="true"
        >
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </RouterLink>
      <h1 class="filters__title">Filtres</h1>
      <button type="button" class="filters__reset" @click="reset">Effacer</button>
    </header>

    <div class="filters__body">
      <section v-for="section in sections.slice(0, 4)" :key="section.id" class="filters__section">
        <div>
          <h2 class="filters__h2">{{ section.label }}</h2>
          <p v-if="section.hint" class="filters__hint">{{ section.hint }}</p>
        </div>
        <div class="filters__options">
          <button
            v-for="o in section.options"
            :key="o.key"
            type="button"
            class="option"
            :aria-pressed="o.isOn(draft)"
            @click="toggle(o)"
          >
            {{ o.label }}
          </button>
        </div>
      </section>

      <section class="filters__section">
        <div>
          <h2 class="filters__h2">Ingrédients</h2>
          <p class="filters__hint">Ce que tu as dans le frigo, ou ce que tu veux éviter</p>
        </div>
        <div v-if="chosenIngredients.length" class="filters__options">
          <button
            v-for="o in chosenIngredients"
            :key="o.key"
            type="button"
            class="option"
            aria-pressed="true"
            :aria-label="`Retirer ${o.label}`"
            @click="toggle(o)"
          >
            {{ o.label }} <span aria-hidden="true">×</span>
          </button>
        </div>
        <label class="filters__ingredient">
          <span class="visually-hidden">Chercher un ingrédient</span>
          <input
            v-model="ingredientText"
            class="field"
            type="search"
            placeholder="Poireau, champignons…"
            autocomplete="off"
          />
        </label>
        <ul v-if="suggestions.length" class="suggestions">
          <li v-for="i in suggestions" :key="i.id" class="suggestion">
            <span class="suggestion__name">{{ i.name }}</span>
            <button type="button" class="suggestion__btn" @click="addIngredient(i.id, 'with')">
              Avec
            </button>
            <button type="button" class="suggestion__btn" @click="addIngredient(i.id, 'without')">
              Sans
            </button>
          </li>
        </ul>
        <p v-else-if="ingredientText.trim()" class="filters__hint">
          Aucun ingrédient de vos recettes ne correspond.
        </p>
      </section>

      <section v-for="section in sections.slice(4)" :key="section.id" class="filters__section">
        <div>
          <h2 class="filters__h2">{{ section.label }}</h2>
          <p v-if="section.hint" class="filters__hint">{{ section.hint }}</p>
        </div>
        <div class="filters__options">
          <button
            v-for="o in section.options"
            :key="o.key"
            type="button"
            class="option"
            :aria-pressed="o.isOn(draft)"
            @click="toggle(o)"
          >
            {{ o.label }}
          </button>
        </div>
      </section>
    </div>

    <div class="filters__timers" />
    <footer class="filters__footer">
      <button type="button" class="btn filters__apply" @click="apply">
        Voir {{ pluralRecipes(count) }}
      </button>
    </footer>
  </div>
</template>

<style scoped>
.filters {
  max-width: var(--page-max);
  margin: 0 auto;
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
}

.filters__top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 12px 12px 8px;
}

.filters__icon,
.filters__reset {
  min-width: 44px;
  height: 44px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.filters__reset {
  padding: 0 8px;
  border: 0;
  background: transparent;
  font-size: 14px;
  font-weight: 500;
  color: var(--c-accent);
  cursor: pointer;
}

.filters__title {
  font-size: 22px;
  font-weight: 700;
}

.filters__body {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 22px;
  padding: 0 20px 24px;
}

.filters__section {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.filters__h2 {
  font-family: var(--font-body);
  font-size: 15px;
  font-weight: 600;
  letter-spacing: 0;
}

.filters__hint {
  margin: 2px 0 0;
  font-size: 13px;
  color: var(--c-muted);
}

.filters__options {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.option {
  min-height: 40px;
  padding: 0 14px;
  border-radius: 20px;
  border: 1px solid var(--c-border-strong);
  background: var(--c-surface);
  font-size: 14px;
  cursor: pointer;
}

.option[aria-pressed='true'] {
  border-color: var(--c-accent);
  background: var(--c-accent);
  color: #fff;
}

.filters__ingredient .field {
  width: 100%;
}

.suggestions {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  border: 1px solid var(--c-border);
  border-radius: var(--radius-s);
  background: var(--c-surface);
}

.suggestion {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 6px 4px 14px;
}

.suggestion + .suggestion {
  border-top: 1px solid var(--c-border);
}

.suggestion__name {
  flex: 1;
}

.suggestion__btn {
  min-height: 40px;
  padding: 0 12px;
  border: 1px solid var(--c-border-strong);
  border-radius: 20px;
  background: var(--c-surface);
  font-size: 14px;
  cursor: pointer;
}

.filters__timers {
  flex: none;
  height: var(--timers-height);
}

.filters__footer {
  position: sticky;
  bottom: 0;
  padding: 16px 20px calc(16px + env(safe-area-inset-bottom));
  background: var(--c-surface);
  border-top: 1px solid var(--c-border);
}

.filters__apply {
  width: 100%;
  min-height: 52px;
  font-size: 16px;
}

.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}
</style>
