import { Module } from '@nestjs/common'
import { GroupTokenGuard } from './group-token.guard.js'
import { GroupsController } from './groups.controller.js'
import { GroupsService } from './groups.service.js'
import { NewGroupLimiter } from './new-group-limiter.js'

@Module({
  controllers: [GroupsController],
  providers: [GroupsService, GroupTokenGuard, NewGroupLimiter],
  exports: [GroupsService, GroupTokenGuard],
})
export class GroupsModule {}
