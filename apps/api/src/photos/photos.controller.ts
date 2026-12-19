import { createReadStream, existsSync } from 'node:fs'
import { Controller, Get, Header, NotFoundException, Param, StreamableFile } from '@nestjs/common'
import { PHOTO_FILE_PATTERN, PhotosService } from './photos.service.js'

/**
 * Sert les photos. Une balise `<img>` ne peut pas envoyer le jeton du groupe :
 * l'adresse elle-même fait office de secret (UUID aléatoire, nouveau nom à
 * chaque envoi), comme le lien du groupe. D'où aussi le cache « immuable ».
 */
@Controller('photos')
export class PhotosController {
  constructor(private readonly photos: PhotosService) {}

  @Get(':file')
  @Header('Content-Type', 'image/webp')
  @Header('Cache-Control', 'public, max-age=31536000, immutable')
  @Header('X-Content-Type-Options', 'nosniff')
  get(@Param('file') file: string): StreamableFile {
    const path = PHOTO_FILE_PATTERN.test(file) ? this.photos.path(file) : null
    if (!path || !existsSync(path)) throw new NotFoundException('Photo introuvable.')
    return new StreamableFile(createReadStream(path))
  }
}
