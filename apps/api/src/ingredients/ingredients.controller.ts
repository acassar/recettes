import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common'
import {
  createIngredientSchema,
  updateIngredientSchema,
  type IngredientData,
  type IngredientDto,
  type UpdateIngredientInput,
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
   * le renvoie tel quel (formulaire de recette), ou on refuse (409) avec
   * `?strict=1` (écran Catalogue : la fiche saisie serait ignorée).
   */
  @Post()
  create(
    @Body({ schema: createIngredientSchema }) body: IngredientData,
    @Query('strict') strict?: string,
  ): IngredientDto {
    return this.ingredients.create(body, strict === '1')
  }

  /** Modifie les champs envoyés : les recettes et listes de courses de tous les groupes suivent. */
  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body({ schema: updateIngredientSchema }) body: UpdateIngredientInput,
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
