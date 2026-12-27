import { Inject, Injectable } from '@nestjs/common'
import { and, asc, eq, inArray, isNull } from 'drizzle-orm'
import {
  isSeasonalMask,
  maskToMonths,
  recipeDiet,
  UNKNOWN_INGREDIENT,
  recipePhotoUrl,
  recipeSeasonMask,
  substituteSeasonMask,
  totalMinutes,
  type RecipeSummaryDto,
} from '@recettes/shared'
import { DB } from '../db/database.module.js'
import type { Db } from '../db/database.js'
import { titleInGroup } from '../db/recipe-title.js'
import {
  favorites,
  ingredients,
  members,
  recipeGroups,
  recipeIngredients,
  recipeTags,
  recipes,
  tags,
} from '../db/schema.js'

/** Ajoute `value` à la liste de `key`, en créant la liste au besoin. */
function push<V>(map: Map<string, V[]>, key: string, value: V): void {
  const list = map.get(key)
  if (list) list.push(value)
  else map.set(key, [value])
}

@Injectable()
export class SearchService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /**
   * Résumés de toutes les recettes visibles dans le groupe (créées ou
   * partagées dans le groupe, hors corbeille). Le régime et les mois de saison
   * sont calculés à partir des ingrédients. Quelques requêtes en tout, pas une
   * par recette.
   */
  listSummaries(groupId: string): RecipeSummaryDto[] {
    const rows = this.db
      .select({ recipe: recipes, groupTitle: recipeGroups.title })
      .from(recipeGroups)
      .innerJoin(recipes, eq(recipes.id, recipeGroups.recipeId))
      .where(and(eq(recipeGroups.groupId, groupId), isNull(recipes.deletedAt)))
      .orderBy(asc(titleInGroup))
      .all()
      .map((r) => ({ ...r.recipe, groupTitle: r.groupTitle }))
    if (rows.length === 0) return []
    const ids = rows.map((r) => r.id)

    const ingredientsByRecipe = new Map<
      string,
      {
        id: string | null
        name: string
        optional: boolean
        diet: (typeof ingredients.$inferSelect)['diet'] | null
        seasonMask: number | null
        replaceable: (typeof recipeIngredients.$inferSelect)['replaceable']
        substituteIds: string[]
      }[]
    >()
    for (const row of this.db
      .select({
        recipeId: recipeIngredients.recipeId,
        id: ingredients.id,
        name: ingredients.name,
        freeName: recipeIngredients.name,
        optional: recipeIngredients.optional,
        diet: ingredients.diet,
        seasonMask: ingredients.seasonMask,
        replaceable: recipeIngredients.replaceable,
        substituteIds: recipeIngredients.substituteIds,
      })
      .from(recipeIngredients)
      .leftJoin(ingredients, eq(ingredients.id, recipeIngredients.ingredientId))
      .where(inArray(recipeIngredients.recipeId, ids))
      .orderBy(asc(recipeIngredients.position))
      .all()) {
      const { recipeId, name, freeName, ...ingredient } = row
      push(ingredientsByRecipe, recipeId, { ...ingredient, name: name ?? freeName ?? '' })
    }

    // Mois de saison des remplaçants (mode `liste`), pour le calcul de saison.
    const substituteIds = [
      ...new Set([...ingredientsByRecipe.values()].flat().flatMap((i) => i.substituteIds)),
    ]
    const seasonMasks = new Map(
      substituteIds.length
        ? this.db
            .select({
              id: ingredients.id,
              seasonMask: ingredients.seasonMask,
              category: ingredients.category,
            })
            .from(ingredients)
            .where(inArray(ingredients.id, substituteIds))
            .all()
            .map((i) => [i.id, substituteSeasonMask(i)] as const)
        : [],
    )

    const tagsByRecipe = new Map<string, string[]>()
    for (const row of this.db
      .select({ recipeId: recipeTags.recipeId, name: tags.name })
      .from(recipeTags)
      .innerJoin(tags, eq(tags.id, recipeTags.tagId))
      .where(inArray(recipeTags.recipeId, ids))
      .orderBy(asc(tags.name))
      .all()) {
      push(tagsByRecipe, row.recipeId, row.name)
    }

    // Seuls les favoris des personnes de ce groupe comptent ici.
    const favoritesByRecipe = new Map<string, string[]>()
    for (const row of this.db
      .select({ recipeId: favorites.recipeId, memberId: favorites.memberId })
      .from(favorites)
      .innerJoin(members, eq(members.id, favorites.memberId))
      .where(and(eq(members.groupId, groupId), inArray(favorites.recipeId, ids)))
      .all()) {
      push(favoritesByRecipe, row.recipeId, row.memberId)
    }

    return rows.map((r) => {
      const items = ingredientsByRecipe.get(r.id) ?? []
      // Un ingrédient facultatif ne restreint ni la saison ni le régime :
      // on peut faire la recette sans lui.
      const required = items.filter((i) => !i.optional)
      const seasonMask = recipeSeasonMask(
        required.map((i) => ({
          ...i,
          substituteMasks: i.substituteIds.flatMap((id) => {
            const mask = seasonMasks.get(id)
            return mask === undefined ? [] : [mask]
          }),
        })),
      )
      const minutes = totalMinutes(r)
      return {
        id: r.id,
        title: r.groupTitle ?? r.title,
        commonTitle: r.groupTitle === null ? null : r.title,
        description: r.description,
        photoUrl: recipePhotoUrl(r.photoPath),
        course: r.course,
        difficulty: r.difficulty,
        servings: r.servings,
        totalMinutes: minutes > 0 ? minutes : null,
        // Hors catalogue, régime inconnu : prudence (voir `UNKNOWN_INGREDIENT`).
        diet: recipeDiet(
          required.map((i) => (i.diet === null ? UNKNOWN_INGREDIENT : { diet: i.diet })),
        ),
        seasonMonths: seasonMask === null ? null : maskToMonths(seasonMask),
        ingredients: items.map((i) => ({
          id: i.id,
          name: i.name,
          optional: i.optional,
          // Le catalogue a pu changer depuis : sans saison limitée, on ne remplace pas.
          replaceable: isSeasonalMask(i.seasonMask) ? i.replaceable : null,
          substituteIds: i.substituteIds,
        })),
        tags: tagsByRecipe.get(r.id) ?? [],
        createdByMemberId: r.createdByMemberId,
        favoritedBy: favoritesByRecipe.get(r.id) ?? [],
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      }
    })
  }
}
