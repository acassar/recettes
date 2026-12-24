import { eq } from 'drizzle-orm'
import { openReadyDatabase, seedIngredientCatalog } from './database.js'
import { ingredients, seededIngredients } from './schema.js'

describe('Catalogue de départ', () => {
  it('ne fait pas revenir un ingrédient renommé ou supprimé', () => {
    const db = openReadyDatabase(':memory:')
    const before = db.select().from(ingredients).all().length
    db.update(ingredients)
      .set({ name: 'Courge potimarron' })
      .where(eq(ingredients.name, 'Potimarron'))
      .run()
    db.delete(ingredients).where(eq(ingredients.name, 'Navet')).run()

    expect(seedIngredientCatalog(db)).toBe(0)
    const names = db
      .select()
      .from(ingredients)
      .all()
      .map((i) => i.name)
    expect(names).toHaveLength(before - 1)
    expect(names).toContain('Courge potimarron')
    expect(names).not.toContain('Potimarron')
    expect(names).not.toContain('Navet')
  })

  it('reprend une base d’avant l’écran Catalogue sans rien écraser', () => {
    const db = openReadyDatabase(':memory:')
    db.delete(seededIngredients).run()
    db.update(ingredients).set({ category: 'fruit' }).where(eq(ingredients.name, 'Navet')).run()

    expect(seedIngredientCatalog(db)).toBe(0)
    const navet = db.select().from(ingredients).where(eq(ingredients.name, 'Navet')).get()
    expect(navet?.category).toBe('fruit')
    expect(db.select().from(seededIngredients).all().length).toBeGreaterThan(100)
  })
})
