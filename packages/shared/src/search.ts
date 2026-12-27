/**
 * Accueil « de saison », recherche et filtres.
 *
 * L'API renvoie en une fois les résumés de toutes les recettes visibles dans le
 * groupe (quelques dizaines) ; le front filtre et trie localement avec les
 * fonctions pures de ce fichier. Les filtres tiennent dans l'adresse de la page
 * (`filtersToQuery` / `filtersFromQuery`) pour que le bouton retour et le
 * partage d'un lien de recherche fonctionnent.
 */
import type { Diet } from './diet.js'
import {
  COURSES,
  DIFFICULTIES,
  TIME_BUCKETS,
  type Course,
  type Difficulty,
  type TimeBucketId,
} from './recipes.js'
import {
  ALL_MONTHS,
  seasonOfMonth,
  type Month,
  type ReplaceableMode,
  type SeasonName,
} from './season.js'

export interface RecipeSummaryIngredient {
  /** `null` : ingrédient hors catalogue (compte pour la recherche texte, pas pour les filtres). */
  id: string | null
  name: string
  optional: boolean
  /** Remplaçable hors saison : la recette se fait aussi sans lui. */
  replaceable: ReplaceableMode | null
  /** Remplaçants choisis (mode `liste`). */
  substituteIds: string[]
}

/** Une recette dans une liste (accueil, recherche, favoris). */
export interface RecipeSummaryDto {
  id: string
  /** Nom dans le groupe courant. */
  title: string
  /** Titre commun, quand le groupe a donné un autre nom à la recette (sinon `null`). */
  commonTitle: string | null
  description: string | null
  photoUrl: string | null
  course: Course
  difficulty: Difficulty | null
  servings: number
  /** Préparation + cuisson + repos, `null` si aucun temps n'est renseigné. */
  totalMinutes: number | null
  diet: Diet
  /** Mois où la recette est de saison ; `null` : intemporelle (aucun produit saisonnier). */
  seasonMonths: Month[] | null
  ingredients: RecipeSummaryIngredient[]
  tags: string[]
  createdByMemberId: string | null
  /** Personnes du groupe qui ont mis la recette en favori. */
  favoritedBy: string[]
  createdAt: string
  updatedAt: string
}

/** Adresse publique (non devinable) d'une photo de recette. */
export function recipePhotoUrl(photoPath: string | null): string | null {
  return photoPath ? `/api/photos/${photoPath}` : null
}

// ---------------------------------------------------------------------------
// Vocabulaire des filtres

/** Régime « au plus » : végétarien inclut vegan, « sans viande » inclut le poisson. */
export const DIET_FILTERS = ['vegan', 'vegetarien', 'poisson'] as const
export type DietFilter = (typeof DIET_FILTERS)[number]

export const DIET_FILTER_LABELS: Record<DietFilter, string> = {
  vegan: 'Vegan',
  vegetarien: 'Végétarien',
  poisson: 'Sans viande',
}

/** Étiquettes rangées avec le régime dans l'écran de filtres. */
export const DIET_TAGS = ['Sans gluten', 'Sans lactose'] as const

export const SEASON_FILTERS = [
  'maintenant',
  'hiver',
  'printemps',
  'été',
  'automne',
  'intemporelle',
] as const
export type SeasonFilter = (typeof SEASON_FILTERS)[number]

export const SEASON_FILTER_LABELS: Record<SeasonFilter, string> = {
  maintenant: 'De saison maintenant',
  hiver: 'Hiver',
  printemps: 'Printemps',
  été: 'Été',
  automne: 'Automne',
  intemporelle: 'Toute l’année',
}

export const SORTS = ['pertinence', 'recentes', 'rapides', 'alpha'] as const
export type SortId = (typeof SORTS)[number]

export const SORT_LABELS: Record<SortId, string> = {
  pertinence: 'Pertinence',
  recentes: 'Plus récentes',
  rapides: 'Plus rapides',
  alpha: 'De A à Z',
}

