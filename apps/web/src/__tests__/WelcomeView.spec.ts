import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import router from '@/router'
import WelcomeView from '@/views/WelcomeView.vue'
import { parseGroupLink } from '@/utils/groupLink'
import { group, mockFetch } from './helpers'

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

describe('WelcomeView', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('ouvre « Qui es-tu ? » avec le lien collé', async () => {
    mockFetch(() => ({ body: group }))
    await router.push('/bienvenue')
    const wrapper = mount(WelcomeView, { global: { plugins: [router] } })
    await wrapper.find('input').setValue('https://recettes.adrien-cassar.fr/g/secretsecretsecret')
    await wrapper.find('form').trigger('submit')
    // La navigation charge l'écran « Qui es-tu ? » à la demande : on attend qu'elle aboutisse.
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/g/secretsecretsecret'))
  })

  it('signale un lien invalide', async () => {
    await router.push('/bienvenue')
    const wrapper = mount(WelcomeView, { global: { plugins: [router] } })
    await wrapper.find('input').setValue('n’importe quoi')
    await wrapper.find('form').trigger('submit')
    expect(wrapper.find('[role="alert"]').text()).toContain('lien de groupe')
  })
})
