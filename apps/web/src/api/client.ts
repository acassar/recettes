import { GROUP_TOKEN_HEADER, MEMBER_ID_HEADER } from '@recettes/shared'
import { holdUpdate } from '@/pwa/update'

/** Identité envoyée avec chaque requête ; tenue à jour par le store de session. */
const credentials: { token: string | null; memberId: string | null } = {
  token: null,
  memberId: null,
}

export function setCredentials(token: string | null, memberId: string | null): void {
  credentials.token = token
  credentials.memberId = memberId
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

/**
 * Appelle l'API (`/api/...`) en JSON, avec le jeton du groupe et le membre courant.
 * Pendant une écriture, le bandeau de mise à jour attend : recharger la couperait,
 * ou perdrait sa réponse (le nouveau lien d'un groupe, par exemple).
 */
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!init.method || init.method === 'GET') return request<T>(path, init)
  const release = holdUpdate()
  try {
    return await request<T>(path, init)
  } finally {
    release()
  }
}

async function request<T>(path: string, init: RequestInit): Promise<T> {
  const headers = new Headers(init.headers)
  // Un FormData (envoi de photo) fixe lui-même son en-tête multipart.
  const isForm = init.body instanceof FormData
  if (init.body !== undefined && !isForm && !headers.has('content-type')) {
    headers.set('content-type', 'application/json')
  }
  if (credentials.token) headers.set(GROUP_TOKEN_HEADER, credentials.token)
  if (credentials.memberId) headers.set(MEMBER_ID_HEADER, credentials.memberId)

  let response: Response
  try {
    response = await fetch(`/api${path}`, { ...init, headers })
  } catch {
    throw new ApiError(0, 'Impossible de joindre le serveur. Vérifie ta connexion.')
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { message?: string | string[] } | null
    const message = Array.isArray(body?.message) ? body.message.join(', ') : body?.message
    throw new ApiError(response.status, message ?? `Erreur ${response.status}`)
  }
  if (response.status === 204) return undefined as T
  return (await response.json()) as T
}
