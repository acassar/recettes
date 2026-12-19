import { Module } from '@nestjs/common'
import { GroupsModule } from '../groups/groups.module.js'
import { PhotosController } from '../photos/photos.controller.js'
import { PhotosService } from '../photos/photos.service.js'
import { RecipesController } from './recipes.controller.js'
import { RecipesService } from './recipes.service.js'

@Module({
  imports: [GroupsModule],
  controllers: [RecipesController, PhotosController],
  providers: [RecipesService, PhotosService],
  exports: [RecipesService, PhotosService],
})
export class RecipesModule {}
