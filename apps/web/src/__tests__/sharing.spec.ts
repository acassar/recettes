import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { routes } from '@/router'
import { STORAGE_KEY, useSessionStore } from '@/stores/session'
import RecipeLinks from '@/components/sharing/RecipeLinks.vue'
import SendRecipePanel from '@/components/sharing/SendRecipePanel.vue'
import { group, mockFetch } from './helpers'

const links = {
  recipeId: 'r1',
  groups: [
    { id: 'g1', name: 'Maison', isOwner: true },
    { id: 'g2', name: 'Club', isOwner: false },
  ],
}

async function setup(groups: Record<string, { id: string; name: string; privateName?: string }>) {
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({ activeToken: 'secret', members: { secret: 'm1', club: 'f1' }, groups }),
  )
  await useSessionStore().restore()
  return createRouter({ history: createMemoryHistory(), routes })
}

describe('partage entre groupes', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('affiche le picto « liée » et délie la recette', async () => {
    const fetch = mockFetch((url, init) => {
      if (url.endsWith('/links')) return { body: links }
      if (init.method === 'POST') return { body: { recipeId: 'r2' } }
      return { body: group }
    })
    const router = await setup({ secret: { id: 'g1', name: 'Maison' } })
    const wrapper = mount(RecipeLinks, {
      props: { recipeId: 'r1' },
      global: { plugins: [router] },
    })
    await flushPromises()
    const pill = wrapper.find('.links__pill')
    expect(pill.text()).toBe('Liée · Club')

    await pill.trigger('click')
    expect(wrapper.text()).toContain('une modification se voit partout')
    await wrapper.find('.links__secondary').trigger('click')
    await wrapper.find('.btn').trigger('click')
    await flushPromises()
    expect(fetch.mock.calls.at(-1)?.[0]).toBe('/api/recipes/r1/unlink')
    expect(wrapper.emitted('unlinked')).toEqual([['r2']])
  })

  it('montre le nom privé dans les choix, mais le nom public sur une recette liée', async () => {
    mockFetch((url, init) => {
      if (url.endsWith('/links')) return { body: links }
      if (url.includes('/groups/club')) {
        return { body: { id: 'g2', name: 'Club', privateName: 'Les copains', members: [] } }
      }
      if (init.method === 'POST') {
        return {
          status: 201,
          body: { mode: 'share', recipeId: 'r1', groupId: 'g2', groupName: 'Club' },
        }
      }
      return { body: group }
    })
    const router = await setup({
      secret: { id: 'g1', name: 'Maison' },
      club: { id: 'g2', name: 'Club', privateName: 'Les copains' },
    })
    const global = { plugins: [router] }
    const linked = mount(RecipeLinks, { props: { recipeId: 'r1' }, global })
    await flushPromises()
    await linked.find('.links__pill').trigger('click')
    expect(linked.text()).toContain('Liée · Club')
    expect(linked.text()).not.toContain('Les copains')

    const panel = mount(SendRecipePanel, {
      props: { recipeId: 'r1', recipeTitle: 'Gratin' },
      global,
    })
    expect(panel.find('.send__option').text()).toBe('Les copains · nom public : Club')
    await panel.find('.btn').trigger('click')
    await flushPromises()
    expect(panel.find('[role="status"]').text()).toBe('Recette partagée avec « Les copains ».')
  })

  it('n’affiche rien pour une recette d’un seul groupe', async () => {
    mockFetch((url) =>
      url.endsWith('/links')
        ? { body: { ...links, groups: links.groups.slice(0, 1) } }
        : { body: group },
    )
    const router = await setup({ secret: { id: 'g1', name: 'Maison' } })
    const wrapper = mount(RecipeLinks, { props: { recipeId: 'r1' }, global: { plugins: [router] } })
    await flushPromises()
    expect(wrapper.find('.links__pill').exists()).toBe(false)
  })

  it('envoie une copie vers un autre groupe de l’appareil', async () => {
    const fetch = mockFetch((url, init) =>
      init.method === 'POST'
        ? {
            status: 201,
            body: { mode: 'copy', recipeId: 'r9', groupId: 'g2', groupName: 'Club' },
          }
        : { body: group },
    )
    const router = await setup({
      secret: { id: 'g1', name: 'Maison' },
      club: { id: 'g2', name: 'Club' },
    })
    const wrapper = mount(SendRecipePanel, {
      props: { recipeId: 'r1', recipeTitle: 'Gratin' },
      global: { plugins: [router] },
    })
    await flushPromises()
    // Un seul autre groupe : il est choisi d'office, la copie est le mode par défaut.
    await wrapper.find('.btn').trigger('click')
    await flushPromises()
    const [url, init] = fetch.mock.calls.at(-1)!
    expect(url).toBe('/api/recipes/r1/send')
    expect(JSON.parse(String(init?.body))).toEqual({
      targetToken: 'club',
      mode: 'copy',
      targetMemberId: 'f1',
    })
    expect(wrapper.find('[role="status"]').text()).toBe('Copie envoyée à « Club ».')
  })

  it('ignore une réponse arrivée après un changement de recette', async () => {
    let releaseFirst: () => void = () => {}
    const slow = new Promise<void>((resolve) => (releaseFirst = resolve))
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input)
        if (url.includes('/recipes/r1/')) await slow
        const body = url.includes('/recipes/r1/')
          ? links
          : url.includes('/recipes/')
            ? { ...links, groups: links.groups.slice(0, 1) }
            : group
        return new Response(JSON.stringify(body), { status: 200 })
      }),
    )
    const router = await setup({ secret: { id: 'g1', name: 'Maison' } })
    const wrapper = mount(RecipeLinks, { props: { recipeId: 'r1' }, global: { plugins: [router] } })
    await wrapper.setProps({ recipeId: 'r2' })
    await flushPromises()
    releaseFirst()
    await flushPromises()
    expect(wrapper.find('.links__pill').exists()).toBe(false)
  })

  it('retire un groupe dont le lien a changé', async () => {
    mockFetch((url, init) =>
      init.method === 'POST' || url.includes('/groups/club')
        ? { status: 404, body: { message: 'Ce lien de groupe est inconnu ou a été changé.' } }
        : { body: group },
    )
    const router = await setup({
      secret: { id: 'g1', name: 'Maison' },
      club: { id: 'g2', name: 'Club' },
    })
    const wrapper = mount(SendRecipePanel, {
      props: { recipeId: 'r1', recipeTitle: 'Gratin' },
      global: { plugins: [router] },
    })
    await flushPromises()
    await wrapper.find('.btn').trigger('click')
    await flushPromises()
    expect(wrapper.find('[role="alert"]').text()).toContain('Le lien de « Club » a changé')
    expect(useSessionStore().otherGroups).toEqual([])
  })

  it('explique comment ajouter un groupe quand il n’y en a pas d’autre', async () => {
    mockFetch(() => ({ body: group }))
    const router = await setup({ secret: { id: 'g1', name: 'Maison' } })
    const wrapper = mount(SendRecipePanel, {
      props: { recipeId: 'r1', recipeTitle: 'Gratin' },
      global: { plugins: [router] },
    })
    expect(wrapper.text()).toContain('Tu n’as pas d’autre groupe sur cet appareil')
  })
})
