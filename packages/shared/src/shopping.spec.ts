import { describe, expect, it } from 'vitest'
import { addShoppingItemSchema, formatQuantity, scaleQuantity } from './shopping.js'

describe('scaleQuantity', () => {
  it('met la quantité à l’échelle des parts voulues', () => {
    expect(scaleQuantity(600, 4, 6)).toBe(900)
    expect(scaleQuantity(1, 3, 2)).toBe(0.67)
  })

  it('laisse une quantité absente telle quelle', () => {
    expect(scaleQuantity(null, 4, 8)).toBeNull()
  })

  it('ne divise pas par zéro', () => {
    expect(scaleQuantity(2, 0, 4)).toBe(2)
  })
})

describe('formatQuantity', () => {
  it('écrit les nombres à la française', () => {
    expect(formatQuantity(1.5, 'kg')).toBe('1,5 kg')
    expect(formatQuantity(6, null)).toBe('6')
    expect(formatQuantity(null, null)).toBe('')
  })
})

describe('addShoppingItemSchema', () => {
  it('nettoie et vérifie le nom', () => {
    expect(addShoppingItemSchema.parse({ label: '  Pain ' }).label).toBe('Pain')
    expect(addShoppingItemSchema.safeParse({ label: ' ' }).success).toBe(false)
  })
})
