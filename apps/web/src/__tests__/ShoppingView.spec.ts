import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import type { RestrictedListDto, ShoppingListDto } from '@recettes/shared'
import { routes } from '@/router'
import { STORAGE_KEY, useSessionStore } from '@/stores/session'
import AddToShoppingButton from '@/components/AddToShoppingButton.vue'
import { useConfirm } from '@/composables/useConfirm'
import ShoppingView from '@/views/ShoppingView.vue'
import { group, mockFetch as mockServer } from './helpers'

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
  memberIds: null,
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

/** Faux serveur sans liste restreinte, sauf si la route en donne. */
let restricted: RestrictedListDto[] = []
const mockFetch: typeof mockServer = (route) =>
  mockServer((url, init) =>
    url === '/api/shopping-lists' && !init.method ? { body: restricted } : route(url, init),
  )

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
    restricted = []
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
    expect(auth).toHaveBeenCalledWith({ token: 'secret', memberId: 'm1', listId: null })
    expect(wrapper.findAll('.shop__aisle-title').map((h) => h.text())).toEqual([
      'Légumes',
      'Crèmerie & œufs',
    ])
    expect(wrapper.text()).toContain('coché par Bruno')
    expect(wrapper.text()).toContain('22,5 cl')
    expect(wrapper.text()).toContain('1 / 2 dans le panier')
    expect(wrapper.text()).toContain('Gratin de poireaux · 6 p.')
  })

  it('affiche qui fait les courses en même temps et suit la liste en direct', async () => {
    mockFetch((url) => ({ body: url.startsWith('/api/shopping-list') ? list : group }))
    const wrapper = await mountWithSession(ShoppingView)

    socket.fire('presence', ['m1', 'm2'])
    await flushPromises()
    expect(wrapper.text()).toContain('Bruno fait les courses avec toi')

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
    // Pendant l'envoi, Bruno décoche le poireau : ce changement doit rester.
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

describe('Avec qui faire les courses', () => {
  const small: ShoppingListDto = { ...list, id: 'l2', memberIds: ['m1', 'm2'], recipes: [] }
  const chips = (wrapper: Awaited<ReturnType<typeof mountWithSession>>) =>
    wrapper.findAll('.who__list')

  /** Serveur avec la liste du groupe et une liste avec Bruno. */
  function serve(state = { gone: false }) {
    return mockFetch((url, init) => {
      if (url === '/api/shopping-lists' && init.method === 'POST') return { body: small }
      if (url === '/api/shopping-lists/l2') return { status: 204 }
      if (url.endsWith('?list=l2')) {
        return state.gone ? { status: 404, body: { message: 'Partie' } } : { body: small }
      }
      return { body: url.startsWith('/api/shopping-list') ? list : group }
    })
  }

  beforeEach(() => {
    localStorage.clear()
    restricted = [{ id: 'l2', memberIds: ['m1', 'm2'], remaining: 3 }]
    socket.handlers.clear()
    setActivePinia(createPinia())
  })

  it('passe à une liste restreinte, la retient et y envoie les coches', async () => {
    const fetch = serve()
    const wrapper = await mountWithSession(ShoppingView)
    expect(chips(wrapper).map((c) => c.text())).toEqual([
      'Tout le groupe',
      'Avec Bruno 3',
      'Choisir',
    ])

    await chips(wrapper)[1]!.trigger('click')
    await flushPromises()
    expect(chips(wrapper)[1]!.attributes('aria-pressed')).toBe('true')
    expect(JSON.parse(localStorage.getItem('recettes.shopping.selected')!)).toEqual({ m1: 'l2' })
    const auth = vi.fn<(a: unknown) => void>()
    ;(socket.options as { auth: (cb: typeof auth) => void }).auth(auth)
    expect(auth).toHaveBeenCalledWith({ token: 'secret', memberId: 'm1', listId: 'l2' })

    await wrapper.findAll('.shop__toggle')[1]!.trigger('click')
    expect(fetch.mock.calls.at(-1)![0]).toBe('/api/shopping-list/items/i2?list=l2')
  })

  it('ignore une liste reçue après avoir changé de liste', async () => {
    serve()
    const wrapper = await mountWithSession(ShoppingView)
    await chips(wrapper)[1]!.trigger('click')
    await flushPromises()
    socket.fire('list', { ...list, items: [] })
    await flushPromises()
    expect(wrapper.text()).toContain('Poireau')
  })

  it('ouvre une liste avec les personnes choisies', async () => {
    restricted = []
    const fetch = serve()
    const wrapper = await mountWithSession(ShoppingView)
    await chips(wrapper).at(-1)!.trigger('click')
    await flushPromises()
    expect(wrapper.find('.who__form .btn').text()).toBe('Ouvrir une liste juste pour moi')
    await wrapper.find('.who__form').trigger('submit')
    await flushPromises()
    const post = fetch.mock.calls.find(([, init]) => init?.method === 'POST')!
    expect(post[0]).toBe('/api/shopping-lists')
    expect(post[1]?.body).toBe('{"memberIds":[]}')
    expect(wrapper.find('.who__form').exists()).toBe(false)
  })

  it('garde la liste du groupe quand tout le monde est choisi', async () => {
    const fetch = serve()
    const wrapper = await mountWithSession(ShoppingView)
    await chips(wrapper).at(-1)!.trigger('click')
    await flushPromises()
    await wrapper.find('.who__check').setValue(true)
    expect(wrapper.find('.who__form .btn').text()).toBe('Prendre la liste du groupe')
    await wrapper.find('.who__form').trigger('submit')
    await flushPromises()
    expect(fetch.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false)
  })

  it('revient à la liste du groupe quand la liste a été supprimée', async () => {
    localStorage.setItem('recettes.shopping.selected', '{"m1":"l2"}')
    serve({ gone: true })
    const wrapper = await mountWithSession(ShoppingView)
    expect(chips(wrapper)[0]!.attributes('aria-pressed')).toBe('true')
    expect(wrapper.text()).toContain('Poireau')
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })

  it('suit une suppression faite sur un autre téléphone', async () => {
    localStorage.setItem('recettes.shopping.selected', '{"m1":"l2"}')
    serve()
    const wrapper = await mountWithSession(ShoppingView)
    expect(chips(wrapper)[1]!.attributes('aria-pressed')).toBe('true')
    await wrapper.find('#shop-add').setValue('Cadeau')
    restricted = []
    socket.fire('closed')
    await flushPromises()
    expect(wrapper.text()).toContain('Cette liste a été supprimée')
    expect((wrapper.find('#shop-add').element as HTMLInputElement).value).toBe('')
    expect(chips(wrapper)[0]!.attributes('aria-pressed')).toBe('true')
  })

  it('supprime la liste après confirmation', async () => {
    localStorage.setItem('recettes.shopping.selected', '{"m1":"l2"}')
    const fetch = serve()
    const wrapper = await mountWithSession(ShoppingView)
    const button = (text: string) => wrapper.findAll('button').find((b) => b.text() === text)!
    await button('Supprimer la liste').trigger('click')
    expect(wrapper.text()).toContain('Supprimer la liste, aussi pour Bruno ?')
    await button('Supprimer').trigger('click')
    await flushPromises()
    expect(
      fetch.mock.calls.some(
        ([url, i]) => url === '/api/shopping-lists/l2' && i?.method === 'DELETE',
      ),
    ).toBe(true)
    expect(chips(wrapper)[0]!.attributes('aria-pressed')).toBe('true')
  })

  it('garde la liste à l’écran quand le changement échoue', async () => {
    let offline = false
    mockFetch((url) => {
      if (offline) return { status: 503, body: { message: 'Hors ligne' } }
      if (url.endsWith('?list=l2')) return { body: small }
      return { body: url.startsWith('/api/shopping-list') ? list : group }
    })
    const wrapper = await mountWithSession(ShoppingView)
    offline = true
    await chips(wrapper)[1]!.trigger('click')
    await flushPromises()
    expect(chips(wrapper)[0]!.attributes('aria-pressed')).toBe('true')
    expect(wrapper.text()).toContain('Gratin de poireaux · 6 p.')
    expect(wrapper.find('[role="alert"]').text()).toBe('Hors ligne')
    offline = false
    await chips(wrapper)[1]!.trigger('click')
    await flushPromises()
    expect(chips(wrapper)[1]!.attributes('aria-pressed')).toBe('true')
  })

  it('compte les personnes arrivées depuis l’ouverture de l’app', async () => {
    const chloe = { ...group.members[1]!, id: 'm3', name: 'Chloé' }
    let joined = false
    mockFetch((url) => ({
      body: url.startsWith('/api/shopping-list')
        ? list
        : joined
          ? { ...group, members: [...group.members, chloe] }
          : group,
    }))
    const wrapper = await mountWithSession(ShoppingView)
    joined = true
    await chips(wrapper).at(-1)!.trigger('click')
    await flushPromises()
    await wrapper.find('.who__check').setValue(true)
    expect(wrapper.find('.who__form').text()).toContain('Chloé')
    expect(wrapper.find('.who__form .btn').text()).toBe('Ouvrir cette liste')
  })

  it('sort d’une liste supprimée depuis la fiche recette', async () => {
    localStorage.setItem('recettes.shopping.selected', '{"m1":"l2"}')
    const state = { gone: false }
    const fetch = serve(state)
    const wrapper = await mountWithSession(AddToShoppingButton, { recipeId: 'r9' })
    expect(wrapper.find('select').element.value).toBe('l2')
    state.gone = true
    restricted = []
    await wrapper.find('button').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('Cette liste a été supprimée')
    await wrapper.find('button').trigger('click')
    await flushPromises()
    expect(fetch.mock.calls.at(-1)![0]).toBe('/api/shopping-list/recipes')
  })

  it('dit où vont les ingrédients même si mes listes ne se chargent pas', async () => {
    localStorage.setItem('recettes.shopping.selected', '{"m1":"l2"}')
    mockServer((url) => {
      if (url === '/api/shopping-lists') return { status: 500, body: { message: 'Panne' } }
      return { body: url.startsWith('/api/shopping-list') ? small : group }
    })
    const wrapper = await mountWithSession(AddToShoppingButton, { recipeId: 'r9' })
    expect(wrapper.find('select').element.selectedOptions[0]!.text).toBe('Avec Bruno')
  })

  it('ajoute une recette à la liste choisie sur la fiche', async () => {
    const fetch = serve()
    const wrapper = await mountWithSession(AddToShoppingButton, { recipeId: 'r9', servings: 2 })
    await wrapper.find('select').setValue('l2')
    await flushPromises()
    await wrapper.find('button').trigger('click')
    await flushPromises()
    expect(fetch.mock.calls.at(-1)![0]).toBe('/api/shopping-list/recipes?list=l2')
  })
})

describe('Ajouter aux courses', () => {
  beforeEach(() => {
    localStorage.clear()
    restricted = []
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

  it('demande avant de retirer une recette', async () => {
    const fetch = mockFetch((url) => ({
      body: url.startsWith('/api/shopping-list') ? list : group,
    }))
    const wrapper = await mountWithSession(ShoppingView)
    const { request, answer } = useConfirm()
    const deletes = () => fetch.mock.calls.filter(([, init]) => init?.method === 'DELETE')
    await wrapper.get('.shop__chip-remove').trigger('click')
    expect(request.value?.title).toBe('Retirer « Gratin de poireaux » ?')
    answer(false)
    await flushPromises()
    expect(deletes()).toHaveLength(0)
    await wrapper.get('.shop__chip-remove').trigger('click')
    answer(true)
    await flushPromises()
    expect(deletes().map(([url]) => url)).toEqual(['/api/shopping-list/recipes/r1'])
  })

  it('demande avant de retirer un article', async () => {
    const fetch = mockFetch((url) => ({
      body: url.startsWith('/api/shopping-list') ? list : group,
    }))
    const wrapper = await mountWithSession(ShoppingView)
    const { request, answer } = useConfirm()
    const deletes = () => fetch.mock.calls.filter(([, init]) => init?.method === 'DELETE')
    await wrapper.get('[aria-label="Retirer Poireau"]').trigger('click')
    expect(request.value?.title).toBe('Retirer « Poireau » de la liste ?')
    expect(deletes()).toHaveLength(0)
    answer(true)
    await flushPromises()
    expect(deletes().map(([url]) => url)).toEqual(['/api/shopping-list/items/i1'])
  })

  it('oublie la question si la liste est supprimée ailleurs', async () => {
    localStorage.setItem('recettes.shopping.selected', '{"m1":"l2"}')
    const l2 = { ...list, id: 'l2', memberIds: ['m1', 'm2'] }
    let gone = false
    const fetch = mockServer((url) => {
      if (url === '/api/shopping-lists')
        return { body: gone ? [] : [{ id: 'l2', memberIds: ['m1', 'm2'] }] }
      return { body: url.startsWith('/api/shopping-list') ? (gone ? list : l2) : group }
    })
    const wrapper = await mountWithSession(ShoppingView)
    const { request } = useConfirm()
    await wrapper.get('.shop__chip-remove').trigger('click')
    expect(request.value).not.toBeNull()
    gone = true
    socket.fire('closed')
    await flushPromises()
    expect(request.value).toBeNull()
    expect(fetch.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false)
  })
})
