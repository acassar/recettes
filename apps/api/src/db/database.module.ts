import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common'
import { loadConfig, type AppConfig } from '../config.js'
import { openReadyDatabase, type Db } from './database.js'

export const DB = Symbol('DB')
export const CONFIG = Symbol('CONFIG')

@Global()
@Module({
  providers: [
    { provide: CONFIG, useFactory: (): AppConfig => loadConfig() },
    {
      provide: DB,
      inject: [CONFIG],
      useFactory: (config: AppConfig): Db => openReadyDatabase(config.dbFile),
    },
  ],
  exports: [DB, CONFIG],
})
export class DatabaseModule implements OnApplicationShutdown {
  constructor(@Inject(DB) private readonly db: Db) {}

  onApplicationShutdown(): void {
    this.db.$client.close()
  }
}
