import { fileURLToPath, URL } from 'node:url'

import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    vue(),
    // App installable (« Ajouter à l'écran d'accueil ») : manifeste et service
    // worker générés au build. Voir « Application installable » dans le README.
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'script-defer',
      includeAssets: ['favicon.svg', 'favicon.ico', 'apple-touch-icon-180x180.png'],
      manifest: {
        id: '/',
        name: 'Nos recettes',
        short_name: 'Recettes',
        description: 'Nos recettes préférées, à partager en famille.',
        lang: 'fr',
        dir: 'ltr',
        // « / » renvoie vers le groupe retenu sur l'appareil, sinon vers l'accueil.
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#F4F5F0',
        theme_color: '#F4F5F0',
        categories: ['food', 'lifestyle'],
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          {
            src: 'maskable-icon-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // Le squelette de l'app (JS, CSS, polices, icônes) est mis en cache à
        // l'installation : l'app s'ouvre instantanément, même avec un mauvais réseau.
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'],
        // Polices : seulement l'alphabet latin (français), les autres restent au réseau.
        globIgnores: ['**/*-{cyrillic,cyrillic-ext,greek,greek-ext,vietnamese}-*.woff2'],
        cleanupOutdatedCaches: true,
        // Nouvelle version active tout de suite, sans attendre que toutes les
        // fenêtres de l'app soient fermées (injectRegister 'script-defer' ne le fait pas).
        skipWaiting: true,
        clientsClaim: true,
        // Toutes les routes de l'app (/g/…, /recherche…) servent index.html,
        // sauf l'API qui doit toujours aller au serveur.
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [
          {
            // Les photos ne changent jamais (nouveau nom à chaque envoi) : cache d'abord.
            urlPattern: ({ url, sameOrigin }) =>
              sameOrigin && url.pathname.startsWith('/api/photos/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'photos',
              expiration: { maxEntries: 300, maxAgeSeconds: 60 * 60 * 24 * 90 },
              cacheableResponse: { statuses: [200] },
            },
          },
        ],
      },
    }),
  ],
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
