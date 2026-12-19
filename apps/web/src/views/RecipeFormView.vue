<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import {
  COURSES,
  COURSE_LABELS,
  DIFFICULTIES,
  DIFFICULTY_LABELS,
  MAX_PHOTO_BYTES,
  SUGGESTED_TAGS,
  UNITS,
  recipeInputSchema,
  type Course,
  type Difficulty,
  type IngredientDto,
  type ReplaceableMode,
  type RecipeDto,
  type RecipeInput,
} from '@recettes/shared'
import { ApiError, api } from '@/api/client'
import AppIcon from '@/components/AppIcon.vue'
import IngredientPicker from '@/components/IngredientPicker.vue'
import ReplaceableIngredient from '@/components/ReplaceableIngredient.vue'
import { isSeasonalProduce } from '@/recipes/format'
import { shrinkPhoto } from '@/recipes/photo'

/** Sans `id` : nouvelle recette. Avec : modification. */
const props = defineProps<{ id?: string }>()
const router = useRouter()

interface IngredientRow {
  key: number
  ingredient: IngredientDto | null
  search: string
  quantity: string
  unit: string
  note: string
  section: string | null
  optional: boolean
  replaceable: ReplaceableMode | null
  substitutes: IngredientDto[]
}

let nextKey = 0
const emptyRow = (): IngredientRow => ({
  key: nextKey++,
  ingredient: null,
  search: '',
  quantity: '',
  unit: '',
  note: '',
  section: null,
  optional: false,
  replaceable: null,
  substitutes: [],
})

const catalog = ref<IngredientDto[]>([])
const loading = ref(true)
const loadError = ref<string | null>(null)

const title = ref('')
const description = ref('')
const course = ref<Course>('plat')
const servings = ref(4)
const prep = ref('')
const cook = ref('')
const rest = ref('')
const difficulty = ref<Difficulty | null>(null)
const rows = ref<IngredientRow[]>([emptyRow()])
const steps = ref<{ key: number; text: string }[]>([{ key: nextKey++, text: '' }])
const tags = ref<string[]>([])
const customTag = ref('')
const sourceUrl = ref('')

const currentPhotoUrl = ref<string | null>(null)
const newPhoto = ref<File | null>(null)
const newPhotoPreview = ref<string | null>(null)
const removePhoto = ref(false)
const photoInput = ref<HTMLInputElement | null>(null)

const saving = ref(false)
const error = ref<string | null>(null)

const isEdit = computed(() => props.id !== undefined)
const photoShown = computed(
  () => newPhotoPreview.value ?? (removePhoto.value ? null : currentPhotoUrl.value),
)
const allTags = computed(() => [
  ...SUGGESTED_TAGS,
  ...tags.value.filter((t) => !(SUGGESTED_TAGS as readonly string[]).includes(t)),
])

/**
 * « Ajouter » depuis une modification réutilise le même composant : on repart
 * d'un formulaire vide (ou de l'autre recette) à chaque changement d'`id`.
 */
watch(
  () => props.id,
  async (id) => {
    reset()
    error.value = null
    loading.value = true
    try {
      const [ingredients, recipe] = await Promise.all([
        api<IngredientDto[]>('/ingredients'),
        id ? api<RecipeDto>(`/recipes/${encodeURIComponent(id)}`) : null,
      ])
      if (id !== props.id) return
      catalog.value = ingredients
      if (recipe) fill(recipe)
    } catch (e) {
      if (id !== props.id) return
      loadError.value =
        e instanceof ApiError && e.status === 404
          ? "Cette recette n'existe pas, ou elle n'est pas dans ton groupe."
          : e instanceof Error
            ? e.message
            : 'Une erreur est survenue.'
    } finally {
      if (id === props.id) loading.value = false
    }
  },
  { immediate: true },
)

function reset() {
  loadError.value = null
  title.value = ''
  description.value = ''
  course.value = 'plat'
  servings.value = 4
  prep.value = ''
  cook.value = ''
  rest.value = ''
  difficulty.value = null
  rows.value = [emptyRow()]
  steps.value = [{ key: nextKey++, text: '' }]
  tags.value = []
  customTag.value = ''
  sourceUrl.value = ''
  currentPhotoUrl.value = null
  if (newPhotoPreview.value) URL.revokeObjectURL(newPhotoPreview.value)
  newPhoto.value = null
  newPhotoPreview.value = null
  removePhoto.value = false
}

