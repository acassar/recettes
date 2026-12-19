import { HttpException } from '@nestjs/common'
import { loadConfig } from '../config.js'
import { NewGroupLimiter } from './new-group-limiter.js'

function limiter(perIp: number, perDay: number) {
  const l = new NewGroupLimiter({
    ...loadConfig({}),
    newGroupsPerIpPerHour: perIp,
    newGroupsPerDay: perDay,
  })
  let now = 0
  l.now = () => now
  return { l, advance: (ms: number) => (now += ms) }
}

function statusOf(fn: () => void): number | null {
  try {
    fn()
    return null
  } catch (error) {
    return error instanceof HttpException ? error.getStatus() : -1
  }
}

describe('NewGroupLimiter', () => {
  it('limite les créations par adresse et par heure', () => {
    const { l, advance } = limiter(2, 100)
    l.take('1.1.1.1')
    l.take('1.1.1.1')
    expect(statusOf(() => l.take('1.1.1.1'))).toBe(429)
    expect(statusOf(() => l.take('2.2.2.2'))).toBeNull()
    advance(60 * 60 * 1000)
    expect(statusOf(() => l.take('1.1.1.1'))).toBeNull()
  })

  it('plafonne le total par jour, toutes adresses confondues', () => {
    const { l, advance } = limiter(5, 3)
    l.take('a')
    l.take('b')
    l.take('c')
    expect(statusOf(() => l.take('d'))).toBe(429)
    advance(24 * 60 * 60 * 1000)
    expect(statusOf(() => l.take('d'))).toBeNull()
  })

  it('un refus ne compte pas comme une création', () => {
    const { l, advance } = limiter(1, 100)
    l.take('a')
    advance(30 * 60 * 1000)
    expect(statusOf(() => l.take('a'))).toBe(429)
    advance(30 * 60 * 1000)
    expect(statusOf(() => l.take('a'))).toBeNull()
  })

  it('0 désactive la création sans lien', () => {
    expect(statusOf(() => limiter(0, 20).l.take('a'))).toBe(403)
    expect(statusOf(() => limiter(3, 0).l.take('a'))).toBe(403)
  })
})
