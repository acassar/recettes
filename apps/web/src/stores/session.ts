import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import {
  MEMBER_ID_HEADER,
  type CreatedGroupDto,
  type GroupDto,
  type GroupTokenDto,
  type MemberDto,
} from '@recettes/shared'
import { ApiError, api, setCredentials } from '@/api/client'

/**
 * Session sans compte : on retient sur l'appareil le lien secret du groupe
 * ouvert et la personne choisie dans « Qui es-tu ? ».
 *
 * Le stockage garde, pour chaque groupe ouvert sur l'appareil, son nom et la
 * personne choisie : on passe d'un groupe à l'autre (« Maison » ↔
 * « Club ») sans redemander le lien.
 */
export const STORAGE_KEY = 'recettes.session.v1'

interface StoredSession {
  activeToken: string | null
  /** Personne choisie, par lien de groupe. */
  members: Record<string, string>
  /** Groupes déjà ouverts sur l'appareil, par lien. */
  groups?: Record<string, KnownGroup>
}

export interface KnownGroup {
  id: string
  /** Nom public : c'est lui qu'on montre aux autres (lien partagé, invitation). */
  name: string
  /** Libellé privé de la personne choisie, si elle en a donné un. */
  label?: string
}

/** Nom d'un groupe pour la personne courante : son libellé privé, sinon le nom public. */
export function groupDisplayName(g: { name: string; label?: string | null }): string {
  return g.label || g.name
}

function toKnownGroup(g: GroupDto): KnownGroup {
  return { id: g.id, name: g.name, ...(g.label ? { label: g.label } : {}) }
}

/** Groupe connu de l'appareil, avec son lien et la personne choisie dedans. */
export interface DeviceGroup extends KnownGroup {
  token: string
  memberId: string | null
}

function readStorage(): StoredSession {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredSession>
      return {
        activeToken: parsed.activeToken ?? null,
        members: parsed.members ?? {},
        groups: parsed.groups ?? {},
      }
    }
  } catch {
    // Stockage illisible ou bloqué : on repart d'une session vide.
  }
  return { activeToken: null, members: {}, groups: {} }
}

