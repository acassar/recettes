import { describe, expect, it } from 'vitest'
import { INGREDIENT_CATALOG } from './ingredients.js'
import { isInSeason } from './season.js'

const byName = (name: string) => {
  const found = INGREDIENT_CATALOG.find((i) => i.name === name)
  if (!found) throw new Error(`${name} absent du catalogue`)
  return found
}

describe('catalogue des ingrédients', () => {
  it('n’a pas de doublon', () => {
    const names = INGREDIENT_CATALOG.map((i) => i.name.toLowerCase())
    expect(new Set(names).size).toBe(names.length)
  })
  it('donne une saison à chaque fruit, légume et herbe', () => {
    const mismatches = INGREDIENT_CATALOG.filter(
      (i) => ['legume', 'fruit', 'herbe'].includes(i.category) !== (i.seasonMask !== null),
    )
    expect(mismatches).toEqual([])
  })
  it('suit le calendrier de France métropolitaine', () => {
    expect(isInSeason(byName('Poireau'), 12)).toBe(true)
    expect(isInSeason(byName('Tomate'), 12)).toBe(false)
    expect(isInSeason(byName('Tomate'), 8)).toBe(true)
    expect(isInSeason(byName('Asperge'), 5)).toBe(true)
  })
})
