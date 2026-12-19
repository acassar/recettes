/**
 * Régime alimentaire, calculé à partir des ingrédients.
 *
 * Chaque ingrédient porte le régime le plus strict qu'il respecte ; une
 * recette prend le régime le moins strict de ses ingrédients.
 */

export const DIETS = ['vegan', 'vegetarien', 'poisson', 'viande'] as const
export type Diet = (typeof DIETS)[number]

export const DIET_LABELS: Record<Diet, string> = {
  vegan: 'Vegan',
  vegetarien: 'Végétarien',
  poisson: 'Poisson',
  viande: 'Viande',
}

const DIET_RANK: Record<Diet, number> = { vegan: 0, vegetarien: 1, poisson: 2, viande: 3 }

export function recipeDiet(items: readonly { diet: Diet }[]): Diet {
  return items.reduce<Diet>(
    (worst, i) => (DIET_RANK[i.diet] > DIET_RANK[worst] ? i.diet : worst),
    'vegan',
  )
}

/** Une recette vegan est aussi végétarienne. */
export function isVegetarian(diet: Diet): boolean {
  return DIET_RANK[diet] <= DIET_RANK.vegetarien
}

/**
 * Ingrédient hors catalogue, pour le calcul d'une recette : régime inconnu,
 * donc le moins strict par prudence (une recette avec « lardons fumés » tapés
 * librement ne doit pas sortir en végétarien) ; sans saison.
 */
export const UNKNOWN_INGREDIENT: { diet: Diet; seasonMask: null } = {
  diet: 'viande',
  seasonMask: null,
}
