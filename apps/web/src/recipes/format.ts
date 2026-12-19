import { ALL_MONTHS, currentMonth, type Month, type RecipeIngredientDto } from '@recettes/shared'

const SHORT_MONTHS: Record<Month, string> = {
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
