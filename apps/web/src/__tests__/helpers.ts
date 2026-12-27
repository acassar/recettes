import { vi } from 'vitest'
import type { RecipeSummaryDto } from '@recettes/shared'
import { STORAGE_KEY, useSessionStore } from '@/stores/session'

type Route = (url: string, init: RequestInit) => { status?: number; body?: unknown }

/** Remplace `fetch` par un faux serveur : chaque appel est passé à `route`. */
export function mockFetch(route: Route) {
  const fn = vi.fn<typeof fetch>(async (input, init = {}) => {
    const { status = 200, body } = route(String(input), init)
    return new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    })
  })
  vi.stubGlobal('fetch', fn)
  return fn
}

export const group = {
  id: 'g1',
  name: 'Maison',
  privateName: null,
  members: [
    { id: 'm1', name: 'Alice', color: '#2F5D3A', createdAt: '2026-12-19T10:00:00.000Z' },
    { id: 'm2', name: 'Bruno', color: '#C8472A', createdAt: '2026-12-19T10:01:00.000Z' },
  ],
}

let summaryCount = 0
/** Résumé de recette pour les tests, à compléter. */
export function summary(overrides: Partial<RecipeSummaryDto> = {}): RecipeSummaryDto {
  summaryCount++
  return {
    id: `r${summaryCount}`,
    title: `Recette ${summaryCount}`,
    commonTitle: null,
    description: null,
    photoUrl: null,
    course: 'plat',
    difficulty: 'facile',
    servings: 4,
    totalMinutes: 30,
    diet: 'vegetarien',
    seasonMonths: null,
    ingredients: [],
    tags: [],
    createdByMemberId: null,
    favoritedBy: [],
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    ...overrides,
  }
}

export const WINTER = [10, 11, 12, 1, 2, 3] as RecipeSummaryDto['seasonMonths']

/** Recettes de test : deux d'hiver, une d'été, une intemporelle. */
export function sampleRecipes(): RecipeSummaryDto[] {
  return [
    summary({
      id: 'gratin',
      title: 'Gratin de poireaux',
      seasonMonths: WINTER,
      ingredients: [
        { id: 'poireau', name: 'Poireau', optional: false, replaceable: null, substituteIds: [] },
      ],
      createdByMemberId: 'm2',
      favoritedBy: ['m1'],
    }),
    summary({
      id: 'pot',
      title: 'Pot-au-feu',
      diet: 'viande',
      totalMinutes: 210,
      seasonMonths: WINTER,
      ingredients: [
        { id: 'poireau', name: 'Poireau', optional: false, replaceable: null, substituteIds: [] },
        { id: 'navet', name: 'Navet', optional: false, replaceable: null, substituteIds: [] },
      ],
    }),
    summary({
      id: 'tarte',
      title: 'Tarte aux fraises',
      course: 'dessert',
      seasonMonths: [5, 6, 7],
      ingredients: [
        { id: 'fraise', name: 'Fraise', optional: false, replaceable: null, substituteIds: [] },
      ],
    }),
    summary({ id: 'pates', title: 'Pâtes au beurre', totalMinutes: 15, tags: ['Sans four'] }),
  ]
}

/** Session complète : groupe ouvert et personne choisie (Alice). */
export function setReadySession(): void {
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({ activeToken: 'secret', members: { secret: 'm1' } }),
  )
  useSessionStore().group = group
}
