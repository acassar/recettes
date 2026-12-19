import { randomUUID } from 'node:crypto'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { BadRequestException, Inject, Injectable, Logger } from '@nestjs/common'
import sharp from 'sharp'
import { CONFIG } from '../db/database.module.js'
import type { AppConfig } from '../config.js'

/** Nom d'un fichier de photo : un UUID, impossible à deviner. */
export const PHOTO_FILE_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$/

/** Côté le plus long d'une photo enregistrée : assez pour un écran de téléphone en haute densité. */
export const PHOTO_MAX_SIDE = 1600

/**
 * Photos des recettes, compressées à l'envoi : orientées selon l'EXIF,
 * réduites à 1600 px, converties en WebP, sans métadonnées (pas de position
 * GPS). Une photo de téléphone de 4 Mo pèse ensuite 150 à 300 Ko.
 */
@Injectable()
export class PhotosService {
  private readonly logger = new Logger(PhotosService.name)

  constructor(@Inject(CONFIG) private readonly config: AppConfig) {}

  async compress(input: Buffer): Promise<Buffer> {
    try {
      return await sharp(input, { failOn: 'error', limitInputPixels: 100_000_000 })
        .rotate()
        .resize(PHOTO_MAX_SIDE, PHOTO_MAX_SIDE, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 78 })
        .toBuffer()
    } catch {
      throw new BadRequestException(
        "Cette image n'a pas pu être lue. Essaie avec une photo en JPEG, PNG ou WebP.",
      )
    }
  }

  /** Compresse et enregistre ; renvoie le nom du fichier. */
  async save(input: Buffer): Promise<string> {
    const output = await this.compress(input)
    const file = `${randomUUID()}.webp`
    await mkdir(this.config.photosDir, { recursive: true })
    await writeFile(join(this.config.photosDir, file), output)
    return file
  }

  async remove(file: string | null): Promise<void> {
    if (!file || !PHOTO_FILE_PATTERN.test(file)) return
    try {
      await rm(join(this.config.photosDir, file), { force: true })
    } catch (error) {
      this.logger.warn(`Photo ${file} non supprimée : ${String(error)}`)
    }
  }

  path(file: string): string {
    return join(this.config.photosDir, file)
  }
}
