import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { routes } from '@/router'
import { STORAGE_KEY, useSessionStore } from '@/stores/session'
import WelcomeView from '@/views/WelcomeView.vue'
import { parseGroupLink } from '@/utils/groupLink'
import { group, mockFetch } from './helpers'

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
    await wrapper.find('.welcome__form').trigger('submit')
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
    await wrapper.find('.welcome__form').trigger('submit')
    expect(wrapper.find('[role="alert"]').text()).toBe('Le prénom est obligatoire')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('affiche le refus du serveur (trop de groupes créés)', async () => {
    mockFetch(() => ({ status: 429, body: { message: 'Trop de groupes créés depuis peu.' } }))
    const { wrapper } = await mountView()
    await wrapper.find('#group-name').setValue('Cuisine')
    await wrapper.find('#member-name').setValue('Alice')
    await wrapper.find('.welcome__form').trigger('submit')
    await flushPromises()
    expect(wrapper.find('[role="alert"]').text()).toBe('Trop de groupes créés depuis peu.')
  })
})

describe('Bienvenue : coller un lien', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('ouvre « Qui es-tu ? » avec le lien collé', async () => {
    mockFetch(() => ({ body: group }))
    const { wrapper, router } = await mountView()
    await wrapper
      .find('#paste-link')
      .setValue('https://recettes.adrien-cassar.fr/g/secretsecretsecret')
    await wrapper.find('.welcome__paste').trigger('submit')
    // La navigation charge l'écran « Qui es-tu ? » à la demande : on attend qu'elle aboutisse.
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/g/secretsecretsecret'))
  })

  it('signale un lien invalide', async () => {
    const fetch = mockFetch(() => ({ body: {} }))
    const { wrapper } = await mountView()
    await wrapper.find('#paste-link').setValue('n’importe quoi')
    await wrapper.find('.welcome__paste').trigger('submit')
    expect(wrapper.find('#paste-error').text()).toContain('lien de groupe')
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('parseGroupLink', () => {
  const token = 'Ab3_dEf-Gh1jKl2mNo4pQr5s'

  it('accepte un lien complet, un chemin ou le jeton seul', () => {
    expect(parseGroupLink(`https://recettes.adrien-cassar.fr/g/${token}`)).toBe(token)
    expect(parseGroupLink(`  https://recettes.adrien-cassar.fr/g/${token}/  `)).toBe(token)
    expect(parseGroupLink(`/g/${token}?x=1`)).toBe(token)
    expect(parseGroupLink(token)).toBe(token)
  })

  it('refuse ce qui ne ressemble pas à un lien de groupe', () => {
    expect(parseGroupLink('')).toBeNull()
    expect(parseGroupLink('bonjour')).toBeNull()
    expect(parseGroupLink('https://recettes.adrien-cassar.fr/recherche')).toBeNull()
  })
})
