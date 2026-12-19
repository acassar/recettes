import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { io, type Socket } from 'socket.io-client'
import {
  SHOPPING_SOCKET_PATH,
  type ShoppingItemDto,
  type ShoppingListDto,
  type ShoppingServerEvents,
  type ShoppingSocketAuth,
} from '@recettes/shared'
import { api } from '@/api/client'
import { useSessionStore } from './session'

/**
 * Liste de courses du groupe. Les modifications passent par l'API ; la liste
 * à jour revient dans la réponse et, pour les autres téléphones, par Socket.IO.
 *
 * `addRecipe` est l'action réutilisable « Ajouter aux courses » (fiche
 * recette, listes de recettes…) : elle n'a pas besoin que l'écran Courses
 * soit ouvert.
 */
export const useShoppingStore = defineStore('shopping', () => {
  const session = useSessionStore()
  const list = ref<ShoppingListDto | null>(null)
  /** Personnes qui ont la liste ouverte en ce moment (moi compris). */
  const presentMemberIds = ref<string[]>([])
  /** Connexion temps réel établie. */
  const live = ref(false)
  let socket: Socket<ShoppingServerEvents> | null = null

  const recipeIds = computed(() => new Set(list.value?.recipes.map((r) => r.recipeId) ?? []))

  function setList(next: ShoppingListDto): ShoppingListDto {
    list.value = next
    return next
  }

  /**
   * Réponse HTTP : quand le temps réel est branché, la diffusion (qui suit
   * l'ordre des écritures) fait foi ; une réponse arrivée en retard pourrait
   * sinon effacer un changement plus récent d'une autre personne.
   */
  const send = (path: string, init: RequestInit = {}) =>
    api<ShoppingListDto>(`/shopping-list${path}`, init).then((next) =>
      live.value ? next : setList(next),
    )

  const json = (method: string, body?: unknown): RequestInit => ({
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })

  async function load(): Promise<ShoppingListDto> {
    return setList(await api<ShoppingListDto>('/shopping-list'))
  }

  /** Ouvre le temps réel (écran Courses ouvert). */
  function connect(): void {
    if (socket || !session.token) return
    // Relu à chaque (re)connexion : le lien du groupe a pu changer entre-temps.
    const auth = (cb: (data: ShoppingSocketAuth) => void) =>
      cb({ token: session.token ?? '', memberId: session.memberId })
    socket = io({ path: SHOPPING_SOCKET_PATH, auth })
    let retried = false
    socket.on('connect', () => (live.value = true))
    socket.on('disconnect', (reason) => {
      live.value = false
      // Coupé par le serveur (lien changé) : Socket.IO ne réessaie pas seul.
      // On retente une fois, avec le lien à jour s'il a été remplacé ici.
      if (reason === 'io server disconnect' && !retried) {
        retried = true
        setTimeout(() => socket?.connect(), 1000)
      }
    })
    socket.on('list', (next) => {
      // Le serveur n'envoie la liste qu'à une connexion acceptée : on peut de
      // nouveau retenter après une coupure.
      retried = false
      setList(next)
    })
    socket.on('presence', (ids) => (presentMemberIds.value = ids))
  }

  function disconnect(): void {
    socket?.disconnect()
    socket = null
    live.value = false
    presentMemberIds.value = []
  }

  /** Coche tout de suite à l'écran, puis enregistre ; revient en arrière si l'envoi échoue. */
  async function toggle(item: ShoppingItemDto): Promise<void> {
    const checked = !item.checked
    const patch = (fields: Partial<ShoppingItemDto>) => {
      if (!list.value) return
      list.value = {
        ...list.value,
        items: list.value.items.map((i) => (i.id === item.id ? { ...i, ...fields } : i)),
      }
    }
    patch({ checked, checkedByMemberId: checked ? session.memberId : null })
    try {
      await send(`/items/${encodeURIComponent(item.id)}`, json('PATCH', { checked }))
    } catch (error) {
      // On ne défait que cette coche : les changements reçus entre-temps restent.
      patch({ checked: item.checked, checkedByMemberId: item.checkedByMemberId })
      throw error
    }
  }

  return {
    list,
    presentMemberIds,
    live,
    recipeIds,
    load,
    connect,
    disconnect,
    toggle,
    addRecipe: (recipeId: string, servings?: number) =>
      send('/recipes', json('POST', { recipeId, servings })),
    removeRecipe: (recipeId: string) =>
      send(`/recipes/${encodeURIComponent(recipeId)}`, json('DELETE')),
    addItem: (label: string) => send('/items', json('POST', { label })),
    removeItem: (itemId: string) => send(`/items/${encodeURIComponent(itemId)}`, json('DELETE')),
    clear: () => send('/clear', json('POST')),
  }
})
