/**
 * Vocabulaire des recettes et des filtres de recherche.
 * Les fonctions de recherche elles-mêmes arrivent avec la tâche « accueil
 * saison + recherche/filtres » ; ce fichier fixe les valeurs possibles pour que
 * l'API, la base et le front parlent la même langue.
 */

export const COURSES = [
  'aperitif',
  'entree',
  'plat',
  'accompagnement',
  'dessert',
  'petit-dejeuner',
  'gouter',
  'sauce',
  'boisson',
] as const
export type Course = (typeof COURSES)[number]

export const COURSE_LABELS: Record<Course, string> = {
  aperitif: 'Apéritif',
  entree: 'Entrée',
  plat: 'Plat',
  accompagnement: 'Accompagnement',
  dessert: 'Dessert',
  'petit-dejeuner': 'Petit-déjeuner',
  gouter: 'Goûter',
  sauce: 'Sauce',
  boisson: 'Boisson',
}

export const DIFFICULTIES = ['facile', 'moyen', 'difficile'] as const
export type Difficulty = (typeof DIFFICULTIES)[number]

export const DIFFICULTY_LABELS: Record<Difficulty, string> = {
  facile: 'Facile',
  moyen: 'Moyen',
  difficile: 'Difficile',
}

/** Tranches de temps total (préparation + cuisson + repos), en minutes. */
export const TIME_BUCKETS = [
  { id: 'express', label: 'Moins de 15 min', maxMinutes: 15 },
  { id: 'rapide', label: 'Moins de 30 min', maxMinutes: 30 },
  { id: 'moyen', label: "Moins d'1 h", maxMinutes: 60 },
  { id: 'long', label: "Plus d'1 h", maxMinutes: null },
] as const
export type TimeBucketId = (typeof TIME_BUCKETS)[number]['id']

/** Étiquettes libres proposées à la saisie (on peut en créer d'autres). */
export const SUGGESTED_TAGS = [
  'Plat unique',
  'Batch cooking',
  'Pour les enfants',
  'Réconfort',
  'Pour recevoir',
  'Sans four',
  'Sans gluten',
  'Sans lactose',
  'Pique-nique',
] as const

export function totalMinutes(r: {
  prepMinutes: number | null
  cookMinutes: number | null
  restMinutes: number | null
}): number {
  return (r.prepMinutes ?? 0) + (r.cookMinutes ?? 0) + (r.restMinutes ?? 0)
}

/** Unités proposées pour les quantités (texte libre accepté aussi). */
export const UNITS = [
  'g',
  'kg',
  'ml',
  'cl',
  'l',
  'c. à café',
  'c. à soupe',
  'pincée',
  'botte',
  'gousse',
  'tranche',
  'boîte',
  'sachet',
] as const
