import { type INestApplication, StandardSchemaValidationPipe } from '@nestjs/common'

/** Réglages communs à l'app réelle et aux tests e2e. */
export function setupApp(app: INestApplication): INestApplication {
  app.setGlobalPrefix('api')
  // L'API tourne derrière Caddy (réseau Docker privé) : l'adresse du visiteur
  // est lue dans X-Forwarded-For, posé par Caddy, pour limiter la création de
  // groupes par adresse. Un en-tête venant d'ailleurs est ignoré.
  const express = app.getHttpAdapter().getInstance() as { set(key: string, value: unknown): void }
  express.set('trust proxy', 'loopback, uniquelocal')
  app.useGlobalPipes(new StandardSchemaValidationPipe())
  app.enableShutdownHooks()
  return app
}
