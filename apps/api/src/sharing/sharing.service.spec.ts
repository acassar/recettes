import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common'
import { eq } from 'drizzle-orm'
import { loadConfig, type AppConfig } from '../config.js'
import { openReadyDatabase, type Db } from '../db/database.js'
import {
  favorites,
  ingredients,
  recipeGroups,
  recipeIngredients,
  recipeTags,
  recipes,
  shoppingListRecipes,
  shoppingLists,
  tags,
} from '../db/schema.js'
import { GroupsService, type GroupRow } from '../groups/groups.service.js'
import { SharingService } from './sharing.service.js'

/** Recette minimale telle que la crée le module recettes : avec la ligne de son groupe. */
function insertRecipe(db: Db, group: GroupRow, extra: Partial<typeof recipes.$inferInsert> = {}) {
  const recipe = db
    .insert(recipes)
    .values({
      title: 'Velouté de potimarron',
      steps: ['Couper', 'Cuire'],
      ownerGroupId: group.id,
      ...extra,
    })
    .returning()
    .get()
  db.insert(recipeGroups).values({ recipeId: recipe.id, groupId: group.id }).run()
  return recipe
}

describe('SharingService', () => {
  let db: Db
  let groupsService: GroupsService
  let sharing: SharingService
  let config: AppConfig
  let nous: GroupRow
  let famille: GroupRow

  beforeEach(() => {
    db = openReadyDatabase(':memory:')
    const dataDir = mkdtempSync(join(tmpdir(), 'recettes-sharing-'))
    config = loadConfig({ DATA_DIR: dataDir })
    groupsService = new GroupsService(db)
    sharing = new SharingService(db, config, groupsService)
    nous = groupsService.createGroup('Nous deux')
    famille = groupsService.createGroup('Famille')
  })

  const titles = (group: GroupRow) =>
    db
      .select({ id: recipes.id, title: recipes.title })
      .from(recipes)
      .innerJoin(recipeGroups, eq(recipeGroups.recipeId, recipes.id))
      .where(eq(recipeGroups.groupId, group.id))
      .all()

  it('partage la même recette avec un autre groupe', () => {
    const recipe = insertRecipe(db, nous)
    const sent = sharing.send(nous, recipe.id, { targetToken: famille.token, mode: 'share' })
    expect(sent).toEqual({
      mode: 'share',
      recipeId: recipe.id,
      groupId: famille.id,
      groupName: 'Famille',
    })
    expect(titles(famille).map((r) => r.id)).toEqual([recipe.id])
    expect(sharing.links(famille, recipe.id).groups).toEqual([
      { id: nous.id, name: 'Nous deux', isOwner: true },
      { id: famille.id, name: 'Famille', isOwner: false },
    ])
    expect(() =>
      sharing.send(nous, recipe.id, { targetToken: famille.token, mode: 'share' }),
    ).toThrow(ConflictException)
  })

  it('copie une recette avec ses ingrédients et étiquettes, en version indépendante', () => {
    const recipe = insertRecipe(db, nous)
    const [potimarron] = db.select().from(ingredients).limit(1).all()
    db.insert(recipeIngredients)
      .values({ recipeId: recipe.id, ingredientId: potimarron!.id, position: 0, quantity: 1 })
      .run()
    const tag = db.insert(tags).values({ name: 'Sans four' }).returning().get()
    db.insert(recipeTags).values({ recipeId: recipe.id, tagId: tag.id }).run()
    const diane = groupsService.addMember(famille, 'Diane')

    const sent = sharing.send(nous, recipe.id, {
      targetToken: famille.token,
      mode: 'copy',
      targetMemberId: diane.id,
    })
    expect(sent.recipeId).not.toBe(recipe.id)
    const copy = db.select().from(recipes).where(eq(recipes.id, sent.recipeId)).get()!
    expect(copy).toMatchObject({
      title: recipe.title,
      steps: recipe.steps,
      ownerGroupId: famille.id,
      copiedFromRecipeId: recipe.id,
      createdByMemberId: diane.id,
    })
    expect(
      db.select().from(recipeIngredients).where(eq(recipeIngredients.recipeId, copy.id)).all(),
    ).toHaveLength(1)
    expect(db.select().from(recipeTags).where(eq(recipeTags.recipeId, copy.id)).all()).toHaveLength(
      1,
    )
    expect(sharing.links(famille, copy.id).groups).toHaveLength(1)
    // L'original reste seul dans son groupe.
    expect(sharing.links(nous, recipe.id).groups).toHaveLength(1)
  })

  it('donne à la copie son propre fichier photo', () => {
    mkdirSync(config.photosDir, { recursive: true })
    writeFileSync(join(config.photosDir, 'a.webp'), 'photo')
    const recipe = insertRecipe(db, nous, { photoPath: 'a.webp' })
    const sent = sharing.send(nous, recipe.id, { targetToken: famille.token, mode: 'copy' })
    const copy = db.select().from(recipes).where(eq(recipes.id, sent.recipeId)).get()!
    expect(copy.photoPath).toMatch(/\.webp$/)
    expect(copy.photoPath).not.toBe('a.webp')
    expect(readFileSync(join(config.photosDir, copy.photoPath!), 'utf8')).toBe('photo')

    const missing = insertRecipe(db, nous, { photoPath: 'disparue.webp' })
    const sent2 = sharing.send(nous, missing.id, { targetToken: famille.token, mode: 'copy' })
    expect(
      db.select().from(recipes).where(eq(recipes.id, sent2.recipeId)).get()!.photoPath,
    ).toBeNull()
    expect(existsSync(join(config.photosDir, 'disparue.webp'))).toBe(false)
  })

  it('refuse les envois impossibles', () => {
    const recipe = insertRecipe(db, nous)
    expect(() => sharing.send(nous, recipe.id, { targetToken: 'faux', mode: 'copy' })).toThrow(
      NotFoundException,
    )
    expect(() => sharing.send(nous, recipe.id, { targetToken: nous.token, mode: 'share' })).toThrow(
      BadRequestException,
    )
    // Recette d'un autre groupe, ou à la corbeille : introuvable.
    expect(() =>
      sharing.send(famille, recipe.id, { targetToken: nous.token, mode: 'copy' }),
    ).toThrow(NotFoundException)
    const deleted = insertRecipe(db, nous, { deletedAt: new Date() })
    expect(() => sharing.links(nous, deleted.id)).toThrow(NotFoundException)
  })

  it('délie depuis le groupe d’origine : il garde la recette, les autres passent sur une copie', () => {
    const adrien = groupsService.addMember(nous, 'Adrien')
    const recipe = insertRecipe(db, nous, { createdByMemberId: adrien.id })
    sharing.send(nous, recipe.id, { targetToken: famille.token, mode: 'share' })
    const tata = groupsService.addMember(famille, 'Tata')
    db.insert(favorites)
      .values([
        { memberId: adrien.id, recipeId: recipe.id },
        { memberId: tata.id, recipeId: recipe.id },
      ])
      .run()
    const list = db
      .insert(shoppingLists)
      .values({ groupId: famille.id, name: 'Samedi' })
      .returning()
      .get()
    db.insert(shoppingListRecipes)
      .values({ listId: list.id, recipeId: recipe.id, servings: 4 })
      .run()

    expect(sharing.unlink(nous, recipe.id)).toEqual({ recipeId: recipe.id })
    expect(titles(nous).map((r) => r.id)).toEqual([recipe.id])
    const [familyCopy] = titles(famille)
    expect(familyCopy!.id).not.toBe(recipe.id)
    const copy = db.select().from(recipes).where(eq(recipes.id, familyCopy!.id)).get()!
    // La copie garde l'auteur et la date : c'est la même recette, séparée.
    expect(copy).toMatchObject({
      ownerGroupId: famille.id,
      copiedFromRecipeId: recipe.id,
      createdByMemberId: adrien.id,
      createdAt: recipe.createdAt,
    })

    const favs = db.select().from(favorites).all()
    expect(favs.find((f) => f.memberId === adrien.id)?.recipeId).toBe(recipe.id)
    expect(favs.find((f) => f.memberId === tata.id)?.recipeId).toBe(copy.id)
    expect(db.select().from(shoppingListRecipes).get()!.recipeId).toBe(copy.id)

    expect(() => sharing.unlink(famille, copy.id)).toThrow(BadRequestException)
  })

  it('délie depuis un groupe invité : il passe seul sur une copie', () => {
    const amis = groupsService.createGroup('Amis')
    const recipe = insertRecipe(db, nous)
    sharing.send(nous, recipe.id, { targetToken: famille.token, mode: 'share' })
    sharing.send(nous, recipe.id, { targetToken: amis.token, mode: 'share' })

    const { recipeId } = sharing.unlink(famille, recipe.id)
    expect(recipeId).not.toBe(recipe.id)
    expect(titles(famille).map((r) => r.id)).toEqual([recipeId])
    expect(sharing.links(nous, recipe.id).groups.map((g) => g.name)).toEqual(['Nous deux', 'Amis'])
    expect(sharing.links(famille, recipeId).groups).toEqual([
      { id: famille.id, name: 'Famille', isOwner: true },
    ])
  })
})
