<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import {
  COURSE_LABELS,
  DIET_LABELS,
  DIFFICULTY_LABELS,
  PRODUCE_CATEGORIES,
  currentMonth,
  recipeNoteInputSchema,
  type IngredientDto,
  type RecipeDto,
  type RecipeIngredientDto,
  type RecipeNoteDto,
  type SentRecipeDto,
} from '@recettes/shared'
import { ApiError, api } from '@/api/client'
import AddToShoppingButton from '@/components/AddToShoppingButton.vue'
import AppIcon from '@/components/AppIcon.vue'
import GroupTitle from '@/components/sharing/GroupTitle.vue'
import RecipeLinks from '@/components/sharing/RecipeLinks.vue'
import SendRecipePanel from '@/components/sharing/SendRecipePanel.vue'
import { useHoldUpdate } from '@/pwa/update'
import { STOP_TIMERS, useConfirm } from '@/composables/useConfirm'
import { useFollowStore } from '@/stores/follow'
import { useRecipesStore } from '@/stores/recipes'
import { useSessionStore } from '@/stores/session'
import {
  anySeasonalLabel,
  formatMinutes,
  formatQuantity,
  ingredientSections,
  isSeasonalNow,
  isSeasonalProduce,
  seasonRanges,
  substituteSuggestions,
} from '@/recipes/format'

const props = defineProps<{ id: string }>()
const router = useRouter()

const links = ref<InstanceType<typeof RecipeLinks> | null>(null)
const sending = ref(false)

/** Après « Délier », le groupe courant peut avoir une nouvelle recette (copie). */
function onUnlinked(recipeId: string) {
  refreshSummaries()
  if (recipeId !== props.id) void router.replace({ name: 'recipe', params: { id: recipeId } })
  // Même recette, mais plus liée : son nom dans le groupe est devenu son titre.
  else void load(recipeId)
}

function onSent(sent: SentRecipeDto) {
  links.value?.reload()
  if (sent.mode === 'share') {
    recipe.value?.groups.push({ id: sent.groupId, name: sent.groupName })
  }
}

const recipe = ref<RecipeDto | null>(null)
const loadError = ref<string | null>(null)
const servings = ref(4)
const confirmingTrash = ref(false)

async function load(id: string) {
  loadError.value = null
  try {
    const loaded = await api<RecipeDto>(`/recipes/${encodeURIComponent(id)}`)
    // Une réponse arrivée après un changement de recette (« Délier ») est ignorée.
    if (id !== props.id) return
    recipe.value = loaded
    servings.value = loaded.servings
  } catch (error) {
    if (id !== props.id) return
    loadError.value =
      error instanceof ApiError && error.status === 404
        ? "Cette recette n'existe pas, ou elle n'est pas dans ton groupe."
        : error instanceof Error
          ? error.message
          : 'Une erreur est survenue.'
  }
}

watch(
  () => props.id,
  (id) => {
    recipe.value = null
    confirmingTrash.value = false
    void load(id)
  },
  { immediate: true },
)

/** Nom affiché : celui du groupe s'il en a donné un, sinon le titre commun. */
const title = computed(() => recipe.value?.groupTitle ?? recipe.value?.title ?? '')

const chips = computed(() => {
  const r = recipe.value
  if (!r) return []
  const list = [DIET_LABELS[r.diet], COURSE_LABELS[r.course]]
  if (r.difficulty) list.push(DIFFICULTY_LABELS[r.difficulty])
  return [...list, ...r.tags]
})

const times = computed(() => {
  const r = recipe.value
  if (!r) return []
  const list: { label: string; value: number }[] = []
  if (r.prepMinutes) list.push({ label: 'Préparation', value: r.prepMinutes })
  if (r.cookMinutes) list.push({ label: 'Cuisson', value: r.cookMinutes })
  if (r.restMinutes) list.push({ label: 'Repos', value: r.restMinutes })
  const total = list.reduce((sum, t) => sum + t.value, 0)
  if (list.length > 1) list.push({ label: 'Total', value: total })
  return list
})

const sections = computed(() => ingredientSections(recipe.value?.ingredients ?? []))