export const useSessionStore = defineStore('session', () => {
  const stored = readStorage()
  const token = ref<string | null>(stored.activeToken)
  const memberIds = ref<Record<string, string>>(stored.members)
  const knownGroups = ref<Record<string, KnownGroup>>(stored.groups ?? {})
  const group = ref<GroupDto | null>(null)
  /** Groupe quitté par le dernier changement, pour pouvoir y revenir. */
  const previousToken = ref<string | null>(null)
  const restored = ref(false)

  const memberId = computed(() => (token.value ? (memberIds.value[token.value] ?? null) : null))
  const member = computed<MemberDto | null>(
    () => group.value?.members.find((m) => m.id === memberId.value) ?? null,
  )
  /** Prêt à utiliser l'app : groupe chargé et personne choisie. */
  const isReady = computed(() => group.value !== null && member.value !== null)

  /** Groupes de l'appareil, par ordre alphabétique. */
  const deviceGroups = computed<DeviceGroup[]>(() =>
    Object.entries(knownGroups.value)
      .map(([t, g]) => ({ ...g, token: t, memberId: memberIds.value[t] ?? null }))
      .sort((a, b) => groupDisplayName(a).localeCompare(groupDisplayName(b), 'fr')),
  )

  /** Nom d'un groupe cité par l'API : son libellé privé s'il est connu de l'appareil. */
  function displayNameOf(g: { id: string; name: string }): string {
    return deviceGroups.value.find((d) => d.id === g.id && d.label)?.label ?? g.name
  }

  /** Met à jour le nom et le libellé d'un groupe d'après la réponse de l'API. */
  function remember(groupToken: string, g: GroupDto) {
    knownGroups.value = { ...knownGroups.value, [groupToken]: toKnownGroup(g) }
  }

  /** Les autres groupes de l'appareil, vers lesquels envoyer une recette. */
  const otherGroups = computed(() => deviceGroups.value.filter((g) => g.token !== token.value))
  /**
   * Groupe où revenir depuis « Qui es-tu ? » : le précédent, sinon un autre
   * groupe de l'appareil où une personne est déjà choisie.
   */
  const returnGroup = computed<DeviceGroup | null>(() => {
    const candidates = otherGroups.value.filter((g) => g.memberId)
    return candidates.find((g) => g.token === previousToken.value) ?? candidates[0] ?? null
  })

  function persist() {
    setCredentials(token.value, memberId.value)
    try {
      const data: StoredSession = {
        activeToken: token.value,
        members: memberIds.value,
        groups: knownGroups.value,
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
    } catch {
      // Navigation privée stricte : la session ne survivra pas au rechargement.
    }
  }

  /** Ouvre un lien de groupe (écran « Qui es-tu ? ») sans encore choisir de personne. */
  async function openGroup(groupToken: string): Promise<GroupDto> {
    // Le jeton est dans l'adresse : la session en cours n'est remplacée qu'en cas de succès.
    // On se présente comme la personne choisie dans CE groupe, pour recevoir son libellé privé.
    const loaded = await api<GroupDto>(`/groups/${encodeURIComponent(groupToken)}`, {
      headers: { [MEMBER_ID_HEADER]: memberIds.value[groupToken] ?? '' },
    })
    if (token.value && token.value !== groupToken) previousToken.value = token.value
    token.value = groupToken
    group.value = loaded
    remember(groupToken, loaded)
    persist()
    return loaded
  }

  /** Retire un groupe de l'appareil (lien changé, ou on n'en fait plus partie). */
  function forgetGroup(groupToken: string) {
    const groups = { ...knownGroups.value }
    const people = { ...memberIds.value }
    delete groups[groupToken]
    delete people[groupToken]
    knownGroups.value = groups
    memberIds.value = people
    if (token.value === groupToken) {
      token.value = null
      group.value = null
    }
    persist()
  }

  /**
   * Passe à un autre groupe de l'appareil. Renvoie `true` si une personne y
   * est déjà choisie (sinon il faut passer par « Qui es-tu ? »). Un lien qui
   * ne marche plus est retiré de l'appareil.
   */
  async function switchGroup(groupToken: string): Promise<boolean> {
    try {
      await openGroup(groupToken)
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) forgetGroup(groupToken)
      throw error
    }
    if (memberId.value && !member.value) forgetMember()
    return member.value !== null
  }

  /** Crée un groupe ; on y est ajouté avec le même prénom. On reste dans le groupe courant. */
  async function createGroup(name: string): Promise<DeviceGroup> {
    const created = await api<CreatedGroupDto>('/groups', {
      method: 'POST',
      body: JSON.stringify({ name }),
    })
    const { id, name: groupName } = created.group
    remember(created.token, created.group)
    if (created.memberId) {
      memberIds.value = { ...memberIds.value, [created.token]: created.memberId }
    }
    persist()
    return { id, name: groupName, token: created.token, memberId: created.memberId }
  }

  /**
   * Premier groupe, créé depuis l'accueil sans lien : on y entre aussitôt,
   * sous le prénom donné. Renvoie le lien secret à partager.
   */
  async function startGroup(name: string, memberName: string): Promise<DeviceGroup> {
    const created = await api<CreatedGroupDto>('/groups/new', {
      method: 'POST',
      body: JSON.stringify({ name, memberName }),
    })
    const { id, name: groupName } = created.group
    if (token.value && token.value !== created.token) previousToken.value = token.value
    token.value = created.token
    group.value = created.group
    remember(created.token, created.group)
    if (created.memberId) {
      memberIds.value = { ...memberIds.value, [created.token]: created.memberId }
    }
    restored.value = true
    persist()
    return { id, name: groupName, token: created.token, memberId: created.memberId }
  }

  /** Modifie le groupe courant et retient la réponse. */
  async function updateGroup(path: string, method: string, body: object): Promise<GroupDto> {
    const current = token.value
    if (!current) throw new Error('Aucun groupe ouvert.')
    const updated = await api<GroupDto>(path, { method, body: JSON.stringify(body) })
    if (token.value === current) group.value = updated
    remember(current, updated)
    persist()
    return updated
  }

  /** Renomme le groupe courant, pour tout le monde. */
  const renameGroup = (name: string) => updateGroup('/groups/current', 'PATCH', { name })

  /** Libellé privé du groupe courant, vu par la personne courante seulement ; `null` l'enlève. */
  const setGroupLabel = (label: string | null) =>
    updateGroup('/groups/current/label', 'PUT', { label })

  /** Nouveau lien pour le groupe courant : l'ancien ne marche plus, nulle part. */
  async function regenerateLink(): Promise<string> {
    const old = token.value
    if (!old) throw new Error('Aucun groupe ouvert.')
    const { token: fresh } = await api<GroupTokenDto>('/groups/current/token', { method: 'POST' })
    const groups = { ...knownGroups.value }
    const people = { ...memberIds.value }
    const known = groups[old]
    if (known) groups[fresh] = known
    if (people[old]) people[fresh] = people[old]
    delete groups[old]
    delete people[old]
    knownGroups.value = groups
    memberIds.value = people
    token.value = fresh
    persist()
    return fresh
  }

  function chooseMember(id: string) {
    if (!token.value || !group.value?.members.some((m) => m.id === id)) {
      throw new Error('Cette personne ne fait pas partie du groupe.')
    }
    memberIds.value = { ...memberIds.value, [token.value]: id }
    clearLabel()
    persist()
    void loadLabel()
  }

  /** Le libellé est propre à une personne : on l'oublie dès qu'elle change. */
  function clearLabel() {
    const known = token.value ? knownGroups.value[token.value] : undefined
    if (token.value && known) {
      knownGroups.value = {
        ...knownGroups.value,
        [token.value]: { id: known.id, name: known.name },
      }
    }
    if (group.value) group.value = { ...group.value, label: null }
  }

  /** Libellé privé de la personne qui vient d'être choisie. */
  async function loadLabel() {
    const current = token.value
    const person = memberId.value
    try {
      const loaded = await api<GroupDto>('/groups/current')
      if (token.value !== current || memberId.value !== person || !current) return
      group.value = loaded
      remember(current, loaded)
      persist()
    } catch {
      // Pas bloquant : le nom public s'affiche, le libellé reviendra à la prochaine ouverture.
    }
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
    clearLabel()
    persist()
  }

  /**
   * Recharge le groupe retenu au démarrage. Un lien révoqué est retiré de
   * l'appareil et on passe au groupe suivant de l'appareil, s'il y en a un.
   */
  async function restore(): Promise<void> {
    if (restored.value) return
    restored.value = true
    let next = token.value
    while (next) {
      try {
        await openGroup(next)
        if (memberId.value && !member.value) forgetMember()
        return
      } catch (error) {
        // Hors ligne : on garde la session, l'écran affichera l'erreur au prochain appel.
        if (!(error instanceof ApiError && error.status === 404)) return
        forgetGroup(next)
        next = deviceGroups.value[0]?.token ?? null
        token.value = next
        persist()
      }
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
    deviceGroups,
    otherGroups,
    returnGroup,
    openGroup,
    switchGroup,
    forgetGroup,
    createGroup,
    startGroup,
    renameGroup,
    setGroupLabel,
    displayNameOf,
    regenerateLink,
    chooseMember,
    joinAs,
    forgetMember,
    restore,
  }
})
