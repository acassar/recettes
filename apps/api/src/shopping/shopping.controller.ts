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
  createParamDecorator,
  type ExecutionContext,
} from '@nestjs/common'
import {
  addRecipeToListSchema,
  addShoppingItemSchema,
  createRestrictedListSchema,
  SHOPPING_LIST_PARAM,
  updateShoppingItemSchema,
  type AddRecipeToListInput,
  type AddShoppingItemInput,
  type CreateRestrictedListInput,
  type RestrictedListDto,
  type ShoppingListDto,
  type UpdateShoppingItemInput,
} from '@recettes/shared'
import {
  CurrentGroup,
  CurrentMemberId,
  GroupTokenGuard,
  type GroupRequest,
} from '../groups/group-token.guard.js'
import type { GroupRow } from '../groups/groups.service.js'
import { ShoppingGateway } from './shopping.gateway.js'
import { ShoppingService, type ListTarget } from './shopping.service.js'

/** Liste visée : celle du groupe, ou la liste restreinte `?list=<id>`. */
const Target = createParamDecorator((_: unknown, ctx: ExecutionContext): ListTarget => {
  const req = ctx.switchToHttp().getRequest<GroupRequest>()
  const listId = req.query[SHOPPING_LIST_PARAM]
  return {
    groupId: req.group.id,
    memberId: req.memberId,
    // Paramètre répété ou vide : une liste inconnue, jamais celle du groupe par erreur.
    listId: listId === undefined || typeof listId === 'string' ? listId : '',
  }
})

/**
 * Contenu d'une liste de courses en cours. Chaque modification renvoie la liste
 * complète et la diffuse en temps réel aux autres personnes de la liste.
 */
@Controller('shopping-list')
@UseGuards(GroupTokenGuard)
export class ShoppingController {
  constructor(
    private readonly shopping: ShoppingService,
    private readonly gateway: ShoppingGateway,
  ) {}

  @Get()
  get(@Target() target: ListTarget): ShoppingListDto {
    return this.shopping.getList(target)
  }

  /** « Ajouter aux courses » depuis une recette (ou changer ses parts). */
  @Post('recipes')
  @HttpCode(200)
  addRecipe(
    @Target() target: ListTarget,
    @Body({ schema: addRecipeToListSchema }) body: AddRecipeToListInput,
  ): ShoppingListDto {
    return this.publish(target, this.shopping.addRecipe(target, body))
  }

  @Delete('recipes/:recipeId')
  removeRecipe(@Target() target: ListTarget, @Param('recipeId') recipeId: string): ShoppingListDto {
    return this.publish(target, this.shopping.removeRecipe(target, recipeId))
  }

  @Post('items')
  @HttpCode(200)
  addItem(
    @Target() target: ListTarget,
    @Body({ schema: addShoppingItemSchema }) body: AddShoppingItemInput,
  ): ShoppingListDto {
    return this.publish(target, this.shopping.addItem(target, body.label))
  }

  /** Cocher / décocher, signé par la personne courante. */
  @Patch('items/:itemId')
  updateItem(
    @Target() target: ListTarget,
    @Param('itemId') itemId: string,
    @Body({ schema: updateShoppingItemSchema }) body: UpdateShoppingItemInput,
  ): ShoppingListDto {
    return this.publish(target, this.shopping.setChecked(target, itemId, body.checked))
  }

  @Delete('items/:itemId')
  removeItem(@Target() target: ListTarget, @Param('itemId') itemId: string): ShoppingListDto {
    return this.publish(target, this.shopping.removeItem(target, itemId))
  }

  /** Vider la liste : son contenu est archivé et une nouvelle commence. */
  @Post('clear')
  @HttpCode(200)
  clear(@Target() target: ListTarget): ShoppingListDto {
    return this.publish(target, this.shopping.clear(target))
  }

  private publish(target: ListTarget, list: ShoppingListDto): ShoppingListDto {
    this.gateway.broadcastList(target.groupId, list)
    return list
  }
}

/** Listes restreintes à quelques personnes du groupe, visibles d'elles seules. */
@Controller('shopping-lists')
@UseGuards(GroupTokenGuard)
export class RestrictedListsController {
  constructor(
    private readonly shopping: ShoppingService,
    private readonly gateway: ShoppingGateway,
  ) {}

  @Get()
  list(
    @CurrentGroup() group: GroupRow,
    @CurrentMemberId() memberId: string | undefined,
  ): RestrictedListDto[] {
    return this.shopping.restrictedLists(group.id, memberId)
  }

  /** Ouvre une liste avec ces personnes, ou rend celle qu'elles ont déjà. */
  @Post()
  @HttpCode(200)
  create(
    @CurrentGroup() group: GroupRow,
    @CurrentMemberId() memberId: string | undefined,
    @Body({ schema: createRestrictedListSchema }) body: CreateRestrictedListInput,
  ): ShoppingListDto {
    return this.shopping.createRestricted(group.id, memberId, body.memberIds)
  }

  @Delete(':listId')
  @HttpCode(204)
  remove(
    @CurrentGroup() group: GroupRow,
    @CurrentMemberId() memberId: string | undefined,
    @Param('listId') listId: string,
  ): void {
    this.shopping.closeRestricted(group.id, memberId, listId)
    this.gateway.closeList(listId)
  }
}
