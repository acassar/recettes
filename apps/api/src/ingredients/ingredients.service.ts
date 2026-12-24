import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common'
import { asc, eq, or, sql } from 'drizzle-orm'
import {
  findSameIngredient,
  maskToMonths,
  monthsToMask,
  normalizeSeason,
  type IngredientData,
  type IngredientDto,
  type UpdateIngredientInput,
} from '@recettes/shared'
import { DB } from '../db/database.module.js'
import type { Db } from '../db/database.js'
import { ingredients, recipeIngredients } from '../db/schema.js'
import { ShoppingGateway } from '../shopping/shopping.gateway.js'
import { ShoppingService } from '../shopping/shopping.service.js'

type IngredientRow = typeof ingredients.$inferSelect

function toDto(i: IngredientRow): IngredientDto {
  return {
    id: i.id,
    name: i.name,
    category: i.category,
    diet: i.diet,
    seasonMonths: i.seasonMask === null ? null : maskToMonths(i.seasonMask),
  }
}

function toRow({ seasonMonths, ...fields }: IngredientData) {
  return { ...fields, seasonMask: seasonMonths === null ? null : monthsToMask(seasonMonths) }
}

/** Même nom, écrit autrement ou non (`lower()` de SQLite ignore les accents : on compare en JS). */
function findSame(name: string, rows: IngredientRow[]): IngredientRow | undefined {
  return (
    findSameIngredient(name, rows) ?? rows.find((i) => i.name.toLowerCase() === name.toLowerCase())
  )
}

const alreadyListed = (i: IngredientRow) =>
  new ConflictException(`« ${i.name} » est déjà au catalogue.`)

/** Catalogue d'ingrédients, commun à tous les groupes. */
@Injectable()
export class IngredientsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly shopping: ShoppingService,
    private readonly gateway: ShoppingGateway,
  ) {}

  list(): IngredientDto[] {
    return this.db.select().from(ingredients).orderBy(asc(ingredients.name)).all().map(toDto)
  }

  /** Avec `strict`, un ingrédient déjà présent est refusé (409) au lieu d'être renvoyé. */
  create(input: IngredientData, strict: boolean): IngredientDto {
    const existing = findSame(input.name, this.db.select().from(ingredients).all())
    if (existing && strict) throw alreadyListed(existing)
    if (existing) return toDto(existing)
    return toDto(this.db.insert(ingredients).values(toRow(input)).returning().get())
  }

  update(id: string, changes: UpdateIngredientInput): IngredientDto {
    const { row, groupIds } = this.db.transaction((tx) => {
      const all = tx.select().from(ingredients).all()
      const before = all.find((i) => i.id === id)
      if (!before) throw new NotFoundException('Cet ingrédient n’est plus au catalogue.')
      const input = normalizeSeason({ ...toDto(before), ...changes })
      if (input.name !== before.name) {
        const same = findSame(
          input.name,
          all.filter((i) => i.id !== id),
        )
        if (same) throw alreadyListed(same)
      }
      const row = tx
        .update(ingredients)
        .set(toRow(input))
        .where(eq(ingredients.id, id))
        .returning()
        .get()
      return { row, groupIds: this.shopping.syncIngredient(tx, before, row) }
    })
    for (const groupId of groupIds) {
      this.gateway.broadcastList(groupId, this.shopping.getList(groupId))
    }
    return toDto(row)
  }

  /**
   * Supprime un ingrédient qui ne sert dans aucune recette, ni comme
   * remplaçant, tous groupes et corbeille compris. Les listes de courses
   * gardent leur ligne, avec son rayon.
   */
  remove(id: string): void {
    this.db.transaction((tx) => {
      const uses = tx
        .selectDistinct({ recipeId: recipeIngredients.recipeId })
        .from(recipeIngredients)
        .where(
          or(
            eq(recipeIngredients.ingredientId, id),
            sql`exists (select 1 from json_each(${recipeIngredients.substituteIds}) where value = ${id})`,
          ),
        )
        .all().length
      if (uses > 0) {
        throw new ConflictException(
          `Impossible de le supprimer : il sert dans ${uses} recette${uses > 1 ? 's' : ''} (tous groupes et corbeille compris).`,
        )
      }
      const { changes } = tx.delete(ingredients).where(eq(ingredients.id, id)).run()
      if (changes === 0) throw new NotFoundException('Cet ingrédient n’est plus au catalogue.')
    })
  }
}
