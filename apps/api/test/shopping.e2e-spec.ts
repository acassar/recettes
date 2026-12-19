import type { AddressInfo, Server } from 'node:net'
import { Test } from '@nestjs/testing'
import type { INestApplication } from '@nestjs/common'
import { eq } from 'drizzle-orm'
import request from 'supertest'
import type { App } from 'supertest/types.js'
import { io, type Socket } from 'socket.io-client'
import { SHOPPING_SOCKET_PATH, type ShoppingListDto } from '@recettes/shared'
import { AppModule } from '../src/app.module.js'
import { setupApp } from '../src/app.setup.js'
import { CONFIG, DB } from '../src/db/database.module.js'
import { loadConfig } from '../src/config.js'
import { openReadyDatabase, type Db } from '../src/db/database.js'
import { ingredients, recipeIngredients, recipes } from '../src/db/schema.js'
import { GroupsService } from '../src/groups/groups.service.js'

type Line = [name: string, quantity: number | null, unit: string | null, optional?: boolean]

function ingredientId(db: Db, name: string): string {
  const row = db.select().from(ingredients).where(eq(ingredients.name, name)).get()
  if (!row) throw new Error(`Ingrédient absent du catalogue : ${name}`)
  return row.id
}

function createRecipe(db: Db, groupId: string, title: string, servings: number, lines: Line[]) {
  const recipe = db
    .insert(recipes)
    .values({ title, servings, ownerGroupId: groupId })
    .returning()
    .get()
  lines.forEach(([name, quantity, unit, optional = false], position) => {
    db.insert(recipeIngredients)
      .values({
        recipeId: recipe.id,
        ingredientId: ingredientId(db, name),
        position,
        quantity,
        unit,
        optional,
      })
      .run()
  })
  return recipe.id
}

