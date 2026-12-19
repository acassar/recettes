import '@fontsource-variable/inter'
import '@fontsource-variable/bricolage-grotesque'
import './styles/main.css'

import { createApp } from 'vue'
import { createPinia } from 'pinia'

import App from './App.vue'
import router from './router'

// Après une mise à jour, l'app déjà ouverte peut réclamer un morceau de l'ancienne
// version qui n'existe plus : on recharge pour passer sur la nouvelle.
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault()
  window.location.reload()
})

const app = createApp(App)

app.use(createPinia())
app.use(router)

app.mount('#app')
