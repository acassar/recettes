import { Inject, Injectable } from '@nestjs/common'
import { and, asc, eq, inArray, isNull } from 'drizzle-orm'
import {
  maskToMonths,
  recipeDiet,
  UNKNOWN_INGREDIENT,
  recipePhotoUrl,
  recipeSeasonMask,
  totalMinutes,
  type RecipeSummaryDto,
} from '@recettes/shared'
import { DB } from '../db/database.module.js'
import type { Db } from '../db/database.js'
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
      .select({ recipe: recipes })
      .from(recipeGroups)
      .innerJoin(recipes, eq(recipes.id, recipeGroups.recipeId))
      .where(and(eq(recipeGroups.groupId, groupId), isNull(recipes.deletedAt)))
      .orderBy(asc(recipes.title))
      .all()
      .map((r) => r.recipe)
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
      })
      .from(recipeIngredients)
      .leftJoin(ingredients, eq(ingredients.id, recipeIngredients.ingredientId))
      .where(inArray(recipeIngredients.recipeId, ids))
      .orderBy(asc(recipeIngredients.position))
      .all()) {
      const { recipeId, name, freeName, ...ingredient } = row
      push(ingredientsByRecipe, recipeId, { ...ingredient, name: name ?? freeName ?? '' })
    }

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
      // Hors catalogue, régime inconnu : prudence (voir `UNKNOWN_INGREDIENT`).
      const required = items
        .filter((i) => !i.optional)
        .map((i) =>
          i.diet === null ? UNKNOWN_INGREDIENT : { diet: i.diet, seasonMask: i.seasonMask },
        )
      const seasonMask = recipeSeasonMask(required)
      const minutes = totalMinutes(r)
      return {
        id: r.id,
        title: r.title,
        description: r.description,
        photoUrl: recipePhotoUrl(r.photoPath),
        course: r.course,
        difficulty: r.difficulty,
        servings: r.servings,
        totalMinutes: minutes > 0 ? minutes : null,
        diet: recipeDiet(required),
        seasonMonths: seasonMask === null ? null : maskToMonths(seasonMask),
        ingredients: items.map(({ id, name, optional }) => ({ id, name, optional })),
        tags: tagsByRecipe.get(r.id) ?? [],
        createdByMemberId: r.createdByMemberId,
        favoritedBy: favoritesByRecipe.get(r.id) ?? [],
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      }
    })
  }
}
