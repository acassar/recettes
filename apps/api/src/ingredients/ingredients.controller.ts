import { Body, Controller, Get, Inject, Post, UseGuards } from '@nestjs/common'
import { asc } from 'drizzle-orm'
import {
  createIngredientSchema,
  maskToMonths,
  type CreateIngredientInput,
  type IngredientDto,
} from '@recettes/shared'
import { DB } from '../db/database.module.js'
import type { Db } from '../db/database.js'
import { ingredients } from '../db/schema.js'
import { GroupTokenGuard } from '../groups/group-token.guard.js'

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

@Controller('ingredients')
@UseGuards(GroupTokenGuard)
export class IngredientsController {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Catalogue complet (une centaine de lignes) : le front filtre et cherche localement. */
  @Get()
  list(): IngredientDto[] {
    return this.db.select().from(ingredients).orderBy(asc(ingredients.name)).all().map(toDto)
  }

  /**
   * Ajoute un ingrédient absent du catalogue (sans saison : il ne change pas
   * la saison des recettes). S'il existe déjà, casse ignorée, on le renvoie.
   */
  @Post()
  create(@Body({ schema: createIngredientSchema }) body: CreateIngredientInput): IngredientDto {
    // `lower()` de SQLite ignore les accents (« Épinards » ≠ « épinards ») : on compare en JS.
    const key = body.name.toLocaleLowerCase('fr')
    const existing = this.db
      .select()
      .from(ingredients)
      .all()
      .find((i) => i.name.toLocaleLowerCase('fr') === key)
    if (existing) return toDto(existing)
    return toDto(
      this.db
        .insert(ingredients)
        .values({ ...body, seasonMask: null })
        .returning()
        .get(),
    )
  }
}
