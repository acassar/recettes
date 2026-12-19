import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type { GroupDto, MemberDto } from '@recettes/shared'
import { ApiError, api, setCredentials } from '@/api/client'

/**
 * Session sans compte : on retient sur l'appareil le lien secret du groupe
 * ouvert et la personne choisie dans « Qui es-tu ? ».
 *
 * Le stockage garde une personne par groupe, pour préparer le passage d'un
 * groupe à l'autre (« Nous deux » ↔ « Famille »).
 */
export const STORAGE_KEY = 'recettes.session.v1'

interface StoredSession {
  activeToken: string | null
  /** Personne choisie, par lien de groupe. */
  members: Record<string, string>
}

function readStorage(): StoredSession {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredSession>
      return { activeToken: parsed.activeToken ?? null, members: parsed.members ?? {} }
    }
  } catch {
    // Stockage illisible ou bloqué : on repart d'une session vide.
  }
  return { activeToken: null, members: {} }
}

export const useSessionStore = defineStore('session', () => {
  const stored = readStorage()
  const token = ref<string | null>(stored.activeToken)
  const memberIds = ref<Record<string, string>>(stored.members)
  const group = ref<GroupDto | null>(null)
  const restored = ref(false)

  const memberId = computed(() => (token.value ? (memberIds.value[token.value] ?? null) : null))
  const member = computed<MemberDto | null>(
    () => group.value?.members.find((m) => m.id === memberId.value) ?? null,
  )
  /** Prêt à utiliser l'app : groupe chargé et personne choisie. */
  const isReady = computed(() => group.value !== null && member.value !== null)

  function persist() {
    setCredentials(token.value, memberId.value)
    try {
      const data: StoredSession = { activeToken: token.value, members: memberIds.value }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
    } catch {
      // Navigation privée stricte : la session ne survivra pas au rechargement.
    }
  }

  /** Ouvre un lien de groupe (écran « Qui es-tu ? ») sans encore choisir de personne. */
  async function openGroup(groupToken: string): Promise<GroupDto> {
    // Le jeton est dans l'adresse : la session en cours n'est remplacée qu'en cas de succès.
    const loaded = await api<GroupDto>(`/groups/${encodeURIComponent(groupToken)}`)
    token.value = groupToken
    group.value = loaded
    persist()
    return loaded
  }

  function chooseMember(id: string) {
    if (!token.value || !group.value?.members.some((m) => m.id === id)) {
      throw new Error('Cette personne ne fait pas partie du groupe.')
    }
    memberIds.value = { ...memberIds.value, [token.value]: id }
    persist()
  }

  /** « Je ne suis pas dans la liste » : ajoute la personne puis la choisit. */
  async function joinAs(name: string): Promise<MemberDto> {
    if (!token.value || !group.value) throw new Error('Aucun groupe ouvert.')
    const created = await api<MemberDto>(`/groups/${encodeURIComponent(token.value)}/members`, {
      method: 'POST',
      body: JSON.stringify({ name }),
    })
    group.value = { ...group.value, members: [...group.value.members, created] }
    chooseMember(created.id)
    return created
  }

  /** Changer de personne : on garde le groupe, on oublie le choix. */
  function forgetMember() {
    if (!token.value) return
    const rest = { ...memberIds.value }
    delete rest[token.value]
    memberIds.value = rest
    persist()
  }

  /** Recharge le groupe retenu au démarrage. Un lien révoqué vide la session. */
  async function restore(): Promise<void> {
    if (restored.value) return
    restored.value = true
    if (!token.value) return
    try {
      await openGroup(token.value)
      if (memberId.value && !member.value) forgetMember()
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        forgetMember()
        token.value = null
        group.value = null
        persist()
      }
      // Hors ligne : on garde la session, l'écran affichera l'erreur au prochain appel.
    }
  }

  setCredentials(token.value, memberId.value)

  return {
    token,
    group,
    member,
    memberId,
    isReady,
    restored,
    openGroup,
    chooseMember,
    joinAs,
    forgetMember,
    restore,
  }
})
