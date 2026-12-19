import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { Db } from '../db/database.js'

export interface BackupResult {
  dir: string
  removed: string[]
}

/** Nom de dossier triable : 2026-12-19T10-30-00Z. */
export function backupName(date: Date): string {
  return date
    .toISOString()
    .replace(/\.\d{3}Z$/, 'Z')
    .replaceAll(':', '-')
}

/**
 * Sauvegarde à chaud : copie cohérente de la base via l'API de sauvegarde de
 * SQLite (sûre pendant que l'app tourne) et copie du dossier des photos, dans
 * `<backupDir>/<date>/`. Garde les `keep` sauvegardes les plus récentes.
 */
export async function backupDatabase(options: {
  db: Db
  photosDir: string
  backupDir: string
  keep: number
  now?: Date
}): Promise<BackupResult> {
  const dir = join(options.backupDir, backupName(options.now ?? new Date()))
  mkdirSync(dir, { recursive: true })
  await options.db.$client.backup(join(dir, 'recettes.db'))
  if (existsSync(options.photosDir)) {
    cpSync(options.photosDir, join(dir, 'photos'), { recursive: true })
  }
  return { dir, removed: pruneBackups(options.backupDir, options.keep) }
}

export function pruneBackups(backupDir: string, keep: number): string[] {
  const all = readdirSync(backupDir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && /^\d{4}-\d{2}-\d{2}T/.test(e.name))
    .map((e) => e.name)
    .sort()
  const removed = all.slice(0, Math.max(0, all.length - Math.max(1, keep)))
  for (const name of removed) rmSync(join(backupDir, name), { recursive: true, force: true })
  return removed
}
