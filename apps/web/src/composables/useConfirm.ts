import { readonly, shallowRef } from 'vue'

export interface ConfirmRequest {
  /** La question : « Supprimer l'étape 2 ? » */
  title: string
  /** Ce qui sera perdu, ou ce que ça entraîne. */
  text?: string
  /** Libellé du bouton rouge. */
  action: string
}

/** Une seule question à la fois, affichée par `ConfirmDialog` (posé dans `App`). */
const request = shallowRef<ConfirmRequest | null>(null)
let resolve: ((confirmed: boolean) => void) | null = null

function answer(confirmed: boolean) {
  const done = resolve
  resolve = null
  request.value = null
  done?.(confirmed)
}

/** Demande avant de supprimer ; `false` si la personne annule ou change d'écran. */
function confirm(question: ConfirmRequest): Promise<boolean> {
  answer(false)
  return new Promise((r) => {
    resolve = r
    request.value = question
  })
}

export function useConfirm() {
  return { request: readonly(request), confirm, answer }
}
