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
      groups: { secret: { id: 'g1', name: 'Maison' }, club: { id: 'g2', name: 'Club' } },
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
    expect(cards.map((c) => c.find('.groups__name').text())).toEqual(['Club', 'Maison'])
    expect(cards[1]!.find('.groups__tag').text()).toBe('Groupe actuel')
    expect(cards[1]!.find('.groups__members').text()).toBe('Alice, Bruno')
  })

  it('ouvre un autre groupe et demande qui on est', async () => {
    mockFetch((url) => ({
      body: url.includes('/groups/club') ? { id: 'g2', name: 'Club', members: [] } : group,
    }))
    const { wrapper, router } = await mountView()
    await wrapper.find('.groups__pick').trigger('click')
    await flushPromises()
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/g/club'))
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

  it('renomme le groupe actuel', async () => {
    const fetch = mockFetch((_url, init) => ({
      body: init.method === 'PATCH' ? { ...group, name: 'Chez nous' } : group,
    }))
    const { wrapper } = await mountView()
    const buttons = wrapper.findAll('.groups__action').filter((b) => b.text() === 'Renommer')
    expect(buttons).toHaveLength(1)
    await buttons[0]!.trigger('click')
    const input = wrapper.find<HTMLInputElement>('#group-rename')
    expect(input.element.value).toBe('Maison')

    await input.setValue('  ')
    await wrapper.find('form').trigger('submit')
    expect(wrapper.find('[role="alert"]').text()).toBe('Le nom du groupe est obligatoire')

    await input.setValue(' Chez nous ')
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    const [url, init] = fetch.mock.calls.at(-1)!
    expect(url).toBe('/api/groups/current')
    expect(init?.body).toBe(JSON.stringify({ name: 'Chez nous' }))
    expect(wrapper.find('[role="status"]').text()).toContain('« Chez nous »')
    expect(wrapper.find('.groups__card--current .groups__name').text()).toBe('Chez nous')
    expect(useSessionStore().group?.name).toBe('Chez nous')
    expect(localStorage.getItem(STORAGE_KEY)).toContain('Chez nous')
  })

  it('garde le formulaire ouvert si le renommage échoue', async () => {
    mockFetch((_url, init) =>
      init.method === 'PATCH' ? { status: 500, body: { message: 'Raté' } } : { body: group },
    )
    const { wrapper } = await mountView()
    await wrapper
      .findAll('.groups__action')
      .find((b) => b.text() === 'Renommer')!
      .trigger('click')
    await wrapper.find('#group-rename').setValue('Chez nous')
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(wrapper.find('[role="alert"]').text()).toBe('Raté')
    expect(wrapper.find('.groups__card--current .groups__name').text()).toBe('Maison')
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

  it('donne un libellé privé au groupe, puis l’enlève', async () => {
    const fetch = mockFetch((_url, init) =>
      init.method === 'PUT'
        ? { body: { ...group, ...(JSON.parse(String(init.body)) as { label: string | null }) } }
        : { body: group },
    )
    const { wrapper } = await mountView()
    const save = async (value: string) => {
      await wrapper
        .findAll('.groups__action')
        .find((b) => b.text() === 'Libellé privé')!
        .trigger('click')
      await wrapper.find('#group-label').setValue(value)
      await wrapper.find('form').trigger('submit')
      await flushPromises()
    }
    const card = () => wrapper.find('.groups__card--current')

    await save(' Chez moi ')
    expect(fetch.mock.calls.at(-1)?.[0]).toBe('/api/groups/current/label')
    expect(card().find('.groups__name').text()).toBe('Chez moi')
    expect(card().find('.groups__public').text()).toBe('Libellé privé · nom public : Maison')
    expect(useSessionStore().displayNameOf({ id: 'g1', name: 'Maison' })).toBe('Chez moi')

    await save('  ')
    expect(fetch.mock.calls.at(-1)?.[1]?.body).toBe(JSON.stringify({ label: null }))
    expect(card().find('.groups__name').text()).toBe('Maison')
    expect(card().find('.groups__public').exists()).toBe(false)
  })

  it('partage le nom public, jamais le libellé privé', async () => {
    mockFetch(() => ({ body: { ...group, label: 'Chez moi' } }))
    const share = vi.fn<Navigator['share']>(async () => undefined)
    vi.stubGlobal('navigator', { ...navigator, share })
    const { wrapper } = await mountView()
    await wrapper.find('.groups__card--current .groups__action').trigger('click')
    expect(share).toHaveBeenCalledWith(expect.objectContaining({ title: 'Recettes · Maison' }))
    vi.unstubAllGlobals()
  })
})
