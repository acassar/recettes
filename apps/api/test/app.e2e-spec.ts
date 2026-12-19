import { Test } from '@nestjs/testing'
import type { INestApplication } from '@nestjs/common'
import request from 'supertest'
import type { App } from 'supertest/types.js'
import { AppModule } from '../src/app.module.js'
import { setupApp } from '../src/app.setup.js'
import { CONFIG, DB } from '../src/db/database.module.js'
import { loadConfig } from '../src/config.js'
import { openReadyDatabase } from '../src/db/database.js'
import { GroupsService } from '../src/groups/groups.service.js'
import type { Db } from '../src/db/database.js'
import { recipeGroups, recipes } from '../src/db/schema.js'

describe('API (e2e)', () => {
  let app: INestApplication<App>
  let token: string

  beforeEach(async () => {
    const db = openReadyDatabase(':memory:')
    token = new GroupsService(db).createGroup('Nous deux').token
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(DB)
      .useValue(db)
      .overrideProvider(CONFIG)
      .useValue({ ...loadConfig(), dbFile: ':memory:' })
      .compile()
    app = setupApp(moduleRef.createNestApplication())
    await app.init()
  })

  afterEach(async () => {
    await app.close()
  })

  it('GET /api/health', () =>
    request(app.getHttpServer())
      .get('/api/health')
      .expect(200)
      .expect((res) => {
        expect(res.body.status).toBe('ok')
      }))

  it('ouvre un lien de groupe et ajoute une personne', async () => {
    const server = app.getHttpServer()
    const opened = await request(server).get(`/api/groups/${token}`).expect(200)
    expect(opened.body).toMatchObject({ name: 'Nous deux', members: [] })

    const created = await request(server)
      .post(`/api/groups/${token}/members`)
      .send({ name: '  Diane ' })
      .expect(201)
    expect(created.body.name).toBe('Diane')

    await request(server).post(`/api/groups/${token}/members`).send({ name: 'diane' }).expect(409)
    await request(server).post(`/api/groups/${token}/members`).send({ name: '' }).expect(400)
  })

  it('crée un premier groupe depuis l’accueil, sans lien', async () => {
    const server = app.getHttpServer()
    const created = await request(server)
      .post('/api/groups/new')
      .send({ name: ' Nous trois ', memberName: ' Adrien ' })
      .expect(201)
    expect(created.body.group).toMatchObject({ name: 'Nous trois', members: [{ name: 'Adrien' }] })
    expect(created.body.memberId).toBe(created.body.group.members[0].id)
    expect(created.body.token).toMatch(/^[A-Za-z0-9_-]{24}$/)

    const opened = await request(server).get(`/api/groups/${created.body.token}`).expect(200)
    expect(opened.body.id).toBe(created.body.group.id)

    await request(server).post('/api/groups/new').send({ name: 'Amis' }).expect(400)
  })

  it('limite la création de groupes sans lien par adresse', async () => {
    const server = app.getHttpServer()
    const body = { name: 'Groupe', memberName: 'Moi' }
    for (let i = 0; i < 3; i++) {
      await request(server).post('/api/groups/new').send(body).expect(201)
    }
    const refused = await request(server).post('/api/groups/new').send(body).expect(429)
    expect(refused.body.message).toContain('Réessaie')
  })

  it('refuse un lien inconnu', () =>
    request(app.getHttpServer()).get('/api/groups/pas-un-vrai-lien').expect(404))

  it('protège les données par le jeton du groupe', async () => {
    const server = app.getHttpServer()
    await request(server).get('/api/ingredients').expect(401)
    await request(server).get('/api/ingredients').set('X-Group-Token', 'faux').expect(401)
    const res = await request(server)
      .get('/api/ingredients')
      .set('X-Group-Token', token)
      .expect(200)
    const poireau = res.body.find((i: { name: string }) => i.name === 'Poireau')
    expect(poireau).toMatchObject({ category: 'legume', diet: 'vegan' })
    expect(poireau.seasonMonths).toContain(12)

    const current = await request(server).get('/api/groups/current').set('X-Group-Token', token)
    expect(current.body.name).toBe('Nous deux')
  })

  it('crée un groupe, le renomme et change son lien', async () => {
    const server = app.getHttpServer()
    await request(server).post('/api/groups').send({ name: 'Famille' }).expect(401)
    const adrien = await request(server)
      .post(`/api/groups/${token}/members`)
      .send({ name: 'Adrien' })
    const created = await request(server)
      .post('/api/groups')
      .set('X-Group-Token', token)
      .set('X-Member-Id', adrien.body.id)
      .send({ name: ' Famille ' })
      .expect(201)
    expect(created.body.group).toMatchObject({ name: 'Famille', members: [{ name: 'Adrien' }] })
    expect(created.body.memberId).toBe(created.body.group.members[0].id)

    const famille = created.body.token as string
    await request(server)
      .patch('/api/groups/current')
      .set('X-Group-Token', famille)
      .send({ name: 'La famille' })
      .expect(200)
    const renewed = await request(server)
      .post('/api/groups/current/token')
      .set('X-Group-Token', famille)
      .expect(200)
    await request(server).get(`/api/groups/${famille}`).expect(404)
    const opened = await request(server).get(`/api/groups/${renewed.body.token}`).expect(200)
    expect(opened.body.name).toBe('La famille')
  })

  it('partage, copie et délie une recette entre groupes', async () => {
    const server = app.getHttpServer()
    const db = app.get<Db>(DB)
    const groupsService = new GroupsService(db)
    const nous = groupsService.getByToken(token)
    const famille = groupsService.createGroup('Famille')
    const recipe = db
      .insert(recipes)
      .values({ title: 'Gratin', ownerGroupId: nous.id })
      .returning()
      .get()
    db.insert(recipeGroups).values({ recipeId: recipe.id, groupId: nous.id }).run()
    const auth = (t: string) => ({ 'X-Group-Token': t })

    await request(server).get(`/api/recipes/${recipe.id}/links`).expect(401)
    await request(server)
      .post(`/api/recipes/${recipe.id}/send`)
      .set(auth(token))
      .send({ targetToken: famille.token, mode: 'déplacer' })
      .expect(400)

    const shared = await request(server)
      .post(`/api/recipes/${recipe.id}/send`)
      .set(auth(token))
      .send({ targetToken: famille.token, mode: 'share' })
      .expect(201)
    expect(shared.body).toMatchObject({ mode: 'share', recipeId: recipe.id, groupName: 'Famille' })
    const links = await request(server)
      .get(`/api/recipes/${recipe.id}/links`)
      .set(auth(famille.token))
      .expect(200)
    expect(links.body.groups.map((g: { name: string }) => g.name)).toEqual(['Nous deux', 'Famille'])

    const unlinked = await request(server)
      .post(`/api/recipes/${recipe.id}/unlink`)
      .set(auth(famille.token))
      .expect(200)
    expect(unlinked.body.recipeId).not.toBe(recipe.id)
    await request(server)
      .get(`/api/recipes/${recipe.id}/links`)
      .set(auth(famille.token))
      .expect(404)

    const copied = await request(server)
      .post(`/api/recipes/${recipe.id}/send`)
      .set(auth(token))
      .send({ targetToken: famille.token, mode: 'copy' })
      .expect(201)
    expect(copied.body.recipeId).not.toBe(recipe.id)
  })
})
