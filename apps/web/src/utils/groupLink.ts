/**
 * Extrait le jeton d'un lien de groupe collé à la main : lien complet
 * (`https://…/g/<jeton>`), chemin (`/g/<jeton>`) ou jeton seul.
 * Renvoie `null` si le texte ne ressemble à rien de tout ça.
 */
export function parseGroupLink(text: string): string | null {
  const value = text.trim()
  const fromPath = /(?:^|\/)g\/([A-Za-z0-9_-]{8,})\/?(?:[?#].*)?$/.exec(value)
  if (fromPath) return fromPath[1] ?? null
  return /^[A-Za-z0-9_-]{16,}$/.test(value) ? value : null
}