onBeforeUnmount(() => {
  if (newPhotoPreview.value) URL.revokeObjectURL(newPhotoPreview.value)
})

const asText = (n: number | null) => (n === null ? '' : String(n))

function fill(r: RecipeDto) {
  title.value = r.title
  description.value = r.description ?? ''
  course.value = r.course
  servings.value = r.servings
  prep.value = asText(r.prepMinutes)
  cook.value = asText(r.cookMinutes)
  rest.value = asText(r.restMinutes)
  difficulty.value = r.difficulty
  rows.value = r.ingredients.length
    ? r.ingredients.map((i) => ({
        key: nextKey++,
        ingredient: catalog.value.find((c) => c.id === i.ingredientId) ?? {
          id: i.ingredientId,
          name: i.name,
          category: i.category,
          diet: i.diet,
          seasonMonths: i.seasonMonths,
        },
        search: i.name,
        quantity: i.quantity === null ? '' : String(i.quantity).replace('.', ','),
        unit: i.unit ?? '',
        note: i.note ?? '',
        section: i.section,
        optional: i.optional,
        replaceable: i.replaceable,
        substitutes: i.substitutes.map(
          (s) =>
            catalog.value.find((c) => c.id === s.ingredientId) ?? {
              id: s.ingredientId,
              name: s.name,
              category: s.category,
              diet: i.diet,
              seasonMonths: s.seasonMonths,
            },
        ),
      }))
    : [emptyRow()]
  steps.value = (r.steps.length ? r.steps : ['']).map((text) => ({ key: nextKey++, text }))
  tags.value = [...r.tags]
  sourceUrl.value = r.sourceUrl ?? ''
  currentPhotoUrl.value = r.photoUrl
}

/* Ingrédients et étapes */
function removeRow(index: number) {
  rows.value.splice(index, 1)
  if (!rows.value.length) rows.value.push(emptyRow())
}

function moveStep(index: number, delta: number) {
  const list = steps.value
  const [step] = list.splice(index, 1)
  if (step) list.splice(index + delta, 0, step)
}

function removeStep(index: number) {
  steps.value.splice(index, 1)
  if (!steps.value.length) steps.value.push({ key: nextKey++, text: '' })
}

/* Étiquettes */
function toggleTag(tag: string) {
  tags.value = tags.value.includes(tag) ? tags.value.filter((t) => t !== tag) : [...tags.value, tag]
}

function addCustomTag() {
  const tag = customTag.value.trim()
  if (tag && !tags.value.some((t) => t.toLocaleLowerCase('fr') === tag.toLocaleLowerCase('fr'))) {
    tags.value.push(tag)
  }
  customTag.value = ''
}

/* Photo */
function onPhotoChosen(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0]
  if (!file) return
  if (newPhotoPreview.value) URL.revokeObjectURL(newPhotoPreview.value)
  newPhoto.value = file
  newPhotoPreview.value = URL.createObjectURL(file)
  removePhoto.value = false
}

function clearPhoto() {
  if (newPhotoPreview.value) URL.revokeObjectURL(newPhotoPreview.value)
  newPhoto.value = null
  newPhotoPreview.value = null
  removePhoto.value = currentPhotoUrl.value !== null
  if (photoInput.value) photoInput.value.value = ''
}

/* Enregistrement */
const toNumber = (value: string) => {
  const n = Number(value.replace(',', '.').trim())
  return value.trim() === '' || Number.isNaN(n) ? null : n
}

/** Le remplacement hors saison vaut pour un produit précis : on l'oublie si on en change. */
function resetReplacement(row: IngredientRow) {
  row.replaceable = null
  row.substitutes = []
}

