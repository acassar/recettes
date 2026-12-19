import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import type { ShoppingListDto } from '@recettes/shared'
import { routes } from '@/router'
import { STORAGE_KEY, useSessionStore } from '@/stores/session'
import AddToShoppingButton from '@/components/AddToShoppingButton.vue'
import ShoppingView from '@/views/ShoppingView.vue'
import { group, mockFetch } from './helpers'

/** Faux Socket.IO : on déclenche à la main les événements du serveur. */
const socket = vi.hoisted(() => {
  const handlers = new Map<string, ((value: unknown) => void)[]>()
  return {
    handlers,
    options: null as unknown,
    on(event: string, fn: (value: unknown) => void) {
      handlers.set(event, [...(handlers.get(event) ?? []), fn])
    },
    disconnect: vi.fn<() => void>(),
    connect: vi.fn<() => void>(),
    fire(event: string, value?: unknown) {
      for (const fn of handlers.get(event) ?? []) fn(value)
    },
  }
})
vi.mock('socket.io-client', () => ({
  io: (options: unknown) => {
    socket.options = options
    return socket
  },
}))

const list: ShoppingListDto = {
  id: 'l1',
  name: 'Courses',
  recipes: [{ recipeId: 'r1', title: 'Gratin de poireaux', servings: 6 }],
  items: [
    {
      id: 'i1',
      ingredientId: 'ing1',
      label: 'Poireau',
      quantity: 6,
      unit: null,
      category: 'legume',
      checked: true,
      checkedByMemberId: 'm2',
      checkedAt: '2026-12-19T10:00:00.000Z',
      recipeTitles: ['Gratin de poireaux'],
    },
    {
      id: 'i2',
      ingredientId: 'ing2',
      label: 'Crème fraîche',
      quantity: 22.5,
      unit: 'cl',
      category: 'cremerie',
      checked: false,
      checkedByMemberId: null,
      checkedAt: null,
      recipeTitles: ['Gratin de poireaux'],
    },
  ],
}

async function mountWithSession(component: object, props: Record<string, unknown> = {}) {
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({ activeToken: 'secret', members: { secret: 'm1' } }),
  )
  const router = createRouter({ history: createMemoryHistory(), routes })
  await router.push('/courses')
  await useSessionStore().restore()
  const wrapper = mount(component as never, { props, global: { plugins: [router] } } as never)
  await flushPromises()
  return wrapper
}