const month = currentMonth()
const lower = (name: string) => name.toLocaleLowerCase('fr')
const orList = (names: string[]) =>
  names.length > 1 ? `${names.slice(0, -1).join(', ')} ou ${names.at(-1)}` : (names[0] ?? '')

/** Produit remplaçable qu'on ne trouve pas de saison ce mois-ci. */
const needsSwap = (item: RecipeIngredientDto) =>
  item.replaceable !== null && isSeasonalProduce(item) && !item.seasonMonths!.includes(month)

// Catalogue chargé seulement pour proposer des idées à « tout légume de saison ».
const catalog = ref<IngredientDto[]>([])
watch(recipe, async (r) => {
  if (
    catalog.value.length ||
    !r?.ingredients.some((i) => needsSwap(i) && i.replaceable === 'saison')
  ) {
    return
  }
  try {
    catalog.value = await api<IngredientDto[]>('/ingredients')
  } catch {
    // Sans catalogue, la fiche dit juste « tout autre légume de saison ».
  }
})

/**
 * Remplacement d'un produit : « ou … » quand il est de saison, sinon une
 * suggestion de remplaçant de saison ce mois-ci.
 */
function replacement(item: RecipeIngredientDto): { swap: boolean; text: string } | null {
  if (!item.replaceable || !isSeasonalProduce(item)) return null
  // Hors catalogue : jamais remplaçable (le schéma l'interdit), garde pour le typage.
  if (item.ingredientId === null || item.category === null) return null
  const swap = needsSwap(item)
  if (item.replaceable === 'liste') {
    const all = item.substitutes.map((s) => lower(s.name))
    const now = item.substitutes
      .filter((s) =>
        s.seasonMonths === null
          ? !PRODUCE_CATEGORIES.includes(s.category)
          : s.seasonMonths.includes(month),
      )
      .map((s) => lower(s.name))
    if (swap && now.length) return { swap, text: `Hors saison : prends plutôt ${orList(now)}` }
    return { swap: false, text: `ou ${orList(all)}` }
  }
  const any = anySeasonalLabel(item.category)
  if (!swap) return { swap, text: `ou ${any}` }
  const ideas = substituteSuggestions(
    { id: item.ingredientId, category: item.category, seasonMonths: item.seasonMonths },
    catalog.value,
    { month, limit: 3 },
  ).map((i) => lower(i.name))
  return {
    swap,
    text: `Hors saison : remplace par ${any}${ideas.length ? ` (${ideas.join(', ')}…)` : ''}`,
  }
}

const hasSeasonalNow = computed(() => recipe.value?.ingredients.some((i) => isSeasonalNow(i)))

const quantity = (item: RecipeIngredientDto) =>
  formatQuantity(item, recipe.value!.servings, servings.value)

/* Mode suivi, étape par étape */
const follow = useFollowStore()
const followed = computed(() => follow.progress(props.id))
/** Étape où reprendre (à partir de 1) ; `null` si le suivi n'a pas commencé. */
const resumeStep = computed(() => {
  const step = followed.value?.step ?? -1
  return step >= 0 ? Math.min(step + 1, recipe.value?.steps.length ?? 1) : null
})

async function openFollow(restart = false) {
  if (restart) {
    if (follow.isTiming(props.id) && !(await confirm(STOP_TIMERS))) return
    follow.finish(props.id)
  } else if (!resumeStep.value) {
    // Suivi ouvert puis quitté avant la première étape : les parts choisies ici comptent.
    follow.update(props.id, { servings: servings.value })
  }
  void router.push({
    name: 'follow',
    params: { id: props.id },
    query: resumeStep.value ? {} : { parts: String(servings.value) },
  })
}

const signature = computed(() => {
  const r = recipe.value
  if (!r) return ''
  const parts: string[] = []
  if (r.createdBy) parts.push(`Ajoutée par ${r.createdBy.name}`)
  if (r.updatedBy && r.updatedBy.id !== r.createdBy?.id) {
    parts.push(`modifiée par ${r.updatedBy.name}`)
  }
  return parts.join(' · ')
})