export interface SearchFilters {
  /** Texte libre : titre, description, ingrédients, étiquettes. */
  q: string
  diet: DietFilter | null
  /** Plusieurs saisons : il suffit d'en respecter une. */
  seasons: SeasonFilter[]
  time: TimeBucketId | null
  courses: Course[]
  difficulties: Difficulty[]
  /** Ingrédients (ids) que la recette doit tous contenir. */
  withIngredients: string[]
  /** Ingrédients (ids) exclus, sauf s'ils sont facultatifs dans la recette. */
  withoutIngredients: string[]
  /** Étiquettes que la recette doit toutes avoir. */
  tags: string[]
  /** Ajoutée par l'une de ces personnes. */
  addedBy: string[]
  /** Favorite d'au moins une de ces personnes. */
  favoriteOf: string[]
  sort: SortId
}

export function emptyFilters(): SearchFilters {
  return {
    q: '',
    diet: null,
    seasons: [],
    time: null,
    courses: [],
    difficulties: [],
    withIngredients: [],
    withoutIngredients: [],
    tags: [],
    addedBy: [],
    favoriteOf: [],
    sort: 'pertinence',
  }
}

/** Nombre de filtres choisis (hors texte libre et tri), pour le bouton « Filtres · 3 ». */
export function countActiveFilters(f: SearchFilters): number {
  return (
    (f.diet ? 1 : 0) +
    (f.time ? 1 : 0) +
    f.seasons.length +
    f.courses.length +
    f.difficulties.length +
    f.withIngredients.length +
    f.withoutIngredients.length +
    f.tags.length +
    f.addedBy.length +
    f.favoriteOf.length
  )
}

// ---------------------------------------------------------------------------
// Filtrage et tri

/** Minuscules, sans accents ni ligatures : « Œufs brouillés » → « oeufs brouilles ». */
export function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .trim()
}

function words(text: string): string[] {
  return normalizeText(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length > 0)
}

/** Mots vides ignorés dans la recherche (« soupe à l'oignon » → soupe, oignon). */
const STOP_WORDS = new Set([
  'de',
  'du',
  'des',
  'la',
  'le',
  'les',
  'au',
  'aux',
  'et',
  'en',
  'un',
  'une',
])

function searchTerms(q: string): string[] {
  return words(q).filter((t) => t.length > 1 && !STOP_WORDS.has(t))
}

const SEASON_MONTHS: Record<SeasonName, Month[]> = {
  hiver: ALL_MONTHS.filter((m) => seasonOfMonth(m) === 'hiver'),
  printemps: ALL_MONTHS.filter((m) => seasonOfMonth(m) === 'printemps'),
  été: ALL_MONTHS.filter((m) => seasonOfMonth(m) === 'été'),
  automne: ALL_MONTHS.filter((m) => seasonOfMonth(m) === 'automne'),
}

export function isSummaryInSeason(
  r: Pick<RecipeSummaryDto, 'seasonMonths'>,
  month: Month,
): boolean {
  return r.seasonMonths?.includes(month) ?? false
}

function matchesSeason(r: RecipeSummaryDto, season: SeasonFilter, month: Month): boolean {
  if (season === 'intemporelle') return r.seasonMonths === null
  if (season === 'maintenant') return isSummaryInSeason(r, month)
  return SEASON_MONTHS[season].some((m) => isSummaryInSeason(r, m))
}

function matchesTime(r: RecipeSummaryDto, time: TimeBucketId): boolean {
  // Sans temps renseigné, on ne peut rien promettre : la recette est écartée.
  if (r.totalMinutes === null) return false
  const bucket = TIME_BUCKETS.find((b) => b.id === time)
  if (!bucket) return true
  if (bucket.maxMinutes === null) return r.totalMinutes > LONGEST_BOUNDED_BUCKET
  return r.totalMinutes <= bucket.maxMinutes
}

/** Borne de la dernière tranche fermée : « Plus d'1 h » commence après. */
const LONGEST_BOUNDED_BUCKET = Math.max(
  ...TIME_BUCKETS.flatMap((b): number[] => (b.maxMinutes === null ? [] : [b.maxMinutes])),
)

const DIET_RANK: Record<Diet, number> = { vegan: 0, vegetarien: 1, poisson: 2, viande: 3 }

/**
 * Score de pertinence du texte libre : 0 si un des mots manque. Chaque mot
 * cherché doit commencer un mot du titre, d'un ingrédient, d'une étiquette ou
 * de la description (« poireau » trouve « poireaux », « oeuf » ne trouve pas
 * « bœuf ») ; le titre compte le plus.
 */
