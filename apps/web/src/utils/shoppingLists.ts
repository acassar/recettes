import type { MemberDto } from '@recettes/shared'

/** « Alice », « Alice et Bruno », « Alice, Bruno et Chloé ». */
export function joinNames(names: string[]): string {
  if (names.length < 2) return names[0] ?? ''
  return `${names.slice(0, -1).join(', ')} et ${names.at(-1)}`
}

/** Nom d'une liste de courses vu par `me` : « Tout le groupe », « Avec Bruno », « Juste moi ». */
export function listLabel(
  memberIds: string[] | null,
  members: MemberDto[],
  me: string | null,
): string {
  if (memberIds === null) return 'Tout le groupe'
  const others = memberIds.filter((id) => id !== me)
  if (others.length === 0) return 'Juste moi'
  // Une personne arrivée depuis le chargement du groupe n'a pas encore de nom ici.
  return `Avec ${joinNames(others.map((id) => members.find((m) => m.id === id)?.name ?? '?'))}`
}
