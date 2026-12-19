import { vi } from 'vitest'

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
  name: 'Nous deux',
  members: [
    { id: 'm1', name: 'Adrien', color: '#2F5D3A', createdAt: '2026-12-19T10:00:00.000Z' },
    { id: 'm2', name: 'Diane', color: '#C8472A', createdAt: '2026-12-19T10:01:00.000Z' },
  ],
}
