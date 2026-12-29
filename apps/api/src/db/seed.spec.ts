import { eq } from 'drizzle-orm'
import { INGREDIENT_CATALOG, illustrationError } from '@recettes/shared'
import { openReadyDatabase, seedIllustrations, seedIngredientCatalog } from './database.js'
import { STARTER_ART } from './starter-art.js'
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

describe('Dessins de départ', () => {
  it('couvrent tout le catalogue, dans le format accepté par l’API', () => {
    expect(Object.keys(STARTER_ART).sort()).toEqual(INGREDIENT_CATALOG.map((i) => i.name).sort())
    const refused = Object.entries(STARTER_ART).filter(([, svg]) => illustrationError(svg))
    expect(refused.map(([name]) => name)).toEqual([])
  })

  it('arrivent dans une base existante sans toucher aux dessins des groupes', () => {
    const db = openReadyDatabase(':memory:')
    const art = (name: string) =>
      db.select().from(ingredients).where(eq(ingredients.name, name)).get()?.illustration
    // Base d'avant les dessins de départ, avec une icône déjà ajoutée par l'API.
    db.update(ingredients).set({ illustration: null }).run()
    db.update(ingredients).set({ illustration: 'à nous' }).where(eq(ingredients.name, 'Ail')).run()
    db.update(seededIngredients).set({ illustrated: false }).run()

    expect(seedIllustrations(db)).toBe(INGREDIENT_CATALOG.length - 1)
    expect(art('Ail')).toBe('à nous')
    expect(art('Tomate')).toBe(STARTER_ART.Tomate)

    // Retirée ensuite : elle ne revient pas au redémarrage.
    db.update(ingredients).set({ illustration: null }).where(eq(ingredients.name, 'Tomate')).run()
    expect(seedIllustrations(db)).toBe(0)
    expect(art('Tomate')).toBeNull()
  })
})
