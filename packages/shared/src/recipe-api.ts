import { z } from 'zod'
import type { MemberDto } from './api.js'
import type { Diet } from './diet.js'
import {
  INGREDIENT_CATEGORIES,
  PRODUCE_CATEGORIES,
  type IngredientCategory,
} from './ingredients.js'
import { DIETS } from './diet.js'
import { COURSES, DIFFICULTIES, type Course, type Difficulty } from './recipes.js'
import { REPLACEABLE_MODES, type Month, type ReplaceableMode } from './season.js'

/**
 * Contrat HTTP de la création, de l'édition et de la fiche d'une recette.
 * Les listes (accueil, recherche) ont leur propre contrat dans `search.ts`, qui
 * fournit aussi `recipePhotoUrl()`.
 */

/** Taille maximale d'une photo envoyée (avant compression côté serveur). */
export const MAX_PHOTO_BYTES = 15 * 1024 * 1024

const optionalText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label} : ${max} caractères au plus`)
    .nullish()
    .transform((v) => (v ? v : null))

const minutes = z
  .number()
  .int('Un nombre entier de minutes')
  .min(0, 'Le temps ne peut pas être négatif')
  .max(7 * 24 * 60, 'Ce temps est trop long')
  .nullish()
  .transform((v) => v ?? null)

/**
 * Une ligne d'ingrédient : soit un ingrédient du catalogue (`ingredientId`),
 * soit un nom libre hors catalogue (`name`), sans rayon ni saison, et de
 * régime inconnu.
 */
export const recipeIngredientInputSchema = z
  .object({
    ingredientId: z
      .string()
      .min(1)
      .nullish()
      .transform((v) => v ?? null),
    name: optionalText(60, "Nom de l'ingrédient"),
    quantity: z
      .number()
      .positive('La quantité doit être positive')
      .max(100_000, 'Cette quantité est trop grande')
      .nullish()
      .transform((v) => v ?? null),
    unit: optionalText(30, 'Unité'),
    note: optionalText(120, 'Précision'),
    section: optionalText(60, 'Sous-partie'),
    optional: z.boolean().default(false),
    /** Remplaçable hors saison (fruits, légumes, herbes) : voir `ReplaceableMode`. */
    replaceable: z
      .enum(REPLACEABLE_MODES, 'Remplacement inconnu')
      .nullish()
      .transform((v) => v ?? null),
    /** Remplaçants choisis (mode `liste`), dans l'ordre voulu. */
    substituteIds: z
      .array(z.string().min(1))
      .max(12, '12 remplaçants au plus')
      .default([])
      .transform((ids) => [...new Set(ids)]),
  })
  .refine((i) => i.ingredientId !== null || i.name !== null, {
    message: "Indique le nom de l'ingrédient",
    path: ['name'],
  })
  // Hors catalogue : pas de nom en double, ni de remplacement (sans saison connue).
  .transform((i) =>
    i.ingredientId === null ? { ...i, replaceable: null, substituteIds: [] } : { ...i, name: null },
  )
export type RecipeIngredientInput = z.input<typeof recipeIngredientInputSchema>

const MAX_TITLE = 120

export const recipeInputSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, 'Le titre est obligatoire')
    .max(MAX_TITLE, `Le titre est trop long (${MAX_TITLE} caractères au plus)`),
  description: optionalText(1000, 'Description'),
  servings: z
    .number()
    .int('Un nombre entier de parts')
    .min(1, 'Au moins 1 part')
    .max(50, '50 parts au plus'),
  prepMinutes: minutes,
  cookMinutes: minutes,
  restMinutes: minutes,
  course: z.enum(COURSES, 'Type de plat inconnu'),
  difficulty: z
    .enum(DIFFICULTIES, 'Difficulté inconnue')
    .nullish()
    .transform((v) => v ?? null),
  steps: z
    .array(z.string().trim().max(2000, 'Une étape est trop longue (2000 caractères au plus)'))
    .max(60, '60 étapes au plus')
    .default([])
    .transform((steps) => steps.filter((s) => s.length > 0)),
  sourceUrl: z
    .union([z.url({ protocol: /^https?$/, error: 'Adresse web invalide' }), z.literal('')])
    .nullish()
    .transform((v) => v || null),
  ingredients: z.array(recipeIngredientInputSchema).max(80, '80 ingrédients au plus').default([]),
  tags: z
    .array(z.string().trim().min(1).max(30, 'Une étiquette fait 30 caractères au plus'))
    .max(15, '15 étiquettes au plus')
    .default([])
    .transform((tags) => dedupeCaseInsensitive(tags)),
})
/** Ce que le formulaire envoie (champs facultatifs omis ou `null`). */
export type RecipeInput = z.input<typeof recipeInputSchema>
/** Ce que l'API reçoit après validation. */
export type RecipeData = z.output<typeof recipeInputSchema>

function dedupeCaseInsensitive(values: string[]): string[] {
  const seen = new Set<string>()
  return values.filter((v) => {
    const key = v.toLocaleLowerCase('fr')
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** Nom d'une recette liée propre au groupe courant ; vide : on revient au titre commun. */
export const recipeGroupTitleInputSchema = z.object({
  title: z
    .string()
    .trim()
    .max(MAX_TITLE, `Le nom est trop long (${MAX_TITLE} caractères au plus)`)
    .nullable()
    .transform((v) => v || null),
})
export type RecipeGroupTitleInput = z.infer<typeof recipeGroupTitleInputSchema>

export const recipeNoteInputSchema = z.object({
  text: z
    .string()
    .trim()
    .min(1, 'La note est vide')
    .max(1000, 'La note est trop longue (1000 caractères au plus)'),
})
export type RecipeNoteInput = z.infer<typeof recipeNoteInputSchema>

const ingredientFields = {
  name: z
    .string()
    .trim()
    .min(1, "Le nom de l'ingrédient est obligatoire")
    .max(60, 'Nom trop long (60 caractères au plus)'),
  category: z.enum(INGREDIENT_CATEGORIES, 'Rayon inconnu'),
  diet: z.enum(DIETS, 'Régime inconnu'),
}
const seasonMonths = z.array(z.number().int().min(1).max(12)).max(12).nullable()

/** Seuls les produits frais ont une saison ; aucun mois coché = saison inconnue. */
export function normalizeSeason<
  T extends { category: IngredientCategory; seasonMonths: number[] | null },
>(i: T): T {
  const keep = PRODUCE_CATEGORIES.includes(i.category) && i.seasonMonths?.length
  return keep ? i : { ...i, seasonMonths: null }
}

/** Ajout d'un ingrédient au catalogue commun, depuis le formulaire de recette. */
export const createIngredientSchema = z
  .object({ ...ingredientFields, seasonMonths: seasonMonths.default(null) })
  .transform(normalizeSeason)
export type CreateIngredientInput = z.input<typeof createIngredientSchema>

/** Fiche d'ingrédient après validation. */
export type IngredientData = z.output<typeof createIngredientSchema>

/**
 * Modification d'un ingrédient : seulement les champs changés, pour ne pas
 * écraser ce qu'une autre personne vient de modifier sur la même fiche.
 */
export const updateIngredientSchema = z.object({ ...ingredientFields, seasonMonths }).partial()
export type UpdateIngredientInput = z.infer<typeof updateIngredientSchema>

export type MemberRefDto = Pick<MemberDto, 'id' | 'name' | 'color'>

export interface RecipeIngredientDto {
  id: string
  /** `null` : ingrédient hors catalogue, saisi librement. */
  ingredientId: string | null
  name: string
  /** `null` hors catalogue (pas de rayon). */
  category: IngredientCategory | null
  /** `null` hors catalogue (ne compte pas pour le régime). */
  diet: Diet | null
  seasonMonths: Month[] | null
  quantity: number | null
  unit: string | null
  note: string | null
  section: string | null
  optional: boolean
  /** Dessin (SVG) de l'ingrédient, ou de celui du catalogue que désigne un nom libre. */
  illustration: string | null
  /** Remplaçable hors saison ; `null` : ingrédient indispensable. */
  replaceable: ReplaceableMode | null
  /** Remplaçants choisis (mode `liste`), avec leurs mois de saison. */
  substitutes: RecipeSubstituteDto[]
}

export interface RecipeSubstituteDto {
  ingredientId: string
  name: string
  category: IngredientCategory
  seasonMonths: Month[] | null
}

export interface RecipeNoteDto {
  id: string
  text: string
  /** `null` si la personne a été retirée du groupe. */
  member: MemberRefDto | null
  createdAt: string
}

export interface RecipeDto {
  id: string
  /** Titre commun à tous les groupes : c'est lui que le formulaire modifie. */
  title: string
  /** Nom propre au groupe courant, affiché à la place du titre commun. */
  groupTitle: string | null
  description: string | null
  servings: number
  prepMinutes: number | null
  cookMinutes: number | null
  restMinutes: number | null
  course: Course
  difficulty: Difficulty | null
  steps: string[]
  sourceUrl: string | null
  photoUrl: string | null
  ingredients: RecipeIngredientDto[]
  tags: string[]
  /** Régime calculé à partir des ingrédients. */
  diet: Diet
  /** Mois où la recette est de saison ; `null` : recette intemporelle. */
  seasonMonths: Month[] | null
  notes: RecipeNoteDto[]
  /** Personnes du groupe courant qui ont mis la recette en favori (favoris propres à chacun). */
  favoritedBy: string[]
  /** Groupe où la recette a été créée. */
  ownerGroupId: string
  /** Groupes où la recette apparaît (plus d'un : recette « liée »). */
  groups: { id: string; name: string }[]
  createdBy: MemberRefDto | null
  updatedBy: MemberRefDto | null
  createdAt: string
  updatedAt: string
  /** Date de mise à la corbeille, `null` si la recette est active. */
  deletedAt: string | null
}

/** Ligne de la corbeille. */
export interface TrashedRecipeDto {
  id: string
  /** Nom dans le groupe courant. */
  title: string
  photoUrl: string | null
  deletedAt: string
}

/** Quantité affichée sur la fiche pour un autre nombre de parts, arrondie joliment (la liste de courses garde la valeur exacte : `scaleQuantity`). */
export function scaleForServings(
  quantity: number,
  fromServings: number,
  toServings: number,
): number {
  const scaled = (quantity * toServings) / fromServings
  if (scaled >= 100) return Math.round(scaled / 5) * 5
  if (scaled >= 10) return Math.round(scaled)
  return Math.round(scaled * 10) / 10
}

/** « 1,5 » plutôt que « 1.5 », et des fractions lisibles pour les petites quantités. */
export function formatAmount(quantity: number): string {
  const fractions: Record<string, string> = { '0.25': '¼', '0.5': '½', '0.75': '¾' }
  const whole = Math.floor(quantity)
  const rest = Math.round((quantity - whole) * 100) / 100
  const fraction = fractions[String(rest)]
  if (fraction && whole < 10) return whole === 0 ? fraction : `${whole} ${fraction}`
  return quantity.toLocaleString('fr-FR', { maximumFractionDigits: 1 })
}
