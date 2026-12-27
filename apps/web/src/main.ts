import '@fontsource-variable/inter'
import '@fontsource-variable/bricolage-grotesque'
import './styles/main.css'

import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { START_LOCATION } from 'vue-router'

import App from './App.vue'
import router from './router'
import { watchForUpdate } from './pwa/update'

watchForUpdate()

// Après une mise à jour, l'app déjà ouverte peut réclamer un écran de l'ancienne
// version qui n'existe plus : on charge directement cet écran dans la nouvelle.
let missingChunk = false
window.addEventListener('vite:preloadError', () => {
  missingChunk = true
})
let latest = ''
router.beforeEach((to) => {
  latest = to.fullPath
})
router.onError((_error, to, from) => {
  // La personne a pu aller ailleurs pendant que cet écran chargeait.
  if (!missingChunk || to.fullPath !== latest) return
  const open = () => window.location.assign(to.fullPath)
  // Retour ou Suivant : l'adresse a déjà changé et le routeur vient de demander à
  // l'historique de revenir en arrière. On attend que ce soit fait pour ouvrir l'écran.
  const reverting =
    from !== START_LOCATION &&
    router.resolve(to.fullPath).href === window.location.pathname + window.location.search
  if (reverting) window.addEventListener('popstate', open, { once: true })
  else open()
})

const app = createApp(App)

app.use(createPinia())
app.use(router)

app.mount('#app')
