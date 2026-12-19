import { defineConfig, minimal2023Preset as preset } from '@vite-pwa/assets-generator/config'

// Icônes de l'app installée (PWA), tirées du favicon : `pnpm --filter @recettes/web icons`.
// Les PNG produits dans public/ sont versionnés ; à relancer seulement si le favicon change.
// Fond vert de la marque pour les icônes « maskable » et Apple, qui ne peuvent pas être transparentes.
export default defineConfig({
  headLinkOptions: { preset: '2023' },
  preset: {
    ...preset,
    maskable: { ...preset.maskable, resizeOptions: { background: '#2F5D3A' } },
    apple: { ...preset.apple, resizeOptions: { background: '#2F5D3A' } },
  },
  images: ['public/favicon.svg'],
})
