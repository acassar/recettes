import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { routes } from '@/router'
import { STORAGE_KEY, useSessionStore } from '@/stores/session'
import WelcomeView from '@/views/WelcomeView.vue'
import { mockFetch } from './helpers'

const created = {
  group: {
    id: 'g9',
    name: 'Cuisine',
    members: [{ id: 'm9', name: 'Alice', color: '#2F5D3A', createdAt: '2026-12-19T10:00:00.000Z' }],
  },
  token: 'tout-neuf',
  memberId: 'm9',
}

async function mountView() {
  const router = createRouter({ history: createMemoryHistory(), routes })
  await router.push('/bienvenue')
  const wrapper = mount(WelcomeView, { global: { plugins: [router] } })
  return { wrapper, router }
}

describe('Bienvenue', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('crée un premier groupe, montre son lien puis entre dans l’app', async () => {
    const fetch = mockFetch((url, init) =>
      init.method === 'POST' ? { status: 201, body: created } : { body: [] },
    )
    const { wrapper, router } = await mountView()
    await wrapper.find('#group-name').setValue(' Cuisine ')
    await wrapper.find('#member-name').setValue('Alice')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    const [url, init] = fetch.mock.calls[0]!
    expect(url).toBe('/api/groups/new')
    expect(JSON.parse(String(init?.body))).toEqual({ name: 'Cuisine', memberName: 'Alice' })

    const session = useSessionStore()
    expect(session.isReady).toBe(true)
    expect(session.member?.name).toBe('Alice')
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toMatchObject({
      activeToken: 'tout-neuf',
      members: { 'tout-neuf': 'm9' },
    })
    expect(wrapper.find('[data-test="group-link"]').text()).toMatch(/\/g\/tout-neuf$/)

    await wrapper
      .findAll('button')
      .find((b) => b.text().startsWith('Entrer'))!
      .trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('home'))
  })

  it('vérifie les champs avant d’envoyer', async () => {
    const fetch = mockFetch(() => ({ body: {} }))
    const { wrapper } = await mountView()
    await wrapper.find('#group-name').setValue('Cuisine')
    await wrapper.find('form').trigger('submit')
    expect(wrapper.find('[role="alert"]').text()).toBe('Le prénom est obligatoire')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('affiche le refus du serveur (trop de groupes créés)', async () => {
    mockFetch(() => ({ status: 429, body: { message: 'Trop de groupes créés depuis peu.' } }))
    const { wrapper } = await mountView()
    await wrapper.find('#group-name').setValue('Cuisine')
    await wrapper.find('#member-name').setValue('Alice')
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(wrapper.find('[role="alert"]').text()).toBe('Trop de groupes créés depuis peu.')
  })
})
