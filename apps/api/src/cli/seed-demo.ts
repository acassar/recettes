/**
 * `pnpm demo:seed` : crée un groupe « Démo » rempli de recettes d'exemple et
 * affiche son lien. Pratique pour essayer l'accueil, la recherche et les filtres.
 */
import { loadConfig } from '../config.js'
import { openReadyDatabase } from '../db/database.js'
import { DEMO_RECIPES, seedDemo } from '../db/demo.js'

const name = process.argv.slice(2).join(' ').trim() || 'Démo'
const config = loadConfig()
const db = openReadyDatabase(config.dbFile)
const group = seedDemo(db, name)
db.$client.close()
console.log(`Groupe « ${group.name} » créé avec ${DEMO_RECIPES.length} recettes d'exemple.`)
console.log(`Lien : ${config.publicUrl}/g/${group.token}`)
