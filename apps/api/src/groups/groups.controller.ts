import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common'
import {
  createMemberSchema,
  type CreateMemberInput,
  type GroupDto,
  type MemberDto,
} from '@recettes/shared'
import { CurrentGroup, GroupTokenGuard } from './group-token.guard.js'
import { GroupsService, type GroupRow } from './groups.service.js'

@Controller('groups')
export class GroupsController {
  constructor(private readonly groups: GroupsService) {}

  /** Groupe de la session courante (jeton dans l'en-tête). */
  @Get('current')
  @UseGuards(GroupTokenGuard)
  current(@CurrentGroup() group: GroupRow): GroupDto {
    return this.groups.toDto(group)
  }

  /** Ouverture du lien `/g/<token>` : nom du groupe et liste des personnes pour « Qui es-tu ? ». */
  @Get(':token')
  open(@Param('token') token: string): GroupDto {
    return this.groups.toDto(this.groups.getByToken(token))
  }

  /** « Je ne suis pas dans la liste » : ajoute un prénom au groupe. */
  @Post(':token/members')
  addMember(
    @Param('token') token: string,
    @Body({ schema: createMemberSchema }) body: CreateMemberInput,
  ): MemberDto {
    return this.groups.addMember(this.groups.getByToken(token), body.name)
  }
}
