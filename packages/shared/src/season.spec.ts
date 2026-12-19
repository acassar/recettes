import { describe, expect, it } from 'vitest'
import {
  YEAR_ROUND_MASK,
  currentMonth,
  isInSeason,
  isRecipeInSeason,
  lineSeasonMask,
  maskToMonths,
  monthRange,
  monthsToMask,
  recipeSeasonMask,
  seasonOfMonth,
} from './season.js'

describe('monthRange', () => {
  it('suit l’ordre des mois', () => {
    expect(monthRange(4, 6)).toEqual([4, 5, 6])
  })
  it('passe d’une année à l’autre', () => {
    expect(monthRange(10, 3)).toEqual([10, 11, 12, 1, 2, 3])
  })
  it('accepte un seul mois', () => {
    expect(monthRange(7, 7)).toEqual([7])
  })
})

describe('masques', () => {
  it('aller-retour mois ↔ masque', () => {
    expect(maskToMonths(monthsToMask([12, 1, 2]))).toEqual([1, 2, 12])
  })
  it('toute l’année vaut 12 bits', () => {
    expect(monthsToMask([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])).toBe(YEAR_ROUND_MASK)
  })
  it('refuse un mois invalide', () => {
    expect(() => monthsToMask([13])).toThrow(RangeError)
  })
})

describe('saisons', () => {
  it('donne la saison calendaire', () => {
    expect(seasonOfMonth(12)).toBe('hiver')
    expect(seasonOfMonth(4)).toBe('printemps')
    expect(seasonOfMonth(8)).toBe('été')
    expect(seasonOfMonth(10)).toBe('automne')
  })
  it('lit le mois courant', () => {
    expect(currentMonth(new Date(2026, 11, 19))).toBe(12)
  })
  it('un produit sans saison est toujours disponible', () => {
    expect(isInSeason({ seasonMask: null }, 7)).toBe(true)
  })
})

describe('saison d’une recette', () => {
  const tomate = { seasonMask: monthsToMask(monthRange(6, 9)) }
  const courgette = { seasonMask: monthsToMask(monthRange(6, 9)) }
  const poireau = { seasonMask: monthsToMask(monthRange(9, 4)) }
  const oignon = { seasonMask: YEAR_ROUND_MASK }
  const pates = { seasonMask: null }

  it('est l’intersection des produits frais', () => {
    expect(maskToMonths(recipeSeasonMask([tomate, poireau]) ?? 0)).toEqual([9])
  })
  it('ignore les basiques et l’épicerie', () => {
    expect(recipeSeasonMask([tomate, courgette, oignon, pates])).toBe(tomate.seasonMask)
  })
  it('est sans saison sans produit saisonnier', () => {
    expect(recipeSeasonMask([oignon, pates])).toBeNull()
    expect(isRecipeInSeason([oignon, pates], 1)).toBe(false)
  })
  it('dit si la recette est de saison', () => {
    expect(isRecipeInSeason([poireau, oignon], 12)).toBe(true)
    expect(isRecipeInSeason([tomate, oignon], 12)).toBe(false)
  })
})

describe('légumes remplaçables', () => {
  const tomate = { seasonMask: monthsToMask(monthRange(6, 9)) }
  const poireau = { seasonMask: monthsToMask(monthRange(9, 4)) }
  const asperge = { seasonMask: monthsToMask(monthRange(4, 6)) }
  const oignon = { seasonMask: YEAR_ROUND_MASK }

  it('« tout légume de saison » ne restreint plus la recette', () => {
    const recette = [{ ...tomate, replaceable: 'saison' as const }, poireau]
    expect(recipeSeasonMask(recette)).toBe(poireau.seasonMask)
  })
  it('une recette dont tout est remplaçable est de saison toute l’année', () => {
    const recette = [{ ...tomate, replaceable: 'saison' as const }, oignon]
    expect(recipeSeasonMask(recette)).toBe(YEAR_ROUND_MASK)
    expect(isRecipeInSeason(recette, 1)).toBe(true)
  })
  it('une liste de remplaçants ajoute leurs mois', () => {
    const ligne = {
      ...tomate,
      replaceable: 'liste' as const,
      substituteMasks: [poireau.seasonMask, asperge.seasonMask],
    }
    expect(lineSeasonMask(ligne)).toBe(YEAR_ROUND_MASK)
    expect(maskToMonths(recipeSeasonMask([ligne, asperge]) ?? 0)).toEqual([4, 5, 6])
  })
  it('un remplaçant sans saison vaut toute l’année', () => {
    const ligne = { ...tomate, replaceable: 'liste' as const, substituteMasks: [null] }
    expect(lineSeasonMask(ligne)).toBe(YEAR_ROUND_MASK)
  })
  it('une liste vide ne change rien', () => {
    const ligne = { ...tomate, replaceable: 'liste' as const, substituteMasks: [] }
    expect(recipeSeasonMask([ligne])).toBe(tomate.seasonMask)
  })
  it('ignore la marque sur un produit non saisonnier', () => {
    expect(recipeSeasonMask([{ ...oignon, replaceable: 'saison' as const }])).toBeNull()
  })
})
