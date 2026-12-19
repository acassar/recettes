/**
 * `node dist/cli/backup-scheduler.js` : tourne en continu et lance une
 * sauvegarde chaque jour à BACKUP_AT (heure locale, voir TZ). Utilisé par le
 * service `backup` du docker-compose ; sans Docker, une ligne de cron avec
 * `pnpm backup` fait la même chose.
 */
import { loadConfig } from '../config.js'
import { openDatabase } from '../db/database.js'
import { backupDatabase } from '../backup/backup.js'
import { nextRun } from '../backup/schedule.js'

const config = loadConfig()

async function runBackup(): Promise<void> {
  const db = openDatabase(config.dbFile)
  try {
    const { dir, removed } = await backupDatabase({
      db,
      photosDir: config.photosDir,
      backupDir: config.backupDir,
      keep: config.backupKeep,
    })
    console.log(`${new Date().toISOString()} Sauvegarde écrite dans ${dir}`)
    if (removed.length) console.log(`Anciennes sauvegardes supprimées : ${removed.join(', ')}`)
  } finally {
    db.$client.close()
  }
}

function scheduleNext(): void {
  const next = nextRun(new Date(), config.backupAt)
  console.log(`Prochaine sauvegarde : ${next.toString()}`)
  setTimeout(() => {
    runBackup()
      .catch((error: unknown) => console.error('Sauvegarde échouée :', error))
      .finally(scheduleNext)
  }, next.getTime() - Date.now())
}

scheduleNext()
