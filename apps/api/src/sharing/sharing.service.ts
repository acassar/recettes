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
  recipeTags,
  recipes,
  shoppingListRecipes,
  shoppingLists,
} from '../db/schema.js'
import { GroupsService, type GroupRow } from '../groups/groups.service.js'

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

    const copyId = this.db.transaction((tx) =>
      this.copyRecipe(tx, recipe, target.id, targetMemberId),
    )
    return { mode: 'copy', recipeId: copyId, groupId: target.id, groupName: target.name }
  }

  /**
   * Délier : le groupe courant garde sa propre copie de la recette et quitte
   * le partage. Les autres groupes gardent la recette d'origine. Favoris et
   * listes de courses du groupe suivent la copie.
   */
  unlink(group: GroupRow, recipeId: string, memberId?: string): UnlinkedRecipeDto {
    const recipe = this.getVisible(group, recipeId)
    const copyId = this.db.transaction((tx) => {
      const others = this.linkedGroups(tx, recipe.id).filter((g) => g.id !== group.id)
      const nextOwner = others[0]
      if (!nextOwner) {
        throw new BadRequestException("Cette recette n'est partagée avec aucun autre groupe.")
      }
      const newId = this.copyRecipe(tx, recipe, group.id, memberId)

      tx.delete(recipeGroups)
        .where(and(eq(recipeGroups.recipeId, recipe.id), eq(recipeGroups.groupId, group.id)))
        .run()
      if (recipe.ownerGroupId === group.id) {
        tx.update(recipes)
          .set({ ownerGroupId: nextOwner.id, updatedAt: recipe.updatedAt })
          .where(eq(recipes.id, recipe.id))
          .run()
      }

      const groupMembers = tx
        .select({ id: members.id })
        .from(members)
        .where(eq(members.groupId, group.id))
        .all()
        .map((m) => m.id)
      if (groupMembers.length) {
        const favs = tx
          .select()
          .from(favorites)
          .where(and(eq(favorites.recipeId, recipe.id), inArray(favorites.memberId, groupMembers)))
          .all()
        if (favs.length) {
          tx.insert(favorites)
            .values(favs.map((f) => ({ ...f, recipeId: newId })))
            .run()
          tx.delete(favorites)
            .where(
              and(eq(favorites.recipeId, recipe.id), inArray(favorites.memberId, groupMembers)),
            )
            .run()
        }
      }

      const groupLists = tx
        .select({ id: shoppingLists.id })
        .from(shoppingLists)
        .where(eq(shoppingLists.groupId, group.id))
        .all()
        .map((l) => l.id)
      if (groupLists.length) {
        tx.update(shoppingListRecipes)
          .set({ recipeId: newId })
          .where(
            and(
              eq(shoppingListRecipes.recipeId, recipe.id),
              inArray(shoppingListRecipes.listId, groupLists),
            ),
          )
          .run()
      }
      return newId
    })
    return { recipeId: copyId }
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

  /** Copie indépendante (ingrédients, étiquettes, photo) rangée dans `groupId`. */
  private copyRecipe(tx: Tx, recipe: RecipeRow, groupId: string, memberId?: string): string {
    const {
      id: _id,
      createdAt: _createdAt,
      updatedAt: _updatedAt,
      deletedAt: _deletedAt,
      ...fields
    } = recipe
    const copy = tx
      .insert(recipes)
      .values({
        ...fields,
        photoPath: this.copyPhoto(recipe.photoPath),
        ownerGroupId: groupId,
        copiedFromRecipeId: recipe.id,
        createdByMemberId: memberId ?? null,
        updatedByMemberId: null,
      })
      .returning({ id: recipes.id })
      .get()

    tx.insert(recipeGroups)
      .values({ recipeId: copy.id, groupId, addedByMemberId: memberId ?? null })
      .run()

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