function buildInput(): RecipeInput | string {
  const filled = rows.value.filter((r) => r.ingredient || r.search.trim())
  const unknown = filled.find((r) => !r.ingredient)
  if (unknown) {
    return `Choisis « ${unknown.search.trim()} » dans la liste, ou ajoute-le au catalogue.`
  }
  const times = [
    ['préparation', prep.value],
    ['cuisson', cook.value],
    ['repos', rest.value],
  ] as const
  const badTime = times.find(([, v]) => v.trim() && toNumber(v) === null)
  if (badTime) return `Le temps de ${badTime[0]} doit être un nombre de minutes.`
  const noSubstitute = filled.find((r) => r.replaceable === 'liste' && !r.substitutes.length)
  if (noSubstitute) {
    return `Choisis au moins un remplaçant pour « ${noSubstitute.search} », ou repasse-le en « Indispensable ».`
  }
  const badQty = filled.find((r) => r.quantity.trim() && toNumber(r.quantity) === null)
  if (badQty) return `La quantité de « ${badQty.search} » n'est pas un nombre.`
  return {
    title: title.value,
    description: description.value,
    servings: servings.value,
    prepMinutes: toNumber(prep.value),
    cookMinutes: toNumber(cook.value),
    restMinutes: toNumber(rest.value),
    course: course.value,
    difficulty: difficulty.value,
    steps: steps.value.map((s) => s.text),
    sourceUrl: sourceUrl.value.trim(),
    ingredients: filled.map((r) => ({
      ingredientId: r.ingredient!.id,
      quantity: toNumber(r.quantity),
      unit: r.unit,
      note: r.note,
      section: r.section,
      optional: r.optional,
      replaceable: r.replaceable,
      substituteIds: r.replaceable === 'liste' ? r.substitutes.map((s) => s.id) : [],
    })),
    tags: tags.value,
  }
}

async function save() {
  error.value = null
  const input = buildInput()
  if (typeof input === 'string') {
    error.value = input
    return
  }
  const parsed = recipeInputSchema.safeParse(input)
  if (!parsed.success) {
    error.value = parsed.error.issues[0]?.message ?? 'Vérifie le formulaire.'
    return
  }
  saving.value = true
  const photo = newPhoto.value ? await shrinkPhoto(newPhoto.value) : null
  if (photo && photo.size > MAX_PHOTO_BYTES) {
    error.value = 'Cette photo est trop lourde (15 Mo au plus).'
    saving.value = false
    return
  }
  let saved: RecipeDto | null = null
  try {
    saved = await api<RecipeDto>(isEdit.value ? `/recipes/${props.id}` : '/recipes', {
      method: isEdit.value ? 'PUT' : 'POST',
      body: JSON.stringify(input),
    })
    if (photo) {
      const form = new FormData()
      form.append('photo', photo, 'photo.jpg')
      await api(`/recipes/${saved.id}/photo`, { method: 'PUT', body: form })
    } else if (removePhoto.value) {
      await api(`/recipes/${saved.id}/photo`, { method: 'DELETE' })
    }
    await router.push({ name: 'recipe', params: { id: saved.id } })
  } catch (e) {
    const message = e instanceof Error ? e.message : 'Une erreur est survenue.'
    if (saved) {
      // La recette est enregistrée : on passe en modification pour réessayer la photo.
      if (!isEdit.value) await router.replace({ name: 'edit', params: { id: saved.id } })
      error.value = `Recette enregistrée, mais la photo n'est pas passée : ${message}`
    } else {
      error.value = message
    }
  } finally {
    saving.value = false
  }
}

function cancel() {
  if (isEdit.value) void router.push({ name: 'recipe', params: { id: props.id } })
  else if (window.history.state?.back) router.back()
  else void router.push({ name: 'home' })
}
</script>

