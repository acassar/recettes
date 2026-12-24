import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import Database from 'better-sqlite3'
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { INGREDIENT_CATALOG } from '@recettes/shared'
import * as schema from './schema.js'

export type Db = BetterSQLite3Database<typeof schema> & { $client: Database.Database }

export const MIGRATIONS_DIR = join(import.meta.dirname, '..', '..', 'drizzle')

/** Ouvre la base (`:memory:` accepté pour les tests) et règle SQLite. */
export function openDatabase(file: string): Db {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true })
  const sqlite = new Database(file)
  sqlite.pragma('journal_mode = WAL')
  sqlite.pragma('foreign_keys = ON')
  sqlite.pragma('busy_timeout = 5000')
  return drizzle(sqlite, { schema }) as Db
}

export function runMigrations(db: Db): void {
  migrate(db, { migrationsFolder: MIGRATIONS_DIR })
}

/**
 * Ajoute les ingrédients du catalogue de départ jamais insérés dans cette base.
 * Ceux qui l'ont déjà été sont laissés tels quels, même renommés ou supprimés.
 */
export function seedIngredientCatalog(db: Db): number {
  return db.transaction((tx) => {
    const seeded = new Set(
      tx
        .select()
        .from(schema.seededIngredients)
        .all()
        .map((s) => s.name),
    )
    const missing = INGREDIENT_CATALOG.filter((i) => !seeded.has(i.name))
    if (!missing.length) return 0
    const result = tx
      .insert(schema.ingredients)
      .values(missing.map((i) => ({ ...i })))
      .onConflictDoNothing()
      .run()
    tx.insert(schema.seededIngredients)
      .values(missing.map((i) => ({ name: i.name })))
      .run()
    return result.changes
  })
}

/** Base prête à l'emploi : migrée et catalogue d'ingrédients à jour. */
export function openReadyDatabase(file: string): Db {
  const db = openDatabase(file)
  runMigrations(db)
  seedIngredientCatalog(db)
  return db
}
