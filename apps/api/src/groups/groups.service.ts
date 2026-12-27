import { randomBytes } from 'node:crypto'
import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common'
import { asc, count, eq } from 'drizzle-orm'
import { MEMBER_COLORS, type GroupDto, type MemberDto } from '@recettes/shared'
import { DB } from '../db/database.module.js'
import type { Db } from '../db/database.js'
import { groups, members } from '../db/schema.js'

export type GroupRow = typeof groups.$inferSelect
type MemberRow = typeof members.$inferSelect

/** 18 octets aléatoires → 24 caractères base64url, impossible à deviner. */
export function generateGroupToken(): string {
  return randomBytes(18).toString('base64url')
}

export function toMemberDto(m: MemberRow): MemberDto {
  return { id: m.id, name: m.name, color: m.color, createdAt: m.createdAt.toISOString() }
}

@Injectable()
export class GroupsService {
  private readonly tokenListeners: ((groupId: string) => void)[] = []

  constructor(@Inject(DB) private readonly db: Db) {}

  createGroup(name: string): GroupRow {
    return this.db
      .insert(groups)
      .values({ name: name.trim(), token: generateGroupToken() })
      .returning()
      .get()
  }

  /**
   * Crée un groupe depuis l'app. La personne qui le crée y est ajoutée avec
   * le même prénom, pour qu'elle puisse l'ouvrir aussitôt.
   */
  createGroupFrom(name: string, creator?: MemberRow): { group: GroupRow; memberId: string | null } {
    return this.db.transaction(() => {
      const group = this.createGroup(name)
      const memberId = creator ? this.addMember(group, creator.name).id : null
      return { group, memberId }
    })
  }

  /** Premier groupe, créé depuis l'accueil : la personne qui le crée en est le premier membre. */
  createGroupWithMember(name: string, memberName: string): { group: GroupRow; memberId: string } {
    return this.db.transaction(() => {
      const group = this.createGroup(name)
      return { group, memberId: this.addMember(group, memberName.trim()).id }
    })
  }

  rename(group: GroupRow, name: string): GroupRow {
    return this.db
      .update(groups)
      .set({ name: name.trim() })
      .where(eq(groups.id, group.id))
      .returning()
      .get()
  }

  /** Change le lien secret : l'ancien lien ne marche plus, pour personne. */
  regenerateToken(group: GroupRow): GroupRow {
    const renewed = this.db
      .update(groups)
      .set({ token: generateGroupToken() })
      .where(eq(groups.id, group.id))
      .returning()
      .get()
    for (const listener of this.tokenListeners) listener(group.id)
    return renewed
  }

  /**
   * Prévient quand le lien d'un groupe change. Sert au temps réel, qui ne
   * vérifie le jeton qu'à la connexion et doit couper les connexions ouvertes.
   */
  onTokenRegenerated(listener: (groupId: string) => void): void {
    this.tokenListeners.push(listener)
  }

  findByToken(token: string): GroupRow | undefined {
    return this.db.select().from(groups).where(eq(groups.token, token)).get()
  }

  getByToken(token: string): GroupRow {
    const group = this.findByToken(token)
    if (!group) throw new NotFoundException('Ce lien de groupe est inconnu ou a été changé.')
    return group
  }

  findMember(groupId: string, memberId: string): MemberRow | undefined {
    const member = this.db.select().from(members).where(eq(members.id, memberId)).get()
    return member?.groupId === groupId ? member : undefined
  }

  /** Libellé privé du groupe pour une personne ; `null` : elle revoit le nom public. */
  setLabel(group: GroupRow, memberId: string, label: string | null): GroupDto {
    this.db.update(members).set({ groupLabel: label }).where(eq(members.id, memberId)).run()
    return this.toDto(group, memberId)
  }

  /** `memberId` : personne qui regarde, la seule dont le libellé privé est renvoyé. */
  toDto(group: GroupRow, memberId?: string): GroupDto {
    const rows = this.db
      .select()
      .from(members)
      .where(eq(members.groupId, group.id))
      .orderBy(asc(members.createdAt))
      .all()
    return {
      id: group.id,
      name: group.name,
      label: rows.find((m) => m.id === memberId)?.groupLabel ?? null,
      members: rows.map(toMemberDto),
    }
  }

  /** Ajoute une personne au groupe ; un prénom déjà pris (casse ignorée) est refusé. */
  addMember(group: GroupRow, name: string): MemberDto {
    const existing = this.db
      .select()
      .from(members)
      .where(eq(members.groupId, group.id))
      .all()
      .find((m) => m.name.toLowerCase() === name.toLowerCase())
    if (existing) {
      throw new ConflictException(`${existing.name} fait déjà partie du groupe.`)
    }
    const [{ value: memberCount }] = this.db
      .select({ value: count() })
      .from(members)
      .where(eq(members.groupId, group.id))
      .all() as [{ value: number }]
    const color = MEMBER_COLORS[memberCount % MEMBER_COLORS.length] ?? MEMBER_COLORS[0]
    const row = this.db.insert(members).values({ groupId: group.id, name, color }).returning().get()
    return toMemberDto(row)
  }
}
