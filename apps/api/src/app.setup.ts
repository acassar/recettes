import { type INestApplication, StandardSchemaValidationPipe } from '@nestjs/common'

/** Réglages communs à l'app réelle et aux tests e2e. */
export function setupApp(app: INestApplication): INestApplication {
  app.setGlobalPrefix('api')
  app.useGlobalPipes(new StandardSchemaValidationPipe())
  app.enableShutdownHooks()
  return app
}
