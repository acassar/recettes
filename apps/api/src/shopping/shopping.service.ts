import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common'
import { and, asc, count, desc, eq, exists, inArray, isNull, max, or, sql } from 'drizzle-orm'
import {
  INGREDIENT_CATEGORIES,
  scaleQuantity,
  type AddRecipeToListInput,
  type RestrictedListDto,
  type ShoppingItemDto,
  type ShoppingListDto,
} from '@recettes/shared'
import { DB } from '../db/database.module.js'
import type { Db } from '../db/database.js'
import { titleInGroup } from '../db/recipe-title.js'
import {
  ingredients,
  members,
  recipeGroups,
  recipeIngredients,
  recipes,
  shoppingListItemRecipes,
  shoppingListItems,
  shoppingListMembers,
  shoppingListRecipes,
  shoppingLists,
} from '../db/schema.js'

type ListRow = typeof shoppingLists.$inferSelect
type ItemRow = typeof shoppingListItems.$inferSelect
/** La base ou une transaction en cours : mêmes requêtes. */
type Tx = Pick<Db, 'select' | 'insert' | 'update' | 'delete'>

/** Liste visée par une requête, et personne qui la fait. */
export interface ListTarget {
  groupId: string
  memberId?: string | undefined
  /** Liste restreinte ; sans elle, la liste de tout le groupe. */
  listId?: string | undefined
}

const DEFAULT_LIST_NAME = 'Courses'

/** Somme de quantités dont certaines sont inconnues : `null` si aucune n'est connue. */
function sumQuantities(values: (number | null)[]): number | null {
  const known = values.filter((v): v is number => v !== null)
  if (known.length === 0) return null
  return Math.round(known.reduce((a, b) => a + b, 0) * 100) / 100
}

function normalizeUnit(unit: string | null): string | null {
  const trimmed = unit?.trim()
  return trimmed ? trimmed : null
}

/**
 * Listes de courses en cours : celle de chaque groupe, et celles restreintes à
 * quelques personnes. Chaque méthode qui modifie une liste renvoie la liste
 * complète, que le contrôleur diffuse aux personnes concernées.
 */
