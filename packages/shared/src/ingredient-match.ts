import { normalizeText } from './search.js'

/**
 * Reconnaissance tolérante des noms d'ingrédients, pour le formulaire de
 * recette et l'ajout au catalogue : « Oeuf », « oeufs » et « ŒUF » désignent
 * tous « Œuf » ; « tomatte » propose « Tomate ». « Pâte » ne devient pas
 * « Pâtes » d'office : c'est une proposition (pâte brisée ≠ pâtes).
 */

/** Petits mots ignorés dans la comparaison (« Pomme de terre » = « pommes de terres »). */
const LINK_WORDS = new Set(['de', 'du', 'des', 'd', 'la', 'le', 'les', 'l', 'a', 'au', 'aux', 'en'])

/** Retire la marque du pluriel d'un mot (« poireaux » → « poireau », « œufs » → « oeuf »). */
export function singular(word: string): string {
  if (word.length <= 3) return word
  if (word.endsWith('s') || word.endsWith('x')) return word.slice(0, -1)
  return word
}

export function keyWords(name: string): string[] {
  return normalizeText(name)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 0 && !LINK_WORDS.has(w))
}

/**
 * Clé de comparaison : sans accents ni ligatures, en minuscules, au singulier,
 * sans ponctuation ni petits mots de liaison.
 */
export function ingredientKey(name: string): string {
  return keyWords(name).map(singular).join(' ')
}

/** Comme `ingredientKey`, mais en gardant les pluriels. */
const exactKey = (name: string) => keyWords(name).join(' ')

/** Distance d'édition (insertion, suppression, substitution, inversion de deux lettres). */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0
  const rows: number[][] = []
  for (let i = 0; i <= a.length; i++) {
    rows.push([i])
  }
  for (let j = 1; j <= b.length; j++) rows[0]![j] = j
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      let d = Math.min(rows[i - 1]![j]! + 1, rows[i]![j - 1]! + 1, rows[i - 1]![j - 1]! + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d = Math.min(d, rows[i - 2]![j - 2]! + 1)
      }
      rows[i]![j] = d
    }
  }
  return rows[a.length]![b.length]!
}

/** Lettres doublées ramenées à une seule : « carrote » et « carotte » deviennent « carote ». */
const squash = (s: string) => s.replace(/(\p{L})\1+/gu, '$1')

/** Distance entre deux clés, sans compter les lettres doublées ou oubliées. */
export const typoDistance = (a: string, b: string) => editDistance(squash(a), squash(b))

/** Fautes tolérées selon la longueur : aucune sous 4 lettres, une jusqu'à 7, deux au-delà. */
export function allowedTypos(length: number): number {
  if (length < 4) return 0
  if (length < 8) return 1
  return 2
}

/**
 * Noms du catalogue (clé exacte) dont le singulier désigne autre chose :
 * « Pâtes » (spaghettis…) ≠ « pâte » (brisée, à pizza…). Ils ne sont
 * rapprochés que s'ils sont écrits au pluriel, sinon seulement proposés.
 */
const PLURAL_WITH_OWN_MEANING = new Set(['pates'])

/**
 * Le même ingrédient écrit autrement, retenu sans demander : accents,
 * ligature, casse, ponctuation, petits mots, singulier ou pluriel
 * (« oeufs » → « Œuf », « amande » → « Amandes »), sauf pour les noms de
 * `PLURAL_WITH_OWN_MEANING`, qui ne sont que proposés (`suggestIngredient`).
 */
export function findSameIngredient<T extends { name: string }>(
  name: string,
  catalog: readonly T[],
): T | undefined {
  const exact = exactKey(name)
  if (!exact) return undefined
  const key = ingredientKey(name)
  return (
    catalog.find((i) => exactKey(i.name) === exact) ??
    catalog.find(
      (i) => !PLURAL_WITH_OWN_MEANING.has(exactKey(i.name)) && ingredientKey(i.name) === key,
    )
  )
}

/**
 * Ingrédients du catalogue qui correspondent à ce qui est tapé, du plus
 * proche au plus lointain : même nom, début du nom, début d'un mot, contenu,
 * puis noms à une ou deux fautes près.
 */
export function matchIngredients<T extends { name: string }>(
  query: string,
  catalog: readonly T[],
  limit = 6,
): T[] {
  const q = ingredientKey(query)
  // Le pluriel n'est retiré qu'en fin de mot complet : « poireaux » doit trouver
  // « Poireau », mais « pois » tapé en cours ne doit pas perdre son « s » pour
  // la recherche par début de nom.
  const raw = normalizeText(query)
  if (!q && !raw) return []
  const scored: { item: T; rank: number }[] = []
  for (const item of catalog) {
    const key = ingredientKey(item.name)
    const text = normalizeText(item.name)
    let rank: number | null = null
    if (q && key === q) rank = 0
    else if (text.startsWith(raw) || (q && key.startsWith(q))) rank = 1
    else if (text.split(/[^\p{L}\p{N}]+/u).some((w) => w.startsWith(raw))) rank = 2
    else if (text.includes(raw)) rank = 3
    else {
      const typos = allowedTypos(q.length)
      if (typos > 0) {
        const distance = typoDistance(q, key)
        if (distance <= typos) rank = 3 + distance
      }
    }
    if (rank !== null) scored.push({ item, rank })
  }
  return scored
    .sort((a, b) => a.rank - b.rank || a.item.name.localeCompare(b.item.name, 'fr'))
    .slice(0, limit)
    .map((s) => s.item)
}

/**
 * Ingrédient proche à proposer (« Tu voulais dire… ? ») pour un nom absent du
 * catalogue : singulier ou pluriel près, ou à une ou deux fautes près.
 */
export function suggestIngredient<T extends { name: string }>(
  name: string,
  catalog: readonly T[],
): T | undefined {
  const q = ingredientKey(name)
  if (!q) return undefined
  const typos = allowedTypos(q.length)
  let best: { item: T; distance: number } | undefined
  for (const item of catalog) {
    const distance = typoDistance(q, ingredientKey(item.name))
    if (distance <= typos && (!best || distance < best.distance)) best = { item, distance }
  }
  return best?.item
}
