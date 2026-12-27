import { randomUUID } from 'node:crypto'
import { copyFileSync, existsSync } from 'node:fs'
import { dirname, extname, join } from 'node:path'
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common'
import { and, asc, eq, inArray, isNull } from 'drizzle-orm'
import type {
  RecipeLinksDto,
  SendRecipeInput,
  SentRecipeDto,
  UnlinkedRecipeDto,
} from '@recettes/shared'
import type { AppConfig } from '../config.js'
import { CONFIG, DB } from '../db/database.module.js'
import type { Db } from '../db/database.js'
import {
  favorites,
  groups,
  members,
  recipeGroups,
  recipeIngredients,
  recipeNotes,
  recipeTags,
  recipes,
  shoppingListItemRecipes,
  shoppingListItems,
  shoppingListRecipes,
  shoppingLists,
} from '../db/schema.js'
import { GroupsService, type GroupRow } from '../groups/groups.service.js'
import { ShoppingGateway } from '../shopping/shopping.gateway.js'
import { ShoppingService } from '../shopping/shopping.service.js'

type RecipeRow = typeof recipes.$inferSelect
/** Le client d'une transaction Drizzle a les mêmes requêtes que la base. */
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

/**
 * Partage, copie et déliaison de recettes entre groupes.
 *
 * Une recette est visible dans un groupe quand une ligne `recipe_groups` les
 * relie (la création d'une recette ajoute celle de son groupe d'origine).
 * Une recette « liée » est visible dans plusieurs groupes.
 */
