import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'

/** Faux `navigator.serviceWorker`, contrôlant déjà la page ou non. */
function fakeServiceWorker(controlled: boolean) {
  const update = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
  const sw = Object.assign(new EventTarget(), {
    controller: controlled ? {} : null,
    getRegistration: async () => ({ update }),
  })
  Object.defineProperty(navigator, 'serviceWorker', { value: sw, configurable: true })
  return { update, takeOver: () => sw.dispatchEvent(new Event('controllerchange')) }
}

/** Monte l'app sur un écran ordinaire ; les modules sont neufs à chaque test. */
async function mountApp() {
  const { watchForUpdate } = await import('@/pwa/update')
  const { default: App } = await import('@/App.vue')
  const Page = { template: '<p>écran</p>' }
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: Page },
      { path: '/ajouter', component: Page, meta: { form: true } },
    ],
  })
  await router.push('/')
  watchForUpdate()
  return { router, wrapper: mount(App, { global: { plugins: [router] } }) }
}

const BANNER = 'Nouvelle version disponible'

describe('bandeau de mise à jour', () => {
  beforeEach(() => vi.resetModules())
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'serviceWorker')
    vi.restoreAllMocks()
  })

  it("s'affiche quand une nouvelle version prend la main", async () => {
    const { takeOver } = fakeServiceWorker(true)
    const { wrapper } = await mountApp()
    expect(wrapper.text()).not.toContain(BANNER)
    takeOver()
    await flushPromises()
    expect(wrapper.text()).toContain(BANNER)
    expect(wrapper.get('button').text()).toBe('Mettre à jour')
  })

  it("ne prend pas la première installation pour une mise à jour, mais voit celle d'après", async () => {
    const { takeOver } = fakeServiceWorker(false)
    const { wrapper } = await mountApp()
    takeOver()
    await flushPromises()
    expect(wrapper.text()).not.toContain(BANNER)
    takeOver()
    await flushPromises()
    expect(wrapper.text()).toContain(BANNER)
  })

  it("attend la fin de la saisie d'une recette", async () => {
    const { takeOver } = fakeServiceWorker(true)
    const { wrapper, router } = await mountApp()
    await router.push('/ajouter')
    takeOver()
    await flushPromises()
    expect(wrapper.text()).not.toContain(BANNER)
    await router.push('/')
    expect(wrapper.text()).toContain(BANNER)
  })

  it("cherche une nouvelle version au retour dans l'app, même hors ligne", async () => {
    const { update } = fakeServiceWorker(true)
    await mountApp()
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    await flushPromises()
    expect(update).not.toHaveBeenCalled()
    visibility.mockReturnValue('visible')
    update.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    document.dispatchEvent(new Event('visibilitychange'))
    await flushPromises()
    expect(update).toHaveBeenCalledTimes(1)
  })

  it('ne casse rien sans service worker (HTTP simple, navigation privée)', async () => {
    const { wrapper } = await mountApp()
    expect(wrapper.text()).toContain('écran')
  })
})
