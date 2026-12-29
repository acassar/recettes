import { Test } from '@nestjs/testing'
import type { INestApplication } from '@nestjs/common'
import request from 'supertest'
import type { App } from 'supertest/types.js'
import type { CatalogIngredientDto, UpdateIngredientInput } from '@recettes/shared'
import { AppModule } from '../src/app.module.js'
import { setupApp } from '../src/app.setup.js'
import { CONFIG, DB } from '../src/db/database.module.js'
import { loadConfig } from '../src/config.js'
import { openReadyDatabase } from '../src/db/database.js'
import { GroupsService } from '../src/groups/groups.service.js'

describe('Catalogue (e2e)', () => {
  let app: INestApplication<App>
  let headers: Record<string, string>

  beforeEach(async () => {
    const db = openReadyDatabase(':memory:')
    const groups = new GroupsService(db)
    const group = groups.createGroup('Maison')
    headers = {
      'X-Group-Token': group.token,
      'X-Member-Id': groups.addMember(group, 'Alice').id,
    }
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

  const http = () => request(app.getHttpServer())
  const list = async (): Promise<CatalogIngredientDto[]> =>
    (await http().get('/api/ingredients').set(headers).expect(200)).body
  const find = async (name: string) => {
    const found = (await list()).find((i) => i.name === name)
    if (!found) throw new Error(`Ingrédient absent du catalogue : ${name}`)
    return found
  }
  const patch = (id: string, body: UpdateIngredientInput) =>
    http().patch(`/api/ingredients/${id}`).set(headers).send(body)
  const createRecipe = async (ingredients: object[]): Promise<string> =>
    (
      await http()
        .post('/api/recipes')
        .set(headers)
        .send({ title: 'Soupe', servings: 4, course: 'plat', ingredients })
        .expect(201)
    ).body.id

  it('exige le jeton du groupe', async () => {
    const { id } = await find('Navet')
    await http().patch(`/api/ingredients/${id}`).send({}).expect(401)
    await http().delete(`/api/ingredients/${id}`).expect(401)
  })

  it('modifie une fiche : la saison et le régime des recettes suivent', async () => {
    const navet = await find('Navet')
    const recipeId = await createRecipe([{ ingredientId: navet.id }])
    const res = await patch(navet.id, {
      name: ' Navet boule d’or ',
      category: 'legume',
      diet: 'vegetarien',
      seasonMonths: [6, 5],
    }).expect(200)
    expect(res.body).toEqual({
      id: navet.id,
      name: 'Navet boule d’or',
      category: 'legume',
      diet: 'vegetarien',
      seasonMonths: [5, 6],
      hasIllustration: true,
    })
    const recipe = await http().get(`/api/recipes/${recipeId}`).set(headers).expect(200)
    expect(recipe.body).toMatchObject({ diet: 'vegetarien', seasonMonths: [5, 6] })
  })

  it('oublie la saison hors produits frais, ou sans mois coché', async () => {
    const navet = await find('Navet')
    const base = { name: 'Navet', diet: 'vegan' as const }
    const pantry = await patch(navet.id, { ...base, category: 'epicerie', seasonMonths: [5] })
    expect(pantry.body.seasonMonths).toBeNull()
    const unknown = await patch(navet.id, { ...base, category: 'legume', seasonMonths: [] })
    expect(unknown.body.seasonMonths).toBeNull()
  })

  it('refuse une fiche invalide, un doublon ou un ingrédient inconnu', async () => {
    const navet = await find('Navet')
    const valid = { name: 'Navet', category: 'legume', diet: 'vegan', seasonMonths: null } as const
    await patch(navet.id, { ...valid, name: ' ' }).expect(400)
    await patch(navet.id, { ...valid, seasonMonths: [13] }).expect(400)
    const duplicate = await patch(navet.id, { ...valid, name: 'poireaux' }).expect(409)
    expect(duplicate.body.message).toContain('« Poireau »')
    await patch('inconnu', { ...valid, name: 'Nouveau' }).expect(404)
    // Corriger la casse de son propre nom reste possible.
    await patch(navet.id, { ...valid, name: 'navets' }).expect(200)
  })

  it('ne touche pas aux champs non envoyés', async () => {
    const navet = await find('Navet')
    const res = await patch(navet.id, { diet: 'vegetarien' }).expect(200)
    expect(res.body).toEqual({ ...navet, diet: 'vegetarien' })
  })

  it('ne compte plus comme remplaçable un produit devenu disponible toute l’année', async () => {
    const navet = await find('Navet')
    await createRecipe([{ ingredientId: navet.id, replaceable: 'saison' }])
    const replaceable = async () =>
      (await http().get('/api/search/recipes').set(headers).expect(200)).body[0].ingredients[0]
        .replaceable
    expect(await replaceable()).toBe('saison')
    await patch(navet.id, { seasonMonths: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] }).expect(200)
    expect(await replaceable()).toBeNull()
  })

  it('refuse un ajout en double en mode strict, sinon renvoie l’existant', async () => {
    const navet = await find('Navet')
    const body = { name: 'navets', category: 'fruit', diet: 'vegan' }
    const res = await http().post('/api/ingredients').set(headers).send(body).expect(201)
    expect(res.body).toEqual(navet)
    await http().post('/api/ingredients?strict=1').set(headers).send(body).expect(409)
  })

  it('crée un ingrédient avec sa saison', async () => {
    const res = await http()
      .post('/api/ingredients')
      .set(headers)
      .send({ name: 'Oca du Pérou', category: 'legume', diet: 'vegan', seasonMonths: [11, 12] })
      .expect(201)
    expect(res.body.seasonMonths).toEqual([11, 12])
  })

  it('reporte le rayon et le nom sur la liste de courses en cours', async () => {
    const navet = await find('Navet')
    const recipeId = await createRecipe([{ ingredientId: navet.id, quantity: 2 }])
    await http().post('/api/shopping-list/recipes').set(headers).send({ recipeId }).expect(200)
    // Article libre écrit autrement : il garde son libellé.
    await http().post('/api/shopping-list/items').set(headers).send({ label: 'navet' }).expect(200)
    await patch(navet.id, {
      name: 'Navet en bocal',
      category: 'epicerie',
      diet: 'vegan',
      seasonMonths: null,
    }).expect(200)
    const shopping = await http().get('/api/shopping-list').set(headers).expect(200)
    expect(
      shopping.body.items.map((i: { label: string; category: string }) => [i.label, i.category]),
    ).toEqual([
      ['Navet en bocal', 'epicerie'],
      ['navet', 'epicerie'],
    ])
  })

  it('ne supprime que les ingrédients qui ne servent nulle part', async () => {
    const [navet, poireau, panais] = [
      await find('Navet'),
      await find('Poireau'),
      await find('Panais'),
    ]
    const recipeId = await createRecipe([
      { ingredientId: navet.id, replaceable: 'liste', substituteIds: [poireau.id] },
    ])
    const remove = (id: string) => http().delete(`/api/ingredients/${id}`).set(headers)
    const used = await remove(navet.id).expect(409)
    expect(used.body.message).toContain('1 recette ')
    await remove(poireau.id).expect(409)
    // Même à la corbeille : la recette peut être restaurée.
    await http().delete(`/api/recipes/${recipeId}`).set(headers)
    await remove(navet.id).expect(409)

    await remove(panais.id).expect(204)
    await remove(panais.id).expect(404)
    expect((await list()).some((i) => i.id === panais.id)).toBe(false)
  })

  describe('icônes', () => {
    const SVG =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="20" fill="#E8833A"/></svg>'
    const url = (id: string) => `/api/ingredients/${id}/illustration`
    const put = (id: string, svg: unknown) => http().put(url(id)).set(headers).send({ svg })

    it('repère les ingrédients sans icône, en pose une, la remplace et la retire', async () => {
      // Le catalogue arrive avec ses dessins de départ : on retire celui-ci.
      await http()
        .delete(url((await find('Navet')).id))
        .set(headers)
        .expect(204)
      const navet = await find('Navet')
      expect((await list()).filter((i) => !i.hasIllustration)).toEqual([navet])
      await http().get(url(navet.id)).set(headers).expect(404)

      const res = await put(navet.id, `${SVG}\n`).expect(200)
      expect(res.body).toEqual({ ...navet, hasIllustration: true })
      expect((await list()).every((i) => i.hasIllustration)).toBe(true)
      expect((await http().get(url(navet.id)).set(headers).expect(200)).body).toEqual({ svg: SVG })

      const other = SVG.replace('#E8833A', '#5C9A55')
      await put(navet.id, other).expect(200)
      expect((await http().get(url(navet.id)).set(headers)).body).toEqual({ svg: other })

      await http().delete(url(navet.id)).set(headers).expect(204)
      expect((await find('Navet')).hasIllustration).toBe(false)
    })

    it('garde l’icône quand la fiche est modifiée', async () => {
      const navet = await find('Navet')
      await put(navet.id, SVG).expect(200)
      const res = await patch(navet.id, { name: 'Navet boule d’or' }).expect(200)
      expect(res.body.hasIllustration).toBe(true)
      expect((await http().get(url(navet.id)).set(headers)).body).toEqual({ svg: SVG })
    })

    it('refuse un SVG hors format, un ingrédient inconnu et un appel sans jeton', async () => {
      const navet = await find('Navet')
      const before = (await http().get(url(navet.id)).set(headers).expect(200)).body
      const refused = await put(navet.id, SVG.replace('<circle', '<script/><circle')).expect(400)
      expect(JSON.stringify(refused.body)).toContain('Balise refusée')
      await put(navet.id, undefined).expect(400)
      expect((await http().get(url(navet.id)).set(headers)).body).toEqual(before)
      await put('inconnu', SVG).expect(404)
      await http().delete(url('inconnu')).set(headers).expect(404)
      await http().get(url(navet.id)).expect(401)
      await http().put(url(navet.id)).send({ svg: SVG }).expect(401)
      await http().delete(url(navet.id)).expect(401)
    })
  })
})