<template>
  <section class="page form">
    <header class="form__top">
      <h1 class="title-xl">{{ isEdit ? 'Modifier la recette' : 'Nouvelle recette' }}</h1>
      <RouterLink v-if="!isEdit" :to="{ name: 'trash' }" class="form__trash-link">
        <AppIcon name="trash" :size="18" />
        Corbeille
      </RouterLink>
    </header>

    <p v-if="loading" class="muted" role="status">Chargement…</p>
    <p v-else-if="loadError" class="error" role="alert">{{ loadError }}</p>

    <form v-else class="form__body" novalidate @submit.prevent="save">
      <!-- Photo -->
      <div class="form__photo" :class="{ 'form__photo--empty': !photoShown }">
        <img v-if="photoShown" :src="photoShown" alt="Photo du plat" />
        <label class="form__photo-pick">
          <AppIcon name="camera" :size="22" />
          {{ photoShown ? 'Changer la photo' : 'Ajouter une photo (facultatif)' }}
          <input
            ref="photoInput"
            type="file"
            accept="image/*"
            class="visually-hidden"
            @change="onPhotoChosen"
          />
        </label>
        <button v-if="photoShown" type="button" class="form__photo-remove" @click="clearPhoto">
          Retirer
        </button>
      </div>

      <label class="form__field">
        <span>Titre</span>
        <input
          v-model="title"
          class="field"
          maxlength="120"
          required
          placeholder="Velouté de potimarron"
        />
      </label>

      <label class="form__field">
        <span>En deux mots <em class="muted">(facultatif)</em></span>
        <textarea
          v-model="description"
          class="field form__textarea"
          rows="2"
          maxlength="1000"
          placeholder="La soupe réconfort de l'automne"
        />
      </label>

      <div class="form__grid">
        <label class="form__field">
          <span>Type de plat</span>
          <select v-model="course" class="field">
            <option v-for="c in COURSES" :key="c" :value="c">{{ COURSE_LABELS[c] }}</option>
          </select>
        </label>
        <div class="form__field">
          <span id="servings-label">Parts</span>
          <div class="form__stepper" role="group" aria-labelledby="servings-label">
            <button
              type="button"
              aria-label="Moins de parts"
              :disabled="servings <= 1"
              @click="servings--"
            >
              −
            </button>
            <span aria-live="polite">{{ servings }}</span>
            <button
              type="button"
              aria-label="Plus de parts"
              :disabled="servings >= 50"
              @click="servings++"
            >
              +
            </button>
          </div>
        </div>
      </div>

      <fieldset class="form__fieldset">
        <legend>Temps <em class="muted">(en minutes)</em></legend>
        <div class="form__times">
          <label class="form__field">
            <span>Préparation</span>
            <input v-model="prep" class="field" inputmode="numeric" placeholder="15" />
          </label>
          <label class="form__field">
            <span>Cuisson</span>
            <input v-model="cook" class="field" inputmode="numeric" placeholder="20" />
          </label>
          <label class="form__field">
            <span>Repos</span>
            <input v-model="rest" class="field" inputmode="numeric" placeholder="0" />
          </label>
        </div>
      </fieldset>

      <fieldset class="form__fieldset">
        <legend>Difficulté</legend>
        <div class="form__choices">
          <button
            v-for="d in DIFFICULTIES"
            :key="d"
            type="button"
            class="chip-toggle"
            :aria-pressed="difficulty === d"
            @click="difficulty = difficulty === d ? null : d"
          >
            {{ DIFFICULTY_LABELS[d] }}
          </button>
        </div>
      </fieldset>

      <fieldset class="form__fieldset">
        <legend>
          Ingrédients <em class="muted">(pour {{ servings }} parts)</em>
        </legend>
        <datalist id="units">
          <option v-for="u in UNITS" :key="u" :value="u" />
        </datalist>
        <ol class="form__rows">
          <li v-for="(row, index) in rows" :key="row.key" class="card form__row">
            <IngredientPicker
              v-model="row.ingredient"
              v-model:search="row.search"
              :catalog="catalog"
              :label="`Ingrédient ${index + 1}`"
              @created="catalog.push($event)"
              @update:model-value="(i) => i || resetReplacement(row)"
            />
            <div class="form__row-line">
              <input
                v-model="row.quantity"
                class="field form__qty"
                inputmode="decimal"
                placeholder="Qté"
                :aria-label="`Quantité de l'ingrédient ${index + 1}`"
              />
              <input
                v-model="row.unit"
                class="field form__unit"
                list="units"
                placeholder="Unité"
                maxlength="30"
                :aria-label="`Unité de l'ingrédient ${index + 1}`"
              />
              <button
                type="button"
                class="form__icon-btn"
                :aria-label="`Retirer l'ingrédient ${index + 1}`"
                @click="removeRow(index)"
              >
                <AppIcon name="close" :size="18" />
              </button>
            </div>
            <input
              v-model="row.note"
              class="field"
              placeholder="Précision (facultatif) : en dés…"
              maxlength="120"
              :aria-label="`Précision sur l'ingrédient ${index + 1}`"
            />
            <label class="form__check">
              <input v-model="row.optional" type="checkbox" />
              Facultatif
            </label>
            <ReplaceableIngredient
              v-if="row.ingredient && isSeasonalProduce(row.ingredient)"
              v-model:replaceable="row.replaceable"
              v-model:substitutes="row.substitutes"
              :ingredient="row.ingredient"
              :catalog="catalog"
              :label="row.ingredient.name"
              @created="catalog.push($event)"
            />
          </li>
        </ol>
        <button type="button" class="btn btn--ghost" @click="rows.push(emptyRow())">
          <AppIcon name="plus" :size="18" />
          Ajouter un ingrédient
        </button>
      </fieldset>

      <fieldset class="form__fieldset">
        <legend>Étapes</legend>
        <ol class="form__steps">
          <li v-for="(step, index) in steps" :key="step.key" class="form__step">
            <span class="form__step-n" aria-hidden="true">{{ index + 1 }}</span>
            <textarea
              v-model="step.text"
              class="field form__textarea"
              rows="3"
              maxlength="2000"
              :aria-label="`Étape ${index + 1}`"
              :placeholder="index === 0 ? 'Laver et couper le potimarron en cubes…' : ''"
            />
            <div class="form__step-tools">
              <button
                type="button"
                class="form__icon-btn"
                :aria-label="`Monter l'étape ${index + 1}`"
                :disabled="index === 0"
                @click="moveStep(index, -1)"
              >
                <AppIcon name="arrow-up" :size="18" />
              </button>
              <button
                type="button"
                class="form__icon-btn"
                :aria-label="`Descendre l'étape ${index + 1}`"
                :disabled="index === steps.length - 1"
                @click="moveStep(index, 1)"
              >
                <AppIcon name="arrow-down" :size="18" />
              </button>
              <button
                type="button"
                class="form__icon-btn"
                :aria-label="`Supprimer l'étape ${index + 1}`"
                @click="removeStep(index)"
              >
                <AppIcon name="close" :size="18" />
              </button>
            </div>
          </li>
        </ol>
        <button
          type="button"
          class="btn btn--ghost"
          @click="steps.push({ key: nextKey++, text: '' })"
        >
          <AppIcon name="plus" :size="18" />
          Ajouter une étape
        </button>
      </fieldset>

      <fieldset class="form__fieldset">
        <legend>Étiquettes</legend>
        <div class="form__choices">
          <button
            v-for="tag in allTags"
            :key="tag"
            type="button"
            class="chip-toggle"
            :aria-pressed="tags.includes(tag)"
            @click="toggleTag(tag)"
          >
            {{ tag }}
          </button>
        </div>
        <div class="form__row-line">
          <input
            v-model="customTag"
            class="field form__grow"
            maxlength="30"
            placeholder="Autre étiquette"
            aria-label="Nouvelle étiquette"
            @keydown.enter.prevent="addCustomTag"
          />
          <button type="button" class="btn btn--ghost" @click="addCustomTag">Ajouter</button>
        </div>
      </fieldset>

      <label class="form__field">
        <span>Source <em class="muted">(adresse web, facultatif)</em></span>
        <input
          v-model="sourceUrl"
          class="field"
          type="url"
          inputmode="url"
          placeholder="https://…"
        />
      </label>

      <p v-if="error" class="error" role="alert">{{ error }}</p>

      <div class="form__actions">
        <button type="button" class="btn btn--ghost" @click="cancel">Annuler</button>
        <button type="submit" class="btn" :disabled="saving">
          {{ saving ? 'Enregistrement…' : 'Enregistrer' }}
        </button>
      </div>
    </form>
  </section>
