import { Controller, Get, Inject, UseGuards } from '@nestjs/common'
import { asc } from 'drizzle-orm'
import { maskToMonths, type IngredientDto } from '@recettes/shared'
import { DB } from '../db/database.module.js'
import type { Db } from '../db/database.js'
import { ingredients } from '../db/schema.js'
import { GroupTokenGuard } from '../groups/group-token.guard.js'

@Controller('ingredients')
@UseGuards(GroupTokenGuard)
export class IngredientsController {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Catalogue complet (une centaine de lignes) : le front filtre et cherche localement. */
  @Get()
  list(): IngredientDto[] {
    return this.db
      .select()
      .from(ingredients)
      .orderBy(asc(ingredients.name))
      .all()
      .map((i) => ({
        id: i.id,
        name: i.name,
        category: i.category,
        diet: i.diet,
        seasonMonths: i.seasonMask === null ? null : maskToMonths(i.seasonMask),
      }))
  }
}
