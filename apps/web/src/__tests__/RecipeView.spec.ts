import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { routes } from '@/router'
import RecipeView from '@/views/RecipeView.vue'
import { STORAGE_KEY } from '@/stores/session'
import { group, mockFetch } from './helpers'
import { recipe } from './recipes'

async function mountView() {
  const router = createRouter({ history: createMemoryHistory(), routes })
  const wrapper = mount(RecipeView, { props: { id: 'r1' }, global: { plugins: [router] } })
  await flushPromises()
  return { wrapper, router }
}

type Route = Parameters<typeof mockFetch>[0]
const mockGroupFetch = (route: Route) =>
  mockFetch((url, init) => {
    if (url === '/api/groups/secret') return { body: group }
    if (url === '/api/shopping-list')
      return { body: { id: 'l1', name: 'Courses', recipes: [], items: [] } }
    return route(url, init)
  })

describe('Fiche recette', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    // Session complète : la navigation vers les autres écrans n'est pas redirigée.
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ activeToken: 'secret', members: { secret: 'm1' } }),
    )
  })

  it('s’affiche joliment sans photo', async () => {
    mockGroupFetch(() => ({ body: recipe() }))
    const { wrapper } = await mountView()
    expect(wrapper.find('h1').text()).toBe('Velouté de potimarron')
    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.find('.recipe__hero--empty').exists()).toBe(true)
    expect(wrapper.text()).toContain('Ajoutée par Diane')
    expect(wrapper.text()).toContain('De saison · sept. → janv.')
    expect(wrapper.text()).toContain('Total35 min')
    expect(wrapper.text()).toContain('Une pointe de muscade.')
  })

  it('ajuste les quantités au nombre de parts', async () => {
    mockGroupFetch(() => ({ body: recipe() }))
    const { wrapper } = await mountView()
    const quantities = () => wrapper.findAll('.recipe__qty').map((q) => q.text())
    expect(quantities()).toEqual(['1 kg', '2'])
    await wrapper.get('[aria-label="Plus de parts"]').trigger('click')
    await wrapper.get('[aria-label="Plus de parts"]').trigger('click')
    expect(wrapper.text()).toContain('6 parts')
    expect(quantities()).toEqual(['1 ½ kg', '3'])
  })

  it('ajoute une note de la famille', async () => {
    const fetch = mockGroupFetch((url, init) =>
      init.method === 'POST'
        ? {
            status: 201,
            body: {
              id: 'n2',
              text: 'Testée au lait de coco.',
              member: { id: 'm1', name: 'Adrien', color: '#2F5D3A' },
              createdAt: '2026-12-19T11:00:00.000Z',
            },
          }
        : { body: recipe() },
    )
    const { wrapper } = await mountView()
    await wrapper.get('form').trigger('submit')
    expect(wrapper.get('[role="alert"]').text()).toBe('La note est vide')

    await wrapper.get('#note').setValue('Testée au lait de coco.')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(fetch).toHaveBeenLastCalledWith('/api/recipes/r1/notes', expect.anything())
    expect(wrapper.findAll('.recipe__note')).toHaveLength(2)
    expect((wrapper.get('#note').element as HTMLInputElement).value).toBe('')
  })

  it('met à la corbeille après confirmation', async () => {
    const fetch = mockGroupFetch((_url, init) =>
      init.method === 'DELETE' ? { status: 204 } : { body: init.method ? [] : recipe() },
    )
    const { wrapper, router } = await mountView()
    await wrapper.get('.recipe__trash-btn').trigger('click')
    const deletes = () => fetch.mock.calls.filter(([, init]) => init?.method === 'DELETE')
    expect(deletes()).toHaveLength(0)
    await wrapper.get('.btn--danger').trigger('click')
    await flushPromises()
    expect(fetch).toHaveBeenCalledWith(
      '/api/recipes/r1',
      expect.objectContaining({ method: 'DELETE' }),
    )
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('trash'))
  })

  it('propose de restaurer une recette de la corbeille', async () => {
    mockGroupFetch(() => ({ body: recipe({ deletedAt: '2026-12-19T12:00:00.000Z' }) }))
    const { wrapper } = await mountView()
    expect(wrapper.text()).toContain('Cette recette est dans la corbeille.')
    expect(wrapper.find('.recipe__edit').exists()).toBe(false)
  })

  it('n’affiche pas de saison vide quand les produits n’ont aucun mois en commun', async () => {
    mockGroupFetch(() => ({ body: recipe({ seasonMonths: [] }) }))
    const { wrapper } = await mountView()
    expect(wrapper.text()).not.toContain('De saison')
  })
})