</template>

<style scoped>
.form {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.form__top {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
}

.form__trash-link {
  flex: none;
  min-height: 44px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--c-muted);
  font-size: 14px;
}

.form__body {
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.form__photo {
  position: relative;
  height: 200px;
  border-radius: var(--radius-m);
  overflow: hidden;
  background: #e9c9a6;
}

.form__photo--empty {
  height: 120px;
  background: var(--c-surface);
  border: 1px dashed var(--c-border-strong);
}

.form__photo img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.form__photo-pick {
  position: absolute;
  inset: auto 12px 12px auto;
  min-height: 44px;
  padding: 0 14px;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  border-radius: 22px;
  background: var(--c-surface);
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  box-shadow: 0 2px 8px rgb(30 42 34 / 12%);
}

.form__photo--empty .form__photo-pick {
  inset: 0;
  justify-content: center;
  border-radius: 0;
  box-shadow: none;
  color: var(--c-accent);
}

.form__photo-pick:focus-within {
  outline: 3px solid var(--c-accent);
}

.form__photo-remove {
  position: absolute;
  top: 12px;
  right: 12px;
  min-height: 36px;
  padding: 0 12px;
  border: 0;
  border-radius: 18px;
  background: rgb(30 42 34 / 70%);
  color: #fff;
  font-size: 13px;
  cursor: pointer;
}

.form__field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.form__field > span,
.form__fieldset legend {
  font-size: 14px;
  font-weight: 600;
}

.form__field em,
.form__fieldset em {
  font-style: normal;
  font-weight: 400;
}

.form__textarea {
  height: auto;
  padding: 12px 14px;
  resize: vertical;
  line-height: 1.45;
}

.form__grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 12px;
}

