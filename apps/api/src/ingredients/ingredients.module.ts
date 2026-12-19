import { Module } from '@nestjs/common'
import { GroupsModule } from '../groups/groups.module.js'
import { IngredientsController } from './ingredients.controller.js'

@Module({ imports: [GroupsModule], controllers: [IngredientsController] })
export class IngredientsModule {}
