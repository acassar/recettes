import { join, resolve } from 'node:path'

export interface AppConfig {
  port: number
  /** Dossier des données : base SQLite et photos. */
  dataDir: string
  dbFile: string
  photosDir: string
  /** Dossier où `pnpm backup` dépose les sauvegardes. */
  backupDir: string
  /** Nombre de sauvegardes conservées (les plus anciennes sont supprimées). */
  backupKeep: number
  /** Adresse publique du front, pour afficher les liens de groupe. */
  publicUrl: string
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const dataDir = resolve(env.DATA_DIR ?? 'data')
  return {
    port: Number(env.PORT ?? 3000),
    dataDir,
    dbFile: join(dataDir, 'recettes.db'),
    photosDir: join(dataDir, 'photos'),
    backupDir: resolve(env.BACKUP_DIR ?? 'backups'),
    backupKeep: Number(env.BACKUP_KEEP ?? 14),
    publicUrl: (env.PUBLIC_URL ?? 'http://localhost:5173').replace(/\/$/, ''),
  }
}
