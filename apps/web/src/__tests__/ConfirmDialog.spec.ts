import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import { useConfirm } from '@/composables/useConfirm'

const { confirm } = useConfirm()
const question = { title: "Supprimer l'étape 2 ?", text: '« Mixer. »', action: 'Supprimer' }

describe('Fenêtre de confirmation', () => {
  const proto = HTMLDialogElement.prototype
  let wrapper: VueWrapper
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/:all(.*)*', component: { template: '<p />' } }],
  })

  beforeEach(async () => {
    // jsdom ne sait pas ouvrir un <dialog>.
    proto.showModal = vi.fn<() => void>(function (this: HTMLDialogElement) {
      this.open = true
    })
    proto.close = vi.fn<() => void>(function (this: HTMLDialogElement) {
      this.open = false
    })
    await router.push('/')
    wrapper = mount(ConfirmDialog, { global: { plugins: [router] } })
  })
  afterEach(() => wrapper.unmount())

  async function ask() {
    const answered = confirm(question)
    await flushPromises()
    expect(wrapper.get('dialog').element.open).toBe(true)
    return { answered }
  }

  it('affiche la question et confirme', async () => {
    const { answered } = await ask()
    expect(wrapper.get('h2').text()).toBe(question.title)
    expect(wrapper.text()).toContain('« Mixer. »')
    await wrapper.get('.btn--danger').trigger('click')
    expect(await answered).toBe(true)
    expect(wrapper.get('dialog').element.open).toBe(false)
  })

  it.each([
    ['Annuler', () => wrapper.get('.btn--ghost').trigger('click')],
    ['le fond', () => wrapper.get('dialog').trigger('click')],
    ['Échap', () => wrapper.get('dialog').trigger('close')],
    ['un changement d’écran', () => router.push('/ailleurs')],
  ])('annule avec %s', async (_name, act) => {
    const { answered } = await ask()
    await act()
    expect(await answered).toBe(false)
  })
})
