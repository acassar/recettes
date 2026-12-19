<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import {
  DIETS,
  DIET_LABELS,
  INGREDIENT_CATEGORIES,
  INGREDIENT_CATEGORY_LABELS,
  findSameIngredient,
  matchIngredients,
  suggestIngredient,
  type CreateIngredientInput,
  type Diet,
  type IngredientCategory,
  type IngredientDto,
} from '@recettes/shared'
import { api } from '@/api/client'

/**
 * Choix d'un ingrédient du catalogue commun. La recherche tolère les écritures
 * proches (accents, « oe » pour « œ », pluriel, fautes légères). S'il n'existe
 * pas, on peut l'ajouter (rayon et régime) sans quitter le formulaire, ou le
 * garder tel quel, hors catalogue.
 */
const props = defineProps<{
  catalog: IngredientDto[]
  label: string
  /** Identifiant du champ, pour y amener la personne en cas d'erreur. */
  inputId?: string
  /** Identifiant du message d'erreur affiché sous la ligne, s'il y en a un. */
  errorId?: string
}>()
const selected = defineModel<IngredientDto | null>({ required: true })
const search = defineModel<string>('search', { required: true })
const emit = defineEmits<{ created: [ingredient: IngredientDto] }>()

const fallbackId = useId()
const id = computed(() => props.inputId ?? fallbackId)
const open = ref(false)
const creating = ref(false)
const newCategory = ref<IngredientCategory>('legume')
const newDiet = ref<Diet>('vegan')
const createError = ref<string | null>(null)

const matches = computed(() =>
  !search.value.trim() || selected.value ? [] : matchIngredients(search.value, props.catalog),
)

/** Même ingrédient écrit autrement : « Oeufs » pour « Œuf ». */
const exact = computed(() => findSameIngredient(search.value, props.catalog))

/** Hors catalogue : un nom tapé qui ne correspond à aucun ingrédient. */
const unlisted = computed(() => !selected.value && search.value.trim() !== '' && !exact.value)

/** « Tu voulais dire… ? » pour une faute de frappe. */
const suggestion = computed(() =>
  unlisted.value ? suggestIngredient(search.value, props.catalog) : undefined,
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

/** En quittant le champ, un nom du catalogue (même écrit autrement) est retenu sans clic. */
function onBlur() {
  open.value = false
  if (!selected.value && exact.value) pick(exact.value)
}

function startCreating() {
  creating.value = true
  createError.value = null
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

/** Pour amener la personne sur cette ligne et proposer l'ajout au catalogue. */
defineExpose({ startCreating })
</script>

<template>
  <div class="picker">
    <input
      :id="id"
      :value="search"
      class="field picker__input"
      :class="{ 'picker__input--ok': selected }"
      :aria-label="label"
      :aria-invalid="errorId ? true : undefined"
      :aria-describedby="errorId"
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
    <div v-if="unlisted && !creating" class="picker__unlisted">
      <span class="picker__badge">Hors catalogue</span>
      <button
        v-if="suggestion"
        type="button"
        class="picker__link"
        @mousedown.prevent
        @click="pick(suggestion)"
      >
        Tu voulais dire « {{ suggestion.name }} » ?
      </button>
      <button type="button" class="picker__link" @mousedown.prevent @click="startCreating">
        Ajouter « {{ search.trim() }} » au catalogue
      </button>
    </div>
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

.picker__unlisted {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  column-gap: 12px;
}

.picker__badge {
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--c-bg);
  border: 1px solid var(--c-border);
  color: var(--c-muted);
  font-size: 12px;
  font-weight: 600;
}

.picker__link {
  min-height: 36px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--c-accent);
  font-size: 14px;
  font-weight: 600;
  text-align: left;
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
