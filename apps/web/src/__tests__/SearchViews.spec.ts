import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import type { Component } from 'vue'
import { routes } from '@/router'
import HomeView from '@/views/HomeView.vue'
import SearchFiltersView from '@/views/SearchFiltersView.vue'
import SearchView from '@/views/SearchView.vue'
import FavoritesView from '@/views/FavoritesView.vue'
import { mockFetch, sampleRecipes, setReadySession, summary } from './helpers'

const ingredients = [
  {
    id: 'poireau',
    name: 'Poireau',
    category: 'legume',
    diet: 'vegan',
    seasonMonths: [9, 10, 11, 12, 1, 2, 3, 4],
  },
  {
    id: 'navet',
    name: 'Navet',
    category: 'legume',
    diet: 'vegan',
    seasonMonths: [10, 11, 12, 1, 2, 3],
  },
  { id: 'fraise', name: 'Fraise', category: 'fruit', diet: 'vegan', seasonMonths: [4, 5, 6, 7] },
]

function serve(recipes = sampleRecipes()) {
  return mockFetch((url) => {
    if (url === '/api/search/recipes') return { body: recipes }
    if (url === '/api/ingredients') return { body: ingredients }
    return { status: 404, body: { message: 'inconnu' } }
  })
}

async function mountAt(view: Component, path: string) {
  const router = createRouter({ history: createMemoryHistory(), routes })
  // Pas de garde dans ces tests : la session est préparée à la main.
  router.beforeEach(() => true)
  await router.push(path)
  const wrapper = mount(view, { global: { plugins: [router] } })
  await flushPromises()
  return { wrapper, router }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  vi.setSystemTime(new Date(2026, 11, 15, 12))
  localStorage.clear()
  setActivePinia(createPinia())
  setReadySession()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('Accueil', () => {
  it('montre les recettes de saison, la recette de la semaine et les envies', async () => {
    serve()
    const { wrapper } = await mountAt(HomeView, '/')
    expect(wrapper.text()).toContain('en décembre')
    expect(wrapper.text()).toContain('Recette de la semaine')
    const titles = wrapper.findAll('.recipe-card__title').map((t) => t.text())
    expect(titles.sort()).toEqual(['Gratin de poireaux', 'Pot-au-feu', 'Pâtes au beurre'])
    expect(wrapper.text()).not.toContain('Tarte aux fraises')
    // Envies : compteurs calculés sur toutes les recettes.
    const cravings = wrapper.findAll('.craving').map((c) => c.text())
    expect(cravings).toContain('Desserts1 recette')
    expect(cravings).toContain('Mes favoris1 recette')
  })

  it('filtre par légume du moment', async () => {
    serve()
    const { wrapper } = await mountAt(HomeView, '/')
    const chips = wrapper.findAll('.chip').map((c) => c.text())
    expect(chips).toEqual(['Tous', 'Poireau', 'Navet'])
    await wrapper.findAll('.chip')[2]!.trigger('click')
    const titles = wrapper.findAll('.recipe-card__title').map((t) => t.text())
    expect(titles).toEqual(['Pot-au-feu'])
    expect(wrapper.find('.home__more').attributes('href')).toBe(
      '/recherche?saison=maintenant&avec=navet',
    )
  })

  it('montre à part les recettes sans produit de saison, les plus récentes d’abord', async () => {
    const cookies = summary({
      id: 'cookies',
      title: 'Cookies',
      course: 'dessert',
      createdAt: '2026-12-20T10:00:00.000Z',
    })
    serve([...sampleRecipes(), cookies])
    const { wrapper } = await mountAt(HomeView, '/')
    const section = wrapper.find('.home__timeless')
    expect(section.text()).toContain('Toute l’année')
    expect(section.findAll('.recipe-card__title').map((t) => t.text())).toEqual([
      'Cookies',
      'Pâtes au beurre',
    ])
    expect(section.find('.home__more').attributes('href')).toBe(
      '/recherche?saison=intemporelle&tri=recentes',
    )
  })

  it('mène à toutes les recettes, même celles hors saison', async () => {
    serve()
    const { wrapper } = await mountAt(HomeView, '/')
    const all = wrapper.find('.home__all')
    expect(all.text()).toBe('Voir toutes les recettes (4)')
    expect(all.attributes('href')).toBe('/recherche')
  })

  it('invite à ajouter une recette quand il n’y en a pas', async () => {
    serve([])
    const { wrapper } = await mountAt(HomeView, '/')
    expect(wrapper.text()).toContain('Ajoute ta première recette')
  })

  it('le dit quand rien n’est de saison', async () => {
    serve(sampleRecipes().filter((r) => r.id === 'tarte'))
    const { wrapper } = await mountAt(HomeView, '/')
    expect(wrapper.text()).toContain('Rien de saison en décembre')
  })
})

describe('Recherche', () => {
  it('lit les filtres dans l’adresse et les retire un par un', async () => {
    serve()
    const { wrapper, router } = await mountAt(SearchView, '/recherche?q=poireau&regime=vegetarien')
    expect(wrapper.find('input').element.value).toBe('poireau')
    expect(wrapper.findAll('.recipe-card__title').map((t) => t.text())).toEqual([
      'Gratin de poireaux',
    ])
    expect(wrapper.find('.search__filters').text()).toContain('Filtres · 1')

    await wrapper.find('.search__chip').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ q: 'poireau' })
    expect(wrapper.findAll('.recipe-card__title')).toHaveLength(2)
  })

  it('met le texte dans l’adresse après la frappe', async () => {
    serve()
    const { wrapper, router } = await mountAt(SearchView, '/recherche')
    await wrapper.find('input').setValue('fraise')
    vi.advanceTimersByTime(250)
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ q: 'fraise' })
    expect(wrapper.findAll('.recipe-card__title').map((t) => t.text())).toEqual([
      'Tarte aux fraises',
    ])
  })

  it('garde le texte en cours de frappe en retirant un filtre ou en ouvrant les filtres', async () => {
    serve()
    const { wrapper, router } = await mountAt(SearchView, '/recherche?q=gratin&regime=vegetarien')
    await wrapper.find('input').setValue('pot')
    expect(wrapper.find('.search__filters').attributes('href')).toBe(
      '/recherche/filtres?q=pot&regime=vegetarien',
    )
    await wrapper.find('.search__chip').trigger('click')
    await flushPromises()
    vi.advanceTimersByTime(250)
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ q: 'pot' })
    expect(wrapper.find('input').element.value).toBe('pot')
  })

  it('montre un filtre de personne inconnue pour pouvoir le retirer', async () => {
    serve()
    const { wrapper } = await mountAt(SearchView, '/recherche?favori=m9')
    expect(wrapper.find('.search__chip').text()).toContain('Favoris d’une personne inconnue')
  })

  it('propose de tout effacer quand rien ne correspond', async () => {
    serve()
    const { wrapper, router } = await mountAt(SearchView, '/recherche?q=chocolat&tri=alpha')
    expect(wrapper.text()).toContain('Aucune recette ne correspond')
    await wrapper.find('.search__empty button').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ tri: 'alpha' })
  })
})

