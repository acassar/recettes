import { Body, Controller, Get, Inject, Post, UseGuards } from '@nestjs/common'
import { asc } from 'drizzle-orm'
import {
  createIngredientSchema,
  findSameIngredient,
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
   * la saison des recettes). S'il existe déjà, même écrit autrement (casse,
   * accents, ligature, pluriel : « oeufs » pour « Œuf »), on le renvoie.
   */
  @Post()
  create(@Body({ schema: createIngredientSchema }) body: CreateIngredientInput): IngredientDto {
    // `lower()` de SQLite ignore les accents : on compare en JS.
    const existing = findSameIngredient(body.name, this.db.select().from(ingredients).all())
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
