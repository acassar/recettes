<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import {
  COURSES,
  COURSE_LABELS,
  DIFFICULTIES,
  DIFFICULTY_LABELS,
  MAX_PHOTO_BYTES,
  SUGGESTED_TAGS,
  findSameIngredient,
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
import UnitSelect from '@/components/UnitSelect.vue'
import { useConfirm } from '@/composables/useConfirm'
import { isSeasonalProduce } from '@/recipes/format'
import {
  draftSaveSettled,
  readDraft,
  readDraftPhoto,
  startDraftSave,
  writeDraft,
  writeDraftPhoto,
  type RecipeDraft,
} from '@/recipes/draft'
import { shrinkPhoto } from '@/recipes/photo'
import { holdUpdate, useHoldUpdate } from '@/pwa/update'
import { useSessionStore } from '@/stores/session'

/** Sans `id` : nouvelle recette. Avec : modification. */
const props = defineProps<{ id?: string }>()
const router = useRouter()
const session = useSessionStore()
// Une modification n'a pas de brouillon : recharger la page la perdrait.
useHoldUpdate()
const { confirm } = useConfirm()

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
/** Recette liée : le titre du formulaire est celui de tous ses groupes. */
const titleHint = ref<string | null>(null)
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

/**
 * Erreur rattachée à un champ : affichée sous le champ, qui reçoit le focus
 * et défile à l'écran, pour que l'enregistrement ne semble pas « ne rien faire ».
 */
const fieldError = ref<{ field: string; message: string } | null>(null)
const uid = useId()
const fieldId = (field: string) => `${uid}-${field}`
const errorIdFor = (field: string) =>
  fieldError.value?.field === field ? `${fieldId(field)}-error` : undefined
const errorFor = (field: string) =>
  fieldError.value?.field === field ? fieldError.value.message : null

/**
 * Ingrédients hors catalogue que la personne a acceptés tels quels (noms au
 * moment de la confirmation) ; `null` tant qu'on n'a rien demandé.
 */
const unlistedPending = ref<string[] | null>(null)
const unlistedAccepted = ref<string[]>([])
const unlistedPanel = ref<HTMLElement | null>(null)
const errorBox = ref<HTMLElement | null>(null)
const pickers = ref<Record<number, InstanceType<typeof IngredientPicker> | null>>({})

const isEdit = computed(() => props.id !== undefined)
const photoShown = computed(
  () => newPhotoPreview.value ?? (removePhoto.value ? null : currentPhotoUrl.value),
)
const allTags = computed(() => [
  ...SUGGESTED_TAGS,
  ...tags.value.filter((t) => !(SUGGESTED_TAGS as readonly string[]).includes(t)),
])

/* Brouillon (création seulement) */
const snapshot = computed<RecipeDraft>(() => ({
  title: title.value,
  description: description.value,
  course: course.value,
  servings: servings.value,
  prep: prep.value,
  cook: cook.value,
  rest: rest.value,
  difficulty: difficulty.value,
  rows: rows.value.map((r) => ({
    ingredientId: r.ingredient?.id ?? null,
    search: r.search,
    quantity: r.quantity,
    unit: r.unit,
    note: r.note,
    section: r.section,
    optional: r.optional,
    replaceable: r.replaceable,
    substituteIds: r.substitutes.map((s) => s.id),
  })),
  steps: steps.value.map((s) => s.text),
  tags: tags.value,
  customTag: customTag.value,
  sourceUrl: sourceUrl.value,
}))
const snapshotJson = computed(() => JSON.stringify(snapshot.value))
/** Le formulaire vide, tel qu'il est au montage. */
const blankJson = snapshotJson.value
const isBlank = computed(() => snapshotJson.value === blankJson && !newPhoto.value)

/** Groupe dont on tient le brouillon ; `null` tant qu'il n'est pas repris, ou en modification. */
const draftGroupId = ref<string | null>(null)
const confirmingClear = ref(false)
/** Faux si l'appareil a refusé la dernière écriture (stockage plein ou bloqué). */
const textKept = ref(true)
const photoKept = ref(true)
const draftStatus = computed(() => {
  if (!textKept.value) return "Cet appareil n'a pas pu garder ton brouillon."
  if (!photoKept.value) return 'Brouillon gardé sur cet appareil, sauf la photo.'
  return 'Brouillon gardé sur cet appareil.'
})

watch(snapshotJson, (json) => {
  if (!draftGroupId.value) return
  textKept.value = writeDraft(draftGroupId.value, json === blankJson ? null : snapshot.value)
})
watch(newPhoto, async (photo) => {
  if (!draftGroupId.value) return
  const kept = await writeDraftPhoto(draftGroupId.value, photo)
  if (newPhoto.value === photo) photoKept.value = kept || !photo
})

function restoreDraft(draft: RecipeDraft) {
  const inCatalog = (id: string | null) => catalog.value.find((c) => c.id === id) ?? null
  title.value = draft.title
  description.value = draft.description
  course.value = draft.course
  servings.value = draft.servings
  prep.value = draft.prep
  cook.value = draft.cook
  rest.value = draft.rest
  difficulty.value = draft.difficulty
  rows.value = draft.rows.map(({ ingredientId, substituteIds, ...row }) => {
    // Supprimé du catalogue entre-temps : la ligne garde son nom, hors catalogue.
    const ingredient = inCatalog(ingredientId)
    return {
      ...row,
      key: nextKey++,
      ingredient,
      search: ingredient?.name ?? row.search,
      replaceable: ingredient ? row.replaceable : null,
      substitutes: ingredient ? substituteIds.flatMap((id) => inCatalog(id) ?? []) : [],
    }
  })
  steps.value = draft.steps.map((text) => ({ key: nextKey++, text }))
  tags.value = draft.tags
  customTag.value = draft.customTag
  sourceUrl.value = draft.sourceUrl
}

/** La recette est enregistrée : son brouillon ne doit plus revenir. */
async function dropDraft(groupId: string) {
  if (draftGroupId.value === groupId) draftGroupId.value = null
  writeDraft(groupId, null)
  await writeDraftPhoto(groupId, null)
}

/** « Tout effacer » : formulaire vide ; le brouillon suit. */
function clearAll() {
  confirmingClear.value = false
  clearErrors()
  reset()
  if (photoInput.value) photoInput.value.value = ''
  document.getElementById(fieldId('title'))?.focus()
}

/**
 * « Ajouter » depuis une modification réutilise le même composant : on repart
 * d'un formulaire vide (ou de l'autre recette) à chaque changement d'`id`.
 */
watch(
  () => props.id,
  async (id) => {
    draftGroupId.value = null
    confirmingClear.value = false
    reset()
    clearErrors()
    loading.value = true
    const groupId = id ? null : (session.group?.id ?? null)
    try {
      const [ingredients, recipe, draftPhoto] = await Promise.all([
        api<IngredientDto[]>('/ingredients'),
        id ? api<RecipeDto>(`/recipes/${encodeURIComponent(id)}`) : null,
        groupId ? draftSaveSettled(groupId).then(() => readDraftPhoto(groupId)) : null,
      ])
      if (id !== props.id) return
      catalog.value = ingredients
      if (recipe) fill(recipe)
      if (groupId) {
        const draft = readDraft(groupId)
        if (draft) restoreDraft(draft)
        if (draftPhoto) setPhoto(draftPhoto)
        draftGroupId.value = groupId
      }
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
  titleHint.value = null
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
  unlistedAccepted.value = []
}

onBeforeUnmount(() => {
  if (newPhotoPreview.value) URL.revokeObjectURL(newPhotoPreview.value)
})

const asText = (n: number | null) => (n === null ? '' : String(n))

function fill(r: RecipeDto) {
  title.value = r.title
  if (r.groupTitle) {
    titleHint.value = `Titre commun à tous les groupes. Ici, la recette s’appelle « ${r.groupTitle} » : ce nom se change depuis sa fiche.`
  } else if (r.groups.length > 1) {
    titleHint.value =
      'Le titre change dans tous les groupes. Pour un nom propre à ce groupe, passe par la fiche.'
  }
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
        ingredient: catalogIngredient(i),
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
              diet: i.diet ?? 'vegan',
              seasonMonths: s.seasonMonths,
            },
        ),
      }))
    : [emptyRow()]
  steps.value = (r.steps.length ? r.steps : ['']).map((text) => ({ key: nextKey++, text }))
  tags.value = [...r.tags]
  sourceUrl.value = r.sourceUrl ?? ''
  // Déjà enregistrés hors catalogue : on ne redemande pas.
  unlistedAccepted.value = r.ingredients.filter((i) => !i.ingredientId).map((i) => i.name)
  currentPhotoUrl.value = r.photoUrl
}

