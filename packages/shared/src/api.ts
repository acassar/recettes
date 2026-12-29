import { z } from 'zod'
import type { Diet } from './diet.js'
import type { IngredientCategory } from './ingredients.js'
import type { Month } from './season.js'

/**
 * Contrat HTTP entre le front et l'API.
 *
 * Pas de compte : le lien secret du groupe (`/g/<token>`) sert de clé. Le front
 * envoie ce jeton dans l'en-tête `X-Group-Token` et le membre choisi dans
 * `X-Member-Id`. Le membre est déclaratif (on peut se faire passer pour
 * quelqu'un d'autre) : c'est accepté, il sert à signer et aux favoris.
 */
export const GROUP_TOKEN_HEADER = 'x-group-token'
export const MEMBER_ID_HEADER = 'x-member-id'

export interface MemberDto {
  id: string
  name: string
  color: string
  createdAt: string
}

export interface GroupDto {
  id: string
  /** Nom public : celui des liens et de tout ce qui se voit hors du groupe. */
  name: string
  /** Nom privé : celui que toutes les personnes du groupe voient dans l'app, s'il y en a un. */
  privateName: string | null
  members: MemberDto[]
}

export interface IngredientDto {
  id: string
  name: string
  category: IngredientCategory
  diet: Diet
  /** Mois de saison, `null` si l'ingrédient n'a pas de saison. */
  seasonMonths: Month[] | null
}

/** Ligne du catalogue (`/api/ingredients`) ; l'icône elle-même se lit à part. */
export interface CatalogIngredientDto extends IngredientDto {
  hasIllustration: boolean
}

export interface HealthDto {
  status: 'ok'
  version: string
}

export const memberNameSchema = z
  .string()
  .trim()
  .min(1, 'Le prénom est obligatoire')
  .max(40, 'Le prénom est trop long (40 caractères au plus)')

export const createMemberSchema = z.object({ name: memberNameSchema })
export type CreateMemberInput = z.infer<typeof createMemberSchema>

/** Couleurs des pastilles des membres, attribuées à tour de rôle. */
export const MEMBER_COLORS = [
  '#2F5D3A',
  '#C8472A',
  '#3B5BA9',
  '#8A5A00',
  '#7A3E8E',
  '#1F6F78',
] as const
