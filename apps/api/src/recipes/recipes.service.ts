import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common'
import { and, asc, desc, eq, inArray, isNotNull } from 'drizzle-orm'
import {
  findCatalogIngredient,
  isSeasonalMask,
  maskToMonths,
  recipeDiet,
  UNKNOWN_INGREDIENT,
  recipePhotoUrl,
  recipeSeasonMask,
  substituteSeasonMask,
  type MemberRefDto,
  type RecipeData,
  type RecipeDto,
  type RecipeNoteDto,
  type TrashedRecipeDto,
} from '@recettes/shared'
import { DB } from '../db/database.module.js'
import type { Db } from '../db/database.js'
import { titleInGroup } from '../db/recipe-title.js'
import {
  favorites,
  groups,
  ingredients,
  members,
  recipeGroups,
  recipeIngredients,
  recipeNotes,
  recipes,
  recipeTags,
  tags,
} from '../db/schema.js'

export type RecipeRow = typeof recipes.$inferSelect
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

/**
 * Création, édition, corbeille et fiche d'une recette.
 *
 * Une recette est visible dans un groupe s'il existe une ligne `recipe_groups`
 * pour ce couple : c'est la seule règle d'accès, partagée avec le partage
 * entre groupes. Tout le monde dans le groupe peut modifier ; la suppression
 * passe par la corbeille pour pouvoir revenir en arrière.
 */
