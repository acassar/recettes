import { describe, expect, it } from 'vitest'
import {
  countActiveFilters,
  emptyFilters,
  filtersFromQuery,
  filtersToQuery,
  isoWeek,
  normalizeText,
  recipeOfTheWeek,
  recipePhotoUrl,
  searchRecipes,
  seasonalRecipes,
  textScore,
  type RecipeSummaryDto,
  type SearchFilters,
} from './search.js'

let n = 0
function recipe(overrides: Partial<RecipeSummaryDto>): RecipeSummaryDto {
  n++
  return {
    id: `r${n}`,
    title: `Recette ${n}`,
    commonTitle: null,
    description: null,
    photoUrl: null,
    course: 'plat',
    difficulty: 'facile',
    servings: 4,
    totalMinutes: 30,
    diet: 'vegan',
    seasonMonths: null,
    ingredients: [],
    tags: [],
    createdByMemberId: null,
    favoritedBy: [],
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    ...overrides,
  }
}

const ing = (id: string, name: string, optional = false) => ({
  id,
  name,
  optional,
  replaceable: null,
  substituteIds: [] as string[],
})

const gratin = recipe({
  id: 'gratin',
  title: 'Gratin de poireaux au comté',
  diet: 'vegetarien',
  seasonMonths: [9, 10, 11, 12, 1, 2, 3, 4],
  totalMinutes: 50,
  ingredients: [ing('poireau', 'Poireau'), ing('comte', 'Comté'), ing('lardons', 'Lardons', true)],
  createdByMemberId: 'bruno',
  favoritedBy: ['alice'],
  tags: ['Réconfort'],
  createdAt: '2026-12-03T10:00:00.000Z',
})
const tarte = recipe({
  id: 'tarte',
  title: 'Tarte aux fraises',
  course: 'dessert',
  diet: 'vegetarien',
  seasonMonths: [4, 5, 6, 7],
  totalMinutes: 90,
  difficulty: 'moyen',
  ingredients: [ing('fraise', 'Fraise'), ing('oeuf', 'Œuf')],
  createdByMemberId: 'alice',
  tags: ['Pour recevoir'],
  createdAt: '2026-12-05T10:00:00.000Z',
})
const potAuFeu = recipe({
  id: 'pot',
  title: 'Pot-au-feu de Chloé',
  diet: 'viande',
  seasonMonths: [10, 11, 12, 1, 2, 3],
  totalMinutes: 210,
  difficulty: null,
  ingredients: [ing('boeuf', 'Bœuf'), ing('poireau', 'Poireau'), ing('navet', 'Navet')],
  createdByMemberId: 'chloe',
  favoritedBy: ['bruno', 'alice'],
  description: 'Le plat du dimanche, avec beaucoup de légumes.',
  createdAt: '2026-11-20T10:00:00.000Z',
})
const pates = recipe({
  id: 'pates',
  title: 'Pâtes au pesto',
  diet: 'vegetarien',
  totalMinutes: 15,
  ingredients: [ing('pates', 'Pâtes'), ing('parmesan', 'Parmesan')],
  tags: ['Sans four'],
})
const saumon = recipe({
  id: 'saumon',
  title: 'Saumon en papillote',
  diet: 'poisson',
  totalMinutes: null,
  ingredients: [ing('saumon', 'Saumon'), ing('citron', 'Citron')],
})
const all = [gratin, tarte, potAuFeu, pates, saumon]

const filters = (f: Partial<SearchFilters>): SearchFilters => ({ ...emptyFilters(), ...f })
const ids = (list: RecipeSummaryDto[]) => list.map((r) => r.id)

describe('normalizeText', () => {
  it('ignore la casse, les accents et les ligatures', () => {
    expect(normalizeText('  Œufs Brouillés à la Crème ')).toBe('oeufs brouilles a la creme')
  })
})