export function textScore(r: RecipeSummaryDto, q: string): number {
  const terms = searchTerms(q)
  if (terms.length === 0) return 1
  const fields: [string[], number][] = [
    [words(r.title), 3],
    [words(r.commonTitle ?? ''), 3],
    [r.ingredients.flatMap((i) => words(i.name)), 2],
    [r.tags.flatMap(words), 2],
    [words(r.description ?? ''), 1],
  ]
  let score = 0
  for (const term of terms) {
    const field = fields.find(([ws]) => ws.some((w) => w.startsWith(term)))
    if (!field) return 0
    score += field[1]
  }
  return score
}

/** L'ingrédient est-il indispensable si l'on veut éviter `excluded` ? */
function isRequiredDespite(i: RecipeSummaryIngredient, excluded: readonly string[]): boolean {
  if (i.optional || i.id === null || !excluded.includes(i.id)) return false
  if (i.replaceable === 'saison') return false
  if (i.replaceable === 'liste') return i.substituteIds.every((id) => excluded.includes(id))
  return true
}

export function matchesFilters(r: RecipeSummaryDto, f: SearchFilters, month: Month): boolean {
  if (f.diet && DIET_RANK[r.diet] > DIET_RANK[f.diet]) return false
  if (f.seasons.length && !f.seasons.some((s) => matchesSeason(r, s, month))) return false
  if (f.time && !matchesTime(r, f.time)) return false
  if (f.courses.length && !f.courses.includes(r.course)) return false
  if (f.difficulties.length && (!r.difficulty || !f.difficulties.includes(r.difficulty))) {
    return false
  }
  // « Avec » trouve aussi les recettes où l'ingrédient est un remplaçant ;
  // « sans » épargne celles où on peut le remplacer.
  const ingredientIds = new Set(r.ingredients.flatMap((i) => [i.id, ...i.substituteIds]))
  if (!f.withIngredients.every((id) => ingredientIds.has(id))) return false
  if (r.ingredients.some((i) => isRequiredDespite(i, f.withoutIngredients))) return false
  const tags = new Set(r.tags.map(normalizeText))
  if (!f.tags.every((t) => tags.has(normalizeText(t)))) return false
  if (f.addedBy.length && !(r.createdByMemberId && f.addedBy.includes(r.createdByMemberId))) {
    return false
  }
  if (f.favoriteOf.length && !r.favoritedBy.some((m) => f.favoriteOf.includes(m))) return false
  return true
}

function compareTitles(a: RecipeSummaryDto, b: RecipeSummaryDto): number {
  return a.title.localeCompare(b.title, 'fr', { sensitivity: 'base' })
}

/**
 * Filtre et trie les recettes. `month` sert au filtre « de saison maintenant »
 * et, pour le tri par pertinence, fait remonter les recettes de saison.
 */
export function searchRecipes(
  recipes: readonly RecipeSummaryDto[],
  f: SearchFilters,
  month: Month,
): RecipeSummaryDto[] {
  const scored = recipes
    .map((r) => ({ r, score: textScore(r, f.q) }))
    .filter(({ r, score }) => score > 0 && matchesFilters(r, f, month))

  const bySort: Record<SortId, (a: (typeof scored)[0], b: (typeof scored)[0]) => number> = {
    pertinence: (a, b) =>
      b.score - a.score ||
      Number(isSummaryInSeason(b.r, month)) - Number(isSummaryInSeason(a.r, month)) ||
      compareTitles(a.r, b.r),
    recentes: (a, b) => b.r.createdAt.localeCompare(a.r.createdAt) || compareTitles(a.r, b.r),
    rapides: (a, b) =>
      (a.r.totalMinutes ?? Infinity) - (b.r.totalMinutes ?? Infinity) || compareTitles(a.r, b.r),
    alpha: (a, b) => compareTitles(a.r, b.r),
  }
  return scored.sort(bySort[f.sort]).map(({ r }) => r)
}

/** Recettes de saison ce mois-ci (les intemporelles n'en font pas partie). */
export function seasonalRecipes(recipes: readonly RecipeSummaryDto[], month: Month) {
  return searchRecipes(recipes, { ...emptyFilters(), seasons: ['maintenant'] }, month)
}

/**
 * Recettes intemporelles (aucun produit saisonnier : cookies, crêpes…), les
 * plus récentes d'abord : l'accueil les montre à part, toute l'année.
 */