describe('Courses', () => {
  beforeEach(() => {
    localStorage.clear()
    socket.handlers.clear()
    setActivePinia(createPinia())
  })

  it('range la liste par rayon et dit qui a coché', async () => {
    mockFetch((url) => ({ body: url.startsWith('/api/shopping-list') ? list : group }))
    const wrapper = await mountWithSession(ShoppingView)

    const options = socket.options as { path: string; auth: (cb: (a: unknown) => void) => void }
    expect(options.path).toBe('/api/socket.io')
    const auth = vi.fn<(a: unknown) => void>()
    options.auth(auth)
    expect(auth).toHaveBeenCalledWith({ token: 'secret', memberId: 'm1' })
    expect(wrapper.findAll('.shop__aisle-title').map((h) => h.text())).toEqual([
      'Légumes',
      'Crèmerie & œufs',
    ])
    expect(wrapper.text()).toContain('coché par Diane')
    expect(wrapper.text()).toContain('22,5 cl')
    expect(wrapper.text()).toContain('1 / 2 dans le panier')
    expect(wrapper.text()).toContain('Gratin de poireaux · 6 p.')
  })

  it('affiche qui fait les courses en même temps et suit la liste en direct', async () => {
    mockFetch((url) => ({ body: url.startsWith('/api/shopping-list') ? list : group }))
    const wrapper = await mountWithSession(ShoppingView)

    socket.fire('presence', ['m1', 'm2'])
    await flushPromises()
    expect(wrapper.text()).toContain('Diane fait les courses avec toi')

    socket.fire('list', { ...list, items: list.items.map((i) => ({ ...i, checked: true })) })
    await flushPromises()
    expect(wrapper.text()).toContain('2 / 2 dans le panier')
  })

  it('coche tout de suite et enregistre au nom de la personne', async () => {
    const fetch = mockFetch((url) => ({
      body: url.startsWith('/api/shopping-list') ? list : group,
    }))
    const wrapper = await mountWithSession(ShoppingView)

    const creme = wrapper.findAll('.shop__toggle')[1]!
    await creme.trigger('click')
    expect(creme.attributes('aria-pressed')).toBe('true')
    const [url, init] = fetch.mock.calls.at(-1)!
    expect(url).toBe('/api/shopping-list/items/i2')
    expect(init).toMatchObject({ method: 'PATCH', body: '{"checked":true}' })
  })

  it('masque les articles cochés', async () => {
    mockFetch((url) => ({ body: url.startsWith('/api/shopping-list') ? list : group }))
    const wrapper = await mountWithSession(ShoppingView)
    await wrapper.find('.shop__link').trigger('click')
    expect(wrapper.text()).not.toContain('Poireau')
    expect(localStorage.getItem('recettes.shopping.hideChecked')).toBe('1')
  })

  it('vérifie l’article libre avant de l’envoyer', async () => {
    const fetch = mockFetch((url) => ({
      body: url.startsWith('/api/shopping-list') ? list : group,
    }))
    const wrapper = await mountWithSession(ShoppingView)
    const calls = fetch.mock.calls.length
    await wrapper.find('form').trigger('submit')
    expect(wrapper.find('#shop-add-error').text()).toBe('Écris le nom de l’article')
    expect(fetch.mock.calls.length).toBe(calls)

    await wrapper.find('#shop-add').setValue('Lessive')
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    const [url, init] = fetch.mock.calls.at(-1)!
    expect(url).toBe('/api/shopping-list/items')
    expect(init?.body).toBe('{"label":"Lessive"}')
  })

  it('retente une fois quand le serveur coupe la connexion', async () => {
    vi.useFakeTimers()
    try {
      mockFetch((url) => ({ body: url.startsWith('/api/shopping-list') ? list : group }))
      await mountWithSession(ShoppingView)
      socket.fire('disconnect', 'io server disconnect')
      socket.fire('disconnect', 'io server disconnect')
      vi.advanceTimersByTime(1000)
      expect(socket.connect).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('ne boucle pas quand le serveur coupe juste après la connexion', async () => {
    vi.useFakeTimers()
    try {
      mockFetch((url) => ({ body: url.startsWith('/api/shopping-list') ? list : group }))
      await mountWithSession(ShoppingView)
      socket.connect.mockClear()
      for (let n = 0; n < 3; n++) {
        socket.fire('disconnect', 'io server disconnect')
        vi.advanceTimersByTime(1000)
        socket.fire('connect')
      }
      expect(socket.connect).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('ne défait que sa coche si l’envoi échoue', async () => {
    mockFetch((url, init) =>
      init.method === 'PATCH'
        ? { status: 500, body: { message: 'Serveur indisponible' } }
        : { body: url.startsWith('/api/shopping-list') ? list : group },
    )
    const wrapper = await mountWithSession(ShoppingView)
    socket.fire('connect')
    const creme = wrapper.findAll('.shop__toggle')[1]!
    await creme.trigger('click')
    // Pendant l'envoi, Diane décoche le poireau : ce changement doit rester.
    socket.fire('list', {
      ...list,
      items: list.items.map((i) => ({ ...i, checked: false, checkedByMemberId: null })),
    })
    await flushPromises()
    expect(wrapper.find('[role="alert"]').text()).toBe('Serveur indisponible')
    const pressed = wrapper.findAll('.shop__toggle').map((b) => b.attributes('aria-pressed'))
    expect(pressed).toEqual(['false', 'false'])
  })

  it('coupe le temps réel en quittant l’écran', async () => {
    mockFetch((url) => ({ body: url.startsWith('/api/shopping-list') ? list : group }))
    const wrapper = await mountWithSession(ShoppingView)
    wrapper.unmount()
    expect(socket.disconnect).toHaveBeenCalled()
  })
})

describe('Ajouter aux courses', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('ajoute la recette avec ses parts', async () => {
    const added = {
      ...list,
      recipes: [...list.recipes, { recipeId: 'r9', title: 'Tarte', servings: 6 }],
    }
    const fetch = mockFetch((url, init) => ({
      body: url.startsWith('/api/shopping-list') ? (init.method === 'POST' ? added : list) : group,
    }))
    const wrapper = await mountWithSession(AddToShoppingButton, { recipeId: 'r9', servings: 6 })
    expect(wrapper.find('button').text()).toBe('Ajouter aux courses')
    await wrapper.find('button').trigger('click')
    await flushPromises()
    const [url, init] = fetch.mock.calls.at(-1)!
    expect(url).toBe('/api/shopping-list/recipes')
    expect(init).toMatchObject({ method: 'POST', body: '{"recipeId":"r9","servings":6}' })
    expect(wrapper.find('button').text()).toBe('Dans la liste de courses')
    expect(wrapper.text()).toContain('Voir la liste')
  })

  it('sait qu’une recette est déjà dans la liste', async () => {
    mockFetch((url) => ({ body: url.startsWith('/api/shopping-list') ? list : group }))
    const wrapper = await mountWithSession(AddToShoppingButton, { recipeId: 'r1' })
    expect(wrapper.find('button').text()).toBe('Dans la liste de courses')
    await (wrapper.setProps as (props: object) => Promise<void>)({ recipeId: 'r2' })
    expect(wrapper.find('button').text()).toBe('Ajouter aux courses')
  })
})
