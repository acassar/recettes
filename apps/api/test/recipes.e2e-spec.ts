import { STARTER_ART } from '../src/db/starter-art.js'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Test } from '@nestjs/testing'
import type { INestApplication } from '@nestjs/common'
import sharp from 'sharp'
import request from 'supertest'
import type { App } from 'supertest/types.js'
import type { IngredientDto, RecipeDto, RecipeIngredientInput, RecipeInput } from '@recettes/shared'
import { AppModule } from '../src/app.module.js'
import { setupApp } from '../src/app.setup.js'
import { CONFIG, DB } from '../src/db/database.module.js'
import { loadConfig } from '../src/config.js'
import { openReadyDatabase } from '../src/db/database.js'
import { GroupsService } from '../src/groups/groups.service.js'

describe('Recettes (e2e)', () => {
  let app: INestApplication<App>
  let server: App
  let photosDir: string
  let headers: Record<string, string>
  let otherGroupHeaders: Record<string, string>
  let aliceHeaders: Record<string, string>
  let clubMemberHeaders: Record<string, string>
  let catalog: IngredientDto[]

  const ingredientId = (name: string) => {
    const found = catalog.find((i) => i.name === name)
    if (!found) throw new Error(`Ingrédient absent du catalogue : ${name}`)
    return found.id
  }

  const velouté = (): RecipeInput => ({
    title: 'Velouté de potimarron',
    servings: 4,
    prepMinutes: 15,
    cookMinutes: 20,
    course: 'entree',
    difficulty: 'facile',
    steps: ['Couper le potimarron.', 'Cuire 20 min dans le bouillon.', 'Mixer.'],
    ingredients: [
      { ingredientId: ingredientId('Potimarron'), quantity: 1, unit: 'kg' },
      { ingredientId: ingredientId('Oignon'), quantity: 1, note: 'émincé' },
      // Facultatif : ne rend pas la recette « viande ».
      { ingredientId: ingredientId('Lardons'), quantity: 100, unit: 'g', optional: true },
    ],
    tags: ['Réconfort'],
  })

  beforeEach(async () => {
    photosDir = mkdtempSync(join(tmpdir(), 'recettes-photos-'))
    const db = openReadyDatabase(':memory:')
    const groups = new GroupsService(db)
    const nousDeux = groups.createGroup('Maison')
    const bruno = groups.addMember(nousDeux, 'Bruno')
    headers = { 'X-Group-Token': nousDeux.token, 'X-Member-Id': bruno.id }
    const alice = groups.addMember(nousDeux, 'Alice')
    aliceHeaders = { 'X-Group-Token': nousDeux.token, 'X-Member-Id': alice.id }
    const club = groups.createGroup('Club')
    otherGroupHeaders = { 'X-Group-Token': club.token }
    clubMemberHeaders = { ...otherGroupHeaders, 'X-Member-Id': groups.addMember(club, 'Chloé').id }
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(DB)
      .useValue(db)
      .overrideProvider(CONFIG)
      .useValue({ ...loadConfig(), dbFile: ':memory:', photosDir })
      .compile()
    app = setupApp(moduleRef.createNestApplication())
    await app.init()
    server = app.getHttpServer()
    catalog = (await request(server).get('/api/ingredients').set(headers)).body
  })

  afterEach(async () => {
    await app.close()
    rmSync(photosDir, { recursive: true, force: true })
  })

  const create = async (input: RecipeInput = velouté()): Promise<RecipeDto> =>
    (await request(server).post('/api/recipes').set(headers).send(input).expect(201)).body

  it('crée une recette signée, avec saison et régime calculés', async () => {
    const recipe = await create()
    expect(recipe).toMatchObject({
      title: 'Velouté de potimarron',
      diet: 'vegan',
      tags: ['Réconfort'],
      photoUrl: null,
      createdBy: { name: 'Bruno' },
      groups: [{ name: 'Maison' }],
      deletedAt: null,
    })
    expect(recipe.seasonMonths).toContain(11)
    expect(recipe.seasonMonths).not.toContain(6)
    expect(recipe.ingredients.map((i) => [i.name, i.quantity, i.unit, i.note])).toEqual([
      ['Potimarron', 1, 'kg', null],
      ['Oignon', 1, null, 'émincé'],
      ['Lardons', 100, 'g', null],
    ])

    const fetched = await request(server).get(`/api/recipes/${recipe.id}`).set(headers).expect(200)
    expect(fetched.body.steps).toHaveLength(3)
  })

  it('valide la saisie et les ingrédients', async () => {
    const empty = await request(server)
      .post('/api/recipes')
      .set(headers)
      .send({ title: '', servings: 4, course: 'plat' })
      .expect(400)
    expect(JSON.stringify(empty.body.message)).toContain('Le titre est obligatoire')

    await request(server)
      .post('/api/recipes')
      .set(headers)
      .send({ ...velouté(), ingredients: [{ ingredientId: 'inconnu' }] })
      .expect(400)
  })

  it('donne le dessin des ingrédients, même écrits librement', async () => {
    const recipe = await create({
      ...velouté(),
      ingredients: [
        { ingredientId: ingredientId('Potimarron'), quantity: 1, unit: 'kg' },
        { name: "gousses d'ail", quantity: 2 },
        { name: 'Schtroumpf', quantity: 1 },
      ],
    })
    const art = (name: string) => STARTER_ART[name]
    expect(recipe.ingredients.map((i) => i.illustration)).toEqual([
      art('Potimarron'),
      art('Ail'),
      null,
    ])
    // Seul le dessin est emprunté : la ligne reste hors catalogue.
    expect(recipe.ingredients[1]).toMatchObject({ ingredientId: null, category: null })
  })

  it('accepte un ingrédient hors catalogue : sans rayon ni saison, régime par prudence', async () => {
    const recipe = await create({
      ...velouté(),
      ingredients: [
        { ingredientId: ingredientId('Potimarron'), quantity: 1, unit: 'kg' },
        // Hors catalogue : régime inconnu, la recette n'est plus végétarienne.
        { name: 'Pancetta maison', quantity: 2, unit: 'tranches' },
        { name: 'Pancetta maison', quantity: 1, unit: 'tranches' },
      ],
    })
    expect(recipe.ingredients[1]).toMatchObject({
      ingredientId: null,
      name: 'Pancetta maison',
      category: null,
      diet: null,
      seasonMonths: null,
    })
    expect(recipe.diet).toBe('viande')
    // La saison reste celle du potimarron.
    expect(recipe.seasonMonths).toEqual(catalog.find((i) => i.name === 'Potimarron')!.seasonMonths)

    const summaries = await request(server).get('/api/search/recipes').set(headers).expect(200)
    expect(summaries.body[0]).toMatchObject({
      diet: 'viande',
      ingredients: [
        { name: 'Potimarron', optional: false },
        { id: null, name: 'Pancetta maison', optional: false },
        { id: null, name: 'Pancetta maison', optional: false },
      ],
    })

    const list = await request(server)
      .post('/api/shopping-list/recipes')
      .set(headers)
      .send({ recipeId: recipe.id })
      .expect(200)
    // Les deux lignes du même nom se regroupent, rangées dans « Autres ».
    const free = list.body.items.filter((i: { label: string }) => i.label === 'Pancetta maison')
    expect(free).toHaveLength(1)
    expect(free[0]).toMatchObject({ ingredientId: null, category: 'autre', quantity: 3 })

    await request(server)
      .post('/api/recipes')
      .set(headers)
      .send({ ...velouté(), ingredients: [{ name: '  ' }] })
      .expect(400)
  })

  it('remplace ingrédients et étiquettes à la modification', async () => {
    const recipe = await create()
    const updated = await request(server)
      .put(`/api/recipes/${recipe.id}`)
      .set(headers)
      .send({
        ...velouté(),
        title: 'Velouté de potimarron et châtaignes',
        ingredients: [{ ingredientId: ingredientId('Potimarron'), quantity: 800, unit: 'g' }],
        tags: ['réconfort', 'Batch cooking', 'Été'],
      })
      .expect(200)
    expect(updated.body.title).toBe('Velouté de potimarron et châtaignes')
    expect(updated.body.ingredients).toHaveLength(1)
    // « réconfort » réutilise l'étiquette existante « Réconfort ».
    expect(updated.body.tags).toEqual(['Batch cooking', 'Réconfort', 'Été'])
  })

  it('rend un légume remplaçable pour garder la recette de saison', async () => {
    const tarte = (tomate: RecipeIngredientInput): RecipeInput => ({
      title: 'Tarte à la tomate',
      servings: 4,
      course: 'plat',
      ingredients: [tomate, { ingredientId: ingredientId('Oignon') }],
    })
    const tomate = { ingredientId: ingredientId('Tomate') }

    const fixe = await create(tarte(tomate))
    expect(fixe.seasonMonths).not.toContain(1)
    expect(fixe.ingredients[0]).toMatchObject({ replaceable: null, substitutes: [] })

    const libre = await create(tarte({ ...tomate, replaceable: 'saison' }))
    expect(libre.seasonMonths).toHaveLength(12)

    const liste = await create(
      tarte({
        ...tomate,
        replaceable: 'liste',
        substituteIds: [ingredientId('Potimarron'), tomate.ingredientId],
      }),
    )
    expect(liste.ingredients[0]).toMatchObject({
      replaceable: 'liste',
      substitutes: [{ ingredientId: ingredientId('Potimarron'), name: 'Potimarron' }],
    })
    expect(liste.seasonMonths).toContain(1)
    expect(liste.seasonMonths).toContain(7)

    // Une liste vide ne remplace rien.
    const vide = await create(tarte({ ...tomate, replaceable: 'liste', substituteIds: [] }))
    expect(vide.ingredients[0]!.replaceable).toBeNull()

    // Un légume ajouté par le groupe (mois inconnus) n'apporte aucun mois.
    const blette: IngredientDto = (
      await request(server)
        .post('/api/ingredients')
        .set(headers)
        .send({ name: 'Blette du jardin', category: 'legume', diet: 'vegan' })
        .expect(201)
    ).body
    const inconnu = await create(
      tarte({ ...tomate, replaceable: 'liste', substituteIds: [blette.id] }),
    )
    expect(inconnu.seasonMonths).toEqual(fixe.seasonMonths)
    expect(inconnu.ingredients[0]!.substitutes[0]).toMatchObject({ category: 'legume' })

    // Sans effet sur un produit disponible toute l'année ou sans saison.
    const oignon = await create({
      ...tarte(tomate),
      ingredients: [{ ingredientId: ingredientId('Oignon'), replaceable: 'saison' }],
    })
    expect(oignon.ingredients[0]!.replaceable).toBeNull()

    await request(server)
      .post('/api/recipes')
      .set(headers)
      .send(tarte({ ...tomate, replaceable: 'liste', substituteIds: ['inconnu'] }))
      .expect(400)

    const summaries: { id: string; seasonMonths: number[] | null }[] = (
      await request(server).get('/api/search/recipes').set(headers).expect(200)
    ).body
    expect(summaries.find((r) => r.id === liste.id)?.seasonMonths).toEqual(liste.seasonMonths)
    expect(summaries.find((r) => r.id === libre.id)?.seasonMonths).toHaveLength(12)
  })

  it('met à la corbeille puis restaure', async () => {
    const recipe = await create()
    await request(server).delete(`/api/recipes/${recipe.id}`).set(headers).expect(204)
    await request(server).put(`/api/recipes/${recipe.id}`).set(headers).send(velouté()).expect(404)

    const trash = await request(server).get('/api/recipes/trash').set(headers).expect(200)
    expect(trash.body).toEqual([expect.objectContaining({ id: recipe.id })])
    const deleted = await request(server).get(`/api/recipes/${recipe.id}`).set(headers)
    expect(deleted.body.deletedAt).not.toBeNull()

    const restored = await request(server)
      .post(`/api/recipes/${recipe.id}/restore`)
      .set(headers)
      .expect(200)
    expect(restored.body.deletedAt).toBeNull()
    expect((await request(server).get('/api/recipes/trash').set(headers)).body).toEqual([])
  })

  it('cache les recettes aux autres groupes', async () => {
    const recipe = await create()
    await request(server).get(`/api/recipes/${recipe.id}`).set(otherGroupHeaders).expect(404)
    await request(server).delete(`/api/recipes/${recipe.id}`).set(otherGroupHeaders).expect(404)
    await request(server).get(`/api/recipes/${recipe.id}`).expect(401)
  })

  it('ajoute et retire des notes du groupe', async () => {
    const recipe = await create()
    const note = await request(server)
      .post(`/api/recipes/${recipe.id}/notes`)
      .set(headers)
      .send({ text: '  Une pointe de muscade.  ' })
      .expect(201)
    expect(note.body).toMatchObject({ text: 'Une pointe de muscade.', member: { name: 'Bruno' } })

    const fetched = await request(server).get(`/api/recipes/${recipe.id}`).set(headers)
    expect(fetched.body.notes).toHaveLength(1)

    await request(server)
      .delete(`/api/recipes/${recipe.id}/notes/${note.body.id}`)
      .set(headers)
      .expect(204)
    await request(server)
      .post(`/api/recipes/${recipe.id}/notes`)
      .set(headers)
      .send({ text: ' ' })
      .expect(400)
  })

  it('gère des favoris propres à chaque personne', async () => {
    const recipe = await create()
    expect(recipe.favoritedBy).toEqual([])
    const fav = (h: Record<string, string>, method: 'put' | 'delete' = 'put') =>
      request(server)[method](`/api/recipes/${recipe.id}/favorite`).set(h)

    await fav(headers).expect(204)
    await fav(headers).expect(204) // deux fois : sans doublon
    await fav(aliceHeaders).expect(204)
    const both = await request(server).get(`/api/recipes/${recipe.id}`).set(headers)
    expect(both.body.favoritedBy).toEqual([headers['X-Member-Id'], aliceHeaders['X-Member-Id']])

    // Retirer son favori ne touche pas celui des autres.
    await fav(headers, 'delete').expect(204)
    const after = await request(server).get(`/api/recipes/${recipe.id}`).set(headers)
    expect(after.body.favoritedBy).toEqual([aliceHeaders['X-Member-Id']])
    const search = await request(server).get('/api/search/recipes').set(headers)
    expect(search.body[0].favoritedBy).toEqual([aliceHeaders['X-Member-Id']])

    // Il faut dire qui on est, et la recette doit être visible dans le groupe.
    await fav({ 'X-Group-Token': headers['X-Group-Token']! }).expect(400)
    // Alice n'est pas dans l'autre groupe : son identifiant y est ignoré.
    await fav({ ...otherGroupHeaders, 'X-Member-Id': aliceHeaders['X-Member-Id']! }).expect(400)
    await fav(clubMemberHeaders).expect(404)
  })

  it('ajoute un ingrédient au catalogue, sans doublon', async () => {
    const created = await request(server)
      .post('/api/ingredients')
      .set(headers)
      .send({ name: 'Tahini', category: 'epicerie', diet: 'vegan' })
      .expect(201)
    expect(created.body).toMatchObject({ name: 'Tahini', seasonMonths: null })
    const again = await request(server)
      .post('/api/ingredients')
      .set(headers)
      .send({ name: 'tahini', category: 'epicerie', diet: 'vegan' })
    expect(again.body.id).toBe(created.body.id)
    // Même écrit autrement (pluriel, ligature) : on retrouve l'ingrédient existant.
    const oeufs = await request(server)
      .post('/api/ingredients')
      .set(headers)
      .send({ name: 'oeufs', category: 'cremerie', diet: 'vegetarien' })
    expect(oeufs.body.name).toBe('Œuf')
    // Insensible à la casse des lettres accentuées aussi.
    const échalote = await request(server)
      .post('/api/ingredients')
      .set(headers)
      .send({ name: 'échalote', category: 'legume', diet: 'vegan' })
    expect(échalote.body.name).toBe('Échalote')
  })

  it('compresse la photo en WebP et la sert à une adresse non devinable', async () => {
    const recipe = await create()
    const big = await sharp({
      create: { width: 4000, height: 3000, channels: 3, background: '#E9C9A6' },
    })
      .jpeg({ quality: 95 })
      .toBuffer()

    const res = await request(server)
      .put(`/api/recipes/${recipe.id}/photo`)
      .set(headers)
      .attach('photo', big, { filename: 'plat.jpg', contentType: 'image/jpeg' })
      .expect(200)
    const photoUrl: string = res.body.photoUrl
    expect(photoUrl).toMatch(/^\/api\/photos\/[0-9a-f-]{36}\.webp$/)

    const image = await request(server)
      .get(photoUrl)
      .buffer(true)
      .parse((r, done) => {
        const chunks: Buffer[] = []
        r.on('data', (c: Buffer) => chunks.push(c))
        r.on('end', () => done(null, Buffer.concat(chunks)))
      })
      .expect(200)
      .expect('Content-Type', 'image/webp')
    const meta = await sharp(image.body as Buffer).metadata()
    expect([meta.format, meta.width, meta.height]).toEqual(['webp', 1600, 1200])

    // Une nouvelle photo remplace l'ancienne, sur le disque aussi.
    await request(server)
      .put(`/api/recipes/${recipe.id}/photo`)
      .set(headers)
      .attach('photo', big, { filename: 'plat.jpg', contentType: 'image/jpeg' })
      .expect(200)
    expect(readdirSync(photosDir)).toHaveLength(1)
    await request(server).get(photoUrl).expect(404)

    const removed = await request(server)
      .delete(`/api/recipes/${recipe.id}/photo`)
      .set(headers)
      .expect(200)
    expect(removed.body.photoUrl).toBeNull()
    expect(readdirSync(photosDir)).toHaveLength(0)
  })

  it('refuse un fichier qui n’est pas une image', async () => {
    const recipe = await create()
    const res = await request(server)
      .put(`/api/recipes/${recipe.id}/photo`)
      .set(headers)
      .attach('photo', Buffer.from('pas une image'), { filename: 'a.jpg' })
      .expect(400)
    expect(res.body.message).toContain("n'a pas pu être lue")
    await request(server).get('/api/photos/../../recettes.db').expect(404)
  })
})
