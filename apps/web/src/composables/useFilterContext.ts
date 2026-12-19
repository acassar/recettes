import { computed } from 'vue'
import { useRecipesStore } from '@/stores/recipes'
import { useSessionStore } from '@/stores/session'
import type { FilterContext } from '@/utils/filterOptions'

/** Contexte des puces de filtres : personnes du groupe, étiquettes et ingrédients utilisés. */
export function useFilterContext() {
  const session = useSessionStore()
  const recipes = useRecipesStore()
  return computed<FilterContext>(() => ({
    members: session.group?.members ?? [],
    meId: session.memberId,
    usedTags: recipes.usedTags,
    ingredientNames: new Map(recipes.usedIngredients.map((i) => [i.id, i.name])),
  }))
}