/** Ingrédient du catalogue d'une ligne existante, `null` si elle est hors catalogue. */
function catalogIngredient(i: RecipeDto['ingredients'][number]): IngredientDto | null {
  if (i.ingredientId === null || i.category === null || i.diet === null) return null
  return (
    catalog.value.find((c) => c.id === i.ingredientId) ?? {
      id: i.ingredientId,
      name: i.name,
      category: i.category,
      diet: i.diet,
      seasonMonths: i.seasonMonths,
    }
  )
}

/* Ingrédients et étapes : une ligne encore vide part sans question. */
async function removeRow(row: IngredientRow) {
  const name = row.ingredient?.name ?? row.search.trim()
  if (name || row.quantity.trim() || row.note.trim()) {
    const confirmed = await confirm({
      title: name ? `Retirer « ${name} » ?` : 'Retirer cet ingrédient ?',
      text: 'Sa quantité et ses précisions seront perdues.',
      action: 'Retirer',
    })
    if (!confirmed) return
  }
  rows.value = rows.value.filter((r) => r.key !== row.key)
  if (!rows.value.length) rows.value.push(emptyRow())
}

function moveStep(index: number, delta: number) {
  const list = steps.value
  const [step] = list.splice(index, 1)
  if (step) list.splice(index + delta, 0, step)
}

