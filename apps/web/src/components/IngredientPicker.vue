<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import {
  DIETS,
  DIET_LABELS,
  INGREDIENT_CATEGORIES,
  INGREDIENT_CATEGORY_LABELS,
  type CreateIngredientInput,
  type Diet,
  type IngredientCategory,
  type IngredientDto,
} from '@recettes/shared'
import { api } from '@/api/client'

/**
 * Choix d'un ingrédient du catalogue commun, avec recherche sans accents.
 * S'il n'existe pas, on peut l'ajouter (rayon et régime) sans quitter le formulaire.
 */
const props = defineProps<{ catalog: IngredientDto[]; label: string }>()
const selected = defineModel<IngredientDto | null>({ required: true })
const search = defineModel<string>('search', { required: true })
const emit = defineEmits<{ created: [ingredient: IngredientDto] }>()

const id = useId()
const open = ref(false)
const creating = ref(false)
const newCategory = ref<IngredientCategory>('legume')
const newDiet = ref<Diet>('vegan')
const createError = ref<string | null>(null)

const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim()

const matches = computed(() => {
  const q = normalize(search.value)
  if (!q || selected.value) return []
  const starts: IngredientDto[] = []
  const contains: IngredientDto[] = []
  for (const i of props.catalog) {
    const name = normalize(i.name)
    if (name.startsWith(q)) starts.push(i)
    else if (name.includes(q)) contains.push(i)
  }
  return [...starts, ...contains].slice(0, 6)
})

const exact = computed(() =>
  props.catalog.find((i) => normalize(i.name) === normalize(search.value)),
)

function onInput(value: string) {
  search.value = value
  selected.value = null
  creating.value = false
  open.value = true
}

function pick(ingredient: IngredientDto) {
  selected.value = ingredient
  search.value = ingredient.name
  open.value = false
  creating.value = false
}

/** En quittant le champ, un nom exact du catalogue est retenu sans clic. */
function onBlur() {
  open.value = false
  if (!selected.value && exact.value) pick(exact.value)
}

async function create() {
  createError.value = null
  try {
    const body: CreateIngredientInput = {
      name: search.value.trim(),
      category: newCategory.value,
      diet: newDiet.value,
    }
    const created = await api<IngredientDto>('/ingredients', {
      method: 'POST',
      body: JSON.stringify(body),
    })
    emit('created', created)
    pick(created)
  } catch (error) {
    createError.value = error instanceof Error ? error.message : 'Une erreur est survenue.'
  }
}
</script>

<template>
  <div class="picker">
    <input
      :id="id"
      :value="search"
      class="field picker__input"
      :class="{ 'picker__input--ok': selected }"
      :aria-label="label"
      placeholder="Ingrédient"
      autocomplete="off"
      autocapitalize="off"
      @input="onInput(($event.target as HTMLInputElement).value)"
      @focus="open = true"
      @blur="onBlur"
    />
    <ul v-if="open && matches.length" class="card picker__list" role="listbox">
      <li v-for="m in matches" :key="m.id" role="option" :aria-selected="false">
        <!-- mousedown : choisir avant que le champ ne perde le focus. -->
        <button type="button" class="picker__option" @mousedown.prevent @click="pick(m)">
          {{ m.name }}
        </button>
      </li>
    </ul>
    <button
      v-if="!selected && search.trim() && !exact && !creating"
      type="button"
      class="picker__add"
      @mousedown.prevent
      @click="creating = true"
    >
      Ajouter « {{ search.trim() }} » au catalogue
    </button>
    <div v-if="creating" class="card picker__create">
      <label>
        Rayon
        <select v-model="newCategory" class="field">
          <option v-for="c in INGREDIENT_CATEGORIES" :key="c" :value="c">
            {{ INGREDIENT_CATEGORY_LABELS[c] }}
          </option>
        </select>
      </label>
      <label>
        Régime
        <select v-model="newDiet" class="field">
          <option v-for="d in DIETS" :key="d" :value="d">{{ DIET_LABELS[d] }}</option>
        </select>
      </label>
      <div class="picker__create-actions">
        <button type="button" class="btn btn--ghost" @click="creating = false">Annuler</button>
        <button type="button" class="btn" @click="create">Ajouter</button>
      </div>
      <p v-if="createError" class="error" role="alert">{{ createError }}</p>
    </div>
  </div>
</template>

<style scoped>
.picker {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.picker__input {
  width: 100%;
}

.picker__input--ok {
  border-color: var(--c-accent);
}

.picker__list {
  position: absolute;
  top: 52px;
  left: 0;
  right: 0;
  z-index: 5;
  list-style: none;
  margin: 0;
  padding: 4px;
  box-shadow: 0 6px 20px rgb(30 42 34 / 18%);
}

.picker__option {
  width: 100%;
  min-height: 44px;
  padding: 0 12px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  text-align: left;
  cursor: pointer;
}

.picker__option:hover {
  background: var(--c-accent-soft);
}

.picker__add {
  align-self: flex-start;
  min-height: 36px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--c-accent);
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
}

.picker__create {
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.picker__create label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 14px;
  font-weight: 500;
}

.picker__create-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>
