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
})