describe('textScore et recherche libre', () => {
  it('trouve une recette renommée par le groupe sous ses deux noms', () => {
    const renamed = recipe({ title: 'La soupe de Mamie', commonTitle: 'Velouté de potimarron' })
    expect(textScore(renamed, 'mamie')).toBeGreaterThan(0)
    expect(textScore(renamed, 'velouté')).toBeGreaterThan(0)
  })

  it('cherche dans le titre, les ingrédients, les étiquettes et la description', () => {
    expect(ids(searchRecipes(all, filters({ q: 'poireau' }), 12))).toEqual(['gratin', 'pot'])
    expect(ids(searchRecipes(all, filters({ q: 'reconfort' }), 12))).toEqual(['gratin'])
    expect(ids(searchRecipes(all, filters({ q: 'dimanche' }), 12))).toEqual(['pot'])
    expect(ids(searchRecipes(all, filters({ q: 'oeuf' }), 12))).toEqual(['tarte'])
  })

  it('ignore les mots vides et les élisions', () => {
    expect(ids(searchRecipes(all, filters({ q: "gratin à l'poireau" }), 12))).toEqual(['gratin'])
    expect(ids(searchRecipes(all, filters({ q: 'pot au feu' }), 12))).toEqual(['pot'])
  })

  it('exige tous les mots', () => {
    expect(ids(searchRecipes(all, filters({ q: 'poireau comté' }), 12))).toEqual(['gratin'])
    expect(searchRecipes(all, filters({ q: 'poireau fraise' }), 12)).toEqual([])
  })

  it('classe le titre avant les ingrédients', () => {
    expect(textScore(gratin, 'poireaux')).toBeGreaterThan(textScore(potAuFeu, 'poireau'))
  })

  it('un texte vide garde tout', () => {
    expect(searchRecipes(all, filters({ q: '  ' }), 12)).toHaveLength(all.length)
  })
})

describe('filtres', () => {
  it('régime « au plus »', () => {
    expect(ids(searchRecipes(all, filters({ diet: 'vegetarien', sort: 'alpha' }), 12))).toEqual([
      'gratin',
      'pates',
      'tarte',
    ])
    expect(ids(searchRecipes(all, filters({ diet: 'poisson' }), 12))).toContain('saumon')
    expect(searchRecipes(all, filters({ diet: 'vegan' }), 12)).toEqual([])
  })

  it('saisons : maintenant, saison calendaire, intemporelle', () => {
    expect(ids(searchRecipes(all, filters({ seasons: ['maintenant'] }), 12))).toEqual([
      'gratin',
      'pot',
    ])
    expect(ids(searchRecipes(all, filters({ seasons: ['maintenant'] }), 6))).toEqual(['tarte'])
    expect(ids(searchRecipes(all, filters({ seasons: ['printemps'] }), 12))).toEqual([
      'gratin',
      'pot',
      'tarte',
    ])
    expect(
      ids(searchRecipes(all, filters({ seasons: ['intemporelle'], sort: 'alpha' }), 12)),
    ).toEqual(['pates', 'saumon'])
    expect(
      ids(searchRecipes(all, filters({ seasons: ['été', 'intemporelle'], sort: 'alpha' }), 12)),
    ).toEqual(['pates', 'saumon', 'tarte'])
  })

  it('temps total : les recettes sans temps sont écartées', () => {
    expect(ids(searchRecipes(all, filters({ time: 'express' }), 12))).toEqual(['pates'])
    expect(ids(searchRecipes(all, filters({ time: 'moyen', sort: 'rapides' }), 12))).toEqual([
      'pates',
      'gratin',
    ])
    expect(ids(searchRecipes(all, filters({ time: 'long', sort: 'rapides' }), 12))).toEqual([
      'tarte',
      'pot',
    ])
  })

  it('type de plat et difficulté', () => {
    expect(ids(searchRecipes(all, filters({ courses: ['dessert'] }), 12))).toEqual(['tarte'])
    expect(ids(searchRecipes(all, filters({ difficulties: ['moyen', 'difficile'] }), 12))).toEqual([
      'tarte',
    ])
  })

  it('ingrédients avec / sans (un ingrédient facultatif ne bloque pas)', () => {
    expect(ids(searchRecipes(all, filters({ withIngredients: ['poireau', 'navet'] }), 12))).toEqual(
      ['pot'],
    )
    expect(
      ids(searchRecipes(all, filters({ withoutIngredients: ['lardons', 'boeuf'] }), 12)),
    ).toContain('gratin')
    expect(ids(searchRecipes(all, filters({ withoutIngredients: ['boeuf'] }), 12))).not.toContain(
      'pot',
    )
  })

  it('ingrédients remplaçables : trouvés via leurs remplaçants, épargnés par « sans »', () => {
    const ratatouille = recipe({
      id: 'ratatouille',
      ingredients: [
        { ...ing('courgette', 'Courgette'), replaceable: 'liste', substituteIds: ['potiron'] },
        { ...ing('tomate', 'Tomate'), replaceable: 'saison' },
        ing('poivron', 'Poivron'),
      ],
    })
    const list = [ratatouille]
    expect(ids(searchRecipes(list, filters({ withIngredients: ['potiron'] }), 12))).toEqual([
      'ratatouille',
    ])
    expect(
      ids(searchRecipes(list, filters({ withoutIngredients: ['courgette', 'tomate'] }), 12)),
    ).toEqual(['ratatouille'])
    expect(
      ids(searchRecipes(list, filters({ withoutIngredients: ['courgette', 'potiron'] }), 12)),
    ).toEqual([])
    expect(ids(searchRecipes(list, filters({ withoutIngredients: ['poivron'] }), 12))).toEqual([])
  })

  it('étiquettes, ajoutée par, favoris', () => {
    expect(ids(searchRecipes(all, filters({ tags: ['réconfort'] }), 12))).toEqual(['gratin'])
    expect(ids(searchRecipes(all, filters({ addedBy: ['alice', 'chloe'] }), 12))).toEqual([
      'pot',
      'tarte',
    ])
    expect(ids(searchRecipes(all, filters({ favoriteOf: ['alice'] }), 12))).toEqual([
      'gratin',
      'pot',
    ])
  })

  it('compte les filtres actifs', () => {
    expect(countActiveFilters(emptyFilters())).toBe(0)
    expect(
      countActiveFilters(
        filters({ q: 'x', diet: 'vegan', seasons: ['hiver', 'été'], sort: 'alpha' }),
      ),
    ).toBe(3)
  })
})

