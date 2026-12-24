import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useRecipesStore } from '@/stores/recipes'
import { useSessionStore } from '@/stores/session'
import { summary } from './helpers'

describe('store des recettes', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('ignore une réponse arrivée après un changement de groupe', async () => {
    const resolvers: ((r: Response) => void)[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>((resolve) => resolvers.push(resolve))),
    )
    const json = (body: unknown) =>
      new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })

    const session = useSessionStore()
    const recipes = useRecipesStore()
    session.token = 'groupe-a'
    const first = recipes.load()
    session.token = 'groupe-b'
    const second = recipes.load()
    expect(resolvers).toHaveLength(2)

    resolvers[1]!(json([summary({ title: 'Recette de B' })]))
    await second
    resolvers[0]!(json([summary({ title: 'Recette de A' })]))
    await first

    expect(recipes.loaded).toBe(true)
    expect(recipes.loading).toBe(false)
    expect(recipes.summaries.map((r) => r.title)).toEqual(['Recette de B'])
  })

  it('relance le chargement avec `force`, même s’il y en a un en cours', async () => {
    const resolvers: ((r: Response) => void)[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>((resolve) => resolvers.push(resolve))),
    )
    const json = (body: unknown) =>
      new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })
    useSessionStore().token = 'groupe-a'
    const recipes = useRecipesStore()
    const before = recipes.load()
    const after = recipes.load(true)
    expect(resolvers).toHaveLength(2)

    resolvers[1]!(json([summary({ title: 'À jour' })]))
    await after
    resolvers[0]!(json([summary({ title: 'Périmée' })]))
    await before
    expect(recipes.summaries.map((r) => r.title)).toEqual(['À jour'])
  })
})