@Injectable()
export class ShoppingService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Liste en cours de tout le groupe, créée au premier besoin. */
  currentList(groupId: string, tx: Tx = this.db): ListRow {
    const existing = tx
      .select()
      .from(shoppingLists)
      .where(
        and(
          eq(shoppingLists.groupId, groupId),
          eq(shoppingLists.restricted, false),
          isNull(shoppingLists.archivedAt),
        ),
      )
      .orderBy(desc(shoppingLists.createdAt))
      .get()
    return (
      existing ??
      tx.insert(shoppingLists).values({ groupId, name: DEFAULT_LIST_NAME }).returning().get()
    )
  }

  getList(target: ListTarget): ShoppingListDto {
    return this.toDto(this.targetList(target))
  }

  /** Listes restreintes en cours dont la personne fait partie. */
  restrictedLists(groupId: string, memberId: string | undefined): RestrictedListDto[] {
    if (!memberId) return []
    return this.db
      .select({ id: shoppingLists.id })
      .from(shoppingLists)
      .innerJoin(shoppingListMembers, eq(shoppingListMembers.listId, shoppingLists.id))
      .where(
        and(
          eq(shoppingLists.groupId, groupId),
          eq(shoppingLists.restricted, true),
          isNull(shoppingLists.archivedAt),
          eq(shoppingListMembers.memberId, memberId),
        ),
      )
      .orderBy(asc(shoppingLists.createdAt))
      .all()
      .map(({ id }) => ({
        id,
        memberIds: this.listMemberIds(id),
        remaining:
          this.db
            .select({ value: count() })
            .from(shoppingListItems)
            .where(and(eq(shoppingListItems.listId, id), eq(shoppingListItems.checked, false)))
            .get()?.value ?? 0,
      }))
  }

  /**
   * Ouvre une liste pour quelques personnes. Celle qui la crée en fait toujours
   * partie. Les mêmes personnes retrouvent leur liste en cours : pas de doublon.
   */
  createRestricted(
    groupId: string,
    creatorId: string | undefined,
    memberIds: string[],
  ): ShoppingListDto {
    if (!creatorId) throw new BadRequestException('Dis d’abord qui tu es.')
    const wanted = [...new Set([creatorId, ...memberIds])]
    const known = this.db
      .select({ id: members.id })
      .from(members)
      .where(and(eq(members.groupId, groupId), inArray(members.id, wanted)))
      .all()
    if (known.length !== wanted.length) {
      throw new BadRequestException('Une de ces personnes ne fait pas partie du groupe.')
    }
    const same = this.restrictedLists(groupId, creatorId).find(
      (l) => l.memberIds.length === wanted.length && l.memberIds.every((m) => wanted.includes(m)),
    )
    if (same) return this.getList({ groupId, memberId: creatorId, listId: same.id })
    const list = this.db.transaction((tx) => {
      const list = tx
        .insert(shoppingLists)
        .values({
          groupId,
          name: DEFAULT_LIST_NAME,
          restricted: true,
          createdByMemberId: creatorId,
        })
        .returning()
        .get()
      tx.insert(shoppingListMembers)
        .values(wanted.map((memberId) => ({ listId: list.id, memberId })))
        .run()
      return list
    })
    return this.toDto(list)
  }

  /** Supprime une liste restreinte (archivée, donc récupérable en base). */
  closeRestricted(groupId: string, memberId: string | undefined, listId: string): void {
    const list = this.targetList({ groupId, memberId, listId })
    this.db
      .update(shoppingLists)
      .set({ archivedAt: new Date() })
      .where(eq(shoppingLists.id, list.id))
      .run()
  }

  /**
   * Ajoute une recette (ou change son nombre de parts si elle y est déjà).
   * Les ingrédients facultatifs ne sont pas ajoutés. Une ligne déjà cochée qui
   * reçoit une nouvelle recette redevient à acheter : il en faut davantage.
   */
  addRecipe(target: ListTarget, input: AddRecipeToListInput): ShoppingListDto {
    const list = this.db.transaction((tx) => {
      const recipe = this.findVisibleRecipe(tx, target.groupId, input.recipeId)
      const list = this.targetList(target, tx)
      const servings = input.servings ?? recipe.servings
      const already = tx
        .select()
        .from(shoppingListRecipes)
        .where(
          and(eq(shoppingListRecipes.listId, list.id), eq(shoppingListRecipes.recipeId, recipe.id)),
        )
        .get()
      if (already) {
        this.rescaleRecipe(tx, list.id, recipe.id, already.servings, servings)
        return list
      }
      tx.insert(shoppingListRecipes)
        .values({ listId: list.id, recipeId: recipe.id, servings })
        .run()

      const lines = tx
        .select({
          ingredientId: ingredients.id,
          name: ingredients.name,
          freeName: recipeIngredients.name,
          category: ingredients.category,
          quantity: recipeIngredients.quantity,
          unit: recipeIngredients.unit,
        })
        .from(recipeIngredients)
        .leftJoin(ingredients, eq(ingredients.id, recipeIngredients.ingredientId))
        .where(
          and(eq(recipeIngredients.recipeId, recipe.id), eq(recipeIngredients.optional, false)),
        )
        .orderBy(asc(recipeIngredients.position))
        .all()

      for (const line of lines) {
        // Un ingrédient hors catalogue n'a pas de rayon : il va dans « Autres ».
        const label = line.name ?? line.freeName ?? ''
        const unit = normalizeUnit(line.unit)
        const quantity = scaleQuantity(line.quantity, recipe.servings, servings)
        const item =
          this.findRecipeItem(tx, list.id, line.ingredientId, label, unit) ??
          tx
            .insert(shoppingListItems)
            .values({
              listId: list.id,
              ingredientId: line.ingredientId,
              label,
              unit,
              category: line.category ?? 'autre',
              position: this.nextPosition(tx, list.id),
            })
            .returning()
            .get()
        const contribution = tx
          .select()
          .from(shoppingListItemRecipes)
          .where(
            and(
              eq(shoppingListItemRecipes.itemId, item.id),
              eq(shoppingListItemRecipes.recipeId, recipe.id),
            ),
          )
          .get()
        if (contribution) {
          // Même ingrédient deux fois dans la recette (pâte et garniture…).
          tx.update(shoppingListItemRecipes)
            .set({ quantity: sumQuantities([contribution.quantity, quantity]) })
            .where(
              and(
                eq(shoppingListItemRecipes.itemId, item.id),
                eq(shoppingListItemRecipes.recipeId, recipe.id),
              ),
            )
            .run()
        } else {
          tx.insert(shoppingListItemRecipes)
            .values({ itemId: item.id, recipeId: recipe.id, quantity })
            .run()
        }
        this.refreshQuantity(tx, item.id, { uncheck: true })
      }
      return list
    })
    return this.toDto(list)
  }

  /** Retire une recette et les quantités qu'elle avait apportées. */
  removeRecipe(target: ListTarget, recipeId: string): ShoppingListDto {
    const list = this.db.transaction((tx) => {
      const list = this.targetList(target, tx)
      const removed = tx
        .delete(shoppingListRecipes)
        .where(
          and(eq(shoppingListRecipes.listId, list.id), eq(shoppingListRecipes.recipeId, recipeId)),
        )
        .run()
      if (removed.changes === 0) {
        throw new NotFoundException('Cette recette n’est pas dans la liste.')
      }
      this.removeContributions(tx, list.id, recipeId)
      return list
    })
    return this.toDto(list)
  }

  /**
   * Article libre (« Pain », « Lessive »). S'il correspond à un ingrédient du
   * catalogue, il en prend le rayon. Un article libre déjà présent n'est pas
   * dupliqué : il redevient simplement à acheter.
   */
  addItem(target: ListTarget, label: string): ShoppingListDto {
    const list = this.db.transaction((tx) => {
      const list = this.targetList(target, tx)
      const existing = tx
        .select()
        .from(shoppingListItems)
        .where(
          and(
            eq(shoppingListItems.listId, list.id),
            sql`lower(${shoppingListItems.label}) = lower(${label})`,
            sql`not ${this.hasContributions()}`,
          ),
        )
        .get()
      if (existing) {
        this.setCheckedRow(tx, existing.id, false, null)
        return list
      }
      const ingredient = tx
        .select()
        .from(ingredients)
        .where(sql`lower(${ingredients.name}) = lower(${label})`)
        .get()
      tx.insert(shoppingListItems)
        .values({
          listId: list.id,
          ingredientId: ingredient?.id ?? null,
          label,
          category: ingredient?.category ?? 'autre',
          position: this.nextPosition(tx, list.id),
        })
        .run()
      return list
    })
    return this.toDto(list)
  }

  /** Coche ou décoche, au nom de la personne qui fait la requête. */
  setChecked(target: ListTarget, itemId: string, checked: boolean): ShoppingListDto {
    const list = this.targetList(target)
    this.findItem(list, itemId)
    this.setCheckedRow(this.db, itemId, checked, target.memberId ?? null)
    return this.toDto(list)
  }

  /** « Je l'ai déjà » : la ligne disparaît de la liste. */
  removeItem(target: ListTarget, itemId: string): ShoppingListDto {
    const list = this.targetList(target)
    this.findItem(list, itemId)
    this.db.delete(shoppingListItems).where(eq(shoppingListItems.id, itemId)).run()
    return this.toDto(list)
  }

  /**
   * Vider la liste : l'ancienne est archivée (récupérable en base), une nouvelle
   * commence. Une liste restreinte garde son identifiant, que les téléphones
   * retiennent : c'est son contenu qui part dans une liste archivée.
   */
  clear(target: ListTarget): ShoppingListDto {
    const list = this.db.transaction((tx) => {
      const current = this.targetList(target, tx)
      if (current.restricted) {
        this.archiveContent(tx, current)
        return current
      }
      tx.update(shoppingLists)
        .set({ archivedAt: new Date() })
        .where(eq(shoppingLists.id, current.id))
        .run()
      return tx
        .insert(shoppingLists)
        .values({
          groupId: target.groupId,
          name: DEFAULT_LIST_NAME,
          createdByMemberId: target.memberId ?? null,
        })
        .returning()
        .get()
    })
    return this.toDto(list)
  }

  /**
   * Reporte une fiche du catalogue modifiée (rayon, nom) sur les listes en
   * cours de tous les groupes. Une ligne dont le libellé a été écrit autrement
   * garde son libellé. Renvoie les listes concernées, à diffuser en temps réel.
   */
  syncIngredient(
    tx: Tx,
    before: { name: string },
    after: { id: string; name: string; category: ItemRow['category'] },
  ): ListRow[] {
    const items = tx
      .select({
        id: shoppingListItems.id,
        label: shoppingListItems.label,
        list: shoppingLists,
      })
      .from(shoppingListItems)
      .innerJoin(shoppingLists, eq(shoppingLists.id, shoppingListItems.listId))
      .where(and(eq(shoppingListItems.ingredientId, after.id), isNull(shoppingLists.archivedAt)))
      .all()
    for (const item of items) {
      tx.update(shoppingListItems)
        .set({
          category: after.category,
          label: item.label === before.name ? after.name : item.label,
        })
        .where(eq(shoppingListItems.id, item.id))
        .run()
    }
    return [...new Map(items.map((i) => [i.list.id, i.list])).values()]
  }

  toDto(list: ListRow): ShoppingListDto {
    // Jointure externe : une recette retirée du groupe reste dans sa liste.
    const inListGroup = and(
      eq(recipeGroups.recipeId, recipes.id),
      eq(recipeGroups.groupId, list.groupId),
    )
    const listRecipes = this.db
      .select({
        recipeId: shoppingListRecipes.recipeId,
        title: titleInGroup,
        servings: shoppingListRecipes.servings,
      })
      .from(shoppingListRecipes)
      .innerJoin(recipes, eq(recipes.id, shoppingListRecipes.recipeId))
      .leftJoin(recipeGroups, inListGroup)
      .where(eq(shoppingListRecipes.listId, list.id))
      .orderBy(asc(titleInGroup))
      .all()

    const items = this.db
      .select()
      .from(shoppingListItems)
      .where(eq(shoppingListItems.listId, list.id))
      .all()

    const sources = items.length
      ? this.db
          .select({ itemId: shoppingListItemRecipes.itemId, title: titleInGroup })
          .from(shoppingListItemRecipes)
          .innerJoin(recipes, eq(recipes.id, shoppingListItemRecipes.recipeId))
          .leftJoin(recipeGroups, inListGroup)
          .where(
            inArray(
              shoppingListItemRecipes.itemId,
              items.map((i) => i.id),
            ),
          )
          .orderBy(asc(titleInGroup))
          .all()
      : []
    const titlesByItem = new Map<string, string[]>()
    for (const s of sources) {
      titlesByItem.set(s.itemId, [...(titlesByItem.get(s.itemId) ?? []), s.title])
    }

    const rank = (i: ItemRow) => INGREDIENT_CATEGORIES.indexOf(i.category)
    const sorted = [...items].sort((a, b) => rank(a) - rank(b) || a.position - b.position)

    return {
      id: list.id,
      name: list.name,
      memberIds: list.restricted ? this.listMemberIds(list.id) : null,
      recipes: listRecipes,
      items: sorted.map((i): ShoppingItemDto => ({
        id: i.id,
        ingredientId: i.ingredientId,
        label: i.label,
        quantity: i.quantity,
        unit: i.unit,
        category: i.category,
        checked: i.checked,
        checkedByMemberId: i.checkedByMemberId,
        checkedAt: i.checkedAt?.toISOString() ?? null,
        recipeTitles: titlesByItem.get(i.id) ?? [],
      })),
    }
  }

  /**
   * Liste visée : celle du groupe, ou une liste restreinte en cours dont la
   * personne fait partie. Sinon 404, sans dire si la liste existe.
   */
  private targetList({ groupId, memberId, listId }: ListTarget, tx: Tx = this.db): ListRow {
    if (listId === undefined) return this.currentList(groupId, tx)
    const found = memberId
      ? tx
          .select({ list: shoppingLists })
          .from(shoppingLists)
          .innerJoin(shoppingListMembers, eq(shoppingListMembers.listId, shoppingLists.id))
          .where(
            and(
              eq(shoppingLists.id, listId),
              eq(shoppingLists.groupId, groupId),
              eq(shoppingLists.restricted, true),
              isNull(shoppingLists.archivedAt),
              eq(shoppingListMembers.memberId, memberId),
            ),
          )
          .get()
      : undefined
    if (!found) throw new NotFoundException('Cette liste de courses n’existe plus.')
    return found.list
  }

  /** Personnes d'une liste restreinte, dans leur ordre d'arrivée dans le groupe. */
  private listMemberIds(listId: string): string[] {
    return this.db
      .select({ id: members.id })
      .from(shoppingListMembers)
      .innerJoin(members, eq(members.id, shoppingListMembers.memberId))
      .where(eq(shoppingListMembers.listId, listId))
      .orderBy(asc(members.createdAt))
      .all()
      .map((m) => m.id)
  }

  /** Déplace le contenu d'une liste restreinte dans une liste archivée. */
  private archiveContent(tx: Tx, list: ListRow): void {
    const archive = tx
      .insert(shoppingLists)
      .values({
        groupId: list.groupId,
        name: list.name,
        restricted: true,
        createdByMemberId: list.createdByMemberId,
        archivedAt: new Date(),
      })
      .returning()
      .get()
    for (const table of [shoppingListItems, shoppingListRecipes]) {
      tx.update(table).set({ listId: archive.id }).where(eq(table.listId, list.id)).run()
    }
  }

  /** Recette visible par le groupe (créée dans le groupe ou partagée avec lui), hors corbeille. */
  private findVisibleRecipe(tx: Tx, groupId: string, recipeId: string) {
    const recipe = tx
      .select()
      .from(recipes)
      .where(
        and(
          eq(recipes.id, recipeId),
          isNull(recipes.deletedAt),
          or(
            eq(recipes.ownerGroupId, groupId),
            exists(
              tx
                .select({ one: sql`1` })
                .from(recipeGroups)
                .where(
                  and(eq(recipeGroups.recipeId, recipes.id), eq(recipeGroups.groupId, groupId)),
                ),
            ),
          ),
        ),
      )
      .get()
    if (!recipe) throw new NotFoundException('Recette introuvable.')
    return recipe
  }

  private findItem(list: ListRow, itemId: string): ItemRow {
    const item = this.db
      .select()
      .from(shoppingListItems)
      .where(and(eq(shoppingListItems.id, itemId), eq(shoppingListItems.listId, list.id)))
      .get()
    if (!item) throw new NotFoundException('Cet article n’est plus dans la liste.')
    return item
  }

  /** Condition SQL : la ligne vient d'au moins une recette. */
  private hasContributions() {
    return exists(
      this.db
        .select({ one: sql`1` })
        .from(shoppingListItemRecipes)
        .where(eq(shoppingListItemRecipes.itemId, shoppingListItems.id)),
    )
  }

  /**
   * Ligne issue de recettes pour cet ingrédient et cette unité (les articles
   * libres restent à part). Hors catalogue, on rapproche par le nom.
   */
  private findRecipeItem(
    tx: Tx,
    listId: string,
    ingredientId: string | null,
    label: string,
    unit: string | null,
  ): ItemRow | undefined {
    return tx
      .select()
      .from(shoppingListItems)
      .where(
        and(
          eq(shoppingListItems.listId, listId),
          ingredientId === null
            ? and(
                isNull(shoppingListItems.ingredientId),
                sql`lower(${shoppingListItems.label}) = lower(${label})`,
              )
            : eq(shoppingListItems.ingredientId, ingredientId),
          unit === null ? isNull(shoppingListItems.unit) : eq(shoppingListItems.unit, unit),
          this.hasContributions(),
        ),
      )
      .get()
  }

  private nextPosition(tx: Tx, listId: string): number {
    const row = tx
      .select({ value: max(shoppingListItems.position) })
      .from(shoppingListItems)
      .where(eq(shoppingListItems.listId, listId))
      .get()
    return (row?.value ?? -1) + 1
  }

  /** Recalcule la quantité d'une ligne à partir des parts des recettes. */
  private refreshQuantity(tx: Tx, itemId: string, { uncheck = false } = {}): void {
    const parts = tx
      .select({ quantity: shoppingListItemRecipes.quantity })
      .from(shoppingListItemRecipes)
      .where(eq(shoppingListItemRecipes.itemId, itemId))
      .all()
    tx.update(shoppingListItems)
      .set({
        quantity: sumQuantities(parts.map((p) => p.quantity)),
        ...(uncheck ? { checked: false, checkedByMemberId: null, checkedAt: null } : {}),
      })
      .where(eq(shoppingListItems.id, itemId))
      .run()
  }

  /**
   * Change les parts d'une recette déjà dans la liste : ses parts dans chaque
   * ligne sont mises à l'échelle. Les lignes retirées (« je l'ai déjà ») ne
   * reviennent pas, et une ligne cochée ne redevient à acheter que s'il en
   * faut davantage.
   */
  private rescaleRecipe(
    tx: Tx,
    listId: string,
    recipeId: string,
    fromServings: number,
    toServings: number,
  ): void {
    tx.update(shoppingListRecipes)
      .set({ servings: toServings })
      .where(
        and(eq(shoppingListRecipes.listId, listId), eq(shoppingListRecipes.recipeId, recipeId)),
      )
      .run()
    if (toServings === fromServings) return
    const parts = tx
      .select({
        itemId: shoppingListItemRecipes.itemId,
        quantity: shoppingListItemRecipes.quantity,
      })
      .from(shoppingListItemRecipes)
      .innerJoin(shoppingListItems, eq(shoppingListItems.id, shoppingListItemRecipes.itemId))
      .where(
        and(eq(shoppingListItems.listId, listId), eq(shoppingListItemRecipes.recipeId, recipeId)),
      )
      .all()
    for (const part of parts) {
      tx.update(shoppingListItemRecipes)
        .set({ quantity: scaleQuantity(part.quantity, fromServings, toServings) })
        .where(
          and(
            eq(shoppingListItemRecipes.itemId, part.itemId),
            eq(shoppingListItemRecipes.recipeId, recipeId),
          ),
        )
        .run()
      this.refreshQuantity(tx, part.itemId, { uncheck: toServings > fromServings })
    }
  }

  /** Enlève les parts d'une recette ; une ligne qui n'en a plus disparaît. */
  private removeContributions(tx: Tx, listId: string, recipeId: string): void {
    const touched = tx
      .select({ itemId: shoppingListItemRecipes.itemId })
      .from(shoppingListItemRecipes)
      .innerJoin(shoppingListItems, eq(shoppingListItems.id, shoppingListItemRecipes.itemId))
      .where(
        and(eq(shoppingListItems.listId, listId), eq(shoppingListItemRecipes.recipeId, recipeId)),
      )
      .all()
      .map((r) => r.itemId)
    if (touched.length === 0) return
    tx.delete(shoppingListItemRecipes)
      .where(
        and(
          inArray(shoppingListItemRecipes.itemId, touched),
          eq(shoppingListItemRecipes.recipeId, recipeId),
        ),
      )
      .run()
    for (const itemId of touched) {
      const left = tx
        .select({ itemId: shoppingListItemRecipes.itemId })
        .from(shoppingListItemRecipes)
        .where(eq(shoppingListItemRecipes.itemId, itemId))
        .get()
      if (left) this.refreshQuantity(tx, itemId)
      else tx.delete(shoppingListItems).where(eq(shoppingListItems.id, itemId)).run()
    }
  }

  private setCheckedRow(tx: Tx, itemId: string, checked: boolean, memberId: string | null): void {
    tx.update(shoppingListItems)
      .set(
        checked
          ? { checked: true, checkedByMemberId: memberId, checkedAt: new Date() }
          : { checked: false, checkedByMemberId: null, checkedAt: null },
      )
      .where(eq(shoppingListItems.id, itemId))
      .run()
  }
}
