import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import { armAlarm, startAlarm, stopAlarm, unlockAlarm } from '@/recipes/alarm'

/**
 * Recettes suivies étape par étape sur cet appareil : où on en est, et les
 * minuteurs. Tout est gardé dans `localStorage` pour reprendre après avoir
 * quitté, ou si le téléphone a rechargé la page.
 */
export const FOLLOW_KEY = 'recettes.suivi.v1'

export interface FollowTimer {
  /** `étape-rang` : une étape peut citer plusieurs durées. */
  id: string
  step: number
  /** Heure de fin (ms) ; `null` en pause. */
  endsAt: number | null
  /** Secondes restantes au moment de la pause. */
  left: number
  /** Texte de l'étape, pour la retrouver si la recette est modifiée entre-temps. */
  text: string
}

export interface FollowProgress {
  recipeId: string
  groupId: string
  title: string
  /** Étape en cours, à partir de 0 ; -1 : préparation des ingrédients. */
  step: number
  servings: number
  /** Ingrédients déjà sortis (clé stable, voir `ingredientKeys`). */
  ready: string[]
  timers: FollowTimer[]
  updatedAt: number
}

/** Une recette laissée en plan depuis la veille n'est plus à reprendre. */
export const MAX_AGE = 24 * 3600_000
/** Un minuteur fini depuis longtemps ne sonne pas à la réouverture de l'app. */
const MAX_LATE = 30 * 60_000

/** Retire ce qui a expiré ; rend le même objet s'il n'y a rien à retirer. */
function prune(all: Record<string, FollowProgress>, now: number): Record<string, FollowProgress> {
  const late = (t: FollowTimer) => t.endsAt !== null && now - t.endsAt >= MAX_LATE
  const old = (p: FollowProgress) => now - p.updatedAt >= MAX_AGE
  if (!Object.values(all).some((p) => old(p) || p.timers.some(late))) return all
  return Object.fromEntries(
    Object.entries(all)
      .filter(([, p]) => !old(p))
      .map(([id, p]) => [id, { ...p, timers: p.timers.filter((t) => !late(t)) }]),
  )
}

function read(): Record<string, FollowProgress> {
  try {
    const stored = JSON.parse(localStorage.getItem(FOLLOW_KEY) ?? '{}') as Record<
      string,
      FollowProgress
    >
    const valid = Object.entries(stored).filter(
      ([, p]) => Array.isArray(p.timers) && Array.isArray(p.ready),
    )
    return prune(Object.fromEntries(valid), Date.now())
  } catch {
    return {}
  }
}

