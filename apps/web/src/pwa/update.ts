import { computed, onScopeDispose, reactive, ref, watch } from 'vue'

const installed = ref(false)
const holds = reactive(new Set<symbol>())

/**
 * Une version plus récente est installée, et recharger la page pour l'avoir ne
 * ferait rien perdre.
 */
export const updateReady = computed(() => installed.value && holds.size === 0)

/** Retient le bandeau (saisie ou envoi en cours) jusqu'à l'appel de la fonction renvoyée. */
export function holdUpdate(): () => void {
  const hold = Symbol()
  holds.add(hold)
  return () => void holds.delete(hold)
}

/** Dans un composant : retient le bandeau tant que `active` est vrai et le composant affiché. */
export function useHoldUpdate(active: () => boolean = () => true): void {
  let release = () => {}
  watch(
    active,
    (on) => {
      release()
      release = on ? holdUpdate() : () => {}
    },
    { immediate: true },
  )
  onScopeDispose(() => release())
}

/**
 * Le nouveau service worker s'active tout seul (`skipWaiting` + `clientsClaim`) et
 * prend la main sur la page ouverte, qui affiche encore l'ancienne version : c'est
 * ce changement qu'on guette.
 *
 * Le navigateur ne cherche une nouvelle version qu'à l'ouverture. L'app installée
 * reste souvent en arrière-plan : on vérifie aussi quand on y revient.
 */
export function watchForUpdate(): void {
  // Absent en HTTP simple et dans certaines navigations privées.
  const sw = navigator.serviceWorker
  if (!sw) return

  // À la toute première visite, l'arrivée du service worker n'est pas une mise à jour.
  // `controller` ne suffit pas : il est vide aussi après un rechargement forcé (Maj).
  let known = sw.controller !== null
  const alreadyInstalled = sw.getRegistration().then(
    (registration) => !!registration?.active,
    () => false,
  )
  sw.addEventListener('controllerchange', async () => {
    const isUpdate = known
    known = true
    if (isUpdate || (await alreadyInstalled)) installed.value = true
  })

  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible') return
    try {
      await (await sw.getRegistration())?.update()
    } catch {
      // Hors ligne ou serveur en cours de redémarrage : on réessaiera au prochain retour.
    }
  })
}
