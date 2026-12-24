import { beforeEach, describe, expect, it } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { IngredientDto } from '@recettes/shared'
import CatalogView from '@/views/CatalogView.vue'
import { mockFetch, setReadySession, summary } from './helpers'
import { catalog } from './recipes'

interface Call {
  url: string
  method: string
  body: unknown
}

const soup = summary({
  title: 'Soupe',
  ingredients: [
    { id: 'i1', name: 'Potimarron', optional: false, replaceable: null, substituteIds: ['i3'] },
  ],
})

async function mountView(
  respond: (call: Call) => { status?: number; body?: unknown } = ({ url, body }) => ({
    body: { ...catalog.find((i) => url.endsWith(i.id)), ...(body as object) },
  }),
) {
  const calls: Call[] = []
  mockFetch((url, init) => {
    if (url === '/api/search/recipes') return { body: [soup] }
    if (url === '/api/ingredients' && !init.method) return { body: catalog }
    const call = {
      url,
      method: init.method ?? 'GET',
      body: init.body ? JSON.parse(String(init.body)) : undefined,
    }
    calls.push(call)
    return respond(call)
  })
  const wrapper = mount(CatalogView, { attachTo: document.body })
  await flushPromises()
  return { wrapper, calls }
}

const rows = (w: VueWrapper) => w.findAll('.catalog__row strong').map((r) => r.text())
const button = (w: VueWrapper, text: string) => {
  const found = w.findAll('button').find((b) => b.text() === text)
  if (!found) throw new Error(`Bouton absent : ${text}`)
  return found
}
const open = (w: VueWrapper, id: string) => w.get(`#ingredient-${id}`).trigger('click')

describe('Catalogue', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    setActivePinia(createPinia())
    setReadySession()
  })

  it('range par rayon, cherche et filtre', async () => {
    const { wrapper } = await mountView()
    expect(wrapper.findAll('h2').map((h) => h.text())).toEqual(['Légumes', 'Crèmerie & œufs'])
    expect(rows(wrapper)).toEqual(['Échalote', 'Oignon', 'Potimarron', 'Œuf'])
    expect(wrapper.get('#ingredient-i1').text()).toContain('Vegan · sept. → janv.')
    expect(wrapper.get('#ingredient-i2').text()).toContain('saison à préciser')

    await wrapper.get('input[type="search"]').setValue('oeufs')
    expect(rows(wrapper)).toEqual(['Œuf'])
    await wrapper.get('select[aria-label="Rayon"]').setValue('legume')
    expect(wrapper.text()).toContain('Aucun ingrédient ne correspond.')
  })

  it('modifie la saison d’un ingrédient', async () => {
    const { wrapper, calls } = await mountView()
    await open(wrapper, 'i1')
    expect(wrapper.text()).toMatch(/Utilisé dans «\sSoupe\s»/)
    await wrapper.get('[aria-label="janvier"]').trigger('click')
    await wrapper.get('[aria-label="février"]').trigger('click')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(calls).toEqual([
      {
        url: '/api/ingredients/i1',
        method: 'PATCH',
        // Seulement ce qui a changé.
        body: { seasonMonths: [9, 10, 11, 12, 2] },
      },
    ])
    expect(wrapper.find('form').exists()).toBe(false)
    expect(wrapper.get('#ingredient-i1').text()).toContain('Enregistré')
  })

  it('masque la saison hors produits frais et ne l’envoie pas', async () => {
    const { wrapper, calls } = await mountView()
    await open(wrapper, 'i1')
    await wrapper.get('form select').setValue('epicerie')
    expect(wrapper.find('.editor__season').exists()).toBe(false)
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(calls[0]!.body).toEqual({ category: 'epicerie', seasonMonths: null })
  })

  it('refuse un nom déjà pris, à l’ajout comme au renommage', async () => {
    const { wrapper, calls } = await mountView()
    await button(wrapper, 'Ajouter un ingrédient').trigger('click')
    await wrapper.get('form input').setValue('oeufs')
    await wrapper.get('form').trigger('submit')
    expect(wrapper.get('[role="alert"]').text()).toBe('« Œuf » est déjà au catalogue.')
    await wrapper.get('form input').setValue(' ')
    await wrapper.get('form').trigger('submit')
    expect(wrapper.get('[role="alert"]').text()).toContain('obligatoire')
    expect(calls).toEqual([])
  })

  it('ajoute un ingrédient et l’affiche malgré la recherche en cours', async () => {
    const created: IngredientDto = {
      id: 'i9',
      name: 'Panais',
      category: 'legume',
      diet: 'vegan',
      seasonMonths: null,
    }
    const { wrapper, calls } = await mountView(() => ({ status: 201, body: created }))
    await wrapper.get('input[type="search"]').setValue('oignon')
    await button(wrapper, 'Ajouter un ingrédient').trigger('click')
    await wrapper.get('form input').setValue('Panais')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(calls[0]).toMatchObject({ url: '/api/ingredients?strict=1', method: 'POST' })
    expect(rows(wrapper)).toContain('Panais')
  })

  it('garde la fiche ouverte pendant l’enregistrement', async () => {
    const { wrapper } = await mountView()
    await open(wrapper, 'i1')
    await wrapper.get('form').trigger('submit')
    expect(button(wrapper, 'Annuler').attributes('disabled')).toBeDefined()
    await wrapper.get('form').trigger('keydown', { key: 'Escape' })
    await open(wrapper, 'i2')
    expect(wrapper.get('form').attributes('aria-label')).toBe('Modifier « Potimarron »')
    await flushPromises()
    expect(wrapper.get('#ingredient-i1').text()).toContain('Enregistré')
  })

  it('supprime après confirmation, sauf un ingrédient utilisé', async () => {
    const { wrapper, calls } = await mountView(() => ({ status: 204 }))
    // Remplaçant dans une recette : pas de suppression proposée.
    await open(wrapper, 'i3')
    expect(wrapper.text()).not.toContain('Supprimer du catalogue')
    await button(wrapper, 'Annuler').trigger('click')

    await open(wrapper, 'i4')
    await button(wrapper, 'Supprimer du catalogue').trigger('click')
    expect(calls).toEqual([])
    await button(wrapper, 'Supprimer').trigger('click')
    await flushPromises()
    expect(calls).toMatchObject([{ url: '/api/ingredients/i4', method: 'DELETE' }])
    expect(rows(wrapper)).not.toContain('Œuf')
  })

  it('affiche le refus du serveur', async () => {
    const { wrapper } = await mountView(() => ({
      status: 409,
      body: { message: 'Impossible de le supprimer : il sert dans 1 recette.' },
    }))
    await open(wrapper, 'i4')
    await button(wrapper, 'Supprimer du catalogue').trigger('click')
    await button(wrapper, 'Supprimer').trigger('click')
    await flushPromises()
    expect(wrapper.get('[role="alert"]').text()).toContain('1 recette')
    expect(wrapper.find('form').exists()).toBe(true)
  })
})
