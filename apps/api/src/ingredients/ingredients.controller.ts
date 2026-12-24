import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common'
import {
  createIngredientSchema,
  updateIngredientSchema,
  type IngredientData,
  type IngredientDto,
} from '@recettes/shared'
import { GroupTokenGuard } from '../groups/group-token.guard.js'
import { IngredientsService } from './ingredients.service.js'

@Controller('ingredients')
@UseGuards(GroupTokenGuard)
export class IngredientsController {
  constructor(private readonly ingredients: IngredientsService) {}

  /** Catalogue complet (une centaine de lignes) : le front filtre et cherche localement. */
  @Get()
  list(): IngredientDto[] {
    return this.ingredients.list()
  }

  /**
   * Ajoute un ingrédient absent du catalogue. S'il existe déjà, même écrit
   * autrement (casse, accents, ligature, pluriel : « oeufs » pour « Œuf »), on
   * le renvoie tel quel.
   */
  @Post()
  create(@Body({ schema: createIngredientSchema }) body: IngredientData): IngredientDto {
    return this.ingredients.create(body)
  }

  /** Modifie la fiche : les recettes et listes de courses de tous les groupes suivent. */
  @Put(':id')
  update(
    @Param('id') id: string,
    @Body({ schema: updateIngredientSchema }) body: IngredientData,
  ): IngredientDto {
    return this.ingredients.update(id, body)
  }

  /** Refusé (409) si une recette s'en sert. */
  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id') id: string): void {
    this.ingredients.remove(id)
  }
}
