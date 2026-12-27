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
  recipeNotes,
  recipeTags,
  recipes,
  shoppingListItemRecipes,
  shoppingListItems,
  shoppingListRecipes,
  shoppingLists,
  tags,
} from '../db/schema.js'
import { GroupsService, type GroupRow } from '../groups/groups.service.js'
import type { ShoppingGateway } from '../shopping/shopping.gateway.js'
import { ShoppingService } from '../shopping/shopping.service.js'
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
  let club: GroupRow
  const broadcastList = vi.fn<ShoppingGateway['broadcastList']>()

  beforeEach(() => {
    broadcastList.mockClear()
    db = openReadyDatabase(':memory:')
    const dataDir = mkdtempSync(join(tmpdir(), 'recettes-sharing-'))
    config = loadConfig({ DATA_DIR: dataDir })
    groupsService = new GroupsService(db)
    sharing = new SharingService(db, config, groupsService, new ShoppingService(db), {
      broadcastList,
    } as unknown as ShoppingGateway)
    nous = groupsService.createGroup('Maison')
    club = groupsService.createGroup('Club')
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
    const sent = sharing.send(nous, recipe.id, { targetToken: club.token, mode: 'share' })
    expect(sent).toEqual({
      mode: 'share',
      recipeId: recipe.id,
      groupId: club.id,
      groupName: 'Club',
    })
    expect(titles(club).map((r) => r.id)).toEqual([recipe.id])
    expect(sharing.links(club, recipe.id).groups).toEqual([
      { id: nous.id, name: 'Maison', isOwner: true },
      { id: club.id, name: 'Club', isOwner: false },
    ])
    expect(() => sharing.send(nous, recipe.id, { targetToken: club.token, mode: 'share' })).toThrow(
      ConflictException,
    )
  })

  it('copie une recette avec ses ingrédients et étiquettes, en version indépendante', () => {
    const recipe = insertRecipe(db, nous)
    const [potimarron] = db.select().from(ingredients).limit(1).all()
    db.insert(recipeIngredients)
      .values({ recipeId: recipe.id, ingredientId: potimarron!.id, position: 0, quantity: 1 })
      .run()
    const tag = db.insert(tags).values({ name: 'Sans four' }).returning().get()
    db.insert(recipeTags).values({ recipeId: recipe.id, tagId: tag.id }).run()
    const bruno = groupsService.addMember(club, 'Bruno')

    const sent = sharing.send(nous, recipe.id, {
      targetToken: club.token,
      mode: 'copy',
      targetMemberId: bruno.id,
    })
    expect(sent.recipeId).not.toBe(recipe.id)
    const copy = db.select().from(recipes).where(eq(recipes.id, sent.recipeId)).get()!
    expect(copy).toMatchObject({
      title: recipe.title,
      steps: recipe.steps,
      ownerGroupId: club.id,
      copiedFromRecipeId: recipe.id,
      createdByMemberId: bruno.id,
    })
    expect(
      db.select().from(recipeIngredients).where(eq(recipeIngredients.recipeId, copy.id)).all(),
    ).toHaveLength(1)
    expect(db.select().from(recipeTags).where(eq(recipeTags.recipeId, copy.id)).all()).toHaveLength(
      1,
    )
    expect(sharing.links(club, copy.id).groups).toHaveLength(1)
    // L'original reste seul dans son groupe.
    expect(sharing.links(nous, recipe.id).groups).toHaveLength(1)
  })

  it('donne à la copie son propre fichier photo', () => {
    mkdirSync(config.photosDir, { recursive: true })
    writeFileSync(join(config.photosDir, 'a.webp'), 'photo')
    const recipe = insertRecipe(db, nous, { photoPath: 'a.webp' })
    const sent = sharing.send(nous, recipe.id, { targetToken: club.token, mode: 'copy' })
    const copy = db.select().from(recipes).where(eq(recipes.id, sent.recipeId)).get()!
    expect(copy.photoPath).toMatch(/\.webp$/)
    expect(copy.photoPath).not.toBe('a.webp')
    expect(readFileSync(join(config.photosDir, copy.photoPath!), 'utf8')).toBe('photo')

    const missing = insertRecipe(db, nous, { photoPath: 'disparue.webp' })
    const sent2 = sharing.send(nous, missing.id, { targetToken: club.token, mode: 'copy' })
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
    expect(() => sharing.send(club, recipe.id, { targetToken: nous.token, mode: 'copy' })).toThrow(
      NotFoundException,
    )
    const deleted = insertRecipe(db, nous, { deletedAt: new Date() })
    expect(() => sharing.links(nous, deleted.id)).toThrow(NotFoundException)
  })

  it('délie depuis le groupe d’origine : il garde la recette, les autres passent sur une copie', () => {
    const alice = groupsService.addMember(nous, 'Alice')
    const recipe = insertRecipe(db, nous, { createdByMemberId: alice.id })
    sharing.send(nous, recipe.id, { targetToken: club.token, mode: 'share' })
    const david = groupsService.addMember(club, 'David')
    db.insert(favorites)
      .values([
        { memberId: alice.id, recipeId: recipe.id },
        { memberId: david.id, recipeId: recipe.id },
      ])
      .run()
    const list = db
      .insert(shoppingLists)
      .values({ groupId: club.id, name: 'Samedi' })
      .returning()
      .get()
    db.insert(shoppingListRecipes)
      .values({ listId: list.id, recipeId: recipe.id, servings: 4 })
      .run()
    const item = db
      .insert(shoppingListItems)
      .values({ listId: list.id, label: 'Potimarron', position: 0 })
      .returning()
      .get()
    db.insert(shoppingListItemRecipes).values({ itemId: item.id, recipeId: recipe.id }).run()

    expect(sharing.unlink(nous, recipe.id)).toEqual({ recipeId: recipe.id })
    expect(titles(nous).map((r) => r.id)).toEqual([recipe.id])
    const [clubCopy] = titles(club)
    expect(clubCopy!.id).not.toBe(recipe.id)
    const copy = db.select().from(recipes).where(eq(recipes.id, clubCopy!.id)).get()!
    // La copie garde l'auteur et la date : c'est la même recette, séparée.
    expect(copy).toMatchObject({
      ownerGroupId: club.id,
      copiedFromRecipeId: recipe.id,
      createdByMemberId: alice.id,
      createdAt: recipe.createdAt,
    })

    const favs = db.select().from(favorites).all()
    expect(favs.find((f) => f.memberId === alice.id)?.recipeId).toBe(recipe.id)
    expect(favs.find((f) => f.memberId === david.id)?.recipeId).toBe(copy.id)
    expect(db.select().from(shoppingListRecipes).get()!.recipeId).toBe(copy.id)
    expect(db.select().from(shoppingListItemRecipes).get()!.recipeId).toBe(copy.id)

    expect(() => sharing.unlink(club, copy.id)).toThrow(BadRequestException)
  })

  it('délie depuis un groupe invité : il passe seul sur une copie', () => {
    const amis = groupsService.createGroup('Amis')
    const recipe = insertRecipe(db, nous)
    sharing.send(nous, recipe.id, { targetToken: club.token, mode: 'share' })
    sharing.send(nous, recipe.id, { targetToken: amis.token, mode: 'share' })

    const { recipeId } = sharing.unlink(club, recipe.id)
    expect(recipeId).not.toBe(recipe.id)
    expect(titles(club).map((r) => r.id)).toEqual([recipeId])
    expect(sharing.links(nous, recipe.id).groups.map((g) => g.name)).toEqual(['Maison', 'Amis'])
    expect(sharing.links(club, recipeId).groups).toEqual([
      { id: club.id, name: 'Club', isOwner: true },
    ])
  })

  it('garde le nom propre à chaque groupe en déliant, sans l’envoyer avec une copie', () => {
    const recipe = insertRecipe(db, nous)
    sharing.send(nous, recipe.id, { targetToken: club.token, mode: 'share' })
    db.update(recipeGroups)
      .set({ title: 'La soupe du club' })
      .where(eq(recipeGroups.groupId, club.id))
      .run()

    const amis = groupsService.createGroup('Amis')
    sharing.send(club, recipe.id, { targetToken: amis.token, mode: 'copy' })
    expect(titles(amis).map((r) => r.title)).toEqual(['Velouté de potimarron'])

    const { recipeId } = sharing.unlink(club, recipe.id)
    expect(titles(club)).toEqual([{ id: recipeId, title: 'La soupe du club' }])
    expect(titles(nous)).toEqual([{ id: recipe.id, title: 'Velouté de potimarron' }])
    // Plus qu'un groupe de chaque côté : un seul nom suffit.
    expect(
      db
        .select()
        .from(recipeGroups)
        .all()
        .every((l) => l.title === null),
    ).toBe(true)
  })

  describe('supprimer dans un groupe seulement', () => {
    /** Partage daté : l'ordre de réception ne dépend pas de la vitesse du test. */
    function share(recipeId: string, target: GroupRow, receivedAt: number) {
      sharing.send(nous, recipeId, { targetToken: target.token, mode: 'share' })
      db.update(recipeGroups)
        .set({ createdAt: new Date(receivedAt) })
        .where(eq(recipeGroups.groupId, target.id))
        .run()
    }
    const row = (id: string) => db.select().from(recipes).where(eq(recipes.id, id)).get()!

    it('laisse la recette aux autres et la confie au premier groupe qui l’a reçue', () => {
      const alice = groupsService.addMember(nous, 'Alice')
      const david = groupsService.addMember(club, 'David')
      const amis = groupsService.createGroup('Amis')
      const recipe = insertRecipe(db, nous, { createdByMemberId: alice.id })
      share(recipe.id, amis, 2000)
      share(recipe.id, club, 1000)
      db.insert(favorites)
        .values([
          { memberId: alice.id, recipeId: recipe.id },
          { memberId: david.id, recipeId: recipe.id },
        ])
        .run()
      db.insert(recipeNotes)
        .values({ recipeId: recipe.id, memberId: alice.id, text: 'Avec de la muscade' })
        .run()

      sharing.leave(nous, recipe.id, alice.id)

      // Même recette, inchangée, toujours liée entre les groupes restants.
      expect(row(recipe.id)).toEqual({ ...recipe, ownerGroupId: club.id })
      expect(sharing.links(amis, recipe.id).groups).toEqual([
        { id: club.id, name: 'Club', isOwner: true },
        { id: amis.id, name: 'Amis', isOwner: false },
      ])

      const [mine] = titles(nous)
      expect(mine!.id).not.toBe(recipe.id)
      expect(row(mine!.id)).toMatchObject({
        ownerGroupId: nous.id,
        createdByMemberId: alice.id,
        updatedByMemberId: alice.id,
        deletedAt: expect.any(Date),
      })
      const notesOf = (id: string) =>
        db.select().from(recipeNotes).where(eq(recipeNotes.recipeId, id)).all()
      expect(notesOf(recipe.id)).toHaveLength(1)
      expect(notesOf(mine!.id)).toMatchObject([{ text: 'Avec de la muscade', memberId: alice.id }])
      const favs = db.select().from(favorites).all()
      expect(favs.find((f) => f.memberId === alice.id)?.recipeId).toBe(mine!.id)
      expect(favs.find((f) => f.memberId === david.id)?.recipeId).toBe(recipe.id)
    })

    it('prévient les listes de courses ouvertes du nouvel id', () => {
      const recipe = insertRecipe(db, nous)
      share(recipe.id, club, 1000)
      for (const [group, archivedAt] of [
        [nous, null],
        [nous, new Date()],
        [club, null],
      ] as const) {
        const list = db
          .insert(shoppingLists)
          .values({ groupId: group.id, name: 'Courses', archivedAt })
          .returning()
          .get()
        db.insert(shoppingListRecipes)
          .values({ listId: list.id, recipeId: recipe.id, servings: 4 })
          .run()
      }
      sharing.leave(nous, recipe.id, undefined)
      const mine = titles(nous)[0]!.id
      expect(broadcastList).toHaveBeenCalledExactlyOnceWith(
        nous.id,
        expect.objectContaining({ recipes: [expect.objectContaining({ recipeId: mine })] }),
      )
    })

    it('ne change pas de propriétaire quand un groupe invité la supprime', () => {
      const recipe = insertRecipe(db, nous)
      share(recipe.id, club, 1000)
      sharing.leave(club, recipe.id, undefined)
      expect(row(recipe.id)).toEqual(recipe)
      expect(sharing.links(nous, recipe.id).groups).toHaveLength(1)
      expect(row(titles(club)[0]!.id).deletedAt).not.toBeNull()
    })

    it('refuse une recette qui n’est que dans ce groupe', () => {
      const recipe = insertRecipe(db, nous)
      expect(() => sharing.leave(nous, recipe.id, undefined)).toThrow(BadRequestException)
      expect(row(recipe.id).deletedAt).toBeNull()
      expect(() => sharing.leave(club, recipe.id, undefined)).toThrow(NotFoundException)
    })
  })
})
