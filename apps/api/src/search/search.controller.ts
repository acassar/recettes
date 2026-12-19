import { Controller, Get, UseGuards } from '@nestjs/common'
import type { RecipeSummaryDto } from '@recettes/shared'
import { CurrentGroup, GroupTokenGuard } from '../groups/group-token.guard.js'
import type { GroupRow } from '../groups/groups.service.js'
import { SearchService } from './search.service.js'

@Controller('search')
@UseGuards(GroupTokenGuard)
export class SearchController {
  constructor(private readonly search: SearchService) {}

  /**
   * Toutes les recettes du groupe en résumé (quelques dizaines) : l'accueil et
   * la recherche filtrent localement, avec `searchRecipes()` de `@recettes/shared`.
   */
  @Get('recipes')
  recipes(@CurrentGroup() group: GroupRow): RecipeSummaryDto[] {
    return this.search.listSummaries(group.id)
  }
}
