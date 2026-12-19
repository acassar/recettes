import { Module } from '@nestjs/common'
import { GroupTokenGuard } from './group-token.guard.js'
import { GroupsController } from './groups.controller.js'
import { GroupsService } from './groups.service.js'

@Module({
  controllers: [GroupsController],
  providers: [GroupsService, GroupTokenGuard],
  exports: [GroupsService, GroupTokenGuard],
})
export class GroupsModule {}
