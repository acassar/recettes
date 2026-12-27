import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import { io, type Socket } from 'socket.io-client'
import {
  SHOPPING_LIST_PARAM,
  SHOPPING_SOCKET_PATH,
  type RestrictedListDto,
  type ShoppingItemDto,
  type ShoppingListDto,
  type ShoppingServerEvents,
  type ShoppingSocketAuth,
} from '@recettes/shared'
import { ApiError, api } from '@/api/client'
import { useSessionStore } from './session'

const SELECTED_KEY = 'recettes.shopping.selected'

/** Liste restreinte choisie, par personne (donc par groupe). */
function readSelected(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(SELECTED_KEY) ?? '{}') as Record<string, string>
  } catch {
    return {}
  }
}

/**
 * Listes de courses : celle de tout le groupe et celles restreintes à quelques
 * personnes. Une seule est choisie à la fois, retenue sur l'appareil ; toutes
 * les actions portent sur elle. Les modifications passent par l'API ; la liste
 * à jour revient dans la réponse et, pour les autres téléphones, par Socket.IO.
 *
 * `addRecipe` est l'action réutilisable « Ajouter aux courses » (fiche
 * recette, listes de recettes…) : elle n'a pas besoin que l'écran Courses
 * soit ouvert.
 */
export const useShoppingStore = defineStore('shopping', () => {
  const session = useSessionStore()
  const list = ref<ShoppingListDto | null>(null)
  /** Listes restreintes dont je fais partie. */
  const restricted = ref<RestrictedListDto[]>([])
  const selected = ref(readSelected())
  /** Liste restreinte choisie ; `null` pour celle de tout le groupe. */
  const selectedId = computed(() =>
    session.memberId ? (selected.value[session.memberId] ?? null) : null,
  )
  /** Personnes qui ont la liste ouverte en ce moment (moi compris). */
  const presentMemberIds = ref<string[]>([])
  /** Connexion temps réel établie. */
  const live = ref(false)
  /** Changement de liste que la personne n'a pas demandé, à lui signaler. */
  const notice = ref<string | null>(null)
  /** Liste que je suis en train de supprimer : pas la peine de me l'annoncer. */
  let removingId: string | null = null
  let socket: Socket<ShoppingServerEvents> | null = null

  const recipeIds = computed(() => new Set(list.value?.recipes.map((r) => r.recipeId) ?? []))

  function setList(next: ShoppingListDto): ShoppingListDto {
    // Une réponse partie avant un changement de liste ne remplace pas la nouvelle.
    const id = next.memberIds === null ? null : next.id
    if (id === selectedId.value) list.value = next
    return next
  }

  // Autre personne ou autre groupe : rien de ce qui est chargé ne la concerne.
  watch(
    () => session.memberId,
    () => {
      list.value = null
      restricted.value = []
      notice.value = null
    },
    { flush: 'sync' },
  )

  /** Adresse d'une route de la liste choisie. */
  const listPath = (path = '') =>
    `/shopping-list${path}` +
    (selectedId.value ? `?${SHOPPING_LIST_PARAM}=${encodeURIComponent(selectedId.value)}` : '')

  /**
   * Réponse HTTP : quand le temps réel est branché, la diffusion (qui suit
   * l'ordre des écritures) fait foi ; une réponse arrivée en retard pourrait
   * sinon effacer un changement plus récent d'une autre personne.
   */
  async function send(path: string, init: RequestInit = {}): Promise<ShoppingListDto> {
    try {
      const next = await api<ShoppingListDto>(listPath(path), init)
      return live.value ? next : setList(next)
    } catch (error) {
      // C'est peut-être la liste elle-même qui n'existe plus, pas seulement la ligne.
      if (selectedId.value && error instanceof ApiError && error.status === 404) {
        await loadRestricted().catch(() => undefined)
      }
      throw error
    }
  }

  const json = (method: string, body?: unknown): RequestInit => ({
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })

  async function load(): Promise<ShoppingListDto> {
    const asked = selectedId.value
    try {
      return setList(await api<ShoppingListDto>(listPath()))
    } catch (error) {
      if (!(asked && error instanceof ApiError && error.status === 404)) throw error
      if (selectedId.value === asked) leaveClosedList()
      return load()
    }
  }

  /** La liste restreinte choisie a été supprimée : on revient à celle du groupe. */
  function leaveClosedList(): void {
    remember(null)
    notice.value = 'Cette liste a été supprimée : te voilà sur celle de tout le groupe.'
    reconnect()
  }

  function remember(id: string | null): void {
    if (!session.memberId) return
    const next = { ...selected.value }
    if (id) next[session.memberId] = id
    else delete next[session.memberId]
    selected.value = next
    list.value = null
    try {
      localStorage.setItem(SELECTED_KEY, JSON.stringify(next))
    } catch {
      // Stockage bloqué : le choix ne survivra pas au rechargement.
    }
  }

  /** Change de liste (`null` : celle de tout le groupe) et la charge. */
  async function select(id: string | null): Promise<void> {
    notice.value = null
    if (id === selectedId.value && list.value) return
    const previous = { id: selectedId.value, list: list.value }
    if (id !== previous.id) {
      remember(id)
      reconnect()
    }
    loadRestricted().catch(() => undefined)
    try {
      await load()
    } catch (error) {
      // Sans réseau, on garde à l'écran la liste qu'on avait.
      if (previous.id !== id && selectedId.value === id) {
        remember(previous.id)
        list.value = previous.list
        reconnect()
      }
      throw error
    }
  }

  /** Relit mes listes restreintes ; quelqu'un a pu en ouvrir une avec moi. */
  async function loadRestricted(): Promise<void> {
    const who = session.memberId
    const asked = selectedId.value
    const next = await api<RestrictedListDto[]>('/shopping-lists')
    if (who !== session.memberId) return
    restricted.value = next
    if (asked && asked === selectedId.value && !next.some((l) => l.id === asked)) {
      leaveClosedList()
      await load()
    }
  }

  /** Ouvre une liste avec ces personnes (ou celle qu'elles ont déjà) et la choisit. */
  async function createRestricted(memberIds: string[]): Promise<void> {
    const created = await api<ShoppingListDto>('/shopping-lists', json('POST', { memberIds }))
    await select(created.id)
  }

  /** Supprime la liste restreinte choisie, pour toutes ses personnes. */
  async function removeRestricted(): Promise<void> {
    const id = selectedId.value
    if (!id) return
    removingId = id
    try {
      await api(`/shopping-lists/${encodeURIComponent(id)}`, { method: 'DELETE' })
    } finally {
      removingId = null
    }
    restricted.value = restricted.value.filter((l) => l.id !== id)
    if (selectedId.value === id) await select(null)
  }

  /** Suit la liste choisie, si le temps réel était ouvert. */
  function reconnect(): void {
    if (!socket) return
    disconnect()
    connect()
  }

  /** Ouvre le temps réel (écran Courses ouvert). */
  function connect(): void {
    if (socket || !session.token) return
    // Relu à chaque (re)connexion : le lien du groupe a pu changer entre-temps.
    const auth = (cb: (data: ShoppingSocketAuth) => void) =>
      cb({
        token: session.token ?? '',
        memberId: session.memberId,
        listId: selectedId.value,
      })
    // Une connexion par liste suivie : `forceNew` évite de reprendre celle qu'on ferme.
    const opened: Socket<ShoppingServerEvents> = io({
      path: SHOPPING_SOCKET_PATH,
      auth,
      forceNew: true,
    })
    const followed = selectedId.value
    socket = opened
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
    // La liste vient d'être supprimée par une autre personne.
    socket.on('closed', () => {
      if (socket !== opened || !followed || followed !== selectedId.value) return
      if (followed === removingId) return
      restricted.value = restricted.value.filter((l) => l.id !== followed)
      leaveClosedList()
      load().catch(() => undefined)
    })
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
    restricted,
    selectedId,
    notice,
    presentMemberIds,
    live,
    recipeIds,
    load,
    loadRestricted,
    select,
    createRestricted,
    removeRestricted,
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
