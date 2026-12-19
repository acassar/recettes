import { nextRun, parseTimeOfDay } from './schedule.js'

describe('sauvegarde planifiée', () => {
  it('lit une heure HH:MM', () => {
    expect(parseTimeOfDay('03:30')).toEqual({ hours: 3, minutes: 30 })
    expect(parseTimeOfDay('7:05')).toEqual({ hours: 7, minutes: 5 })
    expect(() => parseTimeOfDay('25:00')).toThrow('Heure invalide')
    expect(() => parseTimeOfDay('3h30')).toThrow('Heure invalide')
  })

  it('vise le jour même si l’heure n’est pas passée, sinon le lendemain', () => {
    const before = new Date(2026, 11, 19, 1, 0)
    expect(nextRun(before, '03:30')).toEqual(new Date(2026, 11, 19, 3, 30))
    const after = new Date(2026, 11, 19, 3, 30)
    expect(nextRun(after, '03:30')).toEqual(new Date(2026, 11, 20, 3, 30))
  })

  it('passe au mois suivant', () => {
    expect(nextRun(new Date(2026, 11, 31, 23, 0), '03:30')).toEqual(new Date(2027, 0, 1, 3, 30))
  })
})