async function removeStep(key: number) {
  const index = steps.value.findIndex((s) => s.key === key)
  const text = steps.value[index]?.text.trim()
  if (text) {
    const confirmed = await confirm({
      title: `Supprimer l'étape ${index + 1} ?`,
      text: `« ${text} »`,
      action: 'Supprimer',
    })
    if (!confirmed) return
  }
  steps.value = steps.value.filter((s) => s.key !== key)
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
  if (file) setPhoto(file)
}

function setPhoto(file: File) {
  if (newPhotoPreview.value) URL.revokeObjectURL(newPhotoPreview.value)
  newPhoto.value = file
  newPhotoPreview.value = URL.createObjectURL(file)
  removePhoto.value = false
}

async function clearPhoto() {
  if (!(await confirm({ title: 'Retirer la photo ?', action: 'Retirer' }))) return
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

interface FieldProblem {
  field: string
  message: string
}

const filledRows = () => rows.value.filter((r) => r.ingredient || r.search.trim())

/** Lignes encore hors catalogue (après rapprochement des écritures proches). */
const unlistedRows = () => filledRows().filter((r) => !r.ingredient)

/** Le remplacement hors saison vaut pour un produit précis : on l'oublie si on en change. */
function resetReplacement(row: IngredientRow) {
  row.replaceable = null
  row.substitutes = []
}

function buildInput(): RecipeInput | FieldProblem {
  const times = [
    ['prep', 'préparation', prep.value],
    ['cook', 'cuisson', cook.value],
    ['rest', 'repos', rest.value],
  ] as const
  const filled = filledRows()
  const badQty = filled.find((r) => r.quantity.trim() && toNumber(r.quantity) === null)
  const badTime = times.find(([, , v]) => v.trim() && toNumber(v) === null)
  // Dans l'ordre de la page, pour amener la personne sur la première erreur.
  if (badTime) {
    return {
      field: badTime[0],
      message: `Le temps de ${badTime[1]} doit être un nombre de minutes.`,
    }
  }
  if (badQty) {
    return {
      field: `qty-${badQty.key}`,
      message: `La quantité de « ${badQty.search.trim()} » n'est pas un nombre.`,
    }
  }
  const noSubstitute = filled.find((r) => r.replaceable === 'liste' && !r.substitutes.length)
  if (noSubstitute) {
    return {
      field: `ingredient-${noSubstitute.key}`,
      message: `Choisis au moins un remplaçant pour « ${noSubstitute.search.trim()} », ou repasse-le en « Indispensable ».`,
    }
  }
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
      ingredientId: r.ingredient?.id ?? null,
      name: r.ingredient ? null : r.search.trim(),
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

/** Champ du formulaire visé par une erreur de validation (chemin Zod). */
function fieldForIssue(path: readonly PropertyKey[]): string {
  const [first, index, sub] = path
  if (first === 'ingredients' && typeof index === 'number') {
    const row = filledRows()[index]
    if (row) return sub === 'quantity' ? `qty-${row.key}` : `ingredient-${row.key}`
  }
  if (first === 'steps' && typeof index === 'number') {
    // Les étapes vides sont retirées après validation : l'indice suit la saisie.
    const step = steps.value[index]
    if (step) return `step-${step.key}`
  }
  if (first === 'tags') return 'tags'
  return String(first ?? 'title')
}

/** Message sous le champ, puis on y amène la personne (défilement et focus). */
async function showFieldError(problem: FieldProblem) {
  fieldError.value = problem
  error.value = problem.message
  await nextTick()
  const el = document.getElementById(fieldId(problem.field))
  if (el) {
    el.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
    el.focus({ preventScroll: true })
  } else {
    errorBox.value?.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
  }
}

/** Erreur sans champ précis (réseau, photo, serveur) : on montre le message. */
async function showError(message: string) {
  fieldError.value = null
  error.value = message
  await nextTick()
  errorBox.value?.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
}

function clearErrors() {
  error.value = null
  fieldError.value = null
  unlistedPending.value = null
}

/** « Enregistrer quand même » : les ingrédients listés restent hors catalogue. */
function acceptUnlisted() {
  unlistedAccepted.value = [...(unlistedPending.value ?? [])]
  unlistedPending.value = null
  void save()
}

/** « Les ajouter au catalogue » : retour sur la première ligne concernée. */
async function reviewUnlisted() {
  unlistedPending.value = null
  const row = unlistedRows()[0]
  if (!row) return
  pickers.value[row.key]?.startCreating()
  await nextTick()
  const el = document.getElementById(fieldId(`ingredient-${row.key}`))
  el?.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
  el?.focus({ preventScroll: true })
}

async function save() {
  clearErrors()
  // « Oeufs » tapé sans choisir dans la liste : c'est l'« Œuf » du catalogue.
  for (const row of filledRows()) {
    if (row.ingredient) continue
    const same = findSameIngredient(row.search, catalog.value)
    if (same) {
      row.ingredient = same
      row.search = same.name
    }
  }
  const input = buildInput()
  if (!('title' in input)) {
    await showFieldError(input)
    return
  }
  const parsed = recipeInputSchema.safeParse(input)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    await showFieldError({
      field: fieldForIssue(issue?.path ?? []),
      message: issue?.message ?? 'Vérifie le formulaire.',
    })
    return
  }
  // Ingrédients hors catalogue pas encore acceptés : on explique avant d'enregistrer.
  const unlisted = unlistedRows().map((r) => r.search.trim())
  if (unlisted.some((name) => !unlistedAccepted.value.includes(name))) {
    unlistedPending.value = unlisted
    await nextTick()
    unlistedPanel.value?.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
    unlistedPanel.value?.focus({ preventScroll: true })
    return
  }
  saving.value = true
  // L'envoi (photo comprise) continue si on quitte l'écran : pas de rechargement avant la fin.
  const releaseUpdate = holdUpdate()
  // On peut changer d'écran pendant l'envoi : seul le brouillon envoyé sera effacé.
  const savedDraft = draftGroupId.value
  const draftSettled = savedDraft ? startDraftSave(savedDraft) : null
  const photo = newPhoto.value ? await shrinkPhoto(newPhoto.value) : null
  if (photo && photo.size > MAX_PHOTO_BYTES) {
    saving.value = false
    draftSettled?.()
    releaseUpdate()
    await showError('Cette photo est trop lourde (15 Mo au plus).')
    return
  }
  let saved: RecipeDto | null = null
  try {
    saved = await api<RecipeDto>(isEdit.value ? `/recipes/${props.id}` : '/recipes', {
      method: isEdit.value ? 'PUT' : 'POST',
      body: JSON.stringify(input),
    })
    if (savedDraft) await dropDraft(savedDraft)
    draftSettled?.()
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
      await showError(`Recette enregistrée, mais la photo n'est pas passée : ${message}`)
    } else {
      await showError(message)
    }
  } finally {
    draftSettled?.()
    releaseUpdate()
    saving.value = false
  }
}

