import { describe, expect, it } from 'vitest'
import { formatQuantity, recipeInputSchema, scaleQuantity } from './recipe-api.js'

describe('recipeInputSchema', () => {
  it('nettoie la saisie du formulaire', () => {
    const parsed = recipeInputSchema.parse({
      title: '  Velouté de potimarron ',
      description: '',
      servings: 4,
      prepMinutes: 15,
      cookMinutes: null,
      course: 'entree',
      steps: ['Couper', '  ', 'Cuire'],
      sourceUrl: '',
      ingredients: [{ ingredientId: 'abc', quantity: 1, unit: ' kg ', note: '' }],
      tags: ['Réconfort', 'réconfort', ' Sans four '],
    })
    expect(parsed).toMatchObject({
      title: 'Velouté de potimarron',
      description: null,
      cookMinutes: null,
      restMinutes: null,
      difficulty: null,
      steps: ['Couper', 'Cuire'],
      sourceUrl: null,
      tags: ['Réconfort', 'Sans four'],
    })
    expect(parsed.ingredients[0]).toEqual({
      ingredientId: 'abc',
      quantity: 1,
      unit: 'kg',
      note: null,
      section: null,
      optional: false,
    })
  })

  it('refuse un titre vide, des parts nulles et une adresse qui n’est pas du web', () => {
    const result = recipeInputSchema.safeParse({
      title: ' ',
      servings: 0,
      course: 'plat',
      sourceUrl: 'javascript:alert(1)',
    })
    expect(result.success).toBe(false)
    const messages = result.error?.issues.map((i) => i.message)
    expect(messages).toContain('Le titre est obligatoire')
    expect(messages).toContain('Au moins 1 part')
    expect(messages).toContain('Adresse web invalide')
  })
})

describe('portions', () => {
  it('met les quantités à l’échelle et arrondit joliment', () => {
    expect(scaleQuantity(200, 4, 6)).toBe(300)
    expect(scaleQuantity(1, 4, 6)).toBe(1.5)
    expect(scaleQuantity(75, 4, 3)).toBe(56)
    expect(scaleQuantity(1, 4, 3)).toBe(0.8)
    expect(scaleQuantity(330, 4, 5)).toBe(415)
  })

  it('affiche les quantités à la française', () => {
    expect(formatQuantity(0.5)).toBe('½')
    expect(formatQuantity(1.5)).toBe('1 ½')
    expect(formatQuantity(0.8)).toBe('0,8')
    expect(formatQuantity(1250)).toMatch(/^1\s250$/)
    expect(formatQuantity(3)).toBe('3')
  })
})
