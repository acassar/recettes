import { describe, expect, it } from 'vitest'
import { formatAmount, recipeInputSchema, scaleForServings } from './recipe-api.js'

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
      name: null,
      quantity: 1,
      unit: 'kg',
      note: null,
      section: null,
      optional: false,
      replaceable: null,
      substituteIds: [],
    })
  })

  it('accepte un ingrédient hors catalogue, mais pas une ligne sans nom', () => {
    const base = { title: 'Houmous', servings: 4, course: 'entree' }
    const parsed = recipeInputSchema.parse({
      ...base,
      ingredients: [
        { name: ' Tahini ', replaceable: 'liste', substituteIds: ['x'] },
        { ingredientId: 'abc', name: 'ignoré' },
      ],
    })
    // Hors catalogue, pas de saison connue : rien à remplacer.
    expect(parsed.ingredients[0]).toMatchObject({ replaceable: null, substituteIds: [] })
    expect(parsed.ingredients.map((i) => [i.ingredientId, i.name])).toEqual([
      [null, 'Tahini'],
      ['abc', null],
    ])
    const result = recipeInputSchema.safeParse({ ...base, ingredients: [{ name: '  ' }] })
    expect(result.error?.issues[0]).toMatchObject({
      message: "Indique le nom de l'ingrédient",
      path: ['ingredients', 0, 'name'],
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
    expect(scaleForServings(200, 4, 6)).toBe(300)
    expect(scaleForServings(1, 4, 6)).toBe(1.5)
    expect(scaleForServings(75, 4, 3)).toBe(56)
    expect(scaleForServings(1, 4, 3)).toBe(0.8)
    expect(scaleForServings(330, 4, 5)).toBe(415)
  })

  it('affiche les quantités à la française', () => {
    expect(formatAmount(0.5)).toBe('½')
    expect(formatAmount(1.5)).toBe('1 ½')
    expect(formatAmount(0.8)).toBe('0,8')
    expect(formatAmount(1250)).toMatch(/^1\s250$/)
    expect(formatAmount(3)).toBe('3')
  })
})
