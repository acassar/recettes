<script setup lang="ts">
import { computed, nextTick, onMounted, ref, useId } from 'vue'
import {
  ALL_MONTHS,
  DIETS,
  DIET_LABELS,
  INGREDIENT_CATEGORIES,
  INGREDIENT_CATEGORY_LABELS,
  MONTH_NAMES,
  PRODUCE_CATEGORIES,
  findSameIngredient,
  createIngredientSchema,
  type Diet,
  type IngredientCategory,
  type IngredientData,
  type IngredientDto,
  type Month,
  type UpdateIngredientInput,
} from '@recettes/shared'
import { ApiError, api } from '@/api/client'
import { SHORT_MONTHS } from '@/recipes/format'
import { useHoldUpdate } from '@/pwa/update'
import { useRecipesStore } from '@/stores/recipes'

/** Fiche d'un ingrédient du catalogue commun : ajout (`ingredient` à `null`) ou modification. */
const props = defineProps<{
  ingredient: IngredientDto | null
  catalog: IngredientDto[]
  /** Recettes du groupe qui s'en servent. */
  usedIn: string[]
}>()
const emit = defineEmits<{
  saved: [ingredient: IngredientDto]
  removed: []
  cancel: []
  /** Le serveur connaît un ingrédient que `catalog` n'a pas : à recharger. */
  stale: []
}>()
/** Enregistrement en cours : la fiche doit rester ouverte pour en montrer le résultat. */
const busy = defineModel<boolean>('busy', { required: true })
const recipes = useRecipesStore()
useHoldUpdate()

/** Fiche à l'ouverture : on n'envoie que ce qui a changé depuis. */
const original = props.ingredient

const name = ref(props.ingredient?.name ?? '')
const category = ref<IngredientCategory>(props.ingredient?.category ?? 'legume')
const diet = ref<Diet>(props.ingredient?.diet ?? 'vegan')
const months = ref<Month[]>([...(props.ingredient?.seasonMonths ?? [])])

const confirmingRemoval = ref(false)
const error = ref<string | null>(null)
const nameInvalid = ref(false)
const form = ref<HTMLFormElement | null>(null)
const nameInput = ref<HTMLInputElement | null>(null)
const uid = useId()

const isProduce = computed(() => PRODUCE_CATEGORIES.includes(category.value))
const allYear = computed(() => months.value.length === ALL_MONTHS.length)

function toggleMonth(month: Month) {
  months.value = months.value.includes(month)
    ? months.value.filter((m) => m !== month)
    : [...months.value, month]
}

function toggleAllYear() {
  months.value = allYear.value ? [] : [...ALL_MONTHS]
}

function fail(e: unknown) {
  error.value = e instanceof Error ? e.message : 'Une erreur est survenue.'
}

function nameError(message: string) {
  error.value = message
  nameInvalid.value = true
  nameInput.value?.focus()
}

function cancel() {
  if (!busy.value) emit('cancel')
}

/** Champs modifiés par rapport à la fiche d'origine. */
function changesFrom(before: IngredientDto, after: IngredientData): UpdateIngredientInput {
  const sorted = (list: readonly number[] | null) => [...(list ?? [])].sort((a, b) => a - b).join()
  return {
    ...(after.name !== before.name && { name: after.name }),
    ...(after.category !== before.category && { category: after.category }),
    ...(after.diet !== before.diet && { diet: after.diet }),
    ...(sorted(after.seasonMonths) !== sorted(before.seasonMonths) && {
      seasonMonths: after.seasonMonths,
    }),
  }
}

async function save() {
  if (busy.value) return
  error.value = null
  nameInvalid.value = false
  const parsed = createIngredientSchema.safeParse({
    name: name.value,
    category: category.value,
    diet: diet.value,
    seasonMonths: months.value,
  })
  if (!parsed.success) {
    nameError(parsed.error.issues[0]?.message ?? 'Vérifie la fiche.')
    return
  }
  const same = findSameIngredient(
    parsed.data.name,
    props.catalog.filter((i) => i.id !== original?.id),
  )
  if (same && parsed.data.name !== original?.name) {
    nameError(`« ${same.name} » est déjà au catalogue.`)
    return
  }
  busy.value = true
  try {
    const saved = original
      ? await api<IngredientDto>(`/ingredients/${original.id}`, {
          method: 'PATCH',
          body: JSON.stringify(changesFrom(original, parsed.data)),
        })
      : await api<IngredientDto>('/ingredients?strict=1', {
          method: 'POST',
          body: JSON.stringify(parsed.data),
        })
    // Saison et régime des recettes en dépendent. Ici plutôt que dans l'écran :
    // il a pu être quitté entre-temps.
    void recipes.load(true)
    emit('saved', saved)
  } catch (e) {
    if (e instanceof ApiError && e.status === 409) {
      nameError(e.message)
      emit('stale')
    } else fail(e)
  } finally {
    busy.value = false
  }
}

