import { defineConfig } from 'drizzle-kit'

// `pnpm db:generate` compare le schéma à la dernière migration et écrit la suivante.
export default defineConfig({
  dialect: 'sqlite',
  schema: './src/db/schema.ts',
  out: './drizzle',
})
