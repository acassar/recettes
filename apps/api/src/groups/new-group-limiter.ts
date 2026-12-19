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
 * ce qui suffit pour une app familiale sur un seul serveur.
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
        'La création de groupe est désactivée ici. Demande le lien de ton groupe à ta famille.',
        HttpStatus.FORBIDDEN,
      )
    }
    const now = this.now()
    this.all = this.all.filter((t) => now - t < DAY)
    const mine = (this.byIp.get(ip) ?? []).filter((t) => now - t < HOUR)
    if (mine.length >= perIp || this.all.length >= perDay) {
      this.byIp.set(ip, mine)
      throw new HttpException(
        'Trop de groupes créés depuis peu. Réessaie un peu plus tard.',
        HttpStatus.TOO_MANY_REQUESTS,
      )
    }
    mine.push(now)
    this.all.push(now)
    this.byIp.set(ip, mine)
    // Ménage : on oublie les adresses sans création récente.
    for (const [key, times] of this.byIp) {
      if (times.every((t) => now - t >= HOUR)) this.byIp.delete(key)
    }
  }
}
