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
    token = new GroupsService(db).createGroup('Maison').token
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
    expect(opened.body).toMatchObject({ name: 'Maison', members: [] })

    const created = await request(server)
      .post(`/api/groups/${token}/members`)
      .send({ name: '  Bruno ' })
      .expect(201)
    expect(created.body.name).toBe('Bruno')

    await request(server).post(`/api/groups/${token}/members`).send({ name: 'bruno' }).expect(409)
    await request(server).post(`/api/groups/${token}/members`).send({ name: '' }).expect(400)
  })

  it('crée un premier groupe depuis l’accueil, sans lien', async () => {
    const server = app.getHttpServer()
    const created = await request(server)
      .post('/api/groups/new')
      .send({ name: ' Nous trois ', memberName: ' Alice ' })
      .expect(201)
    expect(created.body.group).toMatchObject({ name: 'Nous trois', members: [{ name: 'Alice' }] })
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
    expect(current.body.name).toBe('Maison')
  })

  it('crée un groupe, le renomme et change son lien', async () => {
    const server = app.getHttpServer()
    await request(server).post('/api/groups').send({ name: 'Club' }).expect(401)
    const alice = await request(server).post(`/api/groups/${token}/members`).send({ name: 'Alice' })
    const created = await request(server)
      .post('/api/groups')
      .set('X-Group-Token', token)
      .set('X-Member-Id', alice.body.id)
      .send({ name: ' Club ' })
      .expect(201)
    expect(created.body.group).toMatchObject({ name: 'Club', members: [{ name: 'Alice' }] })
    expect(created.body.memberId).toBe(created.body.group.members[0].id)

    const club = created.body.token as string
    await request(server)
      .patch('/api/groups/current')
      .set('X-Group-Token', club)
      .send({ name: 'Le club' })
      .expect(200)
    const renewed = await request(server)
      .post('/api/groups/current/token')
      .set('X-Group-Token', club)
      .expect(200)
    await request(server).get(`/api/groups/${club}`).expect(404)
    const opened = await request(server).get(`/api/groups/${renewed.body.token}`).expect(200)
    expect(opened.body.name).toBe('Le club')
  })

  it('donne au groupe un nom privé, commun à toutes ses personnes', async () => {
    const server = app.getHttpServer()
    const ours = { 'X-Group-Token': token }
    const setPrivateName = (headers: Record<string, string>, privateName: string | null) =>
      request(server).put('/api/groups/current/private-name').set(headers).send({ privateName })

    await setPrivateName({}, 'Nou').expect(401)
    const named = await setPrivateName(ours, ' Nou ').expect(200)
    expect(named.body).toMatchObject({ name: 'Maison', privateName: 'Nou' })
    // Une autre personne, sur un autre appareil, voit le même nom.
    const opened = await request(server).get(`/api/groups/${token}`).expect(200)
    expect(opened.body).toMatchObject({ name: 'Maison', privateName: 'Nou' })

    const cleared = await setPrivateName(ours, '  ').expect(200)
    expect(cleared.body.privateName).toBeNull()
  })

  it('ne montre pas le nom privé d’un groupe aux autres groupes', async () => {
    const server = app.getHttpServer()
    const db = app.get<Db>(DB)
    const groupsService = new GroupsService(db)
    const nous = groupsService.getByToken(token)
    groupsService.setPrivateName(nous, 'Nou')
    const club = groupsService.createGroup('Club')
    const recipe = db
      .insert(recipes)
      .values({ title: 'Gratin', ownerGroupId: nous.id })
      .returning()
      .get()
    db.insert(recipeGroups)
      .values([nous, club].map((g) => ({ recipeId: recipe.id, groupId: g.id })))
      .run()
    for (const path of [`/api/recipes/${recipe.id}`, `/api/recipes/${recipe.id}/links`]) {
      const seen = await request(server).get(path).set('X-Group-Token', club.token).expect(200)
      expect(JSON.stringify(seen.body)).toContain('Maison')
      expect(JSON.stringify(seen.body)).not.toContain('Nou')
    }
  })

  it('donne à une recette liée un nom propre au groupe', async () => {
    const server = app.getHttpServer()
    const db = app.get<Db>(DB)
    const groupsService = new GroupsService(db)
    const nous = groupsService.getByToken(token)
    const club = groupsService.createGroup('Club')
    const recipe = db
      .insert(recipes)
      .values({ title: 'Gratin', ownerGroupId: nous.id })
      .returning()
      .get()
    db.insert(recipeGroups).values({ recipeId: recipe.id, groupId: nous.id }).run()
    const ours = { 'X-Group-Token': token }
    const theirs = { 'X-Group-Token': club.token }
    const rename = (headers: Record<string, string>, title: string | null) =>
      request(server).put(`/api/recipes/${recipe.id}/group-title`).set(headers).send({ title })

    await rename({}, 'Le plat du dimanche').expect(401)
    await rename(theirs, 'Le plat du dimanche').expect(404)
    // Un seul groupe : on change directement le titre.
    await rename(ours, 'Le plat du dimanche').expect(400)
    db.insert(recipeGroups).values({ recipeId: recipe.id, groupId: club.id }).run()
    const renamed = await rename(ours, ' Le plat du dimanche ').expect(200)
    expect(renamed.body).toMatchObject({ title: 'Gratin', groupTitle: 'Le plat du dimanche' })

    const seenByClub = await request(server).get(`/api/recipes/${recipe.id}`).set(theirs)
    expect(seenByClub.body).toMatchObject({ title: 'Gratin', groupTitle: null })
    expect(JSON.stringify(seenByClub.body)).not.toContain('dimanche')

    const summaries = async (headers: Record<string, string>) =>
      (await request(server).get('/api/search/recipes').set(headers)).body
    expect(await summaries(ours)).toMatchObject([
      { title: 'Le plat du dimanche', commonTitle: 'Gratin' },
    ])
    expect(await summaries(theirs)).toMatchObject([{ title: 'Gratin', commonTitle: null }])

    const list = await request(server)
      .post('/api/shopping-list/recipes')
      .set(ours)
      .send({ recipeId: recipe.id })
    expect(list.body.recipes).toMatchObject([{ title: 'Le plat du dimanche' }])

    // Reprendre le titre commun, c'est ne plus avoir de nom propre.
    const reset = await rename(ours, 'Gratin').expect(200)
    expect(reset.body.groupTitle).toBeNull()
  })

  it('partage, copie et délie une recette entre groupes', async () => {
    const server = app.getHttpServer()
    const db = app.get<Db>(DB)
    const groupsService = new GroupsService(db)
    const nous = groupsService.getByToken(token)
    const club = groupsService.createGroup('Club')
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
      .send({ targetToken: club.token, mode: 'déplacer' })
      .expect(400)

    const shared = await request(server)
      .post(`/api/recipes/${recipe.id}/send`)
      .set(auth(token))
      .send({ targetToken: club.token, mode: 'share' })
      .expect(201)
    expect(shared.body).toMatchObject({ mode: 'share', recipeId: recipe.id, groupName: 'Club' })
    const links = await request(server)
      .get(`/api/recipes/${recipe.id}/links`)
      .set(auth(club.token))
      .expect(200)
    expect(links.body.groups.map((g: { name: string }) => g.name)).toEqual(['Maison', 'Club'])

    const unlinked = await request(server)
      .post(`/api/recipes/${recipe.id}/unlink`)
      .set(auth(club.token))
      .expect(200)
    expect(unlinked.body.recipeId).not.toBe(recipe.id)
    await request(server).get(`/api/recipes/${recipe.id}/links`).set(auth(club.token)).expect(404)

    const copied = await request(server)
      .post(`/api/recipes/${recipe.id}/send`)
      .set(auth(token))
      .send({ targetToken: club.token, mode: 'copy' })
      .expect(201)
    expect(copied.body.recipeId).not.toBe(recipe.id)

    // Supprimer dans ce groupe seulement : corbeille ici, recette intacte à côté.
    await request(server)
      .post(`/api/recipes/${recipe.id}/send`)
      .set(auth(token))
      .send({ targetToken: club.token, mode: 'share' })
      .expect(201)
    await request(server).post(`/api/recipes/${recipe.id}/leave`).expect(401)
    await request(server).post(`/api/recipes/${recipe.id}/leave`).set(auth(token)).expect(204)
    await request(server).get(`/api/recipes/${recipe.id}`).set(auth(token)).expect(404)
    const kept = await request(server)
      .get(`/api/recipes/${recipe.id}`)
      .set(auth(club.token))
      .expect(200)
    expect(kept.body).toMatchObject({ deletedAt: null, ownerGroupId: club.id })
    const trash = await request(server).get('/api/recipes/trash').set(auth(token)).expect(200)
    expect(trash.body).toHaveLength(1)
    const restored = await request(server)
      .post(`/api/recipes/${trash.body[0].id}/restore`)
      .set(auth(token))
      .expect(200)
    expect(restored.body.groups).toHaveLength(1)
  })
})
