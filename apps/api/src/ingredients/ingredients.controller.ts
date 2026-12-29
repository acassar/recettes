import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common'
import {
  createIngredientSchema,
  illustrationInputSchema,
  updateIngredientSchema,
  type CatalogIngredientDto,
  type IllustrationDto,
  type IllustrationInput,
  type IngredientData,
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
  list(): CatalogIngredientDto[] {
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
  ): CatalogIngredientDto {
    return this.ingredients.create(body, strict === '1')
  }

  /** Modifie les champs envoyés : les recettes et listes de courses de tous les groupes suivent. */
  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body({ schema: updateIngredientSchema }) body: UpdateIngredientInput,
  ): CatalogIngredientDto {
    return this.ingredients.update(id, body)
  }

  /** Icône de l'ingrédient ; 404 s'il n'en a pas (`hasIllustration` dans la liste). */
  @Get(':id/illustration')
  illustration(@Param('id') id: string): IllustrationDto {
    return this.ingredients.illustration(id)
  }

  /** Pose ou remplace l'icône ; un SVG hors format est refusé (400) avec la raison. */
  @Put(':id/illustration')
  setIllustration(
    @Param('id') id: string,
    @Body({ schema: illustrationInputSchema }) body: IllustrationInput,
  ): CatalogIngredientDto {
    return this.ingredients.setIllustration(id, body.svg)
  }

  @Delete(':id/illustration')
  @HttpCode(204)
  removeIllustration(@Param('id') id: string): void {
    this.ingredients.setIllustration(id, null)
  }

  /** Refusé (409) si une recette s'en sert. */
  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id') id: string): void {
    this.ingredients.remove(id)
  }
}
