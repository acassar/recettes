import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { routes } from '@/router'
import { useSessionStore } from '@/stores/session'
import WhoAreYouView from '@/views/WhoAreYouView.vue'
import { group, mockFetch } from './helpers'

async function mountView(token = 'secret') {
  const router = createRouter({ history: createMemoryHistory(), routes })
  await router.push(`/g/${token}`)
  const wrapper = mount(WhoAreYouView, { props: { token }, global: { plugins: [router] } })
  await flushPromises()
  return { wrapper, router }
}

describe('Qui es-tu ?', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('liste les personnes du groupe et entre dans l’app au clic', async () => {
    mockFetch((url) => (url === '/api/ingredients' ? { body: [] } : { body: group }))
    const { wrapper, router } = await mountView()
    expect(wrapper.text()).toContain('Nous deux')
    const buttons = wrapper.findAll('.who__member')
    const names = buttons.map((b) => b.find('.who__name').text())
    expect(names).toEqual(['Adrien', 'Diane'])

    await buttons[1]!.trigger('click')
    await flushPromises()
    expect(useSessionStore().member?.name).toBe('Diane')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('home'))
  })

  it('vérifie le prénom avant de l’envoyer', async () => {
    const fetch = mockFetch(() => ({ body: group }))
    const { wrapper } = await mountView()
    await wrapper.find('form').trigger('submit')
    expect(wrapper.find('[role="alert"]').text()).toBe('Le prénom est obligatoire')
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('explique quand le lien ne marche pas', async () => {
    mockFetch(() => ({ status: 404, body: { message: 'inconnu' } }))
    const { wrapper } = await mountView('faux')
    expect(wrapper.find('[role="alert"]').text()).toContain('Ce lien ne fonctionne pas')
  })
})