const timeFields = [
  { field: 'prep', label: 'Préparation', placeholder: '15', model: prep },
  { field: 'cook', label: 'Cuisson', placeholder: '20', model: cook },
  { field: 'rest', label: 'Repos', placeholder: '0', model: rest },
] as const

function onCreated(ingredient: IngredientDto) {
  if (!catalog.value.some((c) => c.id === ingredient.id)) catalog.value.push(ingredient)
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
      <nav v-if="!isEdit" class="form__links" aria-label="Gérer">
        <RouterLink :to="{ name: 'catalog' }" class="form__trash-link">
          <AppIcon name="edit" :size="18" />
          Catalogue
        </RouterLink>
        <RouterLink :to="{ name: 'trash' }" class="form__trash-link">
          <AppIcon name="trash" :size="18" />
          Corbeille
        </RouterLink>
      </nav>
    </header>

    <p v-if="loading" class="muted" role="status">Chargement…</p>
    <p v-else-if="loadError" class="error" role="alert">{{ loadError }}</p>

    <form v-else class="form__body" novalidate @submit.prevent="save">
      <div v-if="draftGroupId" class="form__draft">
        <template v-if="confirmingClear">
          <p>Effacer toute ta saisie&nbsp;?</p>
          <button type="button" class="btn btn--ghost" @click="confirmingClear = false">
            Annuler
          </button>
          <button type="button" class="btn btn--danger" @click="clearAll">Effacer</button>
        </template>
        <template v-else>
          <p class="muted">{{ draftStatus }}</p>
          <button
            type="button"
            class="btn btn--ghost"
            :disabled="isBlank || saving"
            @click="confirmingClear = true"
          >
            Tout effacer
          </button>
        </template>
      </div>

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
          :id="fieldId('title')"
          v-model="title"
          class="field"
          maxlength="120"
          required
          placeholder="Velouté de potimarron"
          :aria-invalid="errorIdFor('title') ? true : undefined"
          :aria-describedby="errorIdFor('title')"
        />
        <span v-if="errorFor('title')" :id="errorIdFor('title')" class="error">
          {{ errorFor('title') }}
        </span>
        <span v-if="titleHint" class="muted form__title-hint">{{ titleHint }}</span>
      </label>

      <label class="form__field">
        <span>En deux mots <em class="muted">(facultatif)</em></span>
        <textarea
          :id="fieldId('description')"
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
          <label v-for="t in timeFields" :key="t.field" class="form__field">
            <span>{{ t.label }}</span>
            <input
              :id="fieldId(t.field)"
              v-model="t.model.value"
              class="field"
              inputmode="numeric"
              :placeholder="t.placeholder"
              :aria-invalid="errorIdFor(t.field) ? true : undefined"
              :aria-describedby="errorIdFor(t.field)"
            />
          </label>
        </div>
        <p
          v-for="t in timeFields.filter((t) => errorFor(t.field))"
          :id="errorIdFor(t.field)"
          :key="t.field"
          class="error"
        >
          {{ errorFor(t.field) }}
        </p>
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
        <ol class="form__rows">
          <li v-for="(row, index) in rows" :key="row.key" class="card form__row">
            <IngredientPicker
              :ref="(el) => (pickers[row.key] = el as InstanceType<typeof IngredientPicker> | null)"
              v-model="row.ingredient"
              v-model:search="row.search"
              :catalog="catalog"
              :label="`Ingrédient ${index + 1}`"
              :input-id="fieldId(`ingredient-${row.key}`)"
              :error-id="errorIdFor(`ingredient-${row.key}`)"
              @created="onCreated"
              @update:model-value="(i) => i || resetReplacement(row)"
            />
            <div class="form__row-line">
              <input
                :id="fieldId(`qty-${row.key}`)"
                v-model="row.quantity"
                class="field form__qty"
                inputmode="decimal"
                placeholder="Qté"
                :aria-label="`Quantité de l'ingrédient ${index + 1}`"
                :aria-invalid="errorIdFor(`qty-${row.key}`) ? true : undefined"
                :aria-describedby="errorIdFor(`qty-${row.key}`)"
              />
              <UnitSelect
                v-model="row.unit"
                class="form__unit"
                :label="`Unité de l'ingrédient ${index + 1}`"
              />
              <button
                type="button"
                class="form__icon-btn"
                :aria-label="`Retirer l'ingrédient ${index + 1}`"
                @click="removeRow(row)"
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
              @created="onCreated"
            />
            <p
              v-for="f in [`ingredient-${row.key}`, `qty-${row.key}`].filter((f) => errorFor(f))"
              :id="errorIdFor(f)"
              :key="f"
              class="error"
            >
              {{ errorFor(f) }}
            </p>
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
              :id="fieldId(`step-${step.key}`)"
              v-model="step.text"
              class="field form__textarea"
              rows="3"
              maxlength="2000"
              :aria-label="`Étape ${index + 1}`"
              :aria-invalid="errorIdFor(`step-${step.key}`) ? true : undefined"
              :aria-describedby="errorIdFor(`step-${step.key}`)"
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
                @click="removeStep(step.key)"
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
            :id="fieldId('tags')"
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
          :id="fieldId('sourceUrl')"
          v-model="sourceUrl"
          class="field"
          type="url"
          inputmode="url"
          placeholder="https://…"
          :aria-invalid="errorIdFor('sourceUrl') ? true : undefined"
          :aria-describedby="errorIdFor('sourceUrl')"
        />
        <span v-if="errorFor('sourceUrl')" :id="errorIdFor('sourceUrl')" class="error">
          {{ errorFor('sourceUrl') }}
        </span>
      </label>

      <div
        v-if="unlistedPending"
        ref="unlistedPanel"
        class="card form__unlisted"
        role="alertdialog"
        aria-labelledby="unlisted-title"
        aria-describedby="unlisted-text"
        tabindex="-1"
      >
        <p id="unlisted-title" class="form__unlisted-title">
          {{
            unlistedPending.length > 1
              ? 'Ces ingrédients ne sont pas dans le catalogue'
              : "Cet ingrédient n'est pas dans le catalogue"
          }}
          : {{ unlistedPending.map((n) => `« ${n} »`).join(', ') }}
        </p>
        <p id="unlisted-text" class="muted">
          Tu peux enregistrer quand même, mais sans fiche au catalogue
          {{ unlistedPending.length > 1 ? 'ils ne seront' : 'il ne sera' }} pas rangé{{
            unlistedPending.length > 1 ? 's' : ''
          }}
          par rayon dans la liste de courses, et
          {{ unlistedPending.length > 1 ? 'ils ne compteront' : 'il ne comptera' }} pas pour la
          saison de la recette (si c'est un fruit ou un légume). Et comme on ne sait pas
          {{ unlistedPending.length > 1 ? "s'ils sont" : "s'il est" }} végétarien, la recette ne
          sortira plus dans les recettes végétariennes ou vegan.
        </p>
        <div class="form__unlisted-actions">
          <button type="button" class="btn btn--ghost" @click="reviewUnlisted">
            Ajouter au catalogue
          </button>
          <button type="button" class="btn" @click="acceptUnlisted">Enregistrer quand même</button>
        </div>
      </div>

      <p v-if="error" ref="errorBox" class="error" role="alert">{{ error }}</p>

      <div class="form__actions">
        <button type="button" class="btn btn--ghost" @click="cancel">
          {{ isEdit ? 'Annuler' : 'Retour' }}
        </button>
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

.form__links {
  flex: none;
  display: flex;
  flex-direction: column;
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

.form__draft {
  display: flex;
  align-items: center;
  gap: 8px;
}

.form__draft p {
  flex: 1;
  margin: 0;
  font-size: 14px;
}

.form__draft .btn {
  flex: none;
  min-height: 44px;
}

.form__unlisted {
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  border-color: var(--c-tomato);
}

.form__unlisted p {
  margin: 0;
  font-size: 14px;
}

.form__title-hint {
  font-size: 13px;
}

.form__unlisted-title {
  font-weight: 600;
}

.form__unlisted-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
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
  bottom: calc(var(--nav-height) + env(safe-area-inset-bottom) + var(--timers-height));
  display: grid;
  grid-template-columns: 1fr 2fr;
  gap: 10px;
  padding: 12px 0;
  background: var(--c-bg);
}
</style>