export const useFollowStore = defineStore('follow', () => {
  const all = ref(read())
  const now = ref(Date.now())

  watch(
    all,
    (value) => {
      try {
        localStorage.setItem(FOLLOW_KEY, JSON.stringify(value))
      } catch {
        // Stockage bloqué : le suivi marche, mais ne survivra pas au rechargement.
      }
    },
    { deep: true },
  )

  const secondsLeft = (t: FollowTimer) =>
    t.endsAt === null ? t.left : Math.max(0, Math.ceil((t.endsAt - now.value) / 1000))
  const isRinging = (t: FollowTimer) => t.endsAt !== null && t.endsAt <= now.value

  /** Tous les minuteurs, le plus proche de la fin d'abord. */
  const timers = computed(() =>
    Object.values(all.value)
      .flatMap((p) => p.timers.map((timer) => ({ recipe: p, timer })))
      .sort((a, b) => secondsLeft(a.timer) - secondsLeft(b.timer)),
  )

  /** L'app installée peut dormir des jours sans se recharger : on trie avant de sonner. */
  function refresh() {
    const at = Date.now()
    const kept = prune(all.value, at)
    if (kept !== all.value) all.value = kept
    now.value = at
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refresh()
  })

  // Deux onglets : chacun reprend ce que l'autre vient d'enregistrer.
  window.addEventListener('storage', (event) => {
    if (event.key === FOLLOW_KEY) all.value = read()
  })

  // L'horloge ne tourne que s'il y a un minuteur en marche.
  let clock: ReturnType<typeof setInterval> | undefined
  watch(
    () => timers.value.some(({ timer }) => timer.endsAt !== null),
    (running) => {
      clearInterval(clock)
      if (running) clock = setInterval(refresh, 250)
    },
    { immediate: true },
  )
  watch(() => timers.value.length > 0, armAlarm, { immediate: true })
  watch(
    () => timers.value.filter(({ timer }) => isRinging(timer)).length,
    (count, before = 0) => {
      if (count > before) startAlarm()
      else if (!count) stopAlarm()
    },
    { immediate: true },
  )

  const progress = (recipeId: string): FollowProgress | undefined => all.value[recipeId]

  function start(p: Pick<FollowProgress, 'recipeId' | 'groupId' | 'title' | 'servings'>) {
    all.value[p.recipeId] = { ...p, step: -1, ready: [], timers: [], updatedAt: Date.now() }
  }

  function update(recipeId: string, change: Partial<FollowProgress>) {
    const p = all.value[recipeId]
    if (p) Object.assign(p, change, { updatedAt: Date.now() })
  }

  /** Des minuteurs qui n'ont pas encore sonné : à confirmer avant d'effacer. */
  const isTiming = (recipeId: string) =>
    !!progress(recipeId)?.timers.some((t) => t.endsAt !== null && t.endsAt > Date.now())

  /** Recette rouverte, peut-être modifiée depuis : chaque minuteur suit le texte de son étape. */
  function follows(recipeId: string, steps: readonly string[]) {
    const p = progress(recipeId)
    if (!p) return
    const taken = new Set<string>()
    const timers = p.timers.map((t) => {
      const rank = t.id.split('-')[1]
      // Même texte à plusieurs étapes : la plus proche qui n'a pas déjà son minuteur.
      const step = steps
        .map((text, index) => ({ text, index }))
        .filter((s) => s.text === t.text && !taken.has(`${s.index}-${rank}`))
        .sort((a, b) => Math.abs(a.index - t.step) - Math.abs(b.index - t.step))[0]?.index
      const moved =
        step === undefined ? { ...t, id: `perdu${t.id}` } : { ...t, step, id: `${step}-${rank}` }
      taken.add(moved.id)
      return moved
    })
    update(recipeId, { timers, step: Math.min(p.step, steps.length - 1) })
  }

  function finish(recipeId: string) {
    delete all.value[recipeId]
  }

  function setTimer(recipeId: string, timer: FollowTimer | { id: string; remove: true }) {
    now.value = Date.now()
    const others = all.value[recipeId]?.timers.filter((t) => t.id !== timer.id) ?? []
    update(recipeId, { timers: 'remove' in timer ? others : [...others, timer] })
  }

  /** À appeler depuis un clic : le navigateur n'autorise le son qu'à ce moment-là. */
  function startTimer(
    recipeId: string,
    timer: Pick<FollowTimer, 'id' | 'step' | 'text'>,
    seconds: number,
  ) {
    unlockAlarm()
    setTimer(recipeId, { ...timer, endsAt: Date.now() + seconds * 1000, left: seconds })
  }

  function pauseTimer(recipeId: string, timer: FollowTimer) {
    now.value = Date.now()
    setTimer(recipeId, { ...timer, left: secondsLeft(timer), endsAt: null })
  }

  function addMinute(recipeId: string, timer: FollowTimer) {
    now.value = Date.now()
    const seconds = secondsLeft(timer) + 60
    if (timer.endsAt === null) setTimer(recipeId, { ...timer, left: seconds })
    else startTimer(recipeId, timer, seconds)
  }

  function stopTimer(recipeId: string, id: string) {
    setTimer(recipeId, { id, remove: true })
  }

  return {
    timers,
    secondsLeft,
    isRinging,
    progress,
    isTiming,
    follows,
    start,
    update,
    finish,
    startTimer,
    pauseTimer,
    addMinute,
    stopTimer,
  }
})