export function timelessRecipes(recipes: readonly RecipeSummaryDto[], month: Month) {
  return searchRecipes(
    recipes,
    { ...emptyFilters(), seasons: ['intemporelle'], sort: 'recentes' },
    month,
  )
}

/** Semaine ISO 8601 : année ISO (celle du jeudi de la semaine) et numéro. */
export function isoWeek(date: Date): { year: number; week: number } {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()))
  const day = d.getUTCDay() || 7
  d.setUTCDate(d.getUTCDate() + 4 - day)
  const year = d.getUTCFullYear()
  const yearStart = new Date(Date.UTC(year, 0, 1))
  return { year, week: Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7) }
}

/**
 * « Recette de la semaine » : une recette tirée parmi celles proposées, la même
 * toute la semaine pour tout le monde. Les recettes avec photo passent avant.
 */
export function recipeOfTheWeek<T extends Pick<RecipeSummaryDto, 'id' | 'photoUrl'>>(
  recipes: readonly T[],
  date: Date = new Date(),
): T | null {
  const withPhoto = recipes.filter((r) => r.photoUrl)
  const pool = [...(withPhoto.length ? withPhoto : recipes)].sort((a, b) =>
    a.id.localeCompare(b.id),
  )
  if (pool.length === 0) return null
  const { year, week } = isoWeek(date)
  return pool[(year * 53 + week) % pool.length] ?? null
}

// ---------------------------------------------------------------------------
// Filtres ↔ adresse de la page

/** Les listes sont des paramètres répétés (`?plat=entree&plat=dessert`), sans séparateur à échapper. */
export type QueryRecord = Record<string, string | string[]>

const LIST_KEYS = {
  seasons: 'saison',
  courses: 'plat',
  difficulties: 'difficulte',
  withIngredients: 'avec',
  withoutIngredients: 'sans',
  tags: 'tag',
  addedBy: 'par',
  favoriteOf: 'favori',
} as const satisfies Partial<Record<keyof SearchFilters, string>>

/** Filtres → paramètres d'adresse (les valeurs vides sont omises). */
export function filtersToQuery(f: SearchFilters): QueryRecord {
  const query: QueryRecord = {}
  if (f.q.trim()) query.q = f.q.trim()
  if (f.diet) query.regime = f.diet
  if (f.time) query.temps = f.time
  for (const [key, param] of Object.entries(LIST_KEYS) as [keyof typeof LIST_KEYS, string][]) {
    if (f[key].length) query[param] = [...f[key]]
  }
  if (f.sort !== 'pertinence') query.tri = f.sort
  return query
}

function first(value: unknown): string | undefined {
  if (Array.isArray(value)) return first(value[0])
  return typeof value === 'string' ? value : undefined
}

function list(value: unknown): string[] {
  const values = Array.isArray(value) ? value : [value]
  const strings = values.filter((v): v is string => typeof v === 'string').map((v) => v.trim())
  return [...new Set(strings)].filter(Boolean)
}

function oneOf<T extends string>(values: readonly T[], value: unknown): T | null {
  const v = first(value)
  return v !== undefined && (values as readonly string[]).includes(v) ? (v as T) : null
}

function someOf<T extends string>(values: readonly T[], value: unknown): T[] {
  return list(value).filter((v): v is T => (values as readonly string[]).includes(v))
}

/** Paramètres d'adresse → filtres ; les valeurs inconnues sont ignorées. */
export function filtersFromQuery(query: Record<string, unknown>): SearchFilters {
  return {
    q: first(query.q) ?? '',
    diet: oneOf(DIET_FILTERS, query.regime),
    seasons: someOf(SEASON_FILTERS, query[LIST_KEYS.seasons]),
    time: oneOf(
      TIME_BUCKETS.map((b) => b.id),
      query.temps,
    ),
    courses: someOf(COURSES, query[LIST_KEYS.courses]),
    difficulties: someOf(DIFFICULTIES, query[LIST_KEYS.difficulties]),
    withIngredients: list(query[LIST_KEYS.withIngredients]),
    withoutIngredients: list(query[LIST_KEYS.withoutIngredients]),
    tags: list(query[LIST_KEYS.tags]),
    addedBy: list(query[LIST_KEYS.addedBy]),
    favoriteOf: list(query[LIST_KEYS.favoriteOf]),
    sort: oneOf(SORTS, query.tri) ?? 'pertinence',
  }
}
