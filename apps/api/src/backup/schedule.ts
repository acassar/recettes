/** Lit une heure « HH:MM » (sauvegarde planifiée). */
export function parseTimeOfDay(value: string): { hours: number; minutes: number } {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(value.trim())
  if (!match) throw new Error(`Heure invalide : « ${value} » (format attendu HH:MM)`)
  return { hours: Number(match[1]), minutes: Number(match[2]) }
}

/**
 * Prochaine occurrence de l'heure `at` (« HH:MM », heure locale du processus,
 * donc de `TZ`) strictement après `now`.
 */
export function nextRun(now: Date, at: string): Date {
  const { hours, minutes } = parseTimeOfDay(at)
  const next = new Date(now)
  next.setHours(hours, minutes, 0, 0)
  if (next <= now) {
    next.setDate(next.getDate() + 1)
    next.setHours(hours, minutes, 0, 0)
  }
  return next
}
