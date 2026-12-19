import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
  UnauthorizedException,
  createParamDecorator,
} from '@nestjs/common'
import type { Request } from 'express'
import { GROUP_TOKEN_HEADER, MEMBER_ID_HEADER } from '@recettes/shared'
import { GroupsService, type GroupRow } from './groups.service.js'

export interface GroupRequest extends Request {
  group: GroupRow
  /** Membre déclaré par l'en-tête `X-Member-Id`, s'il appartient au groupe. */
  memberId?: string
}

/**
 * Protège une route : il faut le jeton secret d'un groupe dans l'en-tête
 * `X-Group-Token`. Toutes les routes de données passent par ce garde ; seules
 * l'ouverture du lien et la santé de l'API sont publiques.
 */
@Injectable()
export class GroupTokenGuard implements CanActivate {
  constructor(private readonly groups: GroupsService) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<GroupRequest>()
    const token = req.header(GROUP_TOKEN_HEADER)
    const group = token ? this.groups.findByToken(token) : undefined
    if (!group) throw new UnauthorizedException('Lien de groupe manquant ou invalide.')
    req.group = group
    const memberId = req.header(MEMBER_ID_HEADER)
    if (memberId && this.groups.findMember(group.id, memberId)) req.memberId = memberId
    return true
  }
}

export const CurrentGroup = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): GroupRow =>
    ctx.switchToHttp().getRequest<GroupRequest>().group,
)

export const CurrentMemberId = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): string | undefined =>
    ctx.switchToHttp().getRequest<GroupRequest>().memberId,
)
