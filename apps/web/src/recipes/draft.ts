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

/**
 * `null` efface le brouillon. Renvoie `false` si rien n'a pu être gardé
 * (stockage plein ou bloqué) : l'ancienne version est alors retirée.
 */
export function writeDraft(groupId: string, draft: RecipeDraft | null): boolean {
  try {
    if (draft) localStorage.setItem(draftKey(groupId), JSON.stringify(draft))
    else localStorage.removeItem(draftKey(groupId))
    return true
  } catch {
    if (draft) writeDraft(groupId, null)
    return false
  }
}

const STORE = 'photos'

/** Lance une opération sur les photos de brouillon ; échoue si IndexedDB est indisponible. */
async function withPhotos<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest,
): Promise<T> {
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
}

export async function readDraftPhoto(groupId: string): Promise<File | null> {
  try {
    return (await withPhotos<File | undefined>('readonly', (s) => s.get(groupId))) ?? null
  } catch {
    return null
  }
}

/** Comme `writeDraft`, pour la photo. */
export async function writeDraftPhoto(groupId: string, photo: File | null): Promise<boolean> {
  try {
    await withPhotos('readwrite', (s) => (photo ? s.put(photo, groupId) : s.delete(groupId)))
    return true
  } catch {
    if (photo) await writeDraftPhoto(groupId, null)
    return false
  }
}

/** Enregistrements en cours, par groupe : on peut quitter le formulaire avant la réponse. */
const pendingSaves = new Map<string, Promise<void>>()

/** Signale que le brouillon est en cours d'enregistrement ; renvoie de quoi signaler la fin. */
export function startDraftSave(groupId: string): () => void {
  let finish = () => {}
  const pending = new Promise<void>((resolve) => (finish = resolve))
  pendingSaves.set(groupId, pending)
  return () => {
    if (pendingSaves.get(groupId) === pending) pendingSaves.delete(groupId)
    finish()
  }
}

/** À attendre avant de reprendre un brouillon, pour ne pas créer deux fois la même recette. */
export const draftSaveSettled = (groupId: string) => pendingSaves.get(groupId) ?? Promise.resolve()
