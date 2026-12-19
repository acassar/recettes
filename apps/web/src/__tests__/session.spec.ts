import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { api } from '@/api/client'
import { STORAGE_KEY, useSessionStore } from '@/stores/session'
import { group, mockFetch } from './helpers'

describe('session', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('ouvre un groupe puis retient la personne choisie', async () => {
    mockFetch(() => ({ body: group }))
    const session = useSessionStore()
    await session.openGroup('secret')
    expect(session.isReady).toBe(false)

    session.chooseMember('m2')
    expect(session.member?.name).toBe('Diane')
    expect(session.isReady).toBe(true)
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')).toEqual({
      activeToken: 'secret',
      members: { secret: 'm2' },
    })
  })

  it('envoie le jeton du groupe et la personne avec les requêtes', async () => {
    const fetch = mockFetch(() => ({ body: group }))
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ activeToken: 'secret', members: { secret: 'm1' } }),
    )
    const session = useSessionStore()
    await session.restore()
    expect(session.member?.name).toBe('Adrien')
    await api('/ingredients')
    const headers = new Headers(fetch.mock.calls[1]?.[1]?.headers)
    expect(headers.get('x-group-token')).toBe('secret')
    expect(headers.get('x-member-id')).toBe('m1')
  })

  it('ajoute une nouvelle personne', async () => {
    const fetch = mockFetch((url, init) =>
      init.method === 'POST'
        ? { status: 201, body: { id: 'm3', name: 'Mamie', color: '#3B5BA9', createdAt: '' } }
        : { body: group },
    )
    const session = useSessionStore()
    await session.openGroup('secret')
    await session.joinAs('Mamie')
    expect(session.member?.name).toBe('Mamie')
    expect(fetch.mock.calls[1]?.[0]).toBe('/api/groups/secret/members')
  })

  it('oublie un lien qui n’existe plus', async () => {
    mockFetch(() => ({ status: 404, body: { message: 'inconnu' } }))
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ activeToken: 'ancien', members: { ancien: 'm1' } }),
    )
    const session = useSessionStore()
    await session.restore()
    expect(session.token).toBeNull()
    expect(session.isReady).toBe(false)
  })

  it('oublie une personne retirée du groupe', async () => {
    mockFetch(() => ({ body: group }))
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ activeToken: 'secret', members: { secret: 'disparu' } }),
    )
    const session = useSessionStore()
    await session.restore()
    expect(session.token).toBe('secret')
    expect(session.memberId).toBeNull()
  })

  it('garde la session en cours quand un autre lien échoue', async () => {
    const fetch = mockFetch((url) =>
      url.includes('/groups/faux')
        ? { status: 404, body: { message: 'inconnu' } }
        : { body: group },
    )
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ activeToken: 'secret', members: { secret: 'm1' } }),
    )
    const session = useSessionStore()
    await session.restore()
    await expect(session.openGroup('faux')).rejects.toThrow('inconnu')
    expect(session.isReady).toBe(true)
    await api('/ingredients')
    const headers = new Headers(fetch.mock.calls.at(-1)?.[1]?.headers)
    expect(headers.get('x-group-token')).toBe('secret')
    expect(headers.get('x-member-id')).toBe('m1')
  })
})
