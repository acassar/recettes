# Repères pour travailler sur ce dépôt

- Lire le README (architecture, modèle de données, feuille de route) avant de coder.
- pnpm monorepo : `apps/api` (NestJS 12, ESM : imports relatifs en `.js`, tests Vitest), `apps/web` (Vue 3), `packages/shared` (à builder avant le reste : `pnpm --filter @recettes/shared build`).
- Avant de pousser : `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build`.
- Schéma modifié → `pnpm --filter @recettes/api db:generate` et versionner la migration.
- Toute route de données passe par `GroupTokenGuard` (seule exception : les photos `/api/photos/<uuid>.webp`, dont le nom aléatoire sert de secret, voir README).
- Textes de l'interface en français, tutoiement.
