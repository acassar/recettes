/**
 * `pnpm backup` : sauvegarde la base et les photos dans BACKUP_DIR.
 * À lancer chaque nuit par cron sur le VPS (voir README).
 */
import { loadConfig } from '../config.js'
import { openDatabase } from '../db/database.js'
import { backupDatabase } from '../backup/backup.js'

const config = loadConfig()
const db = openDatabase(config.dbFile)
try {
  const { dir, removed } = await backupDatabase({
    db,
    photosDir: config.photosDir,
    backupDir: config.backupDir,
    keep: config.backupKeep,
  })
  console.log(`Sauvegarde écrite dans ${dir}`)
  if (removed.length) console.log(`Anciennes sauvegardes supprimées : ${removed.join(', ')}`)
} finally {
  db.$client.close()
}
