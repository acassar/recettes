import { readonly, ref } from 'vue'

const ready = ref(false)

/** Une version plus récente est installée : il suffit de recharger la page pour l'avoir. */
export const updateReady = readonly(ready)

/**
 * Le nouveau service worker s'active tout seul (`skipWaiting` + `clientsClaim`) et
 * prend la main sur la page ouverte, qui affiche encore l'ancienne version : c'est
 * ce changement qu'on guette. À la toute première visite, aucun service worker ne
 * contrôlait la page : ce n'est pas une mise à jour.
 *
 * Le navigateur ne cherche une nouvelle version qu'à l'ouverture. L'app installée
 * reste souvent en arrière-plan : on vérifie aussi quand on y revient.
 */
export function watchForUpdate(): void {
  // Absent en HTTP simple et dans certaines navigations privées.
  const sw = navigator.serviceWorker
  if (!sw) return

  let controlled = sw.controller !== null
  sw.addEventListener('controllerchange', () => {
    if (controlled) ready.value = true
    controlled = true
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
