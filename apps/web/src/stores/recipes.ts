import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type { RecipeSummaryDto } from '@recettes/shared'
import { ApiError, api } from '@/api/client'
import { useSessionStore } from './session'

/**
 * Résumés des recettes du groupe ouvert, chargés en une fois : l'accueil, la
 * recherche, les filtres et les favoris filtrent localement
 * (`searchRecipes()` de `@recettes/shared`).
 */
export const useRecipesStore = defineStore('recipes', () => {
  const session = useSessionStore()
  const summaries = ref<RecipeSummaryDto[]>([])
  const loading = ref(false)
  const error = ref<string | null>(null)
  /** Lien du groupe dont les recettes sont en mémoire. */
  const loadedFor = ref<string | null>(null)
  let pending: Promise<void> | null = null

  const loaded = computed(() => loadedFor.value !== null && loadedFor.value === session.token)

  /** Charge les recettes (une seule fois par groupe, sauf `force`). */
  async function load(force = false): Promise<void> {
    if (!force && loaded.value) return
    if (pending) return pending
    loading.value = true
    error.value = null
    const token = session.token
    pending = api<RecipeSummaryDto[]>('/search/recipes')
      .then((list) => {
        summaries.value = list
        loadedFor.value = token
      })
      .catch((e: unknown) => {
        error.value = e instanceof ApiError ? e.message : 'Impossible de charger les recettes.'
      })
      .finally(() => {
        loading.value = false
        pending = null
      })
    return pending
  }

  /** Tous les ingrédients présents dans les recettes du groupe, par ordre alphabétique. */
  const usedIngredients = computed(() => {
    const byId = new Map<string, string>()
    for (const r of summaries.value) for (const i of r.ingredients) byId.set(i.id, i.name)
    return [...byId]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, 'fr'))
  })

  /** Étiquettes présentes dans les recettes du groupe. */
  const usedTags = computed(() =>
    [...new Set(summaries.value.flatMap((r) => r.tags))].sort((a, b) => a.localeCompare(b, 'fr')),
  )

  return { summaries, loading, error, loaded, load, usedIngredients, usedTags }
})
