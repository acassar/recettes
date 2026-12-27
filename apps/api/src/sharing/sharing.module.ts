import { Module } from '@nestjs/common'
import { GroupsModule } from '../groups/groups.module.js'
import { ShoppingModule } from '../shopping/shopping.module.js'
import { SharingController } from './sharing.controller.js'
import { SharingService } from './sharing.service.js'

@Module({
  imports: [GroupsModule, ShoppingModule],
  controllers: [SharingController],
  providers: [SharingService],
})
export class SharingModule {}
