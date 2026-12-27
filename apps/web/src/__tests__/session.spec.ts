import { beforeEach, describe, expect, it, vi } from 'vitest'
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
    expect(session.member?.name).toBe('Bruno')
    expect(session.isReady).toBe(true)
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')).toEqual({
      activeToken: 'secret',
      members: { secret: 'm2' },
      groups: { secret: { id: 'g1', name: 'Maison' } },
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
    expect(session.member?.name).toBe('Alice')
    await api('/ingredients')
    const headers = new Headers(fetch.mock.calls[1]?.[1]?.headers)
    expect(headers.get('x-group-token')).toBe('secret')
    expect(headers.get('x-member-id')).toBe('m1')
  })

  it('ajoute une nouvelle personne', async () => {
    const fetch = mockFetch((url, init) =>
      init.method === 'POST'
        ? { status: 201, body: { id: 'm3', name: 'Chloé', color: '#3B5BA9', createdAt: '' } }
        : { body: group },
    )
    const session = useSessionStore()
    await session.openGroup('secret')
    await session.joinAs('Chloé')
    expect(session.member?.name).toBe('Chloé')
    expect(fetch.mock.calls[1]?.[0]).toBe('/api/groups/secret/members')
  })

  it('relit les noms des groupes de l’appareil', async () => {
    const club = { id: 'g2', name: 'Club', privateName: 'Les copains', members: [] }
    mockFetch((url) =>
      url.includes('/groups/perdu')
        ? { status: 404, body: { message: 'inconnu' } }
        : { body: url.includes('/groups/club') ? club : group },
    )
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        activeToken: 'secret',
        members: { secret: 'm1', club: 'f1' },
        groups: {
          secret: { id: 'g1', name: 'Maison' },
          club: { id: 'g2', name: 'Ancien nom' },
          perdu: { id: 'g3', name: 'Perdu' },
        },
      }),
    )
    const session = useSessionStore()
    await session.restore()
    await session.refreshGroups()
    expect(session.otherGroups.map((g) => [g.name, g.privateName])).toEqual([
      ['Club', 'Les copains'],
      ['Perdu', undefined],
    ])
    expect(session.group?.name).toBe('Maison')
  })

  it('voit le nom privé donné par une autre personne, une fois dans le groupe', async () => {
    let privateName: string | null = null
    mockFetch(() => ({ body: { ...group, privateName } }))
    const session = useSessionStore()
    await session.openGroup('secret')
    privateName = 'Nou'
    // Un autre onglet a ajouté un groupe : il doit rester dans le stockage.
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY)!)
    saved.groups.amis = { id: 'g9', name: 'Amis' }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(saved))

    await session.refreshGroups()
    expect(session.group?.privateName).toBe('Nou')
    expect(session.deviceGroups[0]?.privateName).toBeUndefined()
    expect(localStorage.getItem(STORAGE_KEY)).toContain('Amis')
    session.chooseMember('m2')
    expect(session.deviceGroups[0]?.privateName).toBe('Nou')
  })

  it('ignore une relecture dépassée par un renommage', async () => {
    const old = group
    let release: () => void = () => {}
    const slow = new Promise<void>((resolve) => (release = resolve))
    mockFetch(() => ({ body: old }))
    const session = useSessionStore()
    await session.openGroup('secret')
    session.chooseMember('m1')
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(async (_url, init) => {
        if (init?.method === 'PUT') {
          return new Response(JSON.stringify({ ...group, privateName: 'Nou' }))
        }
        await slow
        return new Response(JSON.stringify(old))
      }),
    )
    const refreshing = session.refreshGroups()
    await session.setPrivateName('Nou')
    release()
    await refreshing
    expect(session.group?.privateName).toBe('Nou')
    expect(session.deviceGroups[0]?.privateName).toBe('Nou')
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

  describe('plusieurs groupes', () => {
    const club = { id: 'g2', name: 'Club', members: [{ ...group.members[0]!, id: 'f1' }] }

    function twoGroups(member: Record<string, string> = { secret: 'm1', club: 'f1' }) {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          activeToken: 'secret',
          members: member,
          groups: { secret: { id: 'g1', name: 'Maison' }, club: { id: 'g2', name: 'Club' } },
        }),
      )
    }

    it('liste les groupes de l’appareil et passe de l’un à l’autre', async () => {
      twoGroups()
      mockFetch((url) => ({ body: url.includes('/groups/club') ? club : group }))
      const session = useSessionStore()
      await session.restore()
      expect(session.deviceGroups.map((g) => g.name)).toEqual(['Club', 'Maison'])
      expect(session.otherGroups).toEqual([
        { id: 'g2', name: 'Club', token: 'club', memberId: 'f1' },
      ])

      expect(await session.switchGroup('club')).toBe(true)
      expect(session.group?.name).toBe('Club')
      expect(session.member?.id).toBe('f1')
      expect(session.otherGroups.map((g) => g.token)).toEqual(['secret'])
    })

    it('demande qui on est dans un groupe où personne n’est choisi', async () => {
      twoGroups({ secret: 'm1' })
      mockFetch((url) => ({ body: url.includes('/groups/club') ? club : group }))
      const session = useSessionStore()
      await session.restore()
      expect(await session.switchGroup('club')).toBe(false)
    })

    it('retire de l’appareil un groupe dont le lien a changé', async () => {
      twoGroups()
      mockFetch((url) =>
        url.includes('/groups/club')
          ? { status: 404, body: { message: 'inconnu' } }
          : { body: group },
      )
      const session = useSessionStore()
      await session.restore()
      await expect(session.switchGroup('club')).rejects.toThrow('inconnu')
      expect(session.deviceGroups.map((g) => g.token)).toEqual(['secret'])
      expect(session.isReady).toBe(true)
    })

    it('passe à un autre groupe de l’appareil quand le lien actif a changé', async () => {
      twoGroups()
      mockFetch((url) =>
        url.includes('/groups/secret')
          ? { status: 404, body: { message: 'inconnu' } }
          : { body: club },
      )
      const session = useSessionStore()
      await session.restore()
      expect(session.token).toBe('club')
      expect(session.isReady).toBe(true)
      expect(session.deviceGroups.map((g) => g.token)).toEqual(['club'])
    })

    it('propose de revenir au groupe précédent', async () => {
      twoGroups({ secret: 'm1' })
      mockFetch((url) => ({ body: url.includes('/groups/club') ? club : group }))
      const session = useSessionStore()
      await session.restore()
      await session.switchGroup('club')
      expect(session.returnGroup?.token).toBe('secret')
    })

    it('crée un groupe en restant dans le groupe courant', async () => {
      const fetch = mockFetch((url, init) =>
        init.method === 'POST'
          ? { status: 201, body: { group: club, token: 'club', memberId: 'f1' } }
          : { body: group },
      )
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ activeToken: 'secret', members: { secret: 'm1' } }),
      )
      const session = useSessionStore()
      await session.restore()
      await session.createGroup('Club')
      expect(fetch.mock.calls.at(-1)?.[0]).toBe('/api/groups')
      expect(session.group?.name).toBe('Maison')
      expect(session.otherGroups).toEqual([
        { id: 'g2', name: 'Club', token: 'club', memberId: 'f1' },
      ])
    })

    it('remplace le lien du groupe courant par le nouveau', async () => {
      twoGroups()
      const fetch = mockFetch((url, init) =>
        init.method === 'POST' ? { body: { token: 'neuf' } } : { body: group },
      )
      const session = useSessionStore()
      await session.restore()
      await session.regenerateLink()
      expect(session.token).toBe('neuf')
      expect(session.member?.id).toBe('m1')
      expect(session.deviceGroups.map((g) => g.token).sort()).toEqual(['club', 'neuf'])
      await api('/ingredients')
      const headers = new Headers(fetch.mock.calls.at(-1)?.[1]?.headers)
      expect(headers.get('x-group-token')).toBe('neuf')
    })
  })
})
