import { afterEach, expect, it, vi } from 'vitest'

afterEach(() => vi.unstubAllGlobals())

it('retient la mise à jour pendant une écriture, même si elle échoue, mais pas pendant une lecture', async () => {
  const hold = vi.fn<() => () => void>()
  const release = vi.fn<() => void>()
  hold.mockReturnValue(release)
  vi.doMock('@/pwa/update', () => ({ holdUpdate: hold }))
  const { api } = await import('@/api/client')
  vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockRejectedValue(new TypeError('réseau coupé')))

  await expect(api('/recipes')).rejects.toThrow('Impossible de joindre le serveur')
  expect(hold).not.toHaveBeenCalled()
  await expect(api('/recipes', { method: 'POST' })).rejects.toThrow(
    'Impossible de joindre le serveur',
  )
  expect(hold).toHaveBeenCalledTimes(1)
  expect(release).toHaveBeenCalledTimes(1)
})