@Injectable()
export class SharingService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: AppConfig,
    private readonly groupsService: GroupsService,
    private readonly shopping: ShoppingService,
    private readonly gateway: ShoppingGateway,
  ) {}

  /** Recette non supprimée et visible dans le groupe, sinon 404. */
  getVisible(group: GroupRow, recipeId: string): RecipeRow {
    const row = this.db
      .select({ recipe: recipes })
      .from(recipes)
      .innerJoin(
        recipeGroups,
        and(eq(recipeGroups.recipeId, recipes.id), eq(recipeGroups.groupId, group.id)),
      )
      .where(and(eq(recipes.id, recipeId), isNull(recipes.deletedAt)))
      .get()
    if (!row) throw new NotFoundException('Cette recette est introuvable dans ce groupe.')
    return row.recipe
  }

  links(group: GroupRow, recipeId: string): RecipeLinksDto {
    const recipe = this.getVisible(group, recipeId)
    const rows = this.linkedGroups(this.db, recipe.id)
    return {
      recipeId: recipe.id,
      groups: rows
        .map((g) => ({ id: g.id, name: g.name, isOwner: g.id === recipe.ownerGroupId }))
        // Groupe d'origine d'abord, puis dans l'ordre des partages.
        .sort((a, b) => Number(b.isOwner) - Number(a.isOwner)),
    }
  }

  send(group: GroupRow, recipeId: string, input: SendRecipeInput): SentRecipeDto {
    const recipe = this.getVisible(group, recipeId)
    const target = this.groupsService.findByToken(input.targetToken)
    if (!target) throw new NotFoundException('Ce lien de groupe est inconnu ou a été changé.')
    if (target.id === group.id) {
      throw new BadRequestException('La recette est déjà dans ce groupe.')
    }
    // Le prénom choisi dans le groupe cible signe l'ajout ; à défaut, personne.
    const targetMemberId =
      input.targetMemberId && this.groupsService.findMember(target.id, input.targetMemberId)
        ? input.targetMemberId
        : undefined

    if (input.mode === 'share') {
      const already = this.linkedGroups(this.db, recipe.id).some((g) => g.id === target.id)
      if (already) {
        throw new ConflictException(`Cette recette est déjà partagée avec « ${target.name} ».`)
      }
      this.db
        .insert(recipeGroups)
        .values({
          recipeId: recipe.id,
          groupId: target.id,
          addedByMemberId: targetMemberId ?? null,
        })
        .run()
      return { mode: 'share', recipeId: recipe.id, groupId: target.id, groupName: target.name }
    }

    const copyId = this.db.transaction((tx) => {
      const id = this.copyRecipe(tx, this.named(tx, recipe, group.id), target.id, {
        memberId: targetMemberId,
      })
      tx.insert(recipeGroups)
        .values({ recipeId: id, groupId: target.id, addedByMemberId: targetMemberId ?? null })
        .run()
      return id
    })
    return { mode: 'copy', recipeId: copyId, groupId: target.id, groupName: target.name }
  }

  /**
   * Délier : le groupe courant et les autres groupes ne partagent plus la
   * recette, chacun garde sa version. Le côté du groupe d'origine garde la
   * recette (même id, même auteur) ; l'autre côté passe sur une copie qui
   * conserve l'auteur et les dates. Favoris et listes de courses suivent, ainsi
   * que les noms propres à chaque groupe.
   * Renvoie la recette du groupe courant (nouvel id s'il passe sur la copie).
   */
  unlink(group: GroupRow, recipeId: string): UnlinkedRecipeDto {
    const recipe = this.getVisible(group, recipeId)
    const { copyId, currentIsOwner } = this.db.transaction((tx) => {
      const others = this.linkedGroups(tx, recipe.id).filter((g) => g.id !== group.id)
      if (!others.length) {
        throw new BadRequestException("Cette recette n'est partagée avec aucun autre groupe.")
      }
      const currentIsOwner = recipe.ownerGroupId === group.id
      const movedGroupIds = currentIsOwner ? others.map((g) => g.id) : [group.id]
      // Les groupes qui passent sur la copie : le premier d'entre eux la possède.
      const newOwnerId = movedGroupIds[0]!
      const copyId = this.copyRecipe(tx, recipe, newOwnerId, { keepHistory: true })

      this.moveGroups(tx, recipe, copyId, movedGroupIds)
      return { copyId, currentIsOwner }
    })
    this.broadcastListsWith(copyId)
    return { recipeId: currentIsOwner ? recipe.id : copyId }
  }

  /**
   * Supprimer dans le groupe courant seulement. Les autres groupes gardent la
   * recette telle quelle (même id, mêmes notes, toujours liée entre eux) ; si
   * le groupe courant la possédait, elle passe au premier groupe qui l'a reçue
   * parmi ceux qui restent. Le groupe courant retrouve dans sa corbeille une
   * copie indépendante, notes comprises : la restaurer ne recrée pas le lien.
   */
  leave(group: GroupRow, recipeId: string, memberId: string | undefined): void {
    const recipe = this.getVisible(group, recipeId)
    const trashedId = this.db.transaction((tx) => {
      const [heir] = this.linkedGroups(tx, recipe.id).filter((g) => g.id !== group.id)
      if (!heir) {
        throw new BadRequestException("Cette recette n'est partagée avec aucun autre groupe.")
      }
      const copyId = this.copyRecipe(tx, recipe, group.id, { keepHistory: true })
      const notes = tx.select().from(recipeNotes).where(eq(recipeNotes.recipeId, recipe.id)).all()
      if (notes.length) {
        tx.insert(recipeNotes)
          .values(notes.map(({ id: _id, ...note }) => ({ ...note, recipeId: copyId })))
          .run()
      }
      this.moveGroups(tx, recipe, copyId, [group.id])
      tx.update(recipes)
        .set({ deletedAt: new Date(), updatedByMemberId: memberId ?? null })
        .where(eq(recipes.id, copyId))
        .run()
      if (recipe.ownerGroupId === group.id) {
        tx.update(recipes)
          .set({ ownerGroupId: heir.id, updatedAt: recipe.updatedAt })
          .where(eq(recipes.id, recipe.id))
          .run()
      }
      return copyId
    })
    this.broadcastListsWith(trashedId)
  }

  /** Listes de courses ouvertes ailleurs : elles doivent connaître le nouvel id de la recette. */
  private broadcastListsWith(recipeId: string): void {
    const lists = this.db
      .select({ list: shoppingLists })
      .from(shoppingLists)
      .innerJoin(shoppingListRecipes, eq(shoppingListRecipes.listId, shoppingLists.id))
      .where(and(eq(shoppingListRecipes.recipeId, recipeId), isNull(shoppingLists.archivedAt)))
      .all()
    for (const { list } of lists) {
      this.gateway.broadcastList(list.groupId, this.shopping.toDto(list))
    }
  }

  /** Fait passer des groupes sur la copie : liens, favoris, courses et noms propres. */
  private moveGroups(tx: Tx, recipe: RecipeRow, copyId: string, groupIds: string[]): void {
    tx.update(recipeGroups)
      .set({ recipeId: copyId })
      .where(and(eq(recipeGroups.recipeId, recipe.id), inArray(recipeGroups.groupId, groupIds)))
      .run()
    this.moveFavorites(tx, recipe.id, copyId, groupIds)
    this.moveShoppingLists(tx, recipe.id, copyId, groupIds)
    this.settleTitle(tx, recipe.id, recipe.updatedAt)
    this.settleTitle(tx, copyId, recipe.updatedAt)
  }

  /** La recette avec le nom qu'elle porte dans ce groupe. */
  private named(tx: Tx, recipe: RecipeRow, groupId: string): RecipeRow {
    const link = tx
      .select({ title: recipeGroups.title })
      .from(recipeGroups)
      .where(and(eq(recipeGroups.recipeId, recipe.id), eq(recipeGroups.groupId, groupId)))
      .get()
    return { ...recipe, title: link?.title ?? recipe.title }
  }

  /**
   * Une recette qui n'est plus que dans un groupe n'a plus besoin de deux noms :
   * celui du groupe devient son titre.
   */
  private settleTitle(tx: Tx, recipeId: string, updatedAt: Date): void {
    const links = tx
      .select({ title: recipeGroups.title })
      .from(recipeGroups)
      .where(eq(recipeGroups.recipeId, recipeId))
      .all()
    const title = links.length === 1 ? links[0]!.title : null
    if (title === null) return
    tx.update(recipes).set({ title, updatedAt }).where(eq(recipes.id, recipeId)).run()
    tx.update(recipeGroups).set({ title: null }).where(eq(recipeGroups.recipeId, recipeId)).run()
  }

  private moveFavorites(tx: Tx, fromId: string, toId: string, groupIds: string[]): void {
    const memberIds = tx
      .select({ id: members.id })
      .from(members)
      .where(inArray(members.groupId, groupIds))
      .all()
      .map((m) => m.id)
    if (!memberIds.length) return
    tx.update(favorites)
      .set({ recipeId: toId })
      .where(and(eq(favorites.recipeId, fromId), inArray(favorites.memberId, memberIds)))
      .run()
  }

  private moveShoppingLists(tx: Tx, fromId: string, toId: string, groupIds: string[]): void {
    const listIds = tx
      .select({ id: shoppingLists.id })
      .from(shoppingLists)
      .where(inArray(shoppingLists.groupId, groupIds))
      .all()
      .map((l) => l.id)
    if (!listIds.length) return
    tx.update(shoppingListRecipes)
      .set({ recipeId: toId })
      .where(
        and(eq(shoppingListRecipes.recipeId, fromId), inArray(shoppingListRecipes.listId, listIds)),
      )
      .run()
    // La part de la recette dans chaque ligne suit aussi (nom affiché, retrait).
    const movedItems = tx
      .select({ id: shoppingListItems.id })
      .from(shoppingListItems)
      .where(inArray(shoppingListItems.listId, listIds))
    tx.update(shoppingListItemRecipes)
      .set({ recipeId: toId })
      .where(
        and(
          eq(shoppingListItemRecipes.recipeId, fromId),
          inArray(shoppingListItemRecipes.itemId, movedItems),
        ),
      )
      .run()
  }

  /** Groupes où la recette apparaît, dans l'ordre des ajouts. */
  private linkedGroups(db: Db | Tx, recipeId: string): { id: string; name: string }[] {
    return db
      .select({ id: groups.id, name: groups.name })
      .from(recipeGroups)
      .innerJoin(groups, eq(groups.id, recipeGroups.groupId))
      .where(eq(recipeGroups.recipeId, recipeId))
      .orderBy(asc(recipeGroups.createdAt))
      .all()
  }

  /**
   * Copie indépendante (ingrédients, étiquettes, photo) appartenant à
   * `ownerGroupId`, sans l'ajouter à un groupe (`recipe_groups`).
   * `keepHistory` garde l'auteur et les dates (déliaison) ; sinon la copie est
   * une nouvelle recette signée par `memberId`.
   */
  private copyRecipe(
    tx: Tx,
    recipe: RecipeRow,
    ownerGroupId: string,
    options: { memberId?: string; keepHistory?: boolean },
  ): string {
    const { id: _id, deletedAt: _deletedAt, createdAt, updatedAt, ...fields } = recipe
    const history = options.keepHistory
      ? { createdAt, updatedAt }
      : { createdByMemberId: options.memberId ?? null, updatedByMemberId: null }
    const copy = tx
      .insert(recipes)
      .values({
        ...fields,
        ...history,
        photoPath: this.copyPhoto(recipe.photoPath),
        ownerGroupId,
        copiedFromRecipeId: recipe.id,
      })
      .returning({ id: recipes.id })
      .get()

    const ingredientRows = tx
      .select()
      .from(recipeIngredients)
      .where(eq(recipeIngredients.recipeId, recipe.id))
      .all()
    if (ingredientRows.length) {
      tx.insert(recipeIngredients)
        .values(ingredientRows.map(({ id: _rid, ...row }) => ({ ...row, recipeId: copy.id })))
        .run()
    }

    const tagRows = tx.select().from(recipeTags).where(eq(recipeTags.recipeId, recipe.id)).all()
    if (tagRows.length) {
      tx.insert(recipeTags)
        .values(tagRows.map((t) => ({ ...t, recipeId: copy.id })))
        .run()
    }
    return copy.id
  }

  /**
   * Chaque copie a son propre fichier photo : supprimer ou changer la photo
   * d'une version ne touche pas l'autre. Fichier absent : pas de photo.
   */
  private copyPhoto(photoPath: string | null): string | null {
    if (!photoPath) return null
    const source = join(this.config.photosDir, photoPath)
    if (!existsSync(source)) return null
    const dir = dirname(photoPath)
    const target = join(dir === '.' ? '' : dir, `${randomUUID()}${extname(photoPath)}`)
    copyFileSync(source, join(this.config.photosDir, target))
    return target
  }
}
