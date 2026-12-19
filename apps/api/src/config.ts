import { existsSync } from 'node:fs'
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
  /** Heure de la sauvegarde quotidienne du conteneur `backup` (« HH:MM », heure locale). */
  backupAt: string
  /** Adresse publique du front, pour afficher les liens de groupe. */
  publicUrl: string
  /**
   * Création de groupe depuis l'accueil, sans lien : nombre de groupes par
   * adresse IP et par heure, et pour tout le serveur par jour. 0 coupe la
   * création sans lien (il reste `pnpm group:create`).
   */
  newGroupsPerIpPerHour: number
  newGroupsPerDay: number
}

/**
 * Lit la configuration. Avec l'environnement du processus, un fichier `.env`
 * du dossier de lancement (`apps/api/.env` avec pnpm) est chargé d'abord ;
 * les variables déjà exportées gardent la priorité.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  if (env === process.env && existsSync('.env')) process.loadEnvFile('.env')
  const dataDir = resolve(env.DATA_DIR ?? 'data')
  return {
    port: Number(env.PORT ?? 3000),
    dataDir,
    dbFile: join(dataDir, 'recettes.db'),
    photosDir: join(dataDir, 'photos'),
    backupDir: resolve(env.BACKUP_DIR ?? 'backups'),
    backupKeep: Number(env.BACKUP_KEEP ?? 14),
    backupAt: env.BACKUP_AT ?? '03:30',
    publicUrl: (env.PUBLIC_URL ?? 'http://localhost:5173').replace(/\/$/, ''),
    newGroupsPerIpPerHour: count(env, 'NEW_GROUPS_PER_IP_PER_HOUR', 3),
    newGroupsPerDay: count(env, 'NEW_GROUPS_PER_DAY', 20),
  }
}

/** Entier positif ou nul ; une valeur vide garde le défaut, une valeur invalide arrête le démarrage. */
function count(env: NodeJS.ProcessEnv, key: string, fallback: number): number {
  const raw = env[key]?.trim()
  if (!raw) return fallback
  if (!/^\d+$/.test(raw)) throw new Error(`${key} doit être un nombre entier (reçu « ${raw} »).`)
  return Number(raw)
}
