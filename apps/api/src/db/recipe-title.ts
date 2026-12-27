import { sql } from 'drizzle-orm'
import { recipeGroups, recipes } from './schema.js'

/**
 * Nom d'une recette dans un groupe : celui donné par le groupe, sinon le titre
 * commun. La requête doit joindre la ligne `recipe_groups` du groupe voulu.
 */
export const titleInGroup = sql<string>`coalesce(${recipeGroups.title}, ${recipes.title})`
