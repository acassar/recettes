import '@fontsource-variable/inter'
import '@fontsource-variable/bricolage-grotesque'
import './styles/main.css'

import { createApp } from 'vue'
import { createPinia } from 'pinia'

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
router.onError((_error, to) => {
  if (missingChunk) window.location.assign(to.fullPath)
})

const app = createApp(App)

app.use(createPinia())
app.use(router)

app.mount('#app')
