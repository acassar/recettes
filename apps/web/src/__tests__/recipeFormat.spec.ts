import { describe, expect, it } from 'vitest'
import type { IngredientDto } from '@recettes/shared'
import {
  anySeasonalLabel,
  formatMinutes,
  isSeasonalNow,
  seasonRanges,
  substituteSuggestions,
} from '@/recipes/format'

describe('affichage des recettes', () => {
  it('écrit les durées simplement', () => {
    expect(formatMinutes(35)).toBe('35 min')
    expect(formatMinutes(60)).toBe('1 h')
    expect(formatMinutes(75)).toBe('1 h 15')
    expect(formatMinutes(125)).toBe('2 h 05')
  })

  it('résume la saison en plages, même à cheval sur deux années', () => {
    expect(seasonRanges([10, 11, 12, 1])).toBe('oct. → janv.')
    expect(seasonRanges([3, 4, 5, 9, 10])).toBe('mars → mai, sept. → oct.')
    expect(seasonRanges([6])).toBe('juin')
  })

  it('ne met en avant que les produits frais de saison', () => {
    expect(isSeasonalNow({ seasonMonths: [11, 12, 1] }, 12)).toBe(true)
    expect(isSeasonalNow({ seasonMonths: [6, 7] }, 12)).toBe(false)
    expect(isSeasonalNow({ seasonMonths: null }, 12)).toBe(false)
    expect(isSeasonalNow({ seasonMonths: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] }, 12)).toBe(false)
  })

  it('nomme le remplacement « tout produit de saison »', () => {
    expect(anySeasonalLabel('legume')).toBe('tout autre légume de saison')
    expect(anySeasonalLabel('herbe')).toBe('toute autre herbe de saison')
  })

  it('propose des remplaçants qui comblent les mois manquants', () => {
    const produce = (id: string, category: IngredientDto['category'], months: number[] | null) =>
      ({ id, name: id, category, diet: 'vegan', seasonMonths: months }) as IngredientDto
    const tomate = produce('tomate', 'legume', [6, 7, 8, 9])
    const catalog = [
      tomate,
      produce('courgette', 'legume', [6, 7, 8, 9]),
      produce('potiron', 'legume', [9, 10, 11, 12, 1]),
      produce('poireau', 'legume', [9, 10, 11, 12, 1, 2, 3, 4]),
      produce('fraise', 'fruit', [5, 6, 7]),
      produce('oignon', 'legume', null),
    ]
    expect(substituteSuggestions(tomate, catalog).map((i) => i.id)).toEqual(['poireau', 'potiron'])
    expect(
      substituteSuggestions(tomate, catalog, { exclude: ['poireau'] }).map((i) => i.id),
    ).toEqual(['potiron'])
    expect(substituteSuggestions(tomate, catalog, { month: 7 }).map((i) => i.id)).toEqual([
      'courgette',
    ])
  })
})
