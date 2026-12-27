import { Module } from '@nestjs/common'
import { GroupsModule } from '../groups/groups.module.js'
import { RestrictedListsController, ShoppingController } from './shopping.controller.js'
import { ShoppingGateway } from './shopping.gateway.js'
import { ShoppingService } from './shopping.service.js'

@Module({
  imports: [GroupsModule],
  controllers: [ShoppingController, RestrictedListsController],
  providers: [ShoppingService, ShoppingGateway],
  exports: [ShoppingService, ShoppingGateway],
})
export class ShoppingModule {}
