import { describe, expect, it } from 'vitest'
import {
  editDistance,
  findSameIngredient,
  ingredientKey,
  matchIngredients,
  suggestIngredient,
} from './ingredient-match.js'
import { INGREDIENT_CATALOG } from './ingredients.js'

const names = (list: { name: string }[]) => list.map((i) => i.name)

describe('reconnaissance des ingrédients', () => {
  it('ignore accents, ligatures, casse, pluriel et petits mots', () => {
    expect(ingredientKey('Œuf')).toBe('oeuf')
    expect(ingredientKey('OEUFS')).toBe('oeuf')
    expect(ingredientKey('Pommes de terre')).toBe(ingredientKey('Pomme de terre'))
    expect(ingredientKey('  épinards ')).toBe(ingredientKey('Épinard'))
    expect(ingredientKey('Poireaux')).toBe('poireau')
  })

  it('retrouve le même ingrédient écrit autrement', () => {
    expect(findSameIngredient('Oeuf', INGREDIENT_CATALOG)?.name).toBe('Œuf')
    expect(findSameIngredient('oeufs', INGREDIENT_CATALOG)?.name).toBe('Œuf')
    expect(findSameIngredient('boeuf', INGREDIENT_CATALOG)?.name).toBe('Bœuf')
    expect(findSameIngredient('celeri rave', INGREDIENT_CATALOG)?.name).toBe('Céleri-rave')
    expect(findSameIngredient('pommes de terres', INGREDIENT_CATALOG)?.name).toBe('Pomme de terre')
    expect(findSameIngredient('Tahini', INGREDIENT_CATALOG)).toBeUndefined()
    // Singulier tapé, pluriel au catalogue : pas d'office (pâte brisée ≠ pâtes).
    expect(findSameIngredient('Pâte', INGREDIENT_CATALOG)).toBeUndefined()
    expect(findSameIngredient('pates', INGREDIENT_CATALOG)?.name).toBe('Pâtes')
    // Pluriel au catalogue, singulier tapé (et l'inverse) : reconnu.
    expect(findSameIngredient('Amande', INGREDIENT_CATALOG)?.name).toBe('Amandes')
    expect(findSameIngredient('pois chiche', INGREDIENT_CATALOG)?.name).toBe('Pois chiches')
    expect(findSameIngredient('Lentille corail', INGREDIENT_CATALOG)?.name).toBe('Lentilles corail')
    expect(findSameIngredient('petits pois', INGREDIENT_CATALOG)?.name).toBe('Petit pois')
    expect(findSameIngredient('  ', INGREDIENT_CATALOG)).toBeUndefined()
  })

  it('classe les propositions du plus proche au plus lointain', () => {
    expect(names(matchIngredients('oeuf', INGREDIENT_CATALOG))[0]).toBe('Œuf')
    expect(names(matchIngredients('echa', INGREDIENT_CATALOG))).toEqual(['Échalote'])
    expect(names(matchIngredients('terre', INGREDIENT_CATALOG))).toContain('Pomme de terre')
    expect(names(matchIngredients('tomatte', INGREDIENT_CATALOG))[0]).toBe('Tomate')
    expect(names(matchIngredients('courgete', INGREDIENT_CATALOG))[0]).toBe('Courgette')
    expect(matchIngredients('de', INGREDIENT_CATALOG).length).toBeLessThan(7)
  })

  it('propose un nom proche, sans en inventer pour les mots courts', () => {
    expect(suggestIngredient('Carrote', INGREDIENT_CATALOG)?.name).toBe('Carotte')
    expect(suggestIngredient('Basillic', INGREDIENT_CATALOG)?.name).toBe('Basilic')
    expect(suggestIngredient('Pâte', INGREDIENT_CATALOG)?.name).toBe('Pâtes')
    expect(suggestIngredient('Rix', INGREDIENT_CATALOG)).toBeUndefined()
    expect(suggestIngredient('Tahini', INGREDIENT_CATALOG)).toBeUndefined()
  })

  it('compte une inversion de deux lettres comme une seule faute', () => {
    expect(editDistance('carotte', 'caortte')).toBe(1)
    expect(editDistance('chat', 'chien')).toBe(3)
  })
})
