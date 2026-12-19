import { DIET_LABELS, type RecipeSummaryDto } from '@recettes/shared'

/** 35 → « 35 min », 60 → « 1 h », 210 → « 3 h 30 ». */
export function formatMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes} min`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return m === 0 ? `${h} h` : `${h} h ${String(m).padStart(2, '0')}`
}

/** « 1 recette », « 3 recettes ». */
export function pluralRecipes(count: number): string {
  return `${count} recette${count > 1 ? 's' : ''}`
}

/** Ligne d'infos d'une carte : « 35 min · Végétarien · 4 pers. ». */
export function recipeMeta(r: RecipeSummaryDto, { servings = false } = {}): string {
  const parts: string[] = []
  if (r.totalMinutes !== null) parts.push(formatMinutes(r.totalMinutes))
  parts.push(DIET_LABELS[r.diet])
  if (servings) parts.push(`${r.servings} pers.`)
  return parts.join(' · ')
}

/** Teinte douce et stable pour une recette sans photo. */
const TINTS = ['#E9C9A6', '#EADFB8', '#D9E4C4', '#E8CFC4', '#DDE6C9', '#EBD9B4', '#E4E8CF']
export function recipeTint(id: string): string {
  let hash = 0
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return TINTS[hash % TINTS.length] ?? TINTS[0]!
}