.form__stepper {
  height: 48px;
  display: flex;
  align-items: center;
  border: 1px solid var(--c-border-strong);
  border-radius: var(--radius-s);
  background: var(--c-surface);
}

.form__stepper button {
  width: 44px;
  height: 100%;
  border: 0;
  background: transparent;
  font-size: 20px;
  cursor: pointer;
}

.form__stepper button:disabled {
  opacity: 0.35;
}

.form__stepper span {
  min-width: 32px;
  text-align: center;
  font-weight: 600;
}

.form__fieldset {
  margin: 0;
  padding: 0;
  border: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}

.form__fieldset legend {
  padding: 0;
  margin-bottom: 10px;
}

.form__times {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.form__times span {
  font-size: 13px;
  font-weight: 500;
  color: var(--c-muted);
}

.form__choices {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.chip-toggle {
  min-height: 40px;
  padding: 0 14px;
  border-radius: 20px;
  border: 1px solid var(--c-border-strong);
  background: var(--c-surface);
  font-size: 14px;
  cursor: pointer;
}

.chip-toggle[aria-pressed='true'] {
  background: var(--c-accent);
  border-color: var(--c-accent);
  color: #fff;
}

.form__rows,
.form__steps {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.form__row {
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.form__row-line {
  display: flex;
  gap: 8px;
  align-items: center;
}

.form__qty {
  width: 88px;
  flex: none;
}

.form__unit,
.form__grow {
  flex: 1;
}

.form__check {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 36px;
  font-size: 14px;
}

.form__check input {
  width: 20px;
  height: 20px;
  accent-color: var(--c-accent);
}

.form__icon-btn {
  flex: none;
  width: 44px;
  height: 44px;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--c-muted);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.form__icon-btn:disabled {
  opacity: 0.3;
  cursor: default;
}

.form__step {
  display: grid;
  grid-template-columns: 28px minmax(0, 1fr);
  gap: 6px 10px;
}

.form__step-n {
  width: 28px;
  height: 28px;
  margin-top: 10px;
  border-radius: 50%;
  background: var(--c-ink);
  color: #fff;
  font-size: 13px;
  font-weight: 600;
  display: flex;
  align-items: center;
  justify-content: center;
}

.form__step-tools {
  grid-column: 2;
  display: flex;
  justify-content: flex-end;
  margin-top: -4px;
}

.form__actions {
  position: sticky;
  bottom: calc(var(--nav-height) + env(safe-area-inset-bottom));
  display: grid;
  grid-template-columns: 1fr 2fr;
  gap: 10px;
  padding: 12px 0;
  background: var(--c-bg);
}
</style>
