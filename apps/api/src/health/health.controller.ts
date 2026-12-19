import { Controller, Get, Inject } from '@nestjs/common'
import { sql } from 'drizzle-orm'
import type { HealthDto } from '@recettes/shared'
import { DB } from '../db/database.module.js'
import type { Db } from '../db/database.js'

@Controller('health')
export class HealthController {
  constructor(@Inject(DB) private readonly db: Db) {}

  @Get()
  check(): HealthDto {
    this.db.run(sql`select 1`)
    return { status: 'ok', version: process.env.npm_package_version ?? 'dev' }
  }
}
