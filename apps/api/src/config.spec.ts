import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadConfig } from './config.js'

describe('loadConfig', () => {
  const cwd = process.cwd()
  afterEach(() => {
    process.chdir(cwd)
    delete process.env.PUBLIC_URL
  })

  it('lit un fichier .env du dossier de lancement', () => {
    const dir = mkdtempSync(join(tmpdir(), 'recettes-env-'))
    writeFileSync(join(dir, '.env'), 'PUBLIC_URL=https://recettes.example.fr/\n')
    process.chdir(dir)
    expect(loadConfig().publicUrl).toBe('https://recettes.example.fr')
  })

  it('garde les valeurs par défaut sans fichier', () => {
    expect(loadConfig({}).port).toBe(3000)
    expect(loadConfig({}).backupKeep).toBe(14)
  })
})
