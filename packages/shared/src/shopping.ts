import { z } from 'zod'
import type { IngredientCategory } from './ingredients.js'

/**
 * Listes de courses d'un groupe.
 *
 * Chaque groupe a une liste en cours, commune à tout le groupe. À côté, on peut
 * ouvrir des listes restreintes à quelques personnes (celles qui habitent
 * ensemble, par exemple) : seules ces personnes les voient. Toutes marchent
 * pareil ; les routes visent la liste du groupe, ou une liste restreinte avec
 * `?${SHOPPING_LIST_PARAM}=<id>`.
 *
 * On y ajoute des recettes (avec le nombre
 * de parts voulu, les quantités sont mises à l'échelle) et des articles libres.
 * Les ingrédients identiques (même ingrédient, même unité) venant de plusieurs
 * recettes sont regroupés sur une seule ligne. Les coches sont diffusées en
 * temps réel aux personnes de la liste (Socket.IO, voir `SHOPPING_SOCKET_PATH`).
 */

export interface ShoppingListRecipeDto {
  recipeId: string
  title: string
  servings: number
}

export interface ShoppingItemDto {
  id: string
  /** Ingrédient du catalogue, `null` pour un article libre. */
  ingredientId: string | null
  label: string
  quantity: number | null
  unit: string | null
  /** Rayon, pour trier la liste. */
  category: IngredientCategory
  checked: boolean
  checkedByMemberId: string | null
  checkedAt: string | null
  /** Titres des recettes qui demandent cet article (vide pour un article libre). */
  recipeTitles: string[]
}

export interface ShoppingListDto {
  id: string
  name: string
  /** Personnes de la liste ; `null` pour la liste de tout le groupe. */
  memberIds: string[] | null
  recipes: ShoppingListRecipeDto[]
  items: ShoppingItemDto[]
}

/** Liste restreinte à quelques personnes, pour choisir avec qui faire les courses. */
export interface RestrictedListDto {
  id: string
  memberIds: string[]
  /** Articles restant à acheter. */
  remaining: number
}

/** Paramètre d'adresse qui vise une liste restreinte au lieu de celle du groupe. */
export const SHOPPING_LIST_PARAM = 'list'

/** Chemin Socket.IO, sous `/api` pour passer par le même proxy que l'API. */
export const SHOPPING_SOCKET_PATH = '/api/socket.io'

/** Événements envoyés par le serveur aux personnes qui ont la liste ouverte. */
export interface ShoppingServerEvents {
  /** Liste complète, après chaque modification (et à la connexion). */
  list: (list: ShoppingListDto) => void
  /** Personnes qui ont la liste ouverte en ce moment. */
  presence: (memberIds: string[]) => void
  /** La liste restreinte demandée n'existe plus, ou la personne n'en fait pas partie. */
  closed: () => void
}

/** Identification envoyée à la connexion Socket.IO (`auth`). */
export interface ShoppingSocketAuth {
  token: string
  memberId?: string | null
  /** Liste restreinte à suivre ; sans elle, la liste du groupe. */
  listId?: string | null
}

export const MAX_SERVINGS = 50

export const addRecipeToListSchema = z.object({
  recipeId: z.string().min(1, 'Recette manquante'),
  /** Parts voulues ; par défaut celles de la recette. */
  servings: z.number().int().min(1).max(MAX_SERVINGS).optional(),
})
export type AddRecipeToListInput = z.infer<typeof addRecipeToListSchema>

export const addShoppingItemSchema = z.object({
  label: z
    .string()
    .trim()
    .min(1, 'Écris le nom de l’article')
    .max(80, 'Le nom est trop long (80 caractères au plus)'),
})
export type AddShoppingItemInput = z.infer<typeof addShoppingItemSchema>

export const updateShoppingItemSchema = z.object({ checked: z.boolean() })
export type UpdateShoppingItemInput = z.infer<typeof updateShoppingItemSchema>

export const createRestrictedListSchema = z.object({
  /** Personnes de la liste ; celle qui la crée en fait toujours partie. */
  memberIds: z.array(z.string().min(1)).max(100),
})
export type CreateRestrictedListInput = z.infer<typeof createRestrictedListSchema>

/** Quantité d'une recette ramenée au nombre de parts voulu (2 décimales). */
export function scaleQuantity(
  quantity: number | null,
  recipeServings: number,
  wantedServings: number,
): number | null {
  if (quantity === null) return null
  const factor = recipeServings > 0 ? wantedServings / recipeServings : 1
  return Math.round(quantity * factor * 100) / 100
}

const numberFormat = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 })

/** « 1,5 kg », « 6 », « » (pas de quantité). */
export function formatQuantity(quantity: number | null, unit: string | null): string {
  if (quantity === null) return unit ?? ''
  const value = numberFormat.format(quantity)
  return unit ? `${value} ${unit}` : value
}
