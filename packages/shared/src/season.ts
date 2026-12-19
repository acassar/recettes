/**
 * Saisonnalité (France métropolitaine).
 *
 * Les mois sont numérotés de 1 (janvier) à 12 (décembre). En base, la liste
 * des mois de saison d'un ingrédient est stockée sous forme de masque binaire
 * (bit 0 = janvier … bit 11 = décembre) pour pouvoir filtrer en SQL :
 * `season_mask & (1 << (mois - 1)) != 0`.
 */

export type Month = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12

export const ALL_MONTHS: readonly Month[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]

/** Masque d'un produit disponible toute l'année (oignon, ail, carotte…). */
export const YEAR_ROUND_MASK = 0b1111_1111_1111

export const MONTH_NAMES: Record<Month, string> = {
  1: 'janvier',
  2: 'février',
  3: 'mars',
  4: 'avril',
  5: 'mai',
  6: 'juin',
  7: 'juillet',
  8: 'août',
  9: 'septembre',
  10: 'octobre',
  11: 'novembre',
  12: 'décembre',
}

export type SeasonName = 'hiver' | 'printemps' | 'été' | 'automne'

export function isMonth(value: number): value is Month {
  return Number.isInteger(value) && value >= 1 && value <= 12
}

/** Mois courant (1–12), en heure locale. */
export function currentMonth(date: Date = new Date()): Month {
  return (date.getMonth() + 1) as Month
}

/** Saison calendaire « grand public » d'un mois (décembre–février = hiver…). */
export function seasonOfMonth(month: Month): SeasonName {
  if (month === 12 || month <= 2) return 'hiver'
  if (month <= 5) return 'printemps'
  if (month <= 8) return 'été'
  return 'automne'
}

export function monthsToMask(months: readonly number[]): number {
  let mask = 0
  for (const m of months) {
    if (!isMonth(m)) throw new RangeError(`Mois invalide : ${m}`)
    mask |= 1 << (m - 1)
  }
  return mask
}

export function maskToMonths(mask: number): Month[] {
  return ALL_MONTHS.filter((m) => (mask & (1 << (m - 1))) !== 0)
}

/**
 * Plage de mois, bornes incluses, qui peut passer d'une année sur l'autre :
 * `monthRange(10, 3)` → octobre, novembre, décembre, janvier, février, mars.
 */
export function monthRange(from: Month, to: Month): Month[] {
  const months: Month[] = []
  let m: number = from
  for (;;) {
    months.push(m as Month)
    if (m === to) return months
    m = (m % 12) + 1
  }
}

/** Un ingrédient sans masque (épicerie, viande…) n'a pas de saison : il ne compte pas. */
export interface SeasonalItem {
  seasonMask: number | null
}

export function isInSeason(item: SeasonalItem, month: Month): boolean {
  if (item.seasonMask === null) return true
  return (item.seasonMask & (1 << (month - 1))) !== 0
}

/**
 * Fruit, légume ou herbe « remplaçable » dans une recette, pour qu'elle reste
 * de saison plus longtemps :
 * - `saison` : « ou tout autre légume (fruit…) de saison » : la ligne ne
 *   restreint plus la saison de la recette ;
 * - `liste` : remplaçable par les ingrédients choisis : la ligne est de saison
 *   quand l'ingrédient OU l'un de ses remplaçants l'est.
 */
export const REPLACEABLE_MODES = ['saison', 'liste'] as const
export type ReplaceableMode = (typeof REPLACEABLE_MODES)[number]

/** Ligne de recette pour le calcul de saison. */
export interface SeasonalLine extends SeasonalItem {
  replaceable?: ReplaceableMode | null
  /**
   * Masques des remplaçants (mode `liste`) ; `null` : remplaçant sans saison
   * (toute l'année). Voir `substituteSeasonMask()`.
   */
  substituteMasks?: readonly (number | null)[]
}

/** Produit frais à saison limitée (ni épicerie, ni disponible toute l'année). */
export function isSeasonalMask(mask: number | null): mask is number {
  return mask !== null && mask !== YEAR_ROUND_MASK
}

/**
 * Mois où une ligne peut se faire avec un produit de saison, compte tenu de
 * ses remplaçants. Un remplaçant sans saison (conserve, surgelé…) vaut toute
 * l'année.
 */
export function lineSeasonMask(line: SeasonalLine): number | null {
  if (!isSeasonalMask(line.seasonMask)) return line.seasonMask
  if (line.replaceable === 'saison') return YEAR_ROUND_MASK
  if (line.replaceable === 'liste') {
    return (line.substituteMasks ?? []).reduce<number>(
      (acc, m) => acc | (m ?? YEAR_ROUND_MASK),
      line.seasonMask,
    )
  }
  return line.seasonMask
}

/**
 * Mois où une recette est « de saison » : ceux où TOUS ses produits frais le
 * sont (ou peuvent être remplacés par un produit de saison). Les produits sans
 * saison (épicerie, viande…) ou disponibles toute l'année (oignon, ail…) ne
 * restreignent rien.
 *
 * Renvoie `null` si la recette ne contient aucun produit saisonnier
 * (elle n'est alors ni « de saison » ni « hors saison » : elle est intemporelle).
 * Une recette dont tous les produits frais sont remplaçables reste « de
 * saison », toute l'année : elle apparaît sur l'accueil chaque mois.
 */
export function recipeSeasonMask(items: readonly SeasonalLine[]): number | null {
  const seasonal = items.filter((i) => isSeasonalMask(i.seasonMask))
  if (seasonal.length === 0) return null
  return seasonal.reduce((acc, i) => acc & (lineSeasonMask(i) ?? YEAR_ROUND_MASK), YEAR_ROUND_MASK)
}

export function isRecipeInSeason(items: readonly SeasonalLine[], month: Month): boolean {
  const mask = recipeSeasonMask(items)
  return mask !== null && (mask & (1 << (month - 1))) !== 0
}
