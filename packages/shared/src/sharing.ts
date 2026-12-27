import { z } from 'zod'
import { memberNameSchema, type GroupDto } from './api.js'

/**
 * Groupes et partage de recettes entre groupes.
 *
 * - Partager : la même recette apparaît dans un autre groupe (une ligne de
 *   plus dans `recipe_groups`). Une modification se voit partout.
 * - Copier : le groupe cible reçoit une nouvelle recette indépendante.
 * - Délier : le groupe courant et les autres ne partagent plus la recette ;
 *   le côté du groupe d'origine garde la recette, l'autre passe sur une copie.
 * - Supprimer dans ce groupe seulement (`POST /recipes/:id/leave`) : les autres
 *   gardent la recette, le groupe courant en a une copie dans sa corbeille.
 *
 * Pour agir sur un autre groupe, il faut connaître son lien secret : le front
 * l'envoie dans le corps (`targetToken`), puisqu'il garde les liens des groupes
 * déjà ouverts sur l'appareil.
 */

export const groupNameSchema = z
  .string()
  .trim()
  .min(1, 'Le nom du groupe est obligatoire')
  .max(60, 'Le nom est trop long (60 caractères au plus)')

export const groupNameInputSchema = z.object({ name: groupNameSchema })
export type GroupNameInput = z.infer<typeof groupNameInputSchema>

/** Nom privé d'un groupe, commun à ses membres ; vide : on revient au nom public. */
export const groupPrivateNameInputSchema = z.object({
  privateName: z
    .string()
    .trim()
    .max(60, 'Le nom est trop long (60 caractères au plus)')
    .nullable()
    .transform((v) => v || null),
})
export type GroupPrivateNameInput = z.infer<typeof groupPrivateNameInputSchema>

/**
 * Premier groupe, créé depuis l'accueil sans lien : nom du groupe et prénom de
 * la personne qui le crée (elle en devient le premier membre).
 */
export const newGroupInputSchema = z.object({ name: groupNameSchema, memberName: memberNameSchema })
export type NewGroupInput = z.infer<typeof newGroupInputSchema>

/** Groupe créé depuis l'app : son lien secret et la personne qui l'a créé (si connue). */
export interface CreatedGroupDto {
  group: GroupDto
  token: string
  memberId: string | null
}

export interface GroupTokenDto {
  token: string
}

export const SEND_MODES = ['copy', 'share'] as const
export type SendMode = (typeof SEND_MODES)[number]

export const sendRecipeSchema = z.object({
  targetToken: z.string().trim().min(1, 'Choisis un groupe'),
  mode: z.enum(SEND_MODES),
  /** Personne choisie sur l'appareil dans le groupe cible, pour signer l'ajout. */
  targetMemberId: z.string().optional(),
})
export type SendRecipeInput = z.infer<typeof sendRecipeSchema>

export interface SentRecipeDto {
  mode: SendMode
  /** Recette dans le groupe cible : la même (partage) ou la copie. */
  recipeId: string
  groupId: string
  groupName: string
}

export interface LinkedGroupDto {
  id: string
  name: string
  /** Groupe qui possède la recette (celui de sa création, sauf s'il l'a quittée). */
  isOwner: boolean
}

/** Où apparaît une recette. Elle est « liée » dès qu'elle est dans plus d'un groupe. */
export interface RecipeLinksDto {
  recipeId: string
  /** Groupes où la recette apparaît, groupe d'origine en premier. */
  groups: LinkedGroupDto[]
}

export interface UnlinkedRecipeDto {
  /** Recette du groupe courant après déliaison : la même, ou sa copie (nouvel id). */
  recipeId: string
}
