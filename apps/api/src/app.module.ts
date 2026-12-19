import { Module } from '@nestjs/common'
import { DatabaseModule } from './db/database.module.js'
import { GroupsModule } from './groups/groups.module.js'
import { HealthController } from './health/health.controller.js'
import { IngredientsModule } from './ingredients/ingredients.module.js'
import { RecipesModule } from './recipes/recipes.module.js'
import { SearchModule } from './search/search.module.js'
import { SharingModule } from './sharing/sharing.module.js'
import { ShoppingModule } from './shopping/shopping.module.js'

/**
 * Module racine. Les modules à venir (recettes, photos, recherche, courses en
 * temps réel) s'ajoutent ici ; chacun protège ses routes avec `GroupTokenGuard`.
 */
@Module({
  imports: [
    DatabaseModule,
    GroupsModule,
    IngredientsModule,
    RecipesModule,
    SearchModule,
    SharingModule,
    ShoppingModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
