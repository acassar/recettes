import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { routes } from '@/router'
import RecipeFormView from '@/views/RecipeFormView.vue'
import { STORAGE_KEY } from '@/stores/session'
import { group, mockFetch } from './helpers'
import { catalog, recipe } from './recipes'

async function mountView(id?: string) {
  const router = createRouter({ history: createMemoryHistory(), routes })
  await router.push(id ? `/recettes/${id}/modifier` : '/ajouter')
  const wrapper = mount(RecipeFormView, {
    props: id ? { id } : {},
    global: { plugins: [router] },
    attachTo: document.body,
  })
  await flushPromises()
  return { wrapper, router }
}

type Route = Parameters<typeof mockFetch>[0]
const mockGroupFetch = (route: Route) =>
  mockFetch((url, init) => (url === '/api/groups/secret' ? { body: group } : route(url, init)))

describe('Formulaire de recette', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    // Session complète : la navigation vers les autres écrans n'est pas redirigée.
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ activeToken: 'secret', members: { secret: 'm1' } }),
    )
  })

  it('crée une recette avec un ingrédient choisi dans le catalogue', async () => {
    let sent: unknown
    const fetch = mockGroupFetch((url, init) => {
      if (url === '/api/ingredients') return { body: catalog }
      if (init.method === 'POST') {
        sent = JSON.parse(String(init.body))
        return { status: 201, body: recipe({ id: 'new' }) }
      }
      return { body: recipe({ id: 'new' }) }
    })
    const { wrapper, router } = await mountView()

    await wrapper.get('input[placeholder="Velouté de potimarron"]').setValue('Soupe')
    // Recherche sans accent : « echa » trouve « Échalote ».
    await wrapper.get('[aria-label="Ingrédient 1"]').setValue('echa')
    const options = wrapper.findAll('.picker__option')
    expect(options.map((o) => o.text())).toEqual(['Échalote'])
    await options[0]!.trigger('click')
    await wrapper.get('[aria-label="Quantité de l\'ingrédient 1"]').setValue('1,5')
    await wrapper.get('[aria-label="Étape 1"]').setValue('Tout mixer.')
    await wrapper
      .findAll('.chip-toggle')
      .find((b) => b.text() === 'Sans four')!
      .trigger('click')

    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(sent).toMatchObject({
      title: 'Soupe',
      course: 'plat',
      servings: 4,
      steps: ['Tout mixer.'],
      tags: ['Sans four'],
      ingredients: [{ ingredientId: 'i3', quantity: 1.5 }],
    })
    expect(fetch).not.toHaveBeenCalledWith('/api/recipes/new/photo', expect.anything())
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/recettes/new'))
    wrapper.unmount()
  })

  it('refuse un ingrédient qui n’est pas dans le catalogue', async () => {
    const fetch = mockGroupFetch(() => ({ body: catalog }))
    const { wrapper } = await mountView()
    await wrapper.get('input[placeholder="Velouté de potimarron"]').setValue('Soupe')
    await wrapper.get('[aria-label="Ingrédient 1"]').setValue('Tahini')
    expect(wrapper.text()).toContain('Ajouter « Tahini » au catalogue')
    await wrapper.get('form').trigger('submit')
    expect(wrapper.get('[role="alert"]').text()).toContain('Choisis « Tahini » dans la liste')
    expect(fetch).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  it('demande un titre', async () => {
    mockGroupFetch(() => ({ body: catalog }))
    const { wrapper } = await mountView()
    await wrapper.get('form').trigger('submit')
    expect(wrapper.get('[role="alert"]').text()).toBe('Le titre est obligatoire')
    wrapper.unmount()
  })

  it('reprend la recette existante pour la modifier', async () => {
    let sent: { title: string; ingredients: unknown[] } | undefined
    mockGroupFetch((url, init) => {
      if (url === '/api/ingredients') return { body: catalog }
      if (init.method === 'PUT') {
        sent = JSON.parse(String(init.body))
        return { body: recipe() }
      }
      return { body: recipe() }
    })
    const { wrapper, router } = await mountView('r1')
    expect(wrapper.find('h1').text()).toBe('Modifier la recette')
    const titleInput = wrapper.get('input[placeholder="Velouté de potimarron"]')
    expect((titleInput.element as HTMLInputElement).value).toBe('Velouté de potimarron')
    await titleInput.setValue('Velouté rapide')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(sent?.title).toBe('Velouté rapide')
    expect(sent?.ingredients).toHaveLength(2)
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/recettes/r1'))
    wrapper.unmount()
  })

  it('rend un légume remplaçable hors saison', async () => {
    let sent: { ingredients: unknown[] } | undefined
    const courgette = {
      id: 'i9',
      name: 'Courgette',
      category: 'legume' as const,
      diet: 'vegan' as const,
      seasonMonths: [6, 7, 8, 9] as const,
    }
    mockGroupFetch((url, init) => {
      if (url === '/api/ingredients') return { body: [...catalog, courgette] }
      if (init.method === 'PUT') {
        sent = JSON.parse(String(init.body))
        return { body: recipe() }
      }
      return { body: recipe() }
    })
    const { wrapper } = await mountView('r1')
    // Seul le potimarron (saison limitée) propose un remplacement, pas l'oignon.
    expect(wrapper.findAll('.replace')).toHaveLength(1)
    expect(wrapper.get('.replace').text()).toContain('De saison : sept. → janv.')
    const choice = (label: string) =>
      wrapper.findAll('.replace__choice').find((b) => b.text() === label)!
    expect(choice('Indispensable').attributes('aria-pressed')).toBe('true')

    await choice('Remplaçants au choix').trigger('click')
    expect(wrapper.get('.replace__result').text()).toBe('Choisis au moins un remplaçant.')
    await wrapper.get('form').trigger('submit')
    expect(wrapper.get('[role="alert"]').text()).toContain(
      'Choisis au moins un remplaçant pour « Potimarron »',
    )
    expect(sent).toBeUndefined()
    await wrapper.get('.replace__suggestion').trigger('click')
    expect(wrapper.get('.replace__tag').text()).toBe('Courgette')
    expect(wrapper.get('.replace__result').text()).toBe(
      'Avec ces remplaçants, de saison : juin → janv.',
    )

    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(sent?.ingredients[0]).toMatchObject({ replaceable: 'liste', substituteIds: ['i9'] })
    wrapper.unmount()
  })

  it('signale un temps qui n’est pas un nombre', async () => {
    mockGroupFetch(() => ({ body: catalog }))
    const { wrapper } = await mountView()
    await wrapper.get('input[placeholder="Velouté de potimarron"]').setValue('Soupe')
    await wrapper.get('input[placeholder="15"]').setValue('1h')
    await wrapper.get('form').trigger('submit')
    expect(wrapper.get('[role="alert"]').text()).toBe(
      'Le temps de préparation doit être un nombre de minutes.',
    )
    wrapper.unmount()
  })

  it('repart d’un formulaire vide quand on passe de la modification à l’ajout', async () => {
    mockGroupFetch((url) => (url === '/api/ingredients' ? { body: catalog } : { body: recipe() }))
    const { wrapper } = await mountView('r1')
    const titleInput = () =>
      wrapper.get('input[placeholder="Velouté de potimarron"]').element as HTMLInputElement
    expect(titleInput().value).toBe('Velouté de potimarron')
    await wrapper.setProps({ id: undefined })
    await flushPromises()
    expect(wrapper.find('h1').text()).toBe('Nouvelle recette')
    expect(titleInput().value).toBe('')
    wrapper.unmount()
  })
})
