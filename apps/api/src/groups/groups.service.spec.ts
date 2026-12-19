import { ConflictException, NotFoundException } from '@nestjs/common'
import { MEMBER_COLORS } from '@recettes/shared'
import { openReadyDatabase } from '../db/database.js'
import { GroupsService, generateGroupToken } from './groups.service.js'

describe('GroupsService', () => {
  let service: GroupsService

  beforeEach(() => {
    service = new GroupsService(openReadyDatabase(':memory:'))
  })

  it('génère des jetons longs et uniques', () => {
    const token = generateGroupToken()
    expect(token).toMatch(/^[A-Za-z0-9_-]{24}$/)
    expect(generateGroupToken()).not.toBe(token)
  })

  it('retrouve un groupe par son lien', () => {
    const group = service.createGroup('  Nous deux ')
    expect(group.name).toBe('Nous deux')
    expect(service.getByToken(group.token).id).toBe(group.id)
    expect(() => service.getByToken('inconnu')).toThrow(NotFoundException)
  })

  it('ajoute des personnes avec des couleurs différentes', () => {
    const group = service.createGroup('Nous deux')
    const adrien = service.addMember(group, 'Adrien')
    const diane = service.addMember(group, 'Diane')
    expect([adrien.color, diane.color]).toEqual([MEMBER_COLORS[0], MEMBER_COLORS[1]])
    expect(service.toDto(group).members.map((m) => m.name)).toEqual(['Adrien', 'Diane'])
  })

  it('refuse un prénom déjà pris, sans tenir compte de la casse', () => {
    const group = service.createGroup('Famille')
    service.addMember(group, 'Élodie')
    expect(() => service.addMember(group, 'élodie')).toThrow(ConflictException)
  })

  it('ne reconnaît un membre que dans son groupe', () => {
    const a = service.createGroup('A')
    const b = service.createGroup('B')
    const m = service.addMember(a, 'Adrien')
    expect(service.findMember(a.id, m.id)?.name).toBe('Adrien')
    expect(service.findMember(b.id, m.id)).toBeUndefined()
  })

  it('crée un groupe depuis l’app avec la personne qui le crée', () => {
    const nous = service.createGroup('Nous deux')
    const adrien = service.findMember(nous.id, service.addMember(nous, 'Adrien').id)
    const { group, memberId } = service.createGroupFrom('Famille', adrien)
    expect(service.toDto(group).members).toMatchObject([{ id: memberId, name: 'Adrien' }])
    expect(service.createGroupFrom('Amis').memberId).toBeNull()
  })

  it('renomme un groupe et change son lien', () => {
    const group = service.createGroup('Nous')
    expect(service.rename(group, ' Nous deux ').name).toBe('Nous deux')
    const renewed = service.regenerateToken(group)
    expect(renewed.token).not.toBe(group.token)
    expect(service.findByToken(group.token)).toBeUndefined()
    expect(service.getByToken(renewed.token).name).toBe('Nous deux')
  })
})
