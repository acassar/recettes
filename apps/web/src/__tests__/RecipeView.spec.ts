import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { routes } from '@/router'
import { useConfirm } from '@/composables/useConfirm'
import RecipeView from '@/views/RecipeView.vue'
import { STORAGE_KEY, useSessionStore } from '@/stores/session'
import { useFollowStore } from '@/stores/follow'
import { useRecipesStore } from '@/stores/recipes'
import { group, mockFetch, summary } from './helpers'
import type { RecipeDto, RecipeSubstituteDto } from '@recettes/shared'
import { catalog, recipe } from './recipes'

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
      return { body: { id: 'l1', name: 'Courses', memberIds: null, recipes: [], items: [] } }
    if (url === '/api/shopping-lists') return { body: [] }
    return route(url, init)
  })

describe('Fiche recette', () => {
  beforeEach(() => {
    localStorage.clear()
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
    expect(wrapper.text()).toContain('Ajoutée par Bruno')
    expect(wrapper.text()).toContain('De saison · sept. → janv.')
    expect(wrapper.text()).toContain('Total35 min')
    expect(wrapper.text()).toContain('Une pointe de muscade.')
  })

  it('propose le suivi, puis de reprendre à l’étape en cours', async () => {
    mockGroupFetch(() => ({ body: recipe() }))
    const follow = useFollowStore()
    follow.start({ recipeId: 'r1', groupId: 'g1', title: 'Velouté', servings: 2 })
    const { wrapper } = await mountView()
    const button = wrapper.get('.recipe__follow-btn')
    expect(button.text()).toBe('Suivre la recette')
    // La fiche reprend les parts du suivi, et les parts changées ici y comptent.
    expect(wrapper.text()).toContain('2 parts')
    await wrapper.get('[aria-label="Plus de parts"]').trigger('click')
    await button.trigger('click')
    expect(follow.progress('r1')?.servings).toBe(3)
    follow.update('r1', { step: 0 })
    await flushPromises()
    expect(button.text()).toBe('Reprendre à l’étape 1')
    expect(wrapper.text()).toContain('Recommencer au début')
  })

  describe('légume remplaçable', () => {
    const courgette: RecipeSubstituteDto = {
      ingredientId: 'i9',
      name: 'Courgette',
      category: 'legume',
      seasonMonths: [6, 7, 8, 9],
    }
    const withPotimarron = (line: Partial<RecipeDto['ingredients'][number]>) => {
      const r = recipe()
      r.ingredients[0] = { ...r.ingredients[0]!, ...line }
      return r
    }
    const replaceText = (wrapper: Awaited<ReturnType<typeof mountView>>['wrapper']) =>
      wrapper.get('.recipe__replace').text()

    afterEach(() => vi.useRealTimers())

    it('suggère le remplaçant de saison', async () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date(2026, 6, 10))
      mockGroupFetch(() => ({
        body: withPotimarron({ replaceable: 'liste', substitutes: [courgette] }),
      }))
      const { wrapper } = await mountView()
      expect(replaceText(wrapper)).toBe('Hors saison : prends plutôt courgette')
      expect(wrapper.find('.recipe__replace--swap').exists()).toBe(true)
    })

    it('donne les remplaçants quand le produit est de saison', async () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date(2026, 11, 10))
      mockGroupFetch(() => ({
        body: withPotimarron({ replaceable: 'liste', substitutes: [courgette] }),
      }))
      const { wrapper } = await mountView()
      expect(replaceText(wrapper)).toBe('ou courgette')
      expect(wrapper.find('.recipe__replace--swap').exists()).toBe(false)
    })

    it('propose des légumes de saison du catalogue', async () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date(2026, 6, 10))
      mockGroupFetch((url) =>
        url === '/api/ingredients'
          ? {
              body: [
                ...catalog,
                {
                  id: 'i9',
                  name: 'Courgette',
                  category: 'legume',
                  diet: 'vegan',
                  seasonMonths: [6, 7, 8, 9],
                },
              ],
            }
          : { body: withPotimarron({ replaceable: 'saison' }) },
      )
      const { wrapper } = await mountView()
      await flushPromises()
      expect(replaceText(wrapper)).toBe(
        'Hors saison : remplace par tout autre légume de saison (courgette…)',
      )
    })
  })

  it('renomme une recette liée dans ce groupe seulement', async () => {
    const groups = [
      { id: 'g1', name: 'Maison' },
      { id: 'g2', name: 'Club' },
    ]
    const fetch = mockGroupFetch((_url, init) => ({
      body: recipe({ groups, groupTitle: init.method === 'PUT' ? 'La soupe de Mamie' : null }),
    }))
    const { wrapper } = await mountView()
    await wrapper.get('.group-title__open').trigger('click')
    await wrapper.get('#group-title').setValue('La soupe de Mamie')
    await wrapper.get('.group-title__form').trigger('submit')
    await flushPromises()
    const put = fetch.mock.calls.find(([, init]) => init?.method === 'PUT')!
    expect(put[0]).toBe('/api/recipes/r1/group-title')
    expect(put[1]?.body).toBe(JSON.stringify({ title: 'La soupe de Mamie' }))
    expect(wrapper.get('h1').text()).toBe('La soupe de Mamie')
    expect(wrapper.get('.group-title__common').text()).toContain('Velouté de potimarron')
  })

  it('ne propose pas de nom propre au groupe si la recette n’est pas liée', async () => {
    mockGroupFetch(() => ({ body: recipe() }))
    const { wrapper } = await mountView()
    expect(wrapper.find('.group-title').exists()).toBe(false)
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

  it('ajoute une note du groupe', async () => {
    const fetch = mockGroupFetch((url, init) =>
      init.method === 'POST'
        ? {
            status: 201,
            body: {
              id: 'n2',
              text: 'Testée au lait de coco.',
              member: { id: 'm1', name: 'Alice', color: '#2F5D3A' },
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

  describe('favori', () => {
    const heart = (wrapper: Awaited<ReturnType<typeof mountView>>['wrapper']) =>
      wrapper.get('.recipe__fav')

    it('ajoute puis retire la recette de mes favoris', async () => {
      // Bruno l'a déjà en favori : ça ne compte pas pour Alice (m1).
      const fetch = mockGroupFetch((url) =>
        url === '/api/recipes/r1/favorite'
          ? { status: 204 }
          : { body: recipe({ favoritedBy: ['m2'] }) },
      )
      const { wrapper } = await mountView()
      expect(heart(wrapper).attributes('aria-pressed')).toBe('false')
      expect(heart(wrapper).attributes('aria-label')).toBe('Ajouter à mes favoris')

      await heart(wrapper).trigger('click')
      await flushPromises()
      expect(fetch).toHaveBeenLastCalledWith(
        '/api/recipes/r1/favorite',
        expect.objectContaining({ method: 'PUT' }),
      )
      expect(heart(wrapper).attributes('aria-pressed')).toBe('true')
      expect(heart(wrapper).classes()).toContain('recipe__fav--on')

      await heart(wrapper).trigger('click')
      await flushPromises()
      expect(fetch).toHaveBeenLastCalledWith(
        '/api/recipes/r1/favorite',
        expect.objectContaining({ method: 'DELETE' }),
      )
      expect(heart(wrapper).attributes('aria-label')).toBe('Ajouter à mes favoris')
    })

    it('revient en arrière si l’API refuse', async () => {
      mockGroupFetch((url) =>
        url === '/api/recipes/r1/favorite'
          ? { status: 500, body: { message: 'Serveur indisponible' } }
          : { body: recipe() },
      )
      const { wrapper } = await mountView()
      await heart(wrapper).trigger('click')
      await flushPromises()
      expect(heart(wrapper).attributes('aria-pressed')).toBe('false')
      expect(wrapper.find('[role="alert"]').exists()).toBe(true)
    })

    it('met à jour la liste des favoris déjà chargée', async () => {
      mockGroupFetch((url) =>
        url === '/api/recipes/r1/favorite'
          ? { status: 204 }
          : url === '/api/search/recipes'
            ? { body: [summary({ id: 'r1' })] }
            : { body: recipe() },
      )
      const store = useRecipesStore()
      await store.load()
      const { wrapper } = await mountView()
      await heart(wrapper).trigger('click')
      await flushPromises()
      expect(store.summaries[0]!.favoritedBy).toEqual(['m1'])
    })

    it('n’apparaît pas dans la corbeille', async () => {
      mockGroupFetch(() => ({ body: recipe({ deletedAt: '2026-12-19T12:00:00.000Z' }) }))
      const { wrapper } = await mountView()
      expect(wrapper.find('.recipe__fav').exists()).toBe(false)
    })
  })

  it('met à la corbeille après confirmation', async () => {
    const fetch = mockGroupFetch((_url, init) =>
      init.method === 'DELETE' ? { status: 204 } : { body: init.method ? [] : recipe() },
    )
    const { wrapper, router } = await mountView()
    await wrapper.get('.recipe__trash-btn').trigger('click')
    await flushPromises()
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

  describe('suppression d’une recette partagée', () => {
    const shared = () =>
      recipe({
        groups: [
          { id: group.id, name: group.name },
          { id: 'g2', name: 'Club' },
        ],
      })
    async function choose(label: string) {
      const fetch = mockGroupFetch((url, init) =>
        init.method === 'DELETE' || url.endsWith('/leave')
          ? { status: 204 }
          : { body: url === '/api/recipes/trash' ? [] : shared() },
      )
      await useSessionStore().restore()
      const { wrapper, router } = await mountView()
      expect(wrapper.text()).not.toContain('Dans ce groupe seulement')
      await wrapper.get('.recipe__trash-btn').trigger('click')
      await flushPromises()
      expect(wrapper.get('.recipe__confirm strong').text()).toBe('Club')
      await wrapper
        .findAll('.recipe__confirm button')
        .find((b) => b.text() === label)!
        .trigger('click')
      await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('trash'))
      return fetch.mock.calls
        .filter(([, init]) => init?.method === 'DELETE' || init?.method === 'POST')
        .map(([url, init]) => `${init?.method} ${url}`)
    }

    it('voit un partage fait depuis l’ouverture de la fiche', async () => {
      let current = recipe()
      mockGroupFetch(() => ({ body: current }))
      await useSessionStore().restore()
      const { wrapper } = await mountView()
      current = shared()
      await wrapper.get('.recipe__trash-btn').trigger('click')
      await flushPromises()
      expect(wrapper.get('.recipe__confirm').text()).toContain('Dans ce groupe seulement')
    })

    it('met à jour la liste des recettes en mémoire', async () => {
      let gone = false
      mockGroupFetch((url) => {
        if (url.endsWith('/leave')) gone = true
        if (url === '/api/search/recipes') return { body: gone ? [] : [summary({ id: 'r1' })] }
        return url.endsWith('/leave')
          ? { status: 204 }
          : { body: url === '/api/recipes/trash' ? [] : shared() }
      })
      await useSessionStore().restore()
      const store = useRecipesStore()
      await store.load()
      const { wrapper } = await mountView()
      await wrapper.get('.recipe__trash-btn').trigger('click')
      await flushPromises()
      await wrapper.get('.recipe__confirm .btn--danger').trigger('click')
      await flushPromises()
      expect(store.summaries).toEqual([])
    })

    it('peut la laisser aux autres groupes', async () => {
      expect(await choose('Dans ce groupe seulement')).toEqual(['POST /api/recipes/r1/leave'])
    })

    it('peut la supprimer partout', async () => {
      expect(await choose('Dans tous les groupes')).toEqual(['DELETE /api/recipes/r1'])
    })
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

  it('demande avant de supprimer une note', async () => {
    const fetch = mockGroupFetch((_url, init) =>
      init.method === 'DELETE' ? { status: 204 } : { body: recipe() },
    )
    const { wrapper } = await mountView()
    const { request, answer } = useConfirm()
    const deletes = () => fetch.mock.calls.filter(([, init]) => init?.method === 'DELETE')
    await wrapper.get('.recipe__note-delete').trigger('click')
    expect(request.value?.text).toBe('« Une pointe de muscade. »')
    answer(false)
    await flushPromises()
    expect(deletes()).toHaveLength(0)
    await wrapper.get('.recipe__note-delete').trigger('click')
    answer(true)
    await flushPromises()
    expect(deletes()).toHaveLength(1)
    expect(wrapper.text()).not.toContain('Une pointe de muscade.')
  })
})
