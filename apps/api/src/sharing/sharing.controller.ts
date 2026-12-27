import { Body, Controller, Get, HttpCode, Param, Post, UseGuards } from '@nestjs/common'
import {
  sendRecipeSchema,
  type RecipeLinksDto,
  type SendRecipeInput,
  type SentRecipeDto,
  type UnlinkedRecipeDto,
} from '@recettes/shared'
import { CurrentGroup, CurrentMemberId, GroupTokenGuard } from '../groups/group-token.guard.js'
import type { GroupRow } from '../groups/groups.service.js'
import { SharingService } from './sharing.service.js'

/** Routes de partage entre groupes, à côté du CRUD des recettes. */
@Controller('recipes')
@UseGuards(GroupTokenGuard)
export class SharingController {
  constructor(private readonly sharing: SharingService) {}

  /** Groupes où apparaît la recette (picto « liée » de la fiche). */
  @Get(':id/links')
  links(@CurrentGroup() group: GroupRow, @Param('id') id: string): RecipeLinksDto {
    return this.sharing.links(group, id)
  }

  /** Envoie la recette vers un autre groupe : copie indépendante ou partage. */
  @Post(':id/send')
  send(
    @CurrentGroup() group: GroupRow,
    @Param('id') id: string,
    @Body({ schema: sendRecipeSchema }) body: SendRecipeInput,
  ): SentRecipeDto {
    return this.sharing.send(group, id, body)
  }

  /** Délier : ce groupe garde sa propre version et quitte le partage. */
  @Post(':id/unlink')
  @HttpCode(200)
  unlink(@CurrentGroup() group: GroupRow, @Param('id') id: string): UnlinkedRecipeDto {
    return this.sharing.unlink(group, id)
  }

  /** Supprimer dans ce groupe seulement : les autres groupes gardent la recette. */
  @Post(':id/leave')
  @HttpCode(204)
  leave(
    @CurrentGroup() group: GroupRow,
    @CurrentMemberId() memberId: string | undefined,
    @Param('id') id: string,
  ): void {
    this.sharing.leave(group, id, memberId)
  }
}