describe('Filtres', () => {
  it('compte en direct et applique au clic', async () => {
    serve()
    const { wrapper, router } = await mountAt(SearchFiltersView, '/recherche/filtres?q=poireau')
    const apply = () => wrapper.find('.filters__apply')
    expect(apply().text()).toBe('Voir 2 recettes')

    const option = (label: string) => wrapper.findAll('.option').find((o) => o.text() === label)!
    await option('Végétarien').trigger('click')
    expect(option('Végétarien').attributes('aria-pressed')).toBe('true')
    expect(apply().text()).toBe('Voir 1 recette')
    // Rien n'est appliqué avant le clic.
    expect(router.currentRoute.value.name).toBe('search-filters')

    await apply().trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.name).toBe('search')
    expect(router.currentRoute.value.query).toEqual({ q: 'poireau', regime: 'vegetarien' })
  })

  it('ajoute un ingrédient à éviter', async () => {
    serve()
    const { wrapper } = await mountAt(SearchFiltersView, '/recherche/filtres')
    await wrapper.find('.filters__ingredient input').setValue('nav')
    const suggestion = wrapper.find('.suggestion')
    expect(suggestion.text()).toContain('Navet')
    await suggestion.findAll('button')[1]!.trigger('click')
    expect(wrapper.text()).toContain('Sans navet')
    expect(wrapper.find('.filters__apply').text()).toBe('Voir 3 recettes')
  })

  it('suggère un ingrédient en plusieurs mots', async () => {
    serve([
      ...sampleRecipes(),
      summary({
        ingredients: [
          {
            id: 'pdt',
            name: 'Pomme de terre',
            optional: false,
            replaceable: null,
            substituteIds: [],
          },
        ],
      }),
    ])
    const { wrapper } = await mountAt(SearchFiltersView, '/recherche/filtres')
    await wrapper.find('.filters__ingredient input').setValue('pomme de t')
    expect(wrapper.find('.suggestion').text()).toContain('Pomme de terre')
  })

  it('Effacer garde le texte cherché', async () => {
    serve()
    const { wrapper, router } = await mountAt(
      SearchFiltersView,
      '/recherche/filtres?q=poireau&regime=vegan',
    )
    await wrapper.find('.filters__reset').trigger('click')
    await wrapper.find('.filters__apply').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ q: 'poireau' })
  })
})

describe('Favoris', () => {
  it('liste les favoris de la personne', async () => {
    serve()
    const { wrapper } = await mountAt(FavoritesView, '/favoris')
    expect(wrapper.findAll('.recipe-card__title').map((t) => t.text())).toEqual([
      'Gratin de poireaux',
    ])
  })
})
