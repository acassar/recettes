import { NestFactory } from '@nestjs/core'
import { AppModule } from './app.module.js'
import { setupApp } from './app.setup.js'
import { loadConfig } from './config.js'

const app = setupApp(await NestFactory.create(AppModule))
await app.listen(loadConfig().port)
