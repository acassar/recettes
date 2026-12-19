import { Module } from '@nestjs/common'
import { GroupsModule } from '../groups/groups.module.js'
import { SearchController } from './search.controller.js'
import { SearchService } from './search.service.js'

@Module({ imports: [GroupsModule], controllers: [SearchController], providers: [SearchService] })
export class SearchModule {}
