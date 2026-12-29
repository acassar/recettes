<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  findStepDurations,
  findStepIngredients,
  type RecipeDto,
  type RecipeNoteDto,
} from '@recettes/shared'
import { ApiError, api } from '@/api/client'
import AppIcon from '@/components/AppIcon.vue'
import IngredientArt from '@/components/IngredientArt.vue'
import { STOP_TIMERS, useConfirm } from '@/composables/useConfirm'
import { useWakeLock } from '@/composables/useWakeLock'
import { useHoldUpdate } from '@/pwa/update'
import { formatClock, formatQuantity, ingredientKeys, ingredientSections } from '@/recipes/format'
import { MAX_AGE, useFollowStore, type FollowTimer } from '@/stores/follow'
import { useSessionStore } from '@/stores/session'

/**
 * Mode « Suivre la recette » : sortir les ingrédients, puis une étape à la fois.
 * Téléphone : une colonne. Tablette couchée : les ingrédients restent à droite.
 * Ordinateur : la liste des étapes s'ajoute à gauche.
 */
const props = defineProps<{ id: string }>()
const route = useRoute()
const router = useRouter()
const session = useSessionStore()
const follow = useFollowStore()
const { confirm } = useConfirm()

useWakeLock()
useHoldUpdate()

const recipe = ref<RecipeDto | null>(null)
const loadError = ref<string | null>(null)
const progress = computed(() => follow.progress(props.id))
const title = computed(() => recipe.value?.groupTitle ?? recipe.value?.title ?? '')
const steps = computed(() => recipe.value?.steps ?? [])
const ended = ref(false)
const note = ref('')
const noteError = ref<string | null>(null)

