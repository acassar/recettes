import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common'
import { asc, eq, or, sql } from 'drizzle-orm'
import {
  findSameIngredient,
  maskToMonths,
  monthsToMask,
  normalizeSeason,
  type CatalogIngredientDto,
  type IllustrationDto,
  type IngredientData,
  type UpdateIngredientInput,
} from '@recettes/shared'
import { DB } from '../db/database.module.js'
import type { Db } from '../db/database.js'
import { ingredients, recipeIngredients } from '../db/schema.js'
import { ShoppingGateway } from '../shopping/shopping.gateway.js'
import { ShoppingService } from '../shopping/shopping.service.js'

type IngredientRow = typeof ingredients.$inferSelect

function toDto(i: IngredientRow): CatalogIngredientDto {
  return {
    id: i.id,
    name: i.name,
    category: i.category,
    diet: i.diet,
    seasonMonths: i.seasonMask === null ? null : maskToMonths(i.seasonMask),
    hasIllustration: i.illustration !== null,
  }
}

function toRow({ name, category, diet, seasonMonths }: IngredientData) {
  return {
    name,
    category,
    diet,
    seasonMask: seasonMonths === null ? null : monthsToMask(seasonMonths),
  }
}

/** Même nom, écrit autrement ou non (`lower()` de SQLite ignore les accents : on compare en JS). */
function findSame(name: string, rows: IngredientRow[]): IngredientRow | undefined {
  return (
    findSameIngredient(name, rows) ?? rows.find((i) => i.name.toLowerCase() === name.toLowerCase())
  )
}

const alreadyListed = (i: IngredientRow) =>
  new ConflictException(`« ${i.name} » est déjà au catalogue.`)

const notListed = () => new NotFoundException('Cet ingrédient n’est plus au catalogue.')

/** Catalogue d'ingrédients, commun à tous les groupes. */
@Injectable()
export class IngredientsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly shopping: ShoppingService,
    private readonly gateway: ShoppingGateway,
  ) {}

  list(): CatalogIngredientDto[] {
    return this.db.select().from(ingredients).orderBy(asc(ingredients.name)).all().map(toDto)
  }

  /** Avec `strict`, un ingrédient déjà présent est refusé (409) au lieu d'être renvoyé. */
  create(input: IngredientData, strict: boolean): CatalogIngredientDto {
    const existing = findSame(input.name, this.db.select().from(ingredients).all())
    if (existing && strict) throw alreadyListed(existing)
    if (existing) return toDto(existing)
    return toDto(this.db.insert(ingredients).values(toRow(input)).returning().get())
  }

  update(id: string, changes: UpdateIngredientInput): CatalogIngredientDto {
    const { row, lists } = this.db.transaction((tx) => {
      const all = tx.select().from(ingredients).all()
      const before = all.find((i) => i.id === id)
      if (!before) throw notListed()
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
      return { row, lists: this.shopping.syncIngredient(tx, before, row) }
    })
    for (const list of lists) {
      this.gateway.broadcastList(list.groupId, this.shopping.toDto(list))
    }
    return toDto(row)
  }

  illustration(id: string): IllustrationDto {
    const row = this.db.select().from(ingredients).where(eq(ingredients.id, id)).get()
    if (!row) throw notListed()
    if (row.illustration === null) {
      throw new NotFoundException(`« ${row.name} » n’a pas encore d’icône.`)
    }
    return { svg: row.illustration }
  }

  /** Pose ou remplace l'icône ; `null` la retire. */
  setIllustration(id: string, illustration: string | null): CatalogIngredientDto {
    const row = this.db
      .update(ingredients)
      .set({ illustration })
      .where(eq(ingredients.id, id))
      .returning()
      .get()
    if (!row) throw notListed()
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
      if (changes === 0) throw notListed()
    })
  }
}
