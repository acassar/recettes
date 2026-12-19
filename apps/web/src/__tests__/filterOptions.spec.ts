import { describe, expect, it } from 'vitest'
import { emptyFilters, type SearchFilters } from '@recettes/shared'
import { activeOptions, filterSections, type FilterContext } from '@/utils/filterOptions'
import { group } from './helpers'

const ctx: FilterContext = {
  members: group.members,
  meId: 'm1',
  usedTags: ['Réconfort', 'sans four'],
  ingredientNames: new Map([['poireau', 'Poireau']]),
}
const f = (o: Partial<SearchFilters>): SearchFilters => ({ ...emptyFilters(), ...o })

describe('puces de filtres', () => {
  it('fusionne les étiquettes suggérées et utilisées, sans doublon ni régime', () => {
    const occasion = filterSections(ctx).find((s) => s.id === 'occasion')!
    const labels = occasion.options.map((o) => o.label)
    expect(labels).toContain('Réconfort')
    expect(labels.filter((l) => l.toLowerCase() === 'sans four')).toHaveLength(1)
    expect(labels).not.toContain('Sans gluten')
  })

  it('nomme les personnes, moi d’abord', () => {
    const people = filterSections(ctx).find((s) => s.id === 'personnes')!
    expect(people.options.map((o) => o.label)).toEqual([
      'Mes favoris',
      'Favoris de Diane',
      'Ajoutées par moi',
      'Ajoutée par Diane',
    ])
  })

  it('liste les filtres choisis et sait les retirer', () => {
    const filters = f({
      diet: 'vegan',
      seasons: ['maintenant'],
      withIngredients: ['poireau'],
      tags: ['Étiquette d’un lien partagé'],
    })
    const chips = activeOptions(filters, ctx)
    expect(chips.map((c) => c.label)).toEqual([
      'Vegan',
      'De saison maintenant',
      'Étiquette d’un lien partagé',
      'Avec poireau',
    ])
    expect(chips.reduce((acc, c) => c.toggle(acc), filters)).toEqual(emptyFilters())
  })
})
