import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common'
import {
  addRecipeToListSchema,
  addShoppingItemSchema,
  updateShoppingItemSchema,
  type AddRecipeToListInput,
  type AddShoppingItemInput,
  type ShoppingListDto,
  type UpdateShoppingItemInput,
} from '@recettes/shared'
import { CurrentGroup, CurrentMemberId, GroupTokenGuard } from '../groups/group-token.guard.js'
import type { GroupRow } from '../groups/groups.service.js'
import { ShoppingGateway } from './shopping.gateway.js'
import { ShoppingService } from './shopping.service.js'

/**
 * Liste de courses en cours du groupe. Chaque modification renvoie la liste
 * complète et la diffuse en temps réel aux autres personnes du groupe.
 */
@Controller('shopping-list')
@UseGuards(GroupTokenGuard)
export class ShoppingController {
  constructor(
    private readonly shopping: ShoppingService,
    private readonly gateway: ShoppingGateway,
  ) {}

  @Get()
  get(@CurrentGroup() group: GroupRow): ShoppingListDto {
    return this.shopping.getList(group.id)
  }

  /** « Ajouter aux courses » depuis une recette (ou changer ses parts). */
  @Post('recipes')
  @HttpCode(200)
  addRecipe(
    @CurrentGroup() group: GroupRow,
    @Body({ schema: addRecipeToListSchema }) body: AddRecipeToListInput,
  ): ShoppingListDto {
    return this.publish(group, this.shopping.addRecipe(group.id, body))
  }

  @Delete('recipes/:recipeId')
  removeRecipe(
    @CurrentGroup() group: GroupRow,
    @Param('recipeId') recipeId: string,
  ): ShoppingListDto {
    return this.publish(group, this.shopping.removeRecipe(group.id, recipeId))
  }

  @Post('items')
  @HttpCode(200)
  addItem(
    @CurrentGroup() group: GroupRow,
    @Body({ schema: addShoppingItemSchema }) body: AddShoppingItemInput,
  ): ShoppingListDto {
    return this.publish(group, this.shopping.addItem(group.id, body.label))
  }

  /** Cocher / décocher, signé par la personne courante. */
  @Patch('items/:itemId')
  updateItem(
    @CurrentGroup() group: GroupRow,
    @CurrentMemberId() memberId: string | undefined,
    @Param('itemId') itemId: string,
    @Body({ schema: updateShoppingItemSchema }) body: UpdateShoppingItemInput,
  ): ShoppingListDto {
    return this.publish(group, this.shopping.setChecked(group.id, itemId, body.checked, memberId))
  }

  @Delete('items/:itemId')
  removeItem(@CurrentGroup() group: GroupRow, @Param('itemId') itemId: string): ShoppingListDto {
    return this.publish(group, this.shopping.removeItem(group.id, itemId))
  }

  /** Vider la liste : l'ancienne est archivée et une nouvelle commence. */
  @Post('clear')
  @HttpCode(200)
  clear(
    @CurrentGroup() group: GroupRow,
    @CurrentMemberId() memberId: string | undefined,
  ): ShoppingListDto {
    return this.publish(group, this.shopping.clear(group.id, memberId))
  }

  private publish(group: GroupRow, list: ShoppingListDto): ShoppingListDto {
    this.gateway.broadcastList(group.id, list)
    return list
  }
}