describe('tri', () => {
  it('pertinence sans texte : de saison d’abord, puis alphabétique', () => {
    expect(ids(searchRecipes(all, emptyFilters(), 12)).slice(0, 2)).toEqual(['gratin', 'pot'])
  })
  it('plus récentes, plus rapides', () => {
    expect(ids(searchRecipes(all, filters({ sort: 'recentes' }), 12))[0]).toBe('tarte')
    expect(ids(searchRecipes(all, filters({ sort: 'rapides' }), 12)).at(-1)).toBe('saumon')
  })
})

describe('accueil', () => {
  it('recettes de saison du mois', () => {
    expect(ids(seasonalRecipes(all, 12))).toEqual(['gratin', 'pot'])
    expect(seasonalRecipes(all, 8)).toEqual([])
  })

  it('recette de la semaine : stable dans la semaine, avec ou sans photo', () => {
    const monday = new Date(2026, 11, 14)
    const sunday = new Date(2026, 11, 20)
    expect(recipeOfTheWeek(all, monday)).toBe(recipeOfTheWeek(all, sunday))
    const withPhoto = { ...pates, photoUrl: '/api/photos/x.webp' }
    // Trois semaines de suite : chaque recette passe une fois, photo ou non.
    const mixed = [gratin, withPhoto, tarte]
    const picks = [30, 37, 44].map((day) => recipeOfTheWeek(mixed, new Date(2026, 10, day)))
    expect(new Set(picks)).toEqual(new Set(mixed))
    expect(recipeOfTheWeek([], monday)).toBeNull()
    // Semaine à cheval sur deux années : même recette du lundi au dimanche.
    const pool = [gratin, tarte, potAuFeu, pates, saumon]
    expect(recipeOfTheWeek(pool, new Date(2026, 11, 28))).toBe(
      recipeOfTheWeek(pool, new Date(2027, 0, 3)),
    )
  })

  it('semaine ISO', () => {
    expect(isoWeek(new Date(2026, 0, 1))).toEqual({ year: 2026, week: 1 })
    expect(isoWeek(new Date(2026, 11, 19))).toEqual({ year: 2026, week: 51 })
    expect(isoWeek(new Date(2027, 0, 1))).toEqual({ year: 2026, week: 53 })
  })

  it('adresse de la photo', () => {
    expect(recipePhotoUrl('abc.webp')).toBe('/api/photos/abc.webp')
    expect(recipePhotoUrl(null)).toBeNull()
  })
})

describe('filtres dans l’adresse', () => {
  it('aller-retour', () => {
    const f = filters({
      q: 'poireau',
      diet: 'vegetarien',
      seasons: ['maintenant', 'été'],
      time: 'rapide',
      courses: ['plat', 'entree'],
      difficulties: ['facile'],
      withIngredients: ['a', 'b'],
      withoutIngredients: ['c'],
      tags: ['Sans four', 'Sel, poivre'],
      addedBy: ['m1'],
      favoriteOf: ['m2'],
      sort: 'rapides',
    })
    expect(filtersFromQuery(filtersToQuery(f))).toEqual(f)
  })

  it('omet les valeurs par défaut', () => {
    expect(filtersToQuery(emptyFilters())).toEqual({})
  })

  it('ignore les valeurs inconnues', () => {
    expect(
      filtersFromQuery({
        regime: 'carnivore',
        saison: ['hiver', 'lune'],
        tri: 'hasard',
        plat: 'dessert',
      }),
    ).toEqual(filters({ seasons: ['hiver'], courses: ['dessert'] }))
  })

  it('lit tous les paramètres répétés', () => {
    expect(filtersFromQuery({ plat: ['dessert', 'entree'], tag: ['a', 'a', ' '] })).toEqual(
      filters({ courses: ['dessert', 'entree'], tags: ['a'] }),
    )
  })
})
