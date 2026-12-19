/**
 * `pnpm group:create "Mon groupe"` : crée un groupe et affiche son lien secret.
 * Rarement utile : l'accueil de l'app permet aussi de créer un groupe.
 */
import { loadConfig } from '../config.js'
import { openReadyDatabase } from '../db/database.js'
import { GroupsService } from '../groups/groups.service.js'

const name = process.argv.slice(2).join(' ').trim()
if (!name) {
  console.error('Usage : pnpm group:create "Nom du groupe"')
  process.exit(1)
}
const config = loadConfig()
const db = openReadyDatabase(config.dbFile)
const group = new GroupsService(db).createGroup(name)
db.$client.close()
console.log(`Groupe « ${group.name} » créé.`)
console.log(`Lien à partager : ${config.publicUrl}/g/${group.token}`)