/* Notes du groupe */
const noteText = ref('')
useHoldUpdate(() => noteText.value.trim() !== '')
const noteError = ref<string | null>(null)
const savingNote = ref(false)

async function addNote() {
  noteError.value = null
  const parsed = recipeNoteInputSchema.safeParse({ text: noteText.value })
  if (!parsed.success) {
    noteError.value = parsed.error.issues[0]?.message ?? 'Note invalide'
    return
  }
  savingNote.value = true
  try {
    const note = await api<RecipeNoteDto>(`/recipes/${props.id}/notes`, {
      method: 'POST',
      body: JSON.stringify(parsed.data),
    })
    recipe.value?.notes.push(note)
    noteText.value = ''
  } catch (error) {
    noteError.value = error instanceof Error ? error.message : 'Une erreur est survenue.'
  } finally {
    savingNote.value = false
  }
}

const { confirm } = useConfirm()

async function deleteNote(note: RecipeNoteDto) {
  const confirmed = await confirm({
    title: note.member ? `Supprimer la note de ${note.member.name} ?` : 'Supprimer cette note ?',
    text: `« ${note.text} »`,
    action: 'Supprimer',
  })
  if (!confirmed) return
  noteError.value = null
  try {
    await api(`/recipes/${props.id}/notes/${note.id}`, { method: 'DELETE' })
    if (recipe.value) recipe.value.notes = recipe.value.notes.filter((n) => n.id !== note.id)
  } catch (error) {
    noteError.value = error instanceof Error ? error.message : 'Une erreur est survenue.'
  }
}

/* Favoris : propres à chaque personne du groupe */
const session = useSessionStore()
const recipesStore = useRecipesStore()
const savingFavorite = ref(false)
const favoriteError = ref<string | null>(null)
const isFavorite = computed(
  () => !!session.memberId && !!recipe.value?.favoritedBy.includes(session.memberId),
)

async function toggleFavorite() {
  const r = recipe.value
  const me = session.memberId
  if (!r || !me || savingFavorite.value) return
  const wanted = !isFavorite.value
  const before = r.favoritedBy
  // Le cœur change tout de suite ; on revient en arrière si l'API refuse.
  r.favoritedBy = wanted ? [...before, me] : before.filter((id) => id !== me)
  savingFavorite.value = true
  favoriteError.value = null
  try {
    await api(`/recipes/${encodeURIComponent(r.id)}/favorite`, {
      method: wanted ? 'PUT' : 'DELETE',
    })
    recipesStore.setFavoritedBy(r.id, r.favoritedBy)
  } catch (error) {
    r.favoritedBy = before
    favoriteError.value = error instanceof Error ? error.message : 'Une erreur est survenue.'
  } finally {
    savingFavorite.value = false
  }
}

/* Corbeille */
const trashing = ref(false)
const actionError = ref<string | null>(null)

/** Autres groupes qui ont cette recette : on peut alors ne la supprimer que chez nous. */
const otherGroupNames = computed(() => {
  const all = recipe.value?.groups ?? []
  if (all.length < 2) return ''
  return all
    .filter((g) => g.id !== session.group?.id)
    .map((g) => g.name)
    .join(', ')
})

/** L'accueil, la recherche et les favoris gardent la liste en mémoire. */
function refreshSummaries() {
  if (recipesStore.loaded) void recipesStore.load(true)
}

/** Relit les groupes avant de demander : la recette a pu être partagée entre-temps. */
async function askTrash() {
  const id = props.id
  actionError.value = null
  trashing.value = true
  try {
    const { groups } = await api<RecipeDto>(`/recipes/${encodeURIComponent(id)}`)
    if (id !== props.id || !recipe.value) return
    recipe.value.groups = groups
    confirmingTrash.value = true
  } catch (error) {
    actionError.value = error instanceof Error ? error.message : 'Une erreur est survenue.'
  } finally {
    trashing.value = false
  }
}

