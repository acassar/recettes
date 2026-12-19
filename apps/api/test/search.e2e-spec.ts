import { Test } from '@nestjs/testing'
import type { INestApplication } from '@nestjs/common'
import request from 'supertest'
import type { App } from 'supertest/types.js'
import { eq } from 'drizzle-orm'
import {
  emptyFilters,
  searchRecipes,
  seasonalRecipes,
  type GroupDto,
  type RecipeSummaryDto,
} from '@recettes/shared'
import { AppModule } from '../src/app.module.js'
import { setupApp } from '../src/app.setup.js'
import { CONFIG, DB } from '../src/db/database.module.js'
import { loadConfig } from '../src/config.js'
import { openReadyDatabase, type Db } from '../src/db/database.js'
import { DEMO_RECIPES, seedDemo } from '../src/db/demo.js'
import { recipes } from '../src/db/schema.js'
import { GroupsService } from '../src/groups/groups.service.js'

describe('Recherche (e2e)', () => {
  let app: INestApplication<App>
  let db: Db
  let token: string

  beforeEach(async () => {
    db = openReadyDatabase(':memory:')
    token = seedDemo(db).token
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

  const list = async (groupToken = token) =>
    (
      await request(app.getHttpServer())
        .get('/api/search/recipes')
        .set('X-Group-Token', groupToken)
        .expect(200)
    ).body as RecipeSummaryDto[]

  it('exige le jeton du groupe', () =>
    request(app.getHttpServer()).get('/api/search/recipes').expect(401))

  it('renvoie les résumés calculés (régime, saison, temps, auteur, favoris)', async () => {
    const all = await list()
    expect(all).toHaveLength(DEMO_RECIPES.length)
    const group = (
      await request(app.getHttpServer()).get('/api/groups/current').set('X-Group-Token', token)
    ).body as GroupDto
    const id = (name: string) => group.members.find((m) => m.name === name)?.id

    const gratin = all.find((r) => r.title === 'Gratin de poireaux au comté')
    expect(gratin).toMatchObject({
      diet: 'vegetarien',
      totalMinutes: 50,
      course: 'plat',
      createdByMemberId: id('Diane'),
      favoritedBy: [id('Adrien')],
      tags: ['Réconfort'],
      photoUrl: null,
    })
    // Poireau (septembre → avril) ; lait, beurre, farine… ne comptent pas.
    expect(gratin?.seasonMonths).toEqual([1, 2, 3, 4, 9, 10, 11, 12])
    expect(gratin?.ingredients.map((i) => i.name)).toContain('Comté')

    const pates = all.find((r) => r.title === 'Pâtes au pesto')
    expect(pates?.seasonMonths).toEqual([5, 6, 7, 8, 9]) // le basilic

    const potAuFeu = all.find((r) => r.title === 'Pot-au-feu de Mamie')
    expect(potAuFeu?.diet).toBe('viande')

    const mousse = all.find((r) => r.title === 'Mousse au chocolat')
    expect(mousse?.totalMinutes).toBe(200)
    expect(mousse?.seasonMonths).toBeNull() // intemporelle

    // Ingrédients facultatifs : ni la saison ni le régime ne changent.
    const saumon = all.find((r) => r.title === 'Saumon en papillote')
    expect(saumon?.seasonMonths).toBeNull() // l'aneth est facultatif
    expect(saumon?.ingredients.find((i) => i.name === 'Aneth')?.optional).toBe(true)
    const veloute = all.find((r) => r.title === 'Velouté de potimarron & châtaignes')
    expect(veloute?.diet).toBe('vegan') // la crème est facultative
  })

  it('les fonctions partagées filtrent ces résumés', async () => {
    const all = await list()
    const titles = seasonalRecipes(all, 12).map((r) => r.title)
    expect(titles).toContain('Velouté de potimarron & châtaignes')
    expect(titles).not.toContain('Ratatouille')
    expect(titles).not.toContain('Pâtes au pesto')

    const vege = searchRecipes(all, { ...emptyFilters(), q: 'poireau', diet: 'vegetarien' }, 12)
    expect(vege.map((r) => r.title)).toEqual([
      'Fondue de poireaux, œuf mollet',
      'Gratin de poireaux au comté',
    ])
  })

  it('cache la corbeille et les recettes des autres groupes', async () => {
    const other = new GroupsService(db).createGroup('Autre')
    expect(await list(other.token)).toEqual([])

    const [first] = await list()
    db.update(recipes).set({ deletedAt: new Date() }).where(eq(recipes.id, first!.id)).run()
    expect(await list()).toHaveLength(DEMO_RECIPES.length - 1)
  })
})
