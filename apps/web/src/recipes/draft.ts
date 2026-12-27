import type { Course, Difficulty, ReplaceableMode } from '@recettes/shared'

/**
 * Brouillon de la recette en cours de création, gardé sur l'appareil (un par
 * groupe) : le texte dans `localStorage`, la photo dans IndexedDB, qui sait
 * stocker un fichier. Si le stockage est bloqué, le formulaire marche sans.
 */
export interface RecipeDraft {
  title: string
  description: string
  course: Course
  servings: number
  prep: string
  cook: string
  rest: string
  difficulty: Difficulty | null
  rows: DraftRow[]
  steps: string[]
  tags: string[]
  customTag: string
  sourceUrl: string
}

/** Les ingrédients sont retenus par identifiant : le catalogue peut changer entre-temps. */
export interface DraftRow {
  ingredientId: string | null
  search: string
  quantity: string
  unit: string
  note: string
  section: string | null
  optional: boolean
  replaceable: ReplaceableMode | null
  substituteIds: string[]
}

export const draftKey = (groupId: string) => `recettes.brouillon.v1.${groupId}`

export function readDraft(groupId: string): RecipeDraft | null {
  try {
    const draft = JSON.parse(localStorage.getItem(draftKey(groupId)) ?? 'null') as RecipeDraft
    const usable =
      Array.isArray(draft?.rows) && Array.isArray(draft.steps) && Array.isArray(draft.tags)
    return usable ? draft : null
  } catch {
    return null
  }
}

/** `null` efface le brouillon. */
export function writeDraft(groupId: string, draft: RecipeDraft | null): void {
  try {
    if (draft) localStorage.setItem(draftKey(groupId), JSON.stringify(draft))
    else localStorage.removeItem(draftKey(groupId))
  } catch {
    // Stockage plein ou bloqué : la saisie reste à l'écran, sans brouillon.
  }
}

const STORE = 'photos'

/** Lance une opération sur les photos de brouillon ; `null` si IndexedDB est indisponible. */
async function withPhotos<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest,
): Promise<T | null> {
  try {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('recettes.brouillon', 1)
      request.onupgradeneeded = () => request.result.createObjectStore(STORE)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    try {
      return await new Promise<T>((resolve, reject) => {
        const transaction = db.transaction(STORE, mode)
        const request = run(transaction.objectStore(STORE))
        transaction.oncomplete = () => resolve(request.result)
        transaction.onabort = () => reject(transaction.error)
      })
    } finally {
      db.close()
    }
  } catch {
    return null
  }
}

export async function readDraftPhoto(groupId: string): Promise<File | null> {
  return (await withPhotos<File | undefined>('readonly', (s) => s.get(groupId))) ?? null
}

/** `null` efface la photo. */
export async function writeDraftPhoto(groupId: string, photo: File | null): Promise<void> {
  await withPhotos('readwrite', (s) => (photo ? s.put(photo, groupId) : s.delete(groupId)))
}
