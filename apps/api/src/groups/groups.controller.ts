import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Ip,
  Param,
  Patch,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common'
import {
  createMemberSchema,
  groupLabelInputSchema,
  groupNameInputSchema,
  MEMBER_ID_HEADER,
  newGroupInputSchema,
  type CreateMemberInput,
  type CreatedGroupDto,
  type GroupDto,
  type GroupLabelInput,
  type GroupNameInput,
  type GroupTokenDto,
  type MemberDto,
  type NewGroupInput,
} from '@recettes/shared'
import { CurrentGroup, CurrentMemberId, GroupTokenGuard } from './group-token.guard.js'
import { GroupsService, type GroupRow } from './groups.service.js'
import { NewGroupLimiter } from './new-group-limiter.js'

@Controller('groups')
export class GroupsController {
  constructor(
    private readonly groups: GroupsService,
    private readonly limiter: NewGroupLimiter,
  ) {}

  /** Groupe de la session courante (jeton dans l'en-tête). */
  @Get('current')
  @UseGuards(GroupTokenGuard)
  current(
    @CurrentGroup() group: GroupRow,
    @CurrentMemberId() memberId: string | undefined,
  ): GroupDto {
    return this.groups.toDto(group, memberId)
  }

  /**
   * Crée un groupe depuis l'app. Réservé aux personnes déjà dans un groupe
   * (jeton requis), pour qu'un inconnu ne puisse pas remplir la base.
   */
  @Post()
  @UseGuards(GroupTokenGuard)
  create(
    @CurrentGroup() current: GroupRow,
    @CurrentMemberId() memberId: string | undefined,
    @Body({ schema: groupNameInputSchema }) body: GroupNameInput,
  ): CreatedGroupDto {
    const creator = memberId ? this.groups.findMember(current.id, memberId) : undefined
    const created = this.groups.createGroupFrom(body.name, creator)
    return {
      group: this.groups.toDto(created.group),
      token: created.group.token,
      memberId: created.memberId,
    }
  }

  /**
   * Crée un groupe depuis l'accueil, sans lien : c'est ainsi qu'on démarre.
   * Ouvert à tous, donc limité (`NewGroupLimiter`) ; la personne qui le crée
   * en devient le premier membre et reçoit le lien secret à partager.
   */
  @Post('new')
  createFirst(
    @Ip() ip: string,
    @Body({ schema: newGroupInputSchema }) body: NewGroupInput,
  ): CreatedGroupDto {
    this.limiter.take(ip)
    const created = this.groups.createGroupWithMember(body.name, body.memberName)
    return {
      group: this.groups.toDto(created.group),
      token: created.group.token,
      memberId: created.memberId,
    }
  }

  @Patch('current')
  @UseGuards(GroupTokenGuard)
  rename(
    @CurrentGroup() group: GroupRow,
    @CurrentMemberId() memberId: string | undefined,
    @Body({ schema: groupNameInputSchema }) body: GroupNameInput,
  ): GroupDto {
    return this.groups.toDto(this.groups.rename(group, body.name), memberId)
  }

  /** Libellé privé du groupe : ne change que ce que voit la personne courante. */
  @Put('current/label')
  @UseGuards(GroupTokenGuard)
  setLabel(
    @CurrentGroup() group: GroupRow,
    @CurrentMemberId() memberId: string | undefined,
    @Body({ schema: groupLabelInputSchema }) body: GroupLabelInput,
  ): GroupDto {
    if (!memberId) {
      throw new BadRequestException('Choisis qui tu es pour donner ton libellé au groupe.')
    }
    return this.groups.setLabel(group, memberId, body.label)
  }

  /** Nouveau lien secret : l'ancien cesse de fonctionner sur tous les appareils. */
  @Post('current/token')
  @HttpCode(200)
  @UseGuards(GroupTokenGuard)
  regenerateToken(@CurrentGroup() group: GroupRow): GroupTokenDto {
    return { token: this.groups.regenerateToken(group).token }
  }

  /** Ouverture du lien `/g/<token>` : nom du groupe et liste des personnes pour « Qui es-tu ? ». */
  @Get(':token')
  open(
    @Param('token') token: string,
    @Headers(MEMBER_ID_HEADER) memberId: string | undefined,
  ): GroupDto {
    return this.groups.toDto(this.groups.getByToken(token), memberId)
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
