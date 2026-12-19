import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import router from '@/router'
import { STORAGE_KEY } from '@/stores/session'
import { group, mockFetch } from './helpers'

describe('navigation', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('envoie vers l’accueil explicatif sans lien de groupe', async () => {
    await router.push('/recherche')
    expect(router.currentRoute.value.name).toBe('welcome')
  })

  it('demande qui on est quand le groupe est connu mais pas la personne', async () => {
    mockFetch(() => ({ body: group }))
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ activeToken: 'secret', members: {} }))
    await router.push('/courses')
    expect(router.currentRoute.value.fullPath).toBe('/g/secret')
  })

  it('laisse passer quand la session est complète', async () => {
    mockFetch(() => ({ body: group }))
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ activeToken: 'secret', members: { secret: 'm1' } }),
    )
    await router.push('/favoris')
    expect(router.currentRoute.value.name).toBe('favorites')
  })
})
