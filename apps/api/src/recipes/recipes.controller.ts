import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  BadRequestException,
} from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import {
  MAX_PHOTO_BYTES,
  recipeGroupTitleInputSchema,
  recipeInputSchema,
  recipeNoteInputSchema,
  type RecipeData,
  type RecipeDto,
  type RecipeGroupTitleInput,
  type RecipeNoteDto,
  type RecipeNoteInput,
  type TrashedRecipeDto,
} from '@recettes/shared'
import { CurrentGroup, CurrentMemberId, GroupTokenGuard } from '../groups/group-token.guard.js'
import type { GroupRow } from '../groups/groups.service.js'
import { PhotosService } from '../photos/photos.service.js'
import { RecipesService } from './recipes.service.js'

/** Ce dont on a besoin du fichier reçu par multer (gardé en mémoire). */
interface UploadedPhoto {
  buffer: Buffer
}

@Controller('recipes')
@UseGuards(GroupTokenGuard)
export class RecipesController {
  constructor(
    private readonly recipes: RecipesService,
    private readonly photos: PhotosService,
  ) {}

  /** Recettes du groupe mises à la corbeille, les plus récentes d'abord. */
  @Get('trash')
  trash(@CurrentGroup() group: GroupRow): TrashedRecipeDto[] {
    return this.recipes.listTrash(group.id)
  }

  @Get(':id')
  get(@CurrentGroup() group: GroupRow, @Param('id') id: string): RecipeDto {
    return this.recipes.get(group.id, id)
  }

  @Post()
  create(
    @CurrentGroup() group: GroupRow,
    @CurrentMemberId() memberId: string | undefined,
    @Body({ schema: recipeInputSchema }) body: RecipeData,
  ): RecipeDto {
    return this.recipes.create(group.id, memberId, body)
  }

  @Put(':id')
  update(
    @CurrentGroup() group: GroupRow,
    @CurrentMemberId() memberId: string | undefined,
    @Param('id') id: string,
    @Body({ schema: recipeInputSchema }) body: RecipeData,
  ): RecipeDto {
    return this.recipes.update(group.id, id, memberId, body)
  }

  /** Nom de la recette dans ce groupe seulement (recette liée à d'autres groupes). */
  @Put(':id/group-title')
  setGroupTitle(
    @CurrentGroup() group: GroupRow,
    @Param('id') id: string,
    @Body({ schema: recipeGroupTitleInputSchema }) body: RecipeGroupTitleInput,
  ): RecipeDto {
    return this.recipes.setGroupTitle(group.id, id, body.title)
  }

  /** Corbeille : la recette reste récupérable avec `POST :id/restore`. */
  @Delete(':id')
  @HttpCode(204)
  remove(
    @CurrentGroup() group: GroupRow,
    @CurrentMemberId() memberId: string | undefined,
    @Param('id') id: string,
  ): void {
    this.recipes.trash(group.id, id, memberId)
  }

  @Post(':id/restore')
  @HttpCode(200)
  restore(
    @CurrentGroup() group: GroupRow,
    @CurrentMemberId() memberId: string | undefined,
    @Param('id') id: string,
  ): RecipeDto {
    return this.recipes.restore(group.id, id, memberId)
  }

  /** Favori de la personne courante (`X-Member-Id`) : chacun a les siens. */
  @Put(':id/favorite')
  @HttpCode(204)
  addFavorite(
    @CurrentGroup() group: GroupRow,
    @CurrentMemberId() memberId: string | undefined,
    @Param('id') id: string,
  ): void {
    this.recipes.setFavorite(group.id, id, memberId, true)
  }

  @Delete(':id/favorite')
  @HttpCode(204)
  removeFavorite(
    @CurrentGroup() group: GroupRow,
    @CurrentMemberId() memberId: string | undefined,
    @Param('id') id: string,
  ): void {
    this.recipes.setFavorite(group.id, id, memberId, false)
  }

  @Post(':id/notes')
  addNote(
    @CurrentGroup() group: GroupRow,
    @CurrentMemberId() memberId: string | undefined,
    @Param('id') id: string,
    @Body({ schema: recipeNoteInputSchema }) body: RecipeNoteInput,
  ): RecipeNoteDto {
    return this.recipes.addNote(group.id, id, memberId, body.text)
  }

  @Delete(':id/notes/:noteId')
  @HttpCode(204)
  deleteNote(
    @CurrentGroup() group: GroupRow,
    @Param('id') id: string,
    @Param('noteId') noteId: string,
  ): void {
    this.recipes.deleteNote(group.id, id, noteId)
  }

  /** Envoi d'une photo (champ `photo`, multipart) : compressée en WebP côté serveur. */
  @Put(':id/photo')
  @UseInterceptors(
    // Sans `dest`, multer garde le fichier en mémoire : il ne touche le disque qu'une fois compressé.
    FileInterceptor('photo', { limits: { fileSize: MAX_PHOTO_BYTES, files: 1 } }),
  )
  async setPhoto(
    @CurrentGroup() group: GroupRow,
    @CurrentMemberId() memberId: string | undefined,
    @Param('id') id: string,
    @UploadedFile() file: UploadedPhoto | undefined,
  ): Promise<RecipeDto> {
    if (!file) throw new BadRequestException('Aucune photo reçue.')
    this.recipes.assertVisible(group.id, id)
    const saved = await this.photos.save(file.buffer)
    let previous: string | null
    try {
      previous = this.recipes.setPhotoPath(group.id, id, memberId, saved)
    } catch (error) {
      await this.photos.remove(saved)
      throw error
    }
    await this.photos.remove(previous)
    return this.recipes.get(group.id, id)
  }

  @Delete(':id/photo')
  async deletePhoto(
    @CurrentGroup() group: GroupRow,
    @CurrentMemberId() memberId: string | undefined,
    @Param('id') id: string,
  ): Promise<RecipeDto> {
    const previous = this.recipes.setPhotoPath(group.id, id, memberId, null)
    await this.photos.remove(previous)
    return this.recipes.get(group.id, id)
  }
}
