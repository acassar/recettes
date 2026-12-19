import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { routes } from '@/router'
import { STORAGE_KEY, useSessionStore } from '@/stores/session'
import GroupsView from '@/views/GroupsView.vue'
import { group, mockFetch } from './helpers'

async function mountView() {
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      activeToken: 'secret',
      members: { secret: 'm1' },
      groups: { secret: { id: 'g1', name: 'Nous deux' }, fam: { id: 'g2', name: 'Famille' } },
    }),
  )
  await useSessionStore().restore()
  const router = createRouter({ history: createMemoryHistory(), routes })
  await router.push('/groupes')
  const wrapper = mount(GroupsView, { global: { plugins: [router] } })
  await flushPromises()
  return { wrapper, router }
}

describe('Groupes', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('liste les groupes de l’appareil et marque le groupe actuel', async () => {
    mockFetch(() => ({ body: group }))
    const { wrapper } = await mountView()
    const cards = wrapper.findAll('.groups__card')
    expect(cards.map((c) => c.find('.groups__name').text())).toEqual(['Famille', 'Nous deux'])
    expect(cards[1]!.find('.groups__tag').text()).toBe('Groupe actuel')
    expect(cards[1]!.find('.groups__meta').text()).toBe('Adrien, Diane')
  })

  it('ouvre un autre groupe et demande qui on est', async () => {
    mockFetch((url) => ({
      body: url.includes('/groups/fam') ? { id: 'g2', name: 'Famille', members: [] } : group,
    }))
    const { wrapper, router } = await mountView()
    await wrapper.find('.groups__pick').trigger('click')
    await flushPromises()
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/g/fam'))
  })

  it('crée un groupe', async () => {
    mockFetch((url, init) =>
      init.method === 'POST'
        ? {
            status: 201,
            body: { group: { id: 'g3', name: 'Amis', members: [] }, token: 'amis', memberId: null },
          }
        : { body: group },
    )
    const { wrapper } = await mountView()
    await wrapper.find('.groups__new').trigger('click')
    await wrapper.find('form').trigger('submit')
    expect(wrapper.find('[role="alert"]').text()).toBe('Le nom du groupe est obligatoire')
    await wrapper.find('#group-name').setValue('Amis')
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(wrapper.find('[role="status"]').text()).toContain('Groupe « Amis » créé')
    expect(wrapper.findAll('.groups__name').map((n) => n.text())).toContain('Amis')
  })

  it('demande confirmation avant de changer le lien', async () => {
    const fetch = mockFetch((_url, init) =>
      init.method === 'POST' ? { body: { token: 'neuf' } } : { body: group },
    )
    const { wrapper } = await mountView()
    const change = wrapper.findAll('.groups__action').find((b) => b.text() === 'Changer le lien')!
    await change.trigger('click')
    expect(wrapper.text()).toContain('L’ancien lien ne marchera plus')
    await wrapper.find('.groups__confirm .btn').trigger('click')
    await flushPromises()
    expect(fetch.mock.calls.at(-1)?.[0]).toBe('/api/groups/current/token')
    expect(useSessionStore().token).toBe('neuf')
  })
})
