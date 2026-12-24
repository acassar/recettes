import { Module } from '@nestjs/common'
import { GroupsModule } from '../groups/groups.module.js'
import { ShoppingModule } from '../shopping/shopping.module.js'
import { IngredientsController } from './ingredients.controller.js'
import { IngredientsService } from './ingredients.service.js'

@Module({
  imports: [GroupsModule, ShoppingModule],
  controllers: [IngredientsController],
  providers: [IngredientsService],
})
export class IngredientsModule {}
