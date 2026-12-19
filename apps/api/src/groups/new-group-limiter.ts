import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common'
import { CONFIG } from '../db/database.module.js'
import type { AppConfig } from '../config.js'

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR

/**
 * Limite la création de groupes sans lien (accueil de l'app), la seule route
 * d'écriture ouverte à tous : quelques groupes par adresse IP et par heure, et
 * un plafond pour tout le serveur par jour, pour qu'un robot ne remplisse pas
 * la base. Les compteurs sont en mémoire : un redémarrage les remet à zéro,
 * ce qui suffit pour une petite app sur un seul serveur.
 */
@Injectable()
export class NewGroupLimiter {
  private readonly byIp = new Map<string, number[]>()
  private all: number[] = []
  /** Horloge, remplaçable dans les tests. */
  now: () => number = Date.now

  constructor(@Inject(CONFIG) private readonly config: AppConfig) {}

  /** Compte une création, ou lève une erreur 429 si une limite est atteinte. */
  take(ip: string): void {
    const { newGroupsPerIpPerHour: perIp, newGroupsPerDay: perDay } = this.config
    if (perIp <= 0 || perDay <= 0) {
      throw new HttpException(
        'La création de groupe est désactivée ici. Demande le lien à quelqu’un du groupe.',
        HttpStatus.FORBIDDEN,
      )
    }
    const now = this.now()
    this.all = this.all.filter((t) => now - t < DAY)
    // Ménage à chaque appel : on ne garde que les adresses ayant créé un groupe
    // dans l'heure, donc au plus `perDay` entrées, même sous un flot de refus.
    for (const [key, times] of this.byIp) {
      const recent = times.filter((t) => now - t < HOUR)
      if (recent.length) this.byIp.set(key, recent)
      else this.byIp.delete(key)
    }
    const key = clientKey(ip)
    const mine = this.byIp.get(key) ?? []
    if (mine.length >= perIp || this.all.length >= perDay) {
      throw new HttpException(
        'Trop de groupes créés depuis peu. Réessaie un peu plus tard.',
        HttpStatus.TOO_MANY_REQUESTS,
      )
    }
    this.byIp.set(key, [...mine, now])
    this.all.push(now)
  }
}

/**
 * Clé de limite d'une adresse. Une box ou un serveur reçoit souvent tout un
 * bloc IPv6 /64 : on compte par bloc, sinon changer d'adresse suffirait.
 */
export function clientKey(ip: string): string {
  const v4 = /^(?:::ffff:)?(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)
  if (v4) return v4[1]!
  if (!ip.includes(':')) return ip
  const [head = '', tail = ''] = ip.toLowerCase().split('::')
  const left = head ? head.split(':') : []
  const right = tail ? tail.split(':') : []
  const groups = ip.includes('::')
    ? [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right]
    : left
  return `${groups
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, ''))
    .join(':')}::/64`
}