async function moveToTrash(scope: 'group' | 'everywhere') {
  actionError.value = null
  trashing.value = true
  try {
    const path = `/recipes/${encodeURIComponent(props.id)}`
    if (scope === 'group') await api(`${path}/leave`, { method: 'POST' })
    else await api(path, { method: 'DELETE' })
    refreshSummaries()
    await router.push({ name: 'trash' })
  } catch (error) {
    actionError.value = error instanceof Error ? error.message : 'Une erreur est survenue.'
  } finally {
    trashing.value = false
  }
}

async function restore() {
  actionError.value = null
  try {
    recipe.value = await api<RecipeDto>(`/recipes/${props.id}/restore`, { method: 'POST' })
    refreshSummaries()
  } catch (error) {
    actionError.value = error instanceof Error ? error.message : 'Une erreur est survenue.'
  }
}

function back() {
  if (window.history.state?.back) router.back()
  else void router.push({ name: 'home' })
}
</script>

<template>
  <p v-if="loadError" class="page error" role="alert">{{ loadError }}</p>
  <p v-else-if="!recipe" class="page muted" role="status">Chargement…</p>

  <article v-else class="recipe">
    <header class="recipe__hero" :class="{ 'recipe__hero--empty': !recipe.photoUrl }">
      <img v-if="recipe.photoUrl" :src="recipe.photoUrl" alt="" class="recipe__photo" />
      <AppIcon v-else name="leaf" :size="56" class="recipe__placeholder" />
      <button type="button" class="recipe__round recipe__back" aria-label="Retour" @click="back">
        <AppIcon name="back" :size="20" />
      </button>
      <button
        v-if="!recipe.deletedAt && session.memberId"
        type="button"
        class="recipe__round recipe__fav"
        :class="{ 'recipe__fav--on': isFavorite }"
        :aria-pressed="isFavorite"
        :aria-label="isFavorite ? 'Retirer de mes favoris' : 'Ajouter à mes favoris'"
        :disabled="savingFavorite"
        @click="toggleFavorite"
      >
        <AppIcon name="heart" :size="20" />
      </button>
      <RouterLink
        v-if="!recipe.deletedAt"
        :to="{ name: 'edit', params: { id: recipe.id } }"
        class="recipe__round recipe__edit"
        aria-label="Modifier la recette"
      >
        <AppIcon name="edit" :size="20" />
      </RouterLink>
    </header>

    <div class="page recipe__body">
      <p v-if="favoriteError" class="error" role="alert">{{ favoriteError }}</p>
      <div v-if="recipe.deletedAt" class="card recipe__trashed" role="status">
        <span>Cette recette est dans la corbeille.</span>
        <button type="button" class="btn" @click="restore">Restaurer</button>
      </div>

      <section class="recipe__head">
        <h1 class="recipe__title">{{ title }}</h1>
        <GroupTitle
          v-if="!recipe.deletedAt"
          :key="recipe.id"
          :recipe="recipe"
          @renamed="recipe.groupTitle = $event"
        />
        <p v-if="signature" class="muted recipe__signature">{{ signature }}</p>
        <RecipeLinks
          v-if="!recipe.deletedAt"
          ref="links"
          :recipe-id="recipe.id"
          @unlinked="onUnlinked"
        />
        <p v-if="recipe.description" class="recipe__description">{{ recipe.description }}</p>
        <ul class="recipe__chips">
          <li v-if="recipe.seasonMonths?.length" class="recipe__chip recipe__chip--season">
            De saison · {{ seasonRanges(recipe.seasonMonths) }}
          </li>
          <li v-for="chip in chips" :key="chip" class="recipe__chip">{{ chip }}</li>
        </ul>
        <dl v-if="times.length" class="card recipe__times">
          <div v-for="t in times" :key="t.label">
            <dt>{{ t.label }}</dt>
            <dd>{{ formatMinutes(t.value) }}</dd>
          </div>
        </dl>
        <div v-if="recipe.steps.length && !recipe.deletedAt" class="recipe__follow">
          <button type="button" class="btn recipe__follow-btn" @click="openFollow()">
            <AppIcon name="play" :size="20" />
            {{ resumeStep ? `Reprendre à l’étape ${resumeStep}` : 'Suivre la recette' }}
          </button>
          <button
            v-if="resumeStep"
            type="button"
            class="recipe__follow-restart"
            @click="openFollow(true)"
          >
            Recommencer au début
          </button>
        </div>
      </section>

      <section v-if="recipe.ingredients.length" class="recipe__section">
        <div class="recipe__section-head">
          <h2>Ingrédients</h2>
          <div class="stepper" role="group" aria-label="Nombre de parts">
            <button
              type="button"
              aria-label="Moins de parts"
              :disabled="servings <= 1"
              @click="servings--"
            >
              −
            </button>
            <span aria-live="polite">{{ servings }} {{ servings > 1 ? 'parts' : 'part' }}</span>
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
        <div class="card recipe__ingredients">
          <template v-for="(s, index) in sections" :key="index">
            <h3 v-if="s.title" class="recipe__subsection">{{ s.title }}</h3>
            <ul>
              <li v-for="item in s.items" :key="item.id" class="recipe__ingredient">
                <span
                  class="recipe__dot"
                  :class="{ 'recipe__dot--season': isSeasonalNow(item) }"
                  aria-hidden="true"
                />
                <span class="recipe__ingredient-name">
                  {{ item.name }}
                  <span v-if="item.note" class="muted">, {{ item.note }}</span>
                  <span v-if="item.optional" class="muted"> (facultatif)</span>
                  <span
                    v-if="replacement(item)"
                    class="recipe__replace"
                    :class="{ 'recipe__replace--swap': replacement(item)!.swap }"
                  >
                    {{ replacement(item)!.text }}
                  </span>
                </span>
                <span class="recipe__qty">{{ quantity(item) }}</span>
              </li>
            </ul>
          </template>
        </div>
        <p v-if="hasSeasonalNow" class="muted recipe__legend">
          <span class="recipe__dot recipe__dot--season" aria-hidden="true" />
          produit de saison en ce moment
        </p>
        <AddToShoppingButton v-if="!recipe.deletedAt" :recipe-id="recipe.id" :servings="servings" />
      </section>

      <section v-if="!recipe.deletedAt" class="recipe__send">
        <button
          v-if="!sending"
          type="button"
          class="btn btn--ghost recipe__send-btn"
          @click="sending = true"
        >
          Envoyer vers un autre groupe
        </button>
        <SendRecipePanel
          v-else
          :recipe-id="recipe.id"
          :recipe-title="recipe.title"
          @sent="onSent"
          @close="sending = false"
        />
      </section>

      <section v-if="recipe.steps.length" class="recipe__section">
        <h2>Étapes</h2>
        <ol class="recipe__steps">
          <li v-for="(step, index) in recipe.steps" :key="index">
            <span class="recipe__step-n" aria-hidden="true">{{ index + 1 }}</span>
            <p>{{ step }}</p>
          </li>
        </ol>
      </section>

      <p v-if="recipe.sourceUrl" class="recipe__source">
        Source :
        <a :href="recipe.sourceUrl" target="_blank" rel="noopener noreferrer nofollow">{{
          recipe.sourceUrl
        }}</a>
      </p>

      <section class="recipe__section">
        <h2>Notes du groupe</h2>
        <p v-if="!recipe.notes.length" class="muted recipe__no-notes">
          Pas encore de note. Une astuce, une variante testée&nbsp;? Écris-la ici.
        </p>
        <ul class="recipe__notes">
          <li v-for="note in recipe.notes" :key="note.id" class="card recipe__note">
            <div class="recipe__note-head">
              <strong>{{ note.member?.name ?? 'Quelqu’un' }}</strong>
              <button
                type="button"
                class="recipe__note-delete"
                :aria-label="`Supprimer la note de ${note.member?.name ?? 'quelqu’un'}`"
                @click="deleteNote(note)"
              >
                <AppIcon name="close" :size="16" />
              </button>
            </div>
            <p>{{ note.text }}</p>
          </li>
        </ul>
        <form v-if="!recipe.deletedAt" class="recipe__note-form" @submit.prevent="addNote">
          <label for="note">Ajouter une note</label>
          <div class="recipe__note-row">
            <input
              id="note"
              v-model="noteText"
              class="field"
              placeholder="Une astuce, une variante…"
              maxlength="1000"
              autocomplete="off"
            />
            <button type="submit" class="btn" :disabled="savingNote">Ajouter</button>
          </div>
          <p v-if="noteError" class="error" role="alert">{{ noteError }}</p>
        </form>
      </section>

      <section v-if="!recipe.deletedAt" class="recipe__danger">
        <button
          v-if="!confirmingTrash"
          type="button"
          class="recipe__trash-btn"
          :disabled="trashing"
          @click="askTrash"
        >
          <AppIcon name="trash" :size="18" />
          Mettre à la corbeille
        </button>
        <div v-else-if="otherGroupNames" class="card recipe__confirm">
          <p>
            Cette recette est aussi dans : <strong>{{ otherGroupNames }}</strong>. Où veux-tu la
            supprimer&nbsp;?
          </p>
          <div class="recipe__confirm-choices">
            <button
              type="button"
              class="btn btn--danger"
              :disabled="trashing"
              @click="moveToTrash('group')"
            >
              Dans ce groupe seulement
            </button>
            <p class="muted">
              Les autres la gardent. Si tu la récupères depuis la corbeille, elle ne sera plus liée
              à la leur.
            </p>
            <button
              type="button"
              class="btn btn--ghost recipe__confirm-all"
              :disabled="trashing"
              @click="moveToTrash('everywhere')"
            >
              Dans tous les groupes
            </button>
            <p class="muted">Elle passe à la corbeille pour tout le monde.</p>
            <button
              type="button"
              class="btn btn--ghost"
              :disabled="trashing"
              @click="confirmingTrash = false"
            >
              Annuler
            </button>
          </div>
        </div>
        <div v-else class="card recipe__confirm">
          <p>Tu pourras la récupérer depuis la corbeille.</p>
          <div class="recipe__confirm-actions">
            <button type="button" class="btn btn--ghost" @click="confirmingTrash = false">
              Annuler
            </button>
            <button
              type="button"
              class="btn btn--danger"
              :disabled="trashing"
              @click="moveToTrash('everywhere')"
            >
              Mettre à la corbeille
            </button>
          </div>
        </div>
      </section>
      <p v-if="actionError" class="error" role="alert">{{ actionError }}</p>
    </div>
  </article>