async function remove() {
  if (!props.ingredient) return
  error.value = null
  busy.value = true
  try {
    await api(`/ingredients/${props.ingredient.id}`, { method: 'DELETE' })
    emit('removed')
  } catch (e) {
    confirmingRemoval.value = false
    fail(e)
  } finally {
    busy.value = false
  }
}

// Le focus va sur la fiche, pas sur le champ : le clavier du téléphone la cacherait.
onMounted(async () => {
  await nextTick()
  form.value?.focus({ preventScroll: true })
  form.value?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' })
})
</script>

<template>
  <form
    ref="form"
    class="card editor"
    novalidate
    tabindex="-1"
    :aria-label="ingredient ? `Modifier « ${ingredient.name} »` : 'Nouvel ingrédient'"
    @submit.prevent="save"
    @keydown.esc="cancel"
  >
    <label class="editor__field">
      <span>Nom</span>
      <input
        ref="nameInput"
        v-model="name"
        class="field"
        maxlength="60"
        autocomplete="off"
        :aria-invalid="nameInvalid ? true : undefined"
        :aria-describedby="error ? `${uid}-error` : undefined"
      />
    </label>
    <div class="editor__grid">
      <label class="editor__field">
        <span>Rayon</span>
        <select v-model="category" class="field">
          <option v-for="c in INGREDIENT_CATEGORIES" :key="c" :value="c">
            {{ INGREDIENT_CATEGORY_LABELS[c] }}
          </option>
        </select>
      </label>
      <label class="editor__field">
        <span>Régime</span>
        <select v-model="diet" class="field">
          <option v-for="d in DIETS" :key="d" :value="d">{{ DIET_LABELS[d] }}</option>
        </select>
      </label>
    </div>

    <fieldset v-if="isProduce" class="editor__season">
      <legend>Mois de saison</legend>
      <div class="editor__months">
        <button
          v-for="m in ALL_MONTHS"
          :key="m"
          type="button"
          class="chip-toggle editor__month"
          :aria-label="MONTH_NAMES[m]"
          :aria-pressed="months.includes(m)"
          @click="toggleMonth(m)"
        >
          {{ SHORT_MONTHS[m] }}
        </button>
      </div>
      <button type="button" class="chip-toggle" :aria-pressed="allYear" @click="toggleAllYear">
        Toute l’année
      </button>
      <p v-if="!months.length" class="muted editor__hint">
        Sans mois coché, il ne compte pas dans la saison des recettes.
      </p>
    </fieldset>

    <p v-if="usedIn.length" class="muted editor__hint">
      Utilisé dans {{ usedIn.join(', ') }}. Ta modification s’y verra aussi.
    </p>

    <p v-if="error" :id="`${uid}-error`" class="error" role="alert">{{ error }}</p>

    <template v-if="confirmingRemoval">
      <p class="editor__confirm">Supprimer « {{ ingredient?.name }} » pour tous les groupes ?</p>
      <div class="editor__actions">
        <button
          type="button"
          class="btn btn--ghost"
          :disabled="busy"
          @click="confirmingRemoval = false"
        >
          Annuler
        </button>
        <button type="button" class="btn btn--danger" :disabled="busy" @click="remove">
          Supprimer
        </button>
      </div>
    </template>
    <template v-else>
      <div class="editor__actions">
        <button type="button" class="btn btn--ghost" :disabled="busy" @click="cancel">
          Annuler
        </button>
        <button type="submit" class="btn" :disabled="busy">
          {{ ingredient ? 'Enregistrer' : 'Ajouter' }}
        </button>
      </div>
      <button
        v-if="ingredient && !usedIn.length"
        type="button"
        class="editor__remove"
        @click="confirmingRemoval = true"
      >
        Supprimer du catalogue
      </button>
    </template>
  </form>
</template>

<style scoped>
.editor {
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  border-color: var(--c-accent);
  scroll-margin: 12px 0 calc(var(--nav-height) + 12px);
}

.editor:focus {
  outline: none;
}

.editor p {
  margin: 0;
}

.editor__field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  font-size: 15px;
  font-weight: 600;
}

.editor__field .field {
  width: 100%;
  font-weight: 400;
}

.editor__grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.editor__season {
  margin: 0;
  padding: 0;
  border: 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.editor__season legend {
  padding: 0;
  margin-bottom: 8px;
  font-size: 15px;
  font-weight: 600;
}

.editor__months {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}

.editor__month {
  min-height: 44px;
  padding: 0;
}

.editor__hint {
  font-size: 14px;
}

.editor__confirm {
  font-weight: 600;
}

.editor__actions {
  display: flex;
  gap: 8px;
}

.editor__actions > * {
  flex: 1;
}

.editor__remove {
  min-height: 44px;
  border: 0;
  background: transparent;
  color: var(--c-danger);
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
}
</style>