@Injectable()
export class RecipesService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** La recette si elle est visible dans le groupe, sinon 404 (même si elle existe ailleurs). */
  assertVisible(groupId: string, recipeId: string, opts: { includeDeleted?: boolean } = {}) {
    const row = this.db
      .select({ recipe: recipes })
      .from(recipes)
      .innerJoin(
        recipeGroups,
        and(eq(recipeGroups.recipeId, recipes.id), eq(recipeGroups.groupId, groupId)),
      )
      .where(eq(recipes.id, recipeId))
      .get()?.recipe
    if (!row || (row.deletedAt && !opts.includeDeleted)) {
      throw new NotFoundException("Cette recette n'existe pas ou a été supprimée.")
    }
    return row
  }

  get(groupId: string, recipeId: string): RecipeDto {
    return this.toDto(groupId, this.assertVisible(groupId, recipeId, { includeDeleted: true }))
  }

  /**
   * Met la recette en favori de la personne courante (ou l'en retire). Les
   * favoris sont propres à chacun : il faut savoir qui on est.
   */
  setFavorite(
    groupId: string,
    recipeId: string,
    memberId: string | undefined,
    favorite: boolean,
  ): void {
    if (!memberId) {
      throw new BadRequestException('Choisis qui tu es pour gérer tes favoris.')
    }
    this.assertVisible(groupId, recipeId, { includeDeleted: !favorite })
    if (favorite) {
      this.db.insert(favorites).values({ memberId, recipeId }).onConflictDoNothing().run()
    } else {
      this.db
        .delete(favorites)
        .where(and(eq(favorites.memberId, memberId), eq(favorites.recipeId, recipeId)))
        .run()
    }
  }

  /**
   * Nom d'une recette liée dans le groupe courant ; les autres groupes gardent
   * le leur. `null`, ou le titre commun lui-même : on revient au titre commun.
   */
  setGroupTitle(groupId: string, recipeId: string, title: string | null): RecipeDto {
    const recipe = this.assertVisible(groupId, recipeId)
    if (title !== null) {
      const links = this.db
        .select({ groupId: recipeGroups.groupId })
        .from(recipeGroups)
        .where(eq(recipeGroups.recipeId, recipeId))
        .all()
      if (links.length < 2) {
        throw new BadRequestException(
          "Cette recette n'est que dans ce groupe : change directement son titre.",
        )
      }
    }
    this.db
      .update(recipeGroups)
      .set({ title: title === recipe.title ? null : title })
      .where(and(eq(recipeGroups.recipeId, recipeId), eq(recipeGroups.groupId, groupId)))
      .run()
    return this.get(groupId, recipeId)
  }

  create(groupId: string, memberId: string | undefined, data: RecipeData): RecipeDto {
    const id = this.db.transaction((tx) => {
      const recipe = tx
        .insert(recipes)
        .values({
          ...this.columns(data),
          ownerGroupId: groupId,
          createdByMemberId: memberId ?? null,
          updatedByMemberId: memberId ?? null,
        })
        .returning({ id: recipes.id })
        .get()
      tx.insert(recipeGroups)
        .values({ recipeId: recipe.id, groupId, addedByMemberId: memberId ?? null })
        .run()
      this.writeChildren(tx, recipe.id, data)
      return recipe.id
    })
    return this.get(groupId, id)
  }

  update(
    groupId: string,
    recipeId: string,
    memberId: string | undefined,
    data: RecipeData,
  ): RecipeDto {
    this.assertVisible(groupId, recipeId)
    this.db.transaction((tx) => {
      tx.update(recipes)
        .set({ ...this.columns(data), updatedByMemberId: memberId ?? null })
        .where(eq(recipes.id, recipeId))
        .run()
      tx.delete(recipeIngredients).where(eq(recipeIngredients.recipeId, recipeId)).run()
      tx.delete(recipeTags).where(eq(recipeTags.recipeId, recipeId)).run()
      this.writeChildren(tx, recipeId, data)
    })
    return this.get(groupId, recipeId)
  }

  /** Met la recette à la corbeille, pour tous les groupes où elle apparaît. */
  trash(groupId: string, recipeId: string, memberId: string | undefined): void {
    this.assertVisible(groupId, recipeId)
    this.db
      .update(recipes)
      .set({ deletedAt: new Date(), updatedByMemberId: memberId ?? null })
      .where(eq(recipes.id, recipeId))
      .run()
  }

  restore(groupId: string, recipeId: string, memberId: string | undefined): RecipeDto {
    this.assertVisible(groupId, recipeId, { includeDeleted: true })
    this.db
      .update(recipes)
      .set({ deletedAt: null, updatedByMemberId: memberId ?? null })
      .where(eq(recipes.id, recipeId))
      .run()
    return this.get(groupId, recipeId)
  }

  listTrash(groupId: string): TrashedRecipeDto[] {
    return this.db
      .select({
        id: recipes.id,
        title: titleInGroup,
        photoPath: recipes.photoPath,
        deletedAt: recipes.deletedAt,
      })
      .from(recipes)
      .innerJoin(
        recipeGroups,
        and(eq(recipeGroups.recipeId, recipes.id), eq(recipeGroups.groupId, groupId)),
      )
      .where(isNotNull(recipes.deletedAt))
      .orderBy(desc(recipes.deletedAt))
      .all()
      .map((r) => ({
        id: r.id,
        title: r.title,
        photoUrl: recipePhotoUrl(r.photoPath),
        deletedAt: (r.deletedAt as Date).toISOString(),
      }))
  }

  addNote(
    groupId: string,
    recipeId: string,
    memberId: string | undefined,
    text: string,
  ): RecipeNoteDto {
    this.assertVisible(groupId, recipeId)
    const note = this.db
      .insert(recipeNotes)
      .values({ recipeId, memberId: memberId ?? null, text })
      .returning()
      .get()
    const member = memberId ? this.memberRefs([memberId]).get(memberId) : undefined
    return {
      id: note.id,
      text: note.text,
      member: member ?? null,
      createdAt: note.createdAt.toISOString(),
    }
  }

  deleteNote(groupId: string, recipeId: string, noteId: string): void {
    this.assertVisible(groupId, recipeId)
    const result = this.db
      .delete(recipeNotes)
      .where(and(eq(recipeNotes.id, noteId), eq(recipeNotes.recipeId, recipeId)))
      .run()
    if (result.changes === 0) throw new NotFoundException("Cette note n'existe plus.")
  }

  /** Enregistre le nouveau nom de photo et renvoie l'ancien (à supprimer du disque). */
  setPhotoPath(
    groupId: string,
    recipeId: string,
    memberId: string | undefined,
    photoPath: string | null,
  ): string | null {
    const recipe = this.assertVisible(groupId, recipeId)
    this.db
      .update(recipes)
      .set({ photoPath, updatedByMemberId: memberId ?? null })
      .where(eq(recipes.id, recipeId))
      .run()
    return recipe.photoPath
  }

  private columns(data: RecipeData) {
    return {
      title: data.title,
      description: data.description,
      servings: data.servings,
      prepMinutes: data.prepMinutes,
      cookMinutes: data.cookMinutes,
      restMinutes: data.restMinutes,
      course: data.course,
      difficulty: data.difficulty,
      steps: data.steps,
      sourceUrl: data.sourceUrl,
    }
  }

  private writeChildren(tx: Tx, recipeId: string, data: RecipeData): void {
    const ids = [
      ...new Set(
        data.ingredients.flatMap((i) => [
          ...(i.ingredientId ? [i.ingredientId] : []),
          ...i.substituteIds,
        ]),
      ),
    ]
    const masks = new Map(
      ids.length
        ? tx
            .select({ id: ingredients.id, seasonMask: ingredients.seasonMask })
            .from(ingredients)
            .where(inArray(ingredients.id, ids))
            .all()
            .map((i) => [i.id, i.seasonMask] as const)
        : [],
    )
    if (masks.size !== ids.length) {
      throw new BadRequestException(
        'Un ingrédient est inconnu : choisis-le dans la liste ou ajoute-le.',
      )
    }
    if (data.ingredients.length) {
      const lines = data.ingredients.map((i) => {
        // Seul un produit frais à saison limitée se remplace « hors saison ».
        const seasonal =
          i.ingredientId !== null && isSeasonalMask(masks.get(i.ingredientId) ?? null)
        const substituteIds =
          seasonal && i.replaceable === 'liste'
            ? i.substituteIds.filter((id) => id !== i.ingredientId)
            : []
        // Une liste vide ne remplace rien : l'ingrédient reste indispensable.
        const replaceable =
          !seasonal || (i.replaceable === 'liste' && !substituteIds.length) ? null : i.replaceable
        return { ...i, replaceable, substituteIds }
      })
      tx.insert(recipeIngredients)
        .values(lines.map((i, position) => ({ ...i, recipeId, position })))
        .run()
    }
    if (!data.tags.length) return
    // `lower()` de SQLite ignore les accents : on rapproche les étiquettes en JS.
    const known = new Map(
      tx
        .select()
        .from(tags)
        .all()
        .map((t) => [t.name.toLocaleLowerCase('fr'), t.id]),
    )
    for (const name of data.tags) {
      const tagId =
        known.get(name.toLocaleLowerCase('fr')) ??
        tx.insert(tags).values({ name }).returning().get().id
      tx.insert(recipeTags).values({ recipeId, tagId }).run()
    }
  }

  /** Remplaçants (mode `liste`) par identifiant ; un identifiant inconnu est ignoré. */
  private substitutes(ids: string[]) {
    const wanted = [...new Set(ids)]
    if (!wanted.length) return new Map<string, typeof ingredients.$inferSelect>()
    const rows = this.db.select().from(ingredients).where(inArray(ingredients.id, wanted)).all()
    return new Map(rows.map((i) => [i.id, i]))
  }

  private memberRefs(ids: (string | null)[]): Map<string, MemberRefDto> {
    const wanted = [...new Set(ids.filter((id): id is string => id !== null))]
    if (!wanted.length) return new Map()
    const rows = this.db
      .select({ id: members.id, name: members.name, color: members.color })
      .from(members)
      .where(inArray(members.id, wanted))
      .all()
    return new Map(rows.map((m) => [m.id, m]))
  }

  private toDto(groupId: string, recipe: RecipeRow): RecipeDto {
    const lines = this.db
      .select({ line: recipeIngredients, ingredient: ingredients })
      .from(recipeIngredients)
      .leftJoin(ingredients, eq(ingredients.id, recipeIngredients.ingredientId))
      .where(eq(recipeIngredients.recipeId, recipe.id))
      .orderBy(asc(recipeIngredients.position))
      .all()
    const tagNames = this.db
      .select({ name: tags.name })
      .from(recipeTags)
      .innerJoin(tags, eq(tags.id, recipeTags.tagId))
      .where(eq(recipeTags.recipeId, recipe.id))
      .orderBy(asc(tags.name))
      .all()
      .map((t) => t.name)
    const notes = this.db
      .select()
      .from(recipeNotes)
      .where(eq(recipeNotes.recipeId, recipe.id))
      .orderBy(asc(recipeNotes.createdAt))
      .all()
    const inGroups = this.db
      .select({ id: groups.id, name: groups.name, title: recipeGroups.title })
      .from(recipeGroups)
      .innerJoin(groups, eq(groups.id, recipeGroups.groupId))
      .where(eq(recipeGroups.recipeId, recipe.id))
      .orderBy(asc(recipeGroups.createdAt))
      .all()
    // Seuls les favoris des personnes du groupe courant comptent ici.
    const favoritedBy = this.db
      .select({ memberId: favorites.memberId })
      .from(favorites)
      .innerJoin(members, eq(members.id, favorites.memberId))
      .where(and(eq(favorites.recipeId, recipe.id), eq(members.groupId, groupId)))
      .orderBy(asc(favorites.createdAt))
      .all()
      .map((f) => f.memberId)
    const people = this.memberRefs([
      recipe.createdByMemberId,
      recipe.updatedByMemberId,
      ...notes.map((n) => n.memberId),
    ])
    const person = (id: string | null) => (id ? (people.get(id) ?? null) : null)
    // Un ingrédient facultatif ne compte ni pour la saison ni pour le régime. Hors
    // catalogue, il ne compte pas pour la saison, et son régime est inconnu :
    // prudence, la recette n'est plus végétarienne (lardons tapés librement).
    const substitutes = this.substitutes(lines.flatMap((l) => l.line.substituteIds))
    const substitutesOf = (ids: string[]) =>
      ids.flatMap((id) => {
        const s = substitutes.get(id)
        return s ? [s] : []
      })
    // Nom libre (« gousses d'ail ») : le dessin de l'ingrédient qu'il désigne (Ail).
    const drawn = lines.some((l) => !l.ingredient)
      ? this.db
          .select({ name: ingredients.name, illustration: ingredients.illustration })
          .from(ingredients)
          .where(isNotNull(ingredients.illustration))
          .all()
      : []
    const drawingFor = (name: string) => findCatalogIngredient(name, drawn)?.illustration ?? null
    const required = lines.filter((l) => !l.line.optional)
    const seasonMask = recipeSeasonMask(
      required.map(({ line, ingredient }) => ({
        seasonMask: ingredient?.seasonMask ?? null,
        replaceable: line.replaceable,
        substituteMasks: substitutesOf(line.substituteIds).map(substituteSeasonMask),
      })),
    )

    return {
      id: recipe.id,
      title: recipe.title,
      groupTitle: inGroups.find((g) => g.id === groupId)?.title ?? null,
      description: recipe.description,
      servings: recipe.servings,
      prepMinutes: recipe.prepMinutes,
      cookMinutes: recipe.cookMinutes,
      restMinutes: recipe.restMinutes,
      course: recipe.course,
      difficulty: recipe.difficulty,
      steps: recipe.steps,
      sourceUrl: recipe.sourceUrl,
      photoUrl: recipePhotoUrl(recipe.photoPath),
      ingredients: lines.map(({ line, ingredient }) => ({
        id: line.id,
        ingredientId: ingredient?.id ?? null,
        name: ingredient?.name ?? line.name ?? '',
        category: ingredient?.category ?? null,
        diet: ingredient?.diet ?? null,
        seasonMonths: ingredient?.seasonMask == null ? null : maskToMonths(ingredient.seasonMask),
        quantity: line.quantity,
        unit: line.unit,
        note: line.note,
        section: line.section,
        optional: line.optional,
        illustration: ingredient ? ingredient.illustration : drawingFor(line.name ?? ''),
        replaceable: line.replaceable,
        substitutes: substitutesOf(line.substituteIds).map((s) => ({
          ingredientId: s.id,
          name: s.name,
          category: s.category,
          seasonMonths: s.seasonMask === null ? null : maskToMonths(s.seasonMask),
        })),
      })),
      tags: tagNames,
      diet: recipeDiet(required.map((l) => l.ingredient ?? UNKNOWN_INGREDIENT)),
      seasonMonths: seasonMask === null ? null : maskToMonths(seasonMask),
      notes: notes.map((n) => ({
        id: n.id,
        text: n.text,
        member: person(n.memberId),
        createdAt: n.createdAt.toISOString(),
      })),
      favoritedBy,
      ownerGroupId: recipe.ownerGroupId,
      // Le nom donné par un autre groupe reste chez lui.
      groups: inGroups.map(({ id, name }) => ({ id, name })),
      createdBy: person(recipe.createdByMemberId),
      updatedBy: person(recipe.updatedByMemberId),
      createdAt: recipe.createdAt.toISOString(),
      updatedAt: recipe.updatedAt.toISOString(),
      deletedAt: recipe.deletedAt?.toISOString() ?? null,
    }
  }
}