</template>

<style scoped>
.recipe__hero {
  position: relative;
  width: 100%;
  max-width: var(--page-max);
  margin: 0 auto;
  height: 280px;
  background: #e9c9a6;
  overflow: hidden;
}

.recipe__hero--empty {
  height: 180px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--c-accent-soft);
  color: var(--c-accent);
}

.recipe__photo {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.recipe__placeholder {
  opacity: 0.5;
}

.recipe__round {
  position: absolute;
  top: 16px;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  border: 0;
  background: var(--c-surface);
  color: var(--c-ink);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  box-shadow: 0 2px 8px rgb(30 42 34 / 12%);
}

.recipe__back {
  left: 16px;
}

.recipe__edit {
  right: 16px;
}

/* À gauche du crayon (44 px + 8 px d'écart). */
.recipe__fav {
  right: 68px;
}

.recipe__fav--on {
  color: var(--c-tomato);
}

.recipe__fav--on svg {
  fill: currentColor;
}

.recipe__body {
  display: flex;
  flex-direction: column;
  gap: 24px;
}

.recipe__trashed {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 14px;
}

.recipe__head {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.recipe__title {
  font-size: 28px;
  line-height: 1.1;
  font-weight: 700;
}

.recipe__signature,
.recipe__description {
  margin: 0;
  font-size: 14px;
}

.recipe__description {
  font-size: 15px;
}

.recipe__chips {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.recipe__chip {
  padding: 6px 10px;
  border-radius: 8px;
  background: var(--c-surface);
  border: 1px solid var(--c-border);
  font-size: 13px;
}

.recipe__chip--season {
  background: var(--c-accent-soft);
  border-color: transparent;
  color: var(--c-accent);
  font-weight: 600;
}

.recipe__times {
  margin: 0;
  padding: 12px 0;
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(0, 1fr);
  text-align: center;
}

.recipe__times div + div {
  border-left: 1px solid var(--c-border);
}

.recipe__times dt {
  font-size: 12px;
  color: var(--c-muted);
}

.recipe__times dd {
  margin: 0;
  font-weight: 600;
}

.recipe__follow {
  display: flex;
  flex-direction: column;
}

.recipe__follow-btn {
  min-height: 56px;
  font-size: 17px;
}

.recipe__follow-restart {
  min-height: 44px;
  border: 0;
  background: transparent;
  color: var(--c-accent);
  font-size: 15px;
  font-weight: 600;
  cursor: pointer;
}

.recipe__section {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.recipe__section h2 {
  font-size: 20px;
  font-weight: 700;
}

.recipe__section-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
}

.recipe__ingredients {
  padding: 4px 16px;
}

.recipe__ingredients ul {
  list-style: none;
  margin: 0;
  padding: 0;
}

.recipe__subsection {
  font-family: var(--font-body);
  font-size: 13px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  color: var(--c-muted);
  padding: 12px 0 2px;
}

.recipe__ingredient {
  display: flex;
  align-items: baseline;
  gap: 10px;
  padding: 11px 0;
  border-bottom: 1px solid #eef0ea;
  font-size: 15px;
}

.recipe__ingredients ul:last-child .recipe__ingredient:last-child {
  border-bottom: 0;
}

.recipe__dot {
  flex: none;
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--c-border);
  transform: translateY(-1px);
}

.recipe__dot--season {
  background: var(--c-accent);
}

.recipe__ingredient-name {
  flex: 1;
}

.recipe__replace {
  display: block;
  font-size: 13px;
  color: var(--c-muted);
}

.recipe__replace--swap {
  color: var(--c-accent);
  font-weight: 600;
}

.recipe__qty {
  font-weight: 600;
  text-align: right;
  white-space: nowrap;
}

.recipe__legend {
  margin: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
}

.recipe__send {
  margin-top: -12px;
}

.recipe__send-btn {
  width: 100%;
}

.recipe__steps {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.recipe__steps li {
  display: flex;
  gap: 12px;
}

.recipe__step-n {
  flex: none;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: var(--c-ink);
  color: #fff;
  font-size: 13px;
  font-weight: 600;
  display: flex;
  align-items: center;
  justify-content: center;
}

.recipe__steps p {
  margin: 0;
  padding-top: 3px;
  font-size: 15px;
  line-height: 1.5;
  white-space: pre-line;
}

.recipe__source {
  margin: 0;
  font-size: 14px;
  color: var(--c-muted);
  overflow-wrap: anywhere;
}

.recipe__source a {
  color: var(--c-accent);
  text-decoration: underline;
}

.recipe__no-notes {
  margin: 0;
  font-size: 14px;
}

.recipe__notes {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.recipe__note {
  padding: 10px 6px 12px 14px;
}

.recipe__note-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 13px;
}

.recipe__note-delete {
  width: 36px;
  height: 36px;
  border: 0;
  background: transparent;
  color: var(--c-muted);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
}

.recipe__note p {
  margin: 0;
  padding-right: 8px;
  font-size: 14px;
  white-space: pre-line;
}

.recipe__note-form {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.recipe__note-form label {
  font-size: 14px;
  font-weight: 600;
}

.recipe__note-row {
  display: flex;
  gap: 8px;
}

.recipe__note-row .field {
  flex: 1;
}

.recipe__danger {
  padding-top: 8px;
  border-top: 1px solid var(--c-border);
}

.recipe__trash-btn {
  min-height: 44px;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  border: 0;
  background: transparent;
  color: var(--c-danger);
  font-weight: 500;
  cursor: pointer;
  padding: 0;
}

.recipe__confirm {
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.recipe__confirm p {
  margin: 0;
  font-size: 15px;
}

.recipe__confirm-choices {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.recipe__confirm-choices p {
  margin: 0 0 8px;
  font-size: 13px;
}

.recipe__confirm-all {
  color: var(--c-danger);
}

.recipe__confirm-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  flex-wrap: wrap;
}
</style>
