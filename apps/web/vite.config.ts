import { fileURLToPath, URL } from 'node:url'

import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// https://vite.dev/config/
export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    // En dev, l'API NestJS tourne à côté sur le port 3000 (WebSocket compris,
    // pour le temps réel de la liste de courses).
    proxy: { '/api': { target: 'http://localhost:3000', ws: true } },
  },
})
