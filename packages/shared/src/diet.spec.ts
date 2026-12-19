import { describe, expect, it } from 'vitest'
import { isVegetarian, recipeDiet } from './diet.js'

describe('recipeDiet', () => {
  it('une recette sans ingrédient est vegan', () => {
    expect(recipeDiet([])).toBe('vegan')
  })
  it('prend le régime le moins strict', () => {
    expect(recipeDiet([{ diet: 'vegan' }, { diet: 'vegetarien' }])).toBe('vegetarien')
    expect(recipeDiet([{ diet: 'poisson' }, { diet: 'vegetarien' }])).toBe('poisson')
    expect(recipeDiet([{ diet: 'viande' }, { diet: 'poisson' }])).toBe('viande')
  })
  it('vegan et végétarien sont végétariens', () => {
    expect(isVegetarian('vegan')).toBe(true)
    expect(isVegetarian('vegetarien')).toBe(true)
    expect(isVegetarian('poisson')).toBe(false)
  })
})
