import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, ref } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

/** Faux `navigator.serviceWorker`, contrôlant déjà la page ou non. */
function fakeServiceWorker(controlled: boolean, installed = controlled) {
  const update = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
  const sw = Object.assign(new EventTarget(), {
    controller: controlled ? {} : null,
    getRegistration: async () => ({ update, active: installed ? {} : null }),
  })
  Object.defineProperty(navigator, 'serviceWorker', { value: sw, configurable: true })
  return { update, takeOver: () => sw.dispatchEvent(new Event('controllerchange')) }
}

/** Monte l'app sur un écran ordinaire ; les modules sont neufs à chaque test. */
async function mountApp() {
  const { watchForUpdate, holdUpdate, useHoldUpdate } = await import('@/pwa/update')
  const { default: App } = await import('@/App.vue')
  const Page = { template: '<p>écran</p>' }
  const typing = ref(true)
  const Form = defineComponent({
    setup: () => useHoldUpdate(() => typing.value),
    template: '<p>formulaire</p>',
  })
  // Rechargé avec les autres modules (`resetModules`).
  const { createPinia } = await import('pinia')
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: Page },
      { path: '/ajouter', component: Form },
    ],
  })
  await router.push('/')
  watchForUpdate()
  return {
    router,
    typing,
    holdUpdate,
    wrapper: mount(App, { global: { plugins: [createPinia(), router] } }),
  }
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

  it('voit une mise à jour après un rechargement forcé, où la page n’est pas contrôlée', async () => {
    const { takeOver } = fakeServiceWorker(false, true)
    const { wrapper } = await mountApp()
    takeOver()
    await flushPromises()
    expect(wrapper.text()).toContain(BANNER)
  })

  it("attend la fin d'un envoi, même après avoir quitté l'écran", async () => {
    const { takeOver } = fakeServiceWorker(true)
    const { wrapper, holdUpdate } = await mountApp()
    const release = holdUpdate()
    takeOver()
    await flushPromises()
    expect(wrapper.text()).not.toContain(BANNER)
    release()
    await flushPromises()
    expect(wrapper.text()).toContain(BANNER)
  })

  it("attend la fin d'une saisie", async () => {
    const { takeOver } = fakeServiceWorker(true)
    const { wrapper, router, typing } = await mountApp()
    await router.push('/ajouter')
    takeOver()
    await flushPromises()
    expect(wrapper.text()).not.toContain(BANNER)
    typing.value = false
    await flushPromises()
    expect(wrapper.text()).toContain(BANNER)
    // Déjà affiché, il reste (la page ne saute pas) et son bouton attend.
    typing.value = true
    await flushPromises()
    expect(wrapper.text()).toContain(BANNER)
    expect(wrapper.get('button').attributes('disabled')).toBeDefined()
    await router.push('/')
    expect(wrapper.get('button').attributes('disabled')).toBeUndefined()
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
