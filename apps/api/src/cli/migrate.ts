/** `pnpm db:migrate` : applique les migrations et complète le catalogue d'ingrédients. */
import { loadConfig } from '../config.js'
import { openDatabase, runMigrations, seedIngredientCatalog } from '../db/database.js'

const config = loadConfig()
const db = openDatabase(config.dbFile)
runMigrations(db)
const added = seedIngredientCatalog(db)
db.$client.close()
console.log(`Base à jour (${config.dbFile}), ${added} ingrédient(s) ajouté(s) au catalogue.`)
