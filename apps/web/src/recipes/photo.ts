/** Côté le plus long envoyé au serveur : il recompresse ensuite à 1600 px. */
const MAX_SIDE = 2400
/** En dessous de cette taille, on envoie le fichier tel quel. */
const SMALL_ENOUGH = 1.5 * 1024 * 1024

/**
 * Réduit une photo dans le navigateur avant l'envoi : plus rapide en 4G, et
 * les photos HEIC d'iPhone, que Safari sait lire, arrivent en JPEG. En cas
 * d'échec, on envoie le fichier d'origine et le serveur fait le travail.
 */
export async function shrinkPhoto(file: File): Promise<Blob> {
  const common = ['image/jpeg', 'image/png', 'image/webp'].includes(file.type)
  if (common && file.size <= SMALL_ENOUGH) return file
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.88),
    )
    return blob ?? file
  } catch {
    return file
  }
}
