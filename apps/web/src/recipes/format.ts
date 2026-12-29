import {
  ALL_MONTHS,
  currentMonth,
  formatAmount,
  scaleForServings,
  type IngredientCategory,
  type IngredientDto,
  type Month,
  type RecipeIngredientDto,
} from '@recettes/shared'

export const SHORT_MONTHS: Record<Month, string> = {
  1: 'janv.',
  2: 'févr.',
  3: 'mars',
  4: 'avr.',
  5: 'mai',
  6: 'juin',
  7: 'juil.',
  8: 'août',
  9: 'sept.',
  10: 'oct.',
  11: 'nov.',
  12: 'déc.',
}

/** « 35 min », « 1 h », « 1 h 15 ». */
export function formatMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes} min`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`
}

/** Minuteur : « 08:44 », « 1:05:00 ». */
export function formatClock(seconds: number): string {
  const two = (n: number) => String(n).padStart(2, '0')
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  return `${h ? `${h}:` : ''}${two(m)}:${two(seconds % 60)}`
}

/** « 250 g », « 2 », « pincée » : quantité d'une ligne pour un autre nombre de parts. */
export function formatQuantity(
  item: Pick<RecipeIngredientDto, 'quantity' | 'unit'>,
  fromServings: number,
  toServings: number,
): string {
  if (item.quantity === null) return item.unit ?? ''
  const q = formatAmount(scaleForServings(item.quantity, fromServings, toServings))
  return item.unit ? `${q} ${item.unit}` : q
}

export interface IngredientSection<T> {
  title: string | null
  items: T[]
}

/** Ingrédients regroupés par sous-partie (« Pour la pâte »…), dans l'ordre de saisie. */
export function ingredientSections<T extends RecipeIngredientDto>(ingredients: readonly T[]) {
  const groups: IngredientSection<T>[] = []
  for (const item of ingredients) {
    const last = groups.at(-1)
    if (last && last.title === item.section) last.items.push(item)
    else groups.push({ title: item.section, items: [item] })
  }
  return groups
}

/**
 * Clé de chaque ligne qui survit à une modification de la recette : l'API
 * recrée alors toutes les lignes, avec de nouveaux identifiants.
 */
export function ingredientKeys(ingredients: readonly RecipeIngredientDto[]): string[] {
  const seen = new Map<string, number>()
  return ingredients.map((i) => {
    const key = `${i.section ?? ''}|${i.ingredientId ?? i.name}`
    const count = (seen.get(key) ?? 0) + 1
    seen.set(key, count)
    return count > 1 ? `${key}|${count}` : key
  })
}

/**
 * Plages de mois consécutifs, en passant d'une année sur l'autre :
 * [1, 2, 10, 11, 12] → « oct. → févr. ».
 */
export function seasonRanges(months: readonly Month[]): string {
  const set = new Set(months)
  if (set.size === 0) return ''
  if (set.size === 12) return 'toute l’année'
  // On commence juste après un mois hors saison pour ne pas couper une plage.
  const start = ALL_MONTHS.find((m) => !set.has(m))!
  const ordered = ALL_MONTHS.map((_, i) => (((start - 1 + i) % 12) + 1) as Month)
  const ranges: [Month, Month][] = []
  for (const m of ordered) {
    if (!set.has(m)) continue
    const last = ranges.at(-1)
    if (last && last[1] % 12 === m - 1) last[1] = m
    else ranges.push([m, m])
  }
  return ranges
    .map(([a, b]) => (a === b ? SHORT_MONTHS[a] : `${SHORT_MONTHS[a]} → ${SHORT_MONTHS[b]}`))
    .join(', ')
}

/** Produit frais de saison ce mois-ci (les basiques de toute l'année ne comptent pas). */
export function isSeasonalNow(
  ingredient: Pick<RecipeIngredientDto, 'seasonMonths'>,
  month: Month = currentMonth(),
): boolean {
  const months = ingredient.seasonMonths
  return months !== null && months.length < 12 && months.includes(month)
}

/** Fruit, légume ou herbe à saison limitée : le seul qu'on remplace « hors saison ». */
export function isSeasonalProduce(ingredient: { seasonMonths: readonly Month[] | null }): boolean {
  const months = ingredient.seasonMonths
  return months !== null && months.length < 12
}

const PRODUCE_NOUNS: Partial<Record<IngredientCategory, string>> = {
  legume: 'légume',
  fruit: 'fruit',
  herbe: 'herbe',
}

/** « tout autre légume de saison », « toute autre herbe de saison »… */
export function anySeasonalLabel(category: IngredientCategory): string {
  const noun = PRODUCE_NOUNS[category] ?? 'produit'
  return noun === 'herbe' ? `toute autre ${noun} de saison` : `tout autre ${noun} de saison`
}

/**
 * Remplaçants à proposer pour un produit : même rayon, à saison limitée, en
 * commençant par ceux qui couvrent le plus de mois où il manque.
 * Avec `month`, seulement ceux de saison ce mois-là.
 */
export function substituteSuggestions(
  ingredient: Pick<IngredientDto, 'id' | 'category' | 'seasonMonths'>,
  catalog: readonly IngredientDto[],
  opts: { exclude?: readonly string[]; month?: Month; limit?: number } = {},
): IngredientDto[] {
  const own = new Set(ingredient.seasonMonths ?? [])
  const missing = ALL_MONTHS.filter((m) => !own.has(m))
  const exclude = new Set([ingredient.id, ...(opts.exclude ?? [])])
  const covered = (i: IngredientDto) => missing.filter((m) => i.seasonMonths!.includes(m)).length
  return catalog
    .filter(
      (i) =>
        i.category === ingredient.category &&
        !exclude.has(i.id) &&
        isSeasonalProduce(i) &&
        (opts.month === undefined || i.seasonMonths!.includes(opts.month)) &&
        (opts.month !== undefined || covered(i) > 0),
    )
    .sort((a, b) => covered(b) - covered(a) || a.name.localeCompare(b.name, 'fr'))
    .slice(0, opts.limit ?? 5)
}