async function load(id: string) {
  recipe.value = null
  // Un minuteur mène à une autre recette sans recréer l'écran.
  ended.value = false
  note.value = ''
  noteError.value = null
  loadError.value = null
  try {
    const loaded = await api<RecipeDto>(`/recipes/${encodeURIComponent(id)}`)
    if (id !== props.id) return
    if (!loaded.steps.length || loaded.deletedAt) {
      await router.replace({ name: 'recipe', params: { id } })
      return
    }
    recipe.value = loaded
    const known = follow.progress(id)
    if (!known) {
      const wanted = Number(route.query.parts)
      follow.start({
        recipeId: id,
        groupId: session.group?.id ?? '',
        title: title.value,
        servings:
          Number.isInteger(wanted) && wanted >= 1 && wanted <= 50 ? wanted : loaded.servings,
      })
    } else {
      follow.update(id, { groupId: session.group?.id ?? '', title: title.value })
      follow.follows(id, loaded.steps)
    }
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

/* Écrans */
const step = computed(() => progress.value?.step ?? -1)
const screen = computed(() => (ended.value ? 'end' : step.value < 0 ? 'prep' : 'step'))
const isLast = computed(() => step.value === steps.value.length - 1)

const top = ref<HTMLElement | null>(null)
function goTo(index: number) {
  ended.value = index >= steps.value.length
  if (!ended.value) follow.update(props.id, { step: index })
}
// Nouvel écran : on repart du haut, et un lecteur d'écran lit la nouvelle étape.
watch([screen, step], async () => {
  await nextTick()
  top.value?.focus({ preventScroll: true })
  document.querySelector('.follow__scroll')?.scrollTo?.(0, 0)
})

/** Retour à la fiche, sans laisser le suivi derrière elle dans l'historique. */
async function quit() {
  const target = { name: 'recipe', params: { id: props.id } }
  const back = window.history.state?.back as string | null | undefined
  if (back?.split(/[?#]/)[0] !== router.resolve(target).path) {
    await router.replace(target)
    return
  }
  await new Promise<void>((done) => {
    const stop = router.afterEach(() => {
      stop()
      done()
    })
    router.back()
  })
}

/* Ingrédients */
const servings = computed(() => progress.value?.servings ?? recipe.value?.servings ?? 1)
const servingsLabel = computed(() => `${servings.value} ${servings.value > 1 ? 'parts' : 'part'}`)
const ingredients = computed(() => {
  const r = recipe.value
  const keys = ingredientKeys(r?.ingredients ?? [])
  return (r?.ingredients ?? []).map((i, index) => ({
    ...i,
    key: keys[index]!,
    amount: formatQuantity(i, r!.servings, servings.value),
  }))
})
const sections = computed(() => {
  return ingredientSections(ingredients.value)
})
const ready = computed(() => new Set(progress.value?.ready ?? []))
const readyCount = computed(() => ingredients.value.filter((i) => ready.value.has(i.key)).length)
const readyLabel = computed(() =>
  readyCount.value === ingredients.value.length
    ? 'Tout est prêt'
    : `${readyCount.value} sur ${ingredients.value.length} ${readyCount.value > 1 ? 'prêts' : 'prêt'}`,
)

function toggleReady(key: string) {
  const next = new Set(ready.value)
  if (!next.delete(key)) next.add(key)
  follow.update(props.id, { ready: [...next] })
}

const stepText = computed(() => steps.value[step.value] ?? '')
const stepIngredients = computed(() => findStepIngredients(stepText.value, ingredients.value))
const otherIngredients = computed(() => {
  const used = new Set(stepIngredients.value.map((i) => i.id))
  return ingredients.value.filter((i) => !used.has(i.id))
})
/** Une longue étape s'écrit plus petit, pour tenir à l'écran. */
const textSize = computed(() => {
  const length = stepText.value.length
  return length > 420 ? 'small' : length > 200 ? 'medium' : 'large'
})

/* Minuteurs */
const running = computed(() => progress.value?.timers ?? [])
const stepTimers = computed(() =>
  findStepDurations(stepText.value).map((seconds, i) => {
    const id = `${step.value}-${i}`
    const timer = running.value.find((t) => t.id === id)
    const ringing = !!timer && follow.isRinging(timer)
    return {
      id,
      seconds,
      timer,
      ringing,
      time: formatClock(timer ? follow.secondsLeft(timer) : seconds),
      caption: ringing
        ? 'C’est l’heure !'
        : !timer
          ? 'Minuteur'
          : timer.endsAt === null
            ? 'Minuteur en pause'
            : 'Minuteur en cours',
      action: ringing
        ? 'Arrêter'
        : !timer
          ? 'Démarrer'
          : timer.endsAt === null
            ? 'Reprendre'
            : 'Pause',
    }
  }),
)
type StepTimer = (typeof stepTimers.value)[number]

function toggleTimer(t: StepTimer) {
  if (t.ringing) follow.stopTimer(props.id, t.id)
  else if (t.timer && t.timer.endsAt !== null) follow.pauseTimer(props.id, t.timer)
  else {
    const timer = { id: t.id, step: step.value, text: stepText.value }
    follow.startTimer(props.id, timer, t.timer?.left ?? t.seconds)
  }
}

/** Minuteurs des autres étapes, ou dont la durée n'est plus dans le texte. */
const otherTimers = computed(() =>
  screen.value === 'step'
    ? running.value.filter((t) => !stepTimers.value.some((s) => s.id === t.id))
    : running.value,
)
const stepClock = (index: number) => {
  const timers: FollowTimer[] = running.value.filter((t) => t.step === index)
  return timers.length ? formatClock(Math.min(...timers.map(follow.secondsLeft))) : ''
}
function openTimer(t: FollowTimer) {
  if (follow.isRinging(t)) follow.stopTimer(props.id, t.id)
  if (t.step < steps.value.length) goTo(t.step)
}

/* Liste complète (téléphone) */
const sheet = ref<HTMLDialogElement | null>(null)

/* Flèches du clavier, sur ordinateur */
function onKey(event: KeyboardEvent) {
  if (screen.value !== 'step' || sheet.value?.open || !recipe.value) return
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  if (event.key === 'ArrowRight') goTo(step.value + 1)
  else if (event.key === 'ArrowLeft') goTo(step.value - 1)
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))

/* Fin */
const saving = ref(false)
let leaving = false

/** Quelques dessins de la recette : d'abord ceux qui ne sont pas de l'épicerie de fond. */
const finale = computed(() => ingredients.value.filter((i) => i.illustration).slice(0, 4))

async function finish() {
  if (saving.value) return
  if (follow.isTiming(props.id) && !(await confirm(STOP_TIMERS))) return
  noteError.value = null
  const { id } = props
  const text = note.value.trim()
  // Bouton bloqué jusqu'au changement d'écran : un second appui renverrait la note.
  saving.value = true
  try {
    if (text) {
      await api<RecipeNoteDto>(`/recipes/${encodeURIComponent(id)}/notes`, {
        method: 'POST',
        body: JSON.stringify({ text }),
      })
      note.value = ''
    }
    leaving = true
    await quit()
    follow.finish(id)
  } catch (error) {
    leaving = false
    noteError.value = error instanceof Error ? error.message : 'Une erreur est survenue.'
  } finally {
    saving.value = false
  }
}

watch(() => props.id, load, { immediate: true })
// Progression expirée pendant que l'app dormait : on repart du début.
// Effacée avant, c'est qu'un autre onglet a terminé la recette.
watch(progress, (p, before) => {
  if (p || !before || !recipe.value || leaving || before.recipeId !== props.id) return
  if (Date.now() - before.updatedAt >= MAX_AGE) void load(props.id)
  else void quit()
})
</script>

<template>
  <main class="follow">
    <div v-if="loadError" class="follow__message">
      <p class="error" role="alert">{{ loadError }}</p>
      <button type="button" class="btn" @click="load(id)">Réessayer</button>
      <button type="button" class="btn btn--ghost" @click="quit">Retour à la recette</button>
    </div>
    <p v-else-if="!recipe || !progress" class="follow__message muted" role="status">Chargement…</p>

    <!-- Sortir les ingrédients -->
    <div v-else-if="screen === 'prep'" class="follow__column follow__column--prep">
      <header class="follow__bar">
        <button type="button" class="follow__quit" aria-label="Quitter le suivi" @click="quit">
          <AppIcon name="close" :size="24" />
        </button>
        <span class="muted follow__name">{{ title }}</span>
      </header>
      <div class="follow__intro">
        <h1 ref="top" class="follow__title" tabindex="-1">
          {{ ingredients.length ? 'Sors les ingrédients' : 'C’est parti' }}
        </h1>
        <div v-if="ingredients.length" class="follow__intro-row">
          <span class="muted" role="status">{{ readyLabel }}</span>
          <div class="stepper" role="group" aria-label="Nombre de parts">
            <button
              type="button"
              aria-label="Moins de parts"
              :disabled="servings <= 1"
              @click="follow.update(id, { servings: servings - 1 })"
            >
              −
            </button>
            <span aria-live="polite">{{ servingsLabel }}</span>
            <button
              type="button"
              aria-label="Plus de parts"
              :disabled="servings >= 50"
              @click="follow.update(id, { servings: servings + 1 })"
            >
              +
            </button>
          </div>
        </div>
      </div>
      <div class="follow__scroll">
        <div v-if="ingredients.length" class="card follow__checklist">
          <template v-for="(s, index) in sections" :key="index">
            <h2 v-if="s.title" class="follow__section">{{ s.title }}</h2>
            <button
              v-for="i in s.items"
              :key="i.id"
              type="button"
              class="follow__check"
              :aria-pressed="ready.has(i.key)"
              @click="toggleReady(i.key)"
            >
              <span class="follow__box" aria-hidden="true">
                <AppIcon v-if="ready.has(i.key)" name="check" :size="16" />
              </span>
              <IngredientArt :svg="i.illustration" :category="i.category" />
              <span class="follow__item-name">
                {{ i.name }}
                <small v-if="i.note || i.optional" class="muted">
                  {{ [i.note, i.optional ? 'facultatif' : ''].filter(Boolean).join(', ') }}
                </small>
              </span>
              <span class="follow__amount">{{ i.amount }}</span>
            </button>
          </template>
        </div>
      </div>
      <footer class="follow__footer">
        <button type="button" class="btn follow__next" @click="goTo(0)">
          Commencer la recette
        </button>
      </footer>
    </div>

    <!-- Une étape -->
    <div v-else-if="screen === 'step'" class="follow__step">
      <nav class="follow__steps" aria-label="Étapes">
        <h2 class="follow__steps-title">{{ title }}</h2>
        <button
          v-for="(text, index) in steps"
          :key="index"
          type="button"
          class="follow__steps-item"
          :aria-current="index === step ? 'step' : undefined"
          @click="goTo(index)"
        >
          <strong>{{ index + 1 }}</strong>
          <span class="follow__steps-text">{{ text }}</span>
          <strong class="follow__clock">{{ stepClock(index) }}</strong>
        </button>
      </nav>

      <div class="follow__main">
        <header class="follow__bar follow__bar--step">
          <button type="button" class="follow__quit" aria-label="Quitter le suivi" @click="quit">
            <AppIcon name="close" :size="24" />
            <span class="follow__quit-label" aria-hidden="true">Quitter</span>
          </button>
          <span class="follow__count">Étape {{ step + 1 }} sur {{ steps.length }}</span>
          <button
            v-if="ingredients.length"
            type="button"
            class="follow__sheet-btn"
            @click="sheet?.showModal()"
          >
            Ingrédients
          </button>
          <span v-else />
        </header>
        <div class="follow__segments" aria-hidden="true">
          <span
            v-for="(_, index) in steps"
            :key="index"
            :class="{ 'follow__segment--done': index <= step }"
          />
        </div>

        <div class="follow__scroll follow__content">
          <h1 ref="top" class="follow__text" :class="`follow__text--${textSize}`" tabindex="-1">
            {{ stepText }}
          </h1>
          <div
            v-for="t in stepTimers"
            :key="t.id"
            class="follow__timer"
            :class="{ 'follow__timer--ringing': t.ringing }"
          >
            <div class="follow__timer-text">
              <span :role="t.ringing ? 'alert' : undefined">{{ t.caption }}</span>
              <strong class="follow__clock follow__timer-time">{{ t.time }}</strong>
            </div>
            <button
              v-if="t.timer"
              type="button"
              class="follow__timer-more"
              aria-label="Ajouter une minute"
              @click="follow.addMinute(id, t.timer)"
            >
              +1 min
            </button>
            <button type="button" class="btn follow__timer-btn" @click="toggleTimer(t)">
              {{ t.action }}
            </button>
          </div>
          <section v-if="stepIngredients.length" class="follow__tiles-block">
            <h2 class="follow__subtitle">Pour cette étape</h2>
            <ul class="follow__tiles">
              <li v-for="i in stepIngredients" :key="i.id" class="card follow__tile">
                <IngredientArt :svg="i.illustration" :category="i.category" />
                <span>{{ i.name }}</span>
                <strong>{{ i.amount }}</strong>
              </li>
            </ul>
          </section>
        </div>

        <div v-if="otherTimers.length" class="follow__others">
          <button
            v-for="t in otherTimers"
            :key="t.id"
            type="button"
            class="follow__other"
            :class="{ 'follow__other--ringing': follow.isRinging(t) }"
            @click="openTimer(t)"
          >
            <span :role="follow.isRinging(t) ? 'alert' : undefined">
              {{
                follow.isRinging(t)
                  ? `Étape ${t.step + 1} : c’est l’heure !`
                  : `Minuteur de l’étape ${t.step + 1}`
              }}
            </span>
            <strong class="follow__clock">
              {{ follow.isRinging(t) ? 'Arrêter' : formatClock(follow.secondsLeft(t)) }}
            </strong>
          </button>
        </div>
        <footer class="follow__footer follow__footer--step">
          <button
            type="button"
            class="btn btn--ghost follow__previous"
            :aria-label="step ? 'Étape précédente' : 'Revenir aux ingrédients'"
            @click="goTo(step - 1)"
          >
            <AppIcon name="back" :size="24" />
          </button>
          <button type="button" class="btn follow__next" @click="goTo(step + 1)">
            {{ isLast ? 'C’est prêt' : 'Étape suivante' }}
          </button>
        </footer>
      </div>

      <aside v-if="ingredients.length" class="follow__panel" aria-label="Ingrédients">
        <template v-if="stepIngredients.length">
          <h2 class="follow__panel-title">Pour cette étape</h2>
          <ul class="follow__list follow__list--step">
            <li v-for="i in stepIngredients" :key="i.id">
              <IngredientArt :svg="i.illustration" :category="i.category" />
              <span class="follow__item-name">{{ i.name }}</span>
              <span class="follow__amount">{{ i.amount }}</span>
            </li>
          </ul>
        </template>
        <template v-if="otherIngredients.length">
          <h2 class="follow__subtitle">
            {{ stepIngredients.length ? 'Le reste' : 'Ingrédients' }}, pour {{ servingsLabel }}
          </h2>
          <ul class="follow__list follow__list--rest">
            <li v-for="i in otherIngredients" :key="i.id">
              <IngredientArt :svg="i.illustration" :category="i.category" />
              <span class="follow__item-name">{{ i.name }}</span>
              <span class="follow__amount">{{ i.amount }}</span>
            </li>
          </ul>
        </template>
      </aside>

      <dialog
        ref="sheet"
        class="follow__sheet"
        aria-labelledby="follow-sheet-title"
        @click.self="sheet?.close()"
      >
        <div class="follow__sheet-body">
          <header class="follow__sheet-head">
            <h2 id="follow-sheet-title">Tous les ingrédients</h2>
            <button type="button" class="follow__sheet-btn" @click="sheet?.close()">Fermer</button>
          </header>
          <p class="muted follow__sheet-servings">Pour {{ servingsLabel }}</p>
          <template v-for="(s, index) in sections" :key="index">
            <h3 v-if="s.title" class="follow__section">{{ s.title }}</h3>
            <ul class="follow__list">
              <li v-for="i in s.items" :key="i.id">
                <IngredientArt :svg="i.illustration" :category="i.category" />
                <span class="follow__item-name">{{ i.name }}</span>
                <span class="follow__amount">{{ i.amount }}</span>
              </li>
            </ul>
          </template>
        </div>
      </dialog>
    </div>

    <!-- C'est prêt -->
    <form v-else class="follow__column follow__column--end" @submit.prevent="finish">
      <div class="follow__scroll follow__end">
        <div v-if="finale.length" class="follow__finale">
          <IngredientArt
            v-for="i in finale"
            :key="i.id"
            :svg="i.illustration"
            :category="i.category"
          />
        </div>
        <AppIcon v-else name="leaf" :size="60" class="follow__leaf" />
        <div>
          <h1 ref="top" class="follow__title follow__title--end" tabindex="-1">
            C’est prêt, à table&nbsp;!
          </h1>
          <p class="muted follow__end-name">{{ title }}</p>
        </div>
        <button
          v-for="t in otherTimers"
          :key="t.id"
          type="button"
          class="follow__other"
          :class="{ 'follow__other--ringing': follow.isRinging(t) }"
          @click="openTimer(t)"
        >
          <span>Minuteur de l’étape {{ t.step + 1 }}</span>
          <strong class="follow__clock">
            {{ follow.isRinging(t) ? 'Arrêter' : formatClock(follow.secondsLeft(t)) }}
          </strong>
        </button>
        <div class="follow__note">
          <label for="follow-note">Une astuce pour la prochaine fois&nbsp;?</label>
          <textarea
            id="follow-note"
            v-model="note"
            rows="3"
            maxlength="1000"
            placeholder="Une astuce, une variante…"
          />
          <p class="muted follow__note-hint">Elle s’ajoutera aux notes du groupe.</p>
          <p v-if="noteError" class="error" role="alert">{{ noteError }}</p>
        </div>
      </div>
      <footer class="follow__footer follow__footer--end">
        <button type="submit" class="btn follow__next" :disabled="saving">Terminer</button>
        <button type="button" class="follow__sheet-btn" @click="goTo(steps.length - 1)">
          Revenir à la dernière étape
        </button>
      </footer>
    </form>
  </main>
</template>

<style scoped>
/* Couvre toute la page, bandeau de mise à jour compris (retenu pendant le suivi). */
.follow {
  position: fixed;
  inset: 0;
  z-index: 30;
  background: var(--c-bg);
  padding: calc(env(safe-area-inset-top) + var(--timers-height)) env(safe-area-inset-right) 0
    env(safe-area-inset-left);
  overflow: hidden;
}

.follow__message {
  max-width: var(--page-max);
  margin: 0 auto;
  padding: 24px 20px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.follow__column,
.follow__main {
  height: 100%;
  display: flex;
  flex-direction: column;
}

.follow__column {
  width: 100%;
  max-width: 760px;
  margin: 0 auto;
}

.follow__column--end {
  max-width: var(--page-max);
}

.follow__scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 0 20px;
}

/* Le focus va sur le titre à chaque écran, seulement pour les lecteurs d'écran. */
.follow h1:focus {
  outline: none;
}

.follow__bar {
  flex: none;
  display: flex;
  align-items: center;
  padding: 12px 12px 0;
}

.follow__bar--step {
  justify-content: space-between;
}

.follow__quit {
  flex: none;
  min-width: 48px;
  height: 48px;
  padding: 0;
  border: 0;
  background: transparent;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  font-weight: 600;
  cursor: pointer;
}

.follow__quit-label {
  display: none;
}

.follow__name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 15px;
}

.follow__count {
  font-weight: 600;
}

.follow__sheet-btn {
  min-height: 44px;
  padding: 0 8px;
  border: 0;
  background: transparent;
  color: var(--c-accent);
  font-size: 15px;
  font-weight: 600;
  cursor: pointer;
}

/* Préparation */
.follow__intro {
  flex: none;
  padding: 8px 20px 14px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.follow__intro-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.follow__title {
  font-size: 30px;
  line-height: 1.1;
  font-weight: 700;
  letter-spacing: -0.5px;
}

.follow__checklist {
  padding: 0 16px;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
}

.follow__section {
  grid-column: 1 / -1;
  padding: 16px 0 4px;
  font-family: var(--font-body);
  font-size: 13px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  color: var(--c-muted);
}

.follow__check {
  min-height: 56px;
  padding: 6px 0;
  border: 0;
  border-bottom: 1px solid #eef0ea;
  background: transparent;
  font-size: 17px;
  text-align: left;
  display: flex;
  align-items: center;
  gap: 14px;
  cursor: pointer;
}

.follow__check[aria-pressed='true'] {
  color: var(--c-muted);
}

.follow__box {
  flex: none;
  width: 26px;
  height: 26px;
  border-radius: 8px;
  border: 2px solid #8a948d;
  background: var(--c-surface);
  color: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
}

.follow__check[aria-pressed='true'] .follow__box {
  background: var(--c-accent);
  border-color: var(--c-accent);
}

.follow__item-name {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}

.follow__item-name small {
  display: block;
  font-size: 13px;
}

.follow__amount {
  font-weight: 600;
  text-align: right;
}

/* Étape */
.follow__step {
  height: 100%;
  display: flex;
}

.follow__main {
  flex: 1;
  min-width: 0;
}

.follow__steps,
.follow__panel {
  display: none;
}

.follow__segments {
  flex: none;
  display: flex;
  gap: 5px;
  padding: 8px 20px 0;
}

.follow__segments span {
  flex: 1;
  height: 6px;
  border-radius: 3px;
  background: #cdd4c7;
}

.follow__segments .follow__segment--done {
  background: var(--c-accent);
}

.follow__content {
  padding-top: 28px;
  padding-bottom: 16px;
  display: flex;
  flex-direction: column;
  gap: 24px;
}

.follow__content > * {
  flex: none;
}

.follow__text {
  font-family: var(--font-body);
  font-size: 25px;
  line-height: 1.36;
  font-weight: 500;
  white-space: pre-line;
  overflow-wrap: anywhere;
}

.follow__text--medium {
  font-size: 21px;
}

.follow__text--small {
  font-size: 18px;
  line-height: 1.5;
}

.follow__clock {
  font-variant-numeric: tabular-nums;
}

.follow__timer {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 14px 14px 14px 18px;
  border-radius: var(--radius-m);
  background: var(--c-accent-soft);
}

.follow__timer--ringing,
.follow__other--ringing {
  background: var(--c-tomato);
  color: #fff;
}

.follow__timer-text {
  flex: 1;
  display: flex;
  flex-direction: column;
  font-size: 14px;
  font-weight: 500;
}

.follow__timer-time {
  font-family: var(--font-title);
  font-size: 38px;
  line-height: 1.1;
}

.follow__timer-more {
  min-height: 48px;
  padding: 0 10px;
  border: 0;
  background: transparent;
  font-size: 15px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
}

.follow__timer--ringing .follow__timer-btn {
  background: var(--c-surface);
  color: var(--c-ink);
}

.follow__subtitle {
  font-family: var(--font-body);
  font-size: 15px;
  font-weight: 600;
  letter-spacing: 0;
  color: var(--c-muted);
}

.follow__tiles {
  list-style: none;
  margin: 8px 0 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(104px, 1fr));
  gap: 10px;
}

.follow__tile {
  padding: 14px 6px 12px;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  font-size: 15px;
  line-height: 1.25;
  overflow-wrap: anywhere;
}

.follow__tile .art {
  width: 60px;
  height: 60px;
  margin-bottom: 8px;
}

.follow__tile strong {
  font-size: 17px;
}

.follow__others {
  flex: none;
  padding: 0 20px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.follow__other {
  width: 100%;
  min-height: 52px;
  padding: 0 16px;
  border: 0;
  border-radius: 14px;
  background: var(--c-accent-soft);
  font-size: 15px;
  font-weight: 600;
  display: flex;
  align-items: center;
  justify-content: space-between;
  cursor: pointer;
}

.follow__other strong {
  font-size: 18px;
}

.follow__footer {
  flex: none;
  padding: 14px 20px calc(24px + env(safe-area-inset-bottom));
  display: flex;
  gap: 10px;
}

.follow__footer--end {
  flex-direction: column;
  gap: 6px;
}

.follow__next {
  flex: 1;
  min-height: 60px;
  border-radius: 14px;
  font-size: 18px;
}

.follow__footer--end .follow__next {
  flex: none;
}

.follow__previous {
  width: 64px;
  padding: 0;
  border-radius: 14px;
}

/* Listes d'ingrédients */
.follow__list {
  list-style: none;
  margin: 0;
  padding: 0;
}

.follow__list li {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 8px 0;
  border-bottom: 1px solid var(--c-border);
  font-size: 17px;
}

.follow__sheet {
  width: 100%;
  max-width: 640px;
  max-height: 85dvh;
  margin: auto auto 0;
  padding: 0;
  border: 0;
  border-radius: 20px 20px 0 0;
  background: var(--c-bg);
  color: var(--c-ink);
}

.follow__sheet::backdrop {
  background: rgb(30 42 34 / 45%);
}

.follow__sheet-body {
  padding: 16px 20px calc(24px + env(safe-area-inset-bottom));
}

.follow__sheet-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.follow__sheet-head h2 {
  font-size: 22px;
}

.follow__sheet-servings {
  margin: 4px 0 6px;
  font-size: 15px;
}

/* Fin */
.follow__end {
  display: flex;
  flex-direction: column;
  gap: 24px;
}

/* Centré s'il y a la place, sans couper le haut sinon. */
.follow__end::before,
.follow__end::after {
  content: '';
  margin: auto;
}

.follow__finale {
  display: flex;
  gap: 14px;
}

.follow__finale .art {
  width: 68px;
  height: 68px;
}

.follow__leaf {
  color: var(--c-accent);
}

.follow__title--end {
  font-size: 38px;
  line-height: 1.05;
}

.follow__end-name {
  margin: 8px 0 0;
  font-size: 17px;
}

.follow__note {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.follow__note label {
  font-weight: 600;
}

.follow__note textarea {
  padding: 12px 14px;
  border: 1px solid var(--c-border-strong);
  border-radius: var(--radius-s);
  background: var(--c-surface);
  resize: none;
}

.follow__note-hint {
  margin: 0;
  font-size: 14px;
}

/* Tablette tenue droite : la version téléphone, en plus grand. */
@media (min-width: 600px) {
  .follow__checklist {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    column-gap: 40px;
    padding: 0 20px;
  }

  /* Le bouton suit la liste au lieu de rester loin en bas. */
  .follow__column--prep .follow__scroll {
    flex-grow: 0;
  }

  .follow__text--large {
    font-size: 36px;
    line-height: 1.32;
    text-wrap: balance;
  }

  .follow__text--medium {
    font-size: 28px;
  }

  .follow__text--small {
    font-size: 21px;
  }

  .follow__timer {
    width: 100%;
    max-width: 560px;
    padding: 18px 20px 18px 24px;
  }

  .follow__timer-time {
    font-size: 52px;
  }

  .follow__bar--step,
  .follow__segments,
  .follow__content,
  .follow__others,
  .follow__footer--step {
    padding-left: 40px;
    padding-right: 40px;
  }

  .follow__bar--step {
    padding-top: 24px;
  }
}

/* Tablette couchée : les ingrédients restent à droite. */
@media (min-width: 900px) {
  .follow__quit-label {
    display: inline;
  }

  .follow__bar--step .follow__sheet-btn,
  .follow__tiles-block {
    display: none;
  }

  .follow__content {
    gap: 36px;
  }

  .follow__content::before,
  .follow__content::after {
    content: '';
    margin: auto;
  }

  .follow__text {
    max-width: 680px;
  }

  .follow__panel {
    display: block;
    flex: none;
    width: 340px;
    padding: 36px 28px;
    overflow-y: auto;
    background: var(--c-surface);
    border-left: 1px solid var(--c-border);
  }

  .follow__panel-title {
    margin-bottom: 6px;
    font-size: 22px;
  }

  .follow__list--step {
    margin-bottom: 32px;
  }

  .follow__list--step li {
    font-size: 19px;
  }

  .follow__list--step .art {
    width: 56px;
    height: 56px;
  }

  .follow__list--rest li {
    font-size: 16px;
    color: var(--c-muted);
  }

  .follow__list--rest .art {
    width: 32px;
    height: 32px;
  }
}

/* Ordinateur : la liste des étapes s'ajoute à gauche. */
@media (min-width: 1200px) {
  .follow__steps {
    flex: none;
    width: 320px;
    padding: 36px 20px;
    overflow-y: auto;
    border-right: 1px solid var(--c-border);
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .follow__steps-title {
    padding: 0 12px 18px;
    font-size: 22px;
    line-height: 1.15;
  }

  .follow__steps-item {
    flex: none;
    min-height: 60px;
    padding: 10px 12px;
    border: 0;
    border-radius: 12px;
    background: transparent;
    color: var(--c-muted);
    font-size: 15px;
    line-height: 1.35;
    text-align: left;
    display: flex;
    gap: 12px;
    cursor: pointer;
  }

  .follow__steps-item[aria-current] {
    background: var(--c-accent-soft);
    color: var(--c-ink);
    font-weight: 600;
  }

  .follow__steps-text {
    flex: 1;
    overflow: hidden;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
  }
}

/* Téléphone couché : on garde la place pour l'étape. */
@media (max-height: 480px) {
  .follow__bar--step {
    padding-top: 4px;
  }

  .follow__content {
    padding-top: 14px;
  }

  .follow__text--large {
    font-size: 23px;
  }

  .follow__next {
    min-height: 48px;
  }

  .follow__footer {
    padding-top: 8px;
    padding-bottom: calc(10px + env(safe-area-inset-bottom));
  }
}
</style>