describe('Liste de courses (e2e)', () => {
  let app: INestApplication<App>
  let db: Db
  let token: string
  let groupId: string
  let adrien: string
  let diane: string
  let velouteId: string
  let gratinId: string

  beforeEach(async () => {
    db = openReadyDatabase(':memory:')
    const groups = new GroupsService(db)
    const group = groups.createGroup('Nous deux')
    token = group.token
    groupId = group.id
    adrien = groups.addMember(group, 'Adrien').id
    diane = groups.addMember(group, 'Diane').id
    velouteId = createRecipe(db, groupId, 'Velouté de potimarron', 4, [
      ['Potimarron', 1, 'kg'],
      ['Oignon', 1, null],
      ['Crème fraîche', 20, 'cl'],
      ['Châtaigne', 200, 'g', true],
    ])
    gratinId = createRecipe(db, groupId, 'Gratin de poireaux', 4, [
      ['Poireau', 4, null],
      ['Oignon', 1, null],
      ['Crème fraîche', 10, 'cl'],
      ['Crème fraîche', 5, 'cl'],
    ])
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(DB)
      .useValue(db)
      .overrideProvider(CONFIG)
      .useValue({ ...loadConfig(), dbFile: ':memory:' })
      .compile()
    app = setupApp(moduleRef.createNestApplication())
    await app.listen(0)
  })

  afterEach(async () => {
    await app.close()
  })

  const call = (memberId = adrien) => {
    const server = app.getHttpServer()
    const auth = <T extends request.Test>(r: T) =>
      r.set('X-Group-Token', token).set('X-Member-Id', memberId)
    return {
      get: (url: string) => auth(request(server).get(`/api/shopping-list${url}`)),
      post: (url: string) => auth(request(server).post(`/api/shopping-list${url}`)),
      patch: (url: string) => auth(request(server).patch(`/api/shopping-list${url}`)),
      delete: (url: string) => auth(request(server).delete(`/api/shopping-list${url}`)),
    }
  }

  const item = (list: ShoppingListDto, label: string) => {
    const found = list.items.find((i) => i.label === label)
    if (!found) throw new Error(`${label} absent de la liste`)
    return found
  }

  it('protège la liste par le jeton du groupe', async () => {
    await request(app.getHttpServer()).get('/api/shopping-list').expect(401)
    const res = await call().get('').expect(200)
    expect(res.body).toMatchObject({ name: 'Courses', recipes: [], items: [] })
  })

  it('ajoute les recettes, met à l’échelle et regroupe les ingrédients', async () => {
    await call().post('/recipes').send({ recipeId: velouteId, servings: 6 }).expect(200)
    const res = await call().post('/recipes').send({ recipeId: gratinId }).expect(200)
    const list = res.body as ShoppingListDto

    expect(list.recipes).toEqual([
      { recipeId: gratinId, title: 'Gratin de poireaux', servings: 4 },
      { recipeId: velouteId, title: 'Velouté de potimarron', servings: 6 },
    ])
    expect(item(list, 'Potimarron')).toMatchObject({
      quantity: 1.5,
      unit: 'kg',
      category: 'legume',
    })
    expect(item(list, 'Oignon')).toMatchObject({
      quantity: 2.5,
      unit: null,
      recipeTitles: ['Gratin de poireaux', 'Velouté de potimarron'],
    })
    // 30 cl pour le velouté (×1,5) + 10 et 5 cl pour le gratin.
    expect(item(list, 'Crème fraîche')).toMatchObject({ quantity: 45, unit: 'cl' })
    // Ingrédient facultatif ignoré.
    expect(list.items.some((i) => i.label === 'Châtaigne')).toBe(false)
    // Rangé par rayon : légumes avant crèmerie.
    const labels = list.items.map((i) => i.label)
    expect(labels.indexOf('Poireau')).toBeLessThan(labels.indexOf('Crème fraîche'))
  })

  it('change les parts d’une recette déjà dans la liste', async () => {
    await call().post('/recipes').send({ recipeId: velouteId }).expect(200)
    const res = await call().post('/recipes').send({ recipeId: velouteId, servings: 2 }).expect(200)
    expect(res.body.recipes).toHaveLength(1)
    expect(item(res.body, 'Potimarron').quantity).toBe(0.5)
  })

  it('retire une recette et seulement ce qu’elle apportait', async () => {
    await call().post('/recipes').send({ recipeId: velouteId }).expect(200)
    await call().post('/recipes').send({ recipeId: gratinId }).expect(200)
    const res = await call().delete(`/recipes/${velouteId}`).expect(200)
    const list = res.body as ShoppingListDto
    expect(list.items.some((i) => i.label === 'Potimarron')).toBe(false)
    expect(item(list, 'Oignon')).toMatchObject({
      quantity: 1,
      recipeTitles: ['Gratin de poireaux'],
    })
    await call().delete(`/recipes/${velouteId}`).expect(404)
  })

  it('refuse une recette d’un autre groupe ou à la corbeille', async () => {
    const other = new GroupsService(db).createGroup('Famille')
    const foreign = createRecipe(db, other.id, 'Tarte de mamie', 6, [['Pomme', 6, null]])
    await call().post('/recipes').send({ recipeId: foreign }).expect(404)
    db.update(recipes).set({ deletedAt: new Date() }).where(eq(recipes.id, velouteId)).run()
    await call().post('/recipes').send({ recipeId: velouteId }).expect(404)
    await call().post('/recipes').send({ recipeId: gratinId, servings: 0 }).expect(400)
  })

  it('ajoute un article libre, rangé dans son rayon s’il est connu', async () => {
    await call().post('/items').send({ label: 'Lessive' }).expect(200)
    const res = await call().post('/items').send({ label: '  poireau ' }).expect(200)
    expect(item(res.body, 'Lessive')).toMatchObject({ category: 'autre', ingredientId: null })
    expect(item(res.body, 'poireau').category).toBe('legume')
    const again = await call().post('/items').send({ label: 'LESSIVE' }).expect(200)
    expect(again.body.items).toHaveLength(2)
    await call().post('/items').send({ label: '' }).expect(400)
  })

  it('coche au nom de la personne, retire et vide la liste', async () => {
    await call().post('/recipes').send({ recipeId: gratinId }).expect(200)
    const list = (await call().get('').expect(200)).body as ShoppingListDto
    const poireau = item(list, 'Poireau')

    const checked = await call(diane).patch(`/items/${poireau.id}`).send({ checked: true })
    expect(item(checked.body, 'Poireau')).toMatchObject({ checked: true, checkedByMemberId: diane })
    expect(item(checked.body, 'Poireau').checkedAt).not.toBeNull()

    const unchecked = await call().patch(`/items/${poireau.id}`).send({ checked: false })
    expect(item(unchecked.body, 'Poireau')).toMatchObject({
      checked: false,
      checkedByMemberId: null,
    })

    const removed = await call().delete(`/items/${poireau.id}`).expect(200)
    expect(removed.body.items.some((i: { id: string }) => i.id === poireau.id)).toBe(false)
    await call().patch(`/items/${poireau.id}`).send({ checked: true }).expect(404)

    const cleared = await call().post('/clear').expect(200)
    expect(cleared.body.id).not.toBe(list.id)
    expect(cleared.body).toMatchObject({ recipes: [], items: [] })
  })

  it('remet à acheter une ligne cochée quand une recette en redemande', async () => {
    await call().post('/recipes').send({ recipeId: velouteId }).expect(200)
    const list = (await call().get('').expect(200)).body as ShoppingListDto
    await call()
      .patch(`/items/${item(list, 'Oignon').id}`)
      .send({ checked: true })
      .expect(200)
    const res = await call().post('/recipes').send({ recipeId: gratinId }).expect(200)
    expect(item(res.body, 'Oignon')).toMatchObject({ checked: false, quantity: 2 })
  })

  it('change les parts sans ramener une ligne retirée ni décocher si on en veut moins', async () => {
    await call().post('/recipes').send({ recipeId: gratinId, servings: 6 }).expect(200)
    const list = (await call().get('').expect(200)).body as ShoppingListDto
    await call()
      .delete(`/items/${item(list, 'Crème fraîche').id}`)
      .expect(200)
    await call()
      .patch(`/items/${item(list, 'Oignon').id}`)
      .send({ checked: true })
      .expect(200)

    const fewer = (await call().post('/recipes').send({ recipeId: gratinId, servings: 4 })).body
    expect(fewer.items.some((i: { label: string }) => i.label === 'Crème fraîche')).toBe(false)
    expect(item(fewer, 'Oignon')).toMatchObject({ checked: true, quantity: 1 })
    expect(item(fewer, 'Poireau').quantity).toBe(4)

    const more = (await call().post('/recipes').send({ recipeId: gratinId, servings: 8 })).body
    expect(item(more, 'Oignon')).toMatchObject({ checked: false, quantity: 2 })
  })

  describe('temps réel', () => {
    const sockets: Socket[] = []

    afterEach(() => {
      for (const s of sockets.splice(0)) s.disconnect()
    })

    function connect(auth: Record<string, unknown>) {
      const { port } = (app.getHttpServer() as unknown as Server).address() as AddressInfo
      const socket = io(`http://localhost:${port}`, {
        path: SHOPPING_SOCKET_PATH,
        auth,
        transports: ['websocket'],
        reconnection: false,
      })
      sockets.push(socket)
      return socket
    }

    const next = <T>(socket: Socket, event: string, match: (v: T) => boolean = () => true) =>
      new Promise<T>((resolve) => {
        const handler = (value: T) => {
          if (!match(value)) return
          socket.off(event, handler)
          resolve(value)
        }
        socket.on(event, handler)
      })

    it('envoie la liste à la connexion et diffuse les coches à tout le groupe', async () => {
      await call().post('/recipes').send({ recipeId: gratinId }).expect(200)
      const phone = connect({ token, memberId: diane })
      const first = await next<ShoppingListDto>(phone, 'list')
      expect(first.items.length).toBeGreaterThan(0)

      const poireau = item(first, 'Poireau')
      const update = next<ShoppingListDto>(phone, 'list', (l) => item(l, 'Poireau').checked)
      await call(adrien).patch(`/items/${poireau.id}`).send({ checked: true }).expect(200)
      expect(item(await update, 'Poireau').checkedByMemberId).toBe(adrien)
    })

    it('indique qui a la liste ouverte', async () => {
      const a = connect({ token, memberId: adrien })
      await next(a, 'list')
      const both = next<string[]>(a, 'presence', (ids) => ids.length === 2)
      const d = connect({ token, memberId: diane })
      expect((await both).sort()).toEqual([adrien, diane].sort())

      const alone = next<string[]>(a, 'presence', (ids) => ids.length === 1)
      d.disconnect()
      expect(await alone).toEqual([adrien])
    })

    it('coupe les connexions du groupe quand son lien change', async () => {
      const socket = connect({ token, memberId: adrien })
      await next(socket, 'list')
      const closed = next(socket, 'disconnect')
      await request(app.getHttpServer())
        .post('/api/groups/current/token')
        .set('X-Group-Token', token)
        .expect(200)
      await closed
      expect(socket.connected).toBe(false)
    })

    it('refuse un jeton inconnu', async () => {
      const socket = connect({ token: 'faux' })
      await next(socket, 'disconnect')
      expect(socket.connected).toBe(false)
    })
  })
})
