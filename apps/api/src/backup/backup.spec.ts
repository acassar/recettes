import { mkdirSync, mkdtempSync, readdirSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { openReadyDatabase } from '../db/database.js'
import { GroupsService } from '../groups/groups.service.js'
import { backupDatabase, backupName, pruneBackups } from './backup.js'

describe('sauvegarde', () => {
  it('nomme les dossiers dans l’ordre chronologique', () => {
    expect(backupName(new Date('2026-12-19T10:30:00.123Z'))).toBe('2026-12-19T10-30-00Z')
  })

  it('copie la base et les photos, puis ne garde que les plus récentes', async () => {
    const root = mkdtempSync(join(tmpdir(), 'recettes-backup-'))
    const db = openReadyDatabase(join(root, 'data', 'recettes.db'))
    new GroupsService(db).createGroup('Nous deux')
    const photosDir = join(root, 'data', 'photos')
    mkdirSync(photosDir, { recursive: true })
    writeFileSync(join(photosDir, 'plat.webp'), 'image')
    const backupDir = join(root, 'backups')

    for (const day of ['2026-12-17', '2026-12-18', '2026-12-19']) {
      await backupDatabase({ db, photosDir, backupDir, keep: 2, now: new Date(`${day}T03:00:00Z`) })
    }
    db.$client.close()

    expect(readdirSync(backupDir).sort()).toEqual(['2026-12-18T03-00-00Z', '2026-12-19T03-00-00Z'])
    const last = join(backupDir, '2026-12-19T03-00-00Z')
    expect(existsSync(join(last, 'photos', 'plat.webp'))).toBe(true)
    const copy = new Database(join(last, 'recettes.db'), { readonly: true })
    expect(copy.prepare('select name from groups').all()).toEqual([{ name: 'Nous deux' }])
    copy.close()
  })

  it('garde toujours au moins une sauvegarde', () => {
    const dir = mkdtempSync(join(tmpdir(), 'recettes-prune-'))
    mkdirSync(join(dir, '2026-12-19T03-00-00Z'))
    expect(pruneBackups(dir, 0)).toEqual([])
  })
})
