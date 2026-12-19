/**
 * Données de démonstration : un groupe « Démo » avec trois personnes et une
 * quinzaine de recettes de toutes saisons. Sert à essayer l'app en local
 * (`pnpm demo:seed`) et aux tests e2e. Les ingrédients sont pris dans le
 * catalogue par leur nom.
 */
import { sql } from 'drizzle-orm'
import type { Course, Difficulty } from '@recettes/shared'
import { GroupsService } from '../groups/groups.service.js'
import type { Db } from './database.js'
import {
  favorites,
  ingredients,
  recipeGroups,
  recipeIngredients,
  recipeTags,
  recipes,
  tags,
} from './schema.js'

type Author = 'Adrien' | 'Diane' | 'Mamie'

interface DemoRecipe {
  title: string
  description?: string
  course: Course
  difficulty?: Difficulty
  prep?: number
  cook?: number
  rest?: number
  servings?: number
  by: Author
  favoriteOf?: Author[]
  tags?: string[]
  /** Noms du catalogue ; « ? » en fin de nom : ingrédient facultatif. */
  ingredients: string[]
}

export const DEMO_RECIPES: readonly DemoRecipe[] = [
  {
    title: 'Velouté de potimarron & châtaignes',
    description: 'Doux et réconfortant, prêt en une demi-heure.',
    course: 'entree',
    difficulty: 'facile',
    prep: 15,
    cook: 20,
    by: 'Diane',
    favoriteOf: ['Adrien', 'Diane'],
    tags: ['Réconfort', 'Batch cooking'],
    ingredients: ['Potimarron', 'Châtaigne', 'Oignon', 'Crème fraîche?', 'Bouillon de légumes'],
  },
  {
    title: 'Gratin de poireaux au comté',
    course: 'plat',
    difficulty: 'facile',
    prep: 20,
    cook: 30,
    by: 'Diane',
    favoriteOf: ['Adrien'],
    tags: ['Réconfort'],
    ingredients: ['Poireau', 'Comté', 'Lait', 'Beurre', 'Farine', 'Muscade'],
  },
  {
    title: 'Salade de kale, pomme & noix',
    course: 'entree',
    difficulty: 'facile',
    prep: 15,
    by: 'Adrien',
    tags: ['Sans four'],
    ingredients: ['Chou kale', 'Pomme', 'Noix', "Huile d'olive", 'Citron'],
  },
  {
    title: 'Pot-au-feu de Mamie',
    description: 'Le plat du dimanche, avec beaucoup de légumes.',
    course: 'plat',
    difficulty: 'moyen',
    prep: 30,
    cook: 180,
    servings: 6,
    by: 'Mamie',
    favoriteOf: ['Diane', 'Adrien'],
    tags: ['Plat unique', 'Pour recevoir'],
    ingredients: ['Bœuf', 'Poireau', 'Navet', 'Carotte', 'Céleri-rave', 'Oignon', 'Laurier'],
  },
  {
    title: 'Endives au jambon',
    course: 'plat',
    difficulty: 'facile',
    prep: 15,
    cook: 30,
    by: 'Mamie',
    tags: ['Pour les enfants'],
    ingredients: ['Endive', 'Jambon', 'Lait', 'Beurre', 'Farine', 'Gruyère râpé'],
  },
  {
    title: 'Curry de patate douce & pois chiches',
    course: 'plat',
    difficulty: 'facile',
    prep: 15,
    cook: 25,
    by: 'Adrien',
    favoriteOf: ['Diane'],
    tags: ['Plat unique', 'Batch cooking', 'Sans gluten'],
    ingredients: ['Patate douce', 'Pois chiches', 'Lait de coco', 'Curry', 'Oignon', 'Coriandre?'],
  },
  {
    title: 'Fondue de poireaux, œuf mollet',
    course: 'plat',
    difficulty: 'facile',
    prep: 10,
    cook: 15,
    by: 'Adrien',
    ingredients: ['Poireau', 'Œuf', 'Crème fraîche', 'Beurre'],
  },
  {
    title: 'Tarte aux pommes de Mamie',
    course: 'dessert',
    difficulty: 'facile',
    prep: 20,
    cook: 35,
    servings: 8,
    by: 'Mamie',
    favoriteOf: ['Diane'],
    tags: ['Pour recevoir'],
    ingredients: ['Pomme', 'Pâte brisée', 'Sucre', 'Beurre', 'Cannelle?'],
  },
  {
    title: 'Clafoutis aux cerises',
    course: 'dessert',
    difficulty: 'facile',
    prep: 15,
    cook: 40,
    servings: 6,
    by: 'Diane',
    ingredients: ['Cerise', 'Œuf', 'Lait', 'Farine', 'Sucre'],
  },
  {
    title: 'Ratatouille',
    course: 'accompagnement',
    difficulty: 'moyen',
    prep: 30,
    cook: 60,
    by: 'Diane',
    tags: ['Batch cooking'],
    ingredients: ['Tomate', 'Courgette', 'Aubergine', 'Poivron', 'Oignon', 'Ail', "Huile d'olive"],
  },
  {
    title: 'Risotto aux asperges',
    course: 'plat',
    difficulty: 'moyen',
    prep: 10,
    cook: 25,
    by: 'Adrien',
    ingredients: ['Asperge', 'Riz', 'Parmesan', 'Vin blanc', 'Bouillon de légumes', 'Échalote'],
  },
  {
    title: 'Saumon en papillote',
    course: 'plat',
    difficulty: 'facile',
    prep: 10,
    cook: 20,
    by: 'Diane',
    tags: ['Sans gluten'],
    ingredients: ['Saumon', 'Citron', 'Aneth?', "Huile d'olive"],
  },
  {
    title: 'Pâtes au pesto',
    course: 'plat',
    difficulty: 'facile',
    prep: 5,
    cook: 10,
    by: 'Adrien',
    favoriteOf: ['Adrien'],
    tags: ['Pour les enfants', 'Sans four'],
    ingredients: ['Pâtes', 'Parmesan', 'Basilic', "Huile d'olive", 'Ail'],
  },
  {
    title: 'Dal de lentilles corail',
    course: 'plat',
    difficulty: 'facile',
    prep: 10,
    cook: 25,
    by: 'Diane',
    tags: ['Batch cooking', 'Sans lactose'],
    ingredients: [
      'Lentilles corail',
      'Lait de coco',
      'Tomates pelées en conserve',
      'Cumin',
      'Gingembre',
    ],
  },
  {
    title: 'Mousse au chocolat',
    course: 'dessert',
    difficulty: 'moyen',
    prep: 20,
    rest: 180,
    servings: 6,
    by: 'Mamie',
    favoriteOf: ['Adrien', 'Diane'],
    tags: ['Pour recevoir'],
    ingredients: ['Chocolat noir', 'Œuf', 'Sucre'],
  },
]

/** Crée le groupe de démonstration et ses recettes. Renvoie le groupe créé. */
export function seedDemo(db: Db, groupName = 'Démo') {
  const catalog = new Map(
    db
      .select({ id: ingredients.id, name: ingredients.name })
      .from(ingredients)
      .all()
      .map((i) => [i.name.toLowerCase(), i.id]),
  )

  // Tout vérifier avant d'écrire quoi que ce soit : pas de groupe orphelin.
  const missing = DEMO_RECIPES.flatMap((r) => r.ingredients)
    .map((raw) => raw.replace(/\?$/, ''))
    .filter((name) => !catalog.has(name.toLowerCase()))
  if (missing.length) {
    throw new Error(`Ingrédients absents du catalogue : ${[...new Set(missing)].join(', ')}`)
  }

  const groupsService = new GroupsService(db)
  const group = groupsService.createGroup(groupName)
  const memberIds = Object.fromEntries(
    (['Adrien', 'Diane', 'Mamie'] as const).map((name) => [
      name,
      groupsService.addMember(group, name).id,
    ]),
  ) as Record<Author, string>

  db.transaction((tx) => {
    DEMO_RECIPES.forEach((demo, index) => {
      const recipe = tx
        .insert(recipes)
        .values({
          title: demo.title,
          description: demo.description ?? null,
          course: demo.course,
          difficulty: demo.difficulty ?? null,
          prepMinutes: demo.prep ?? null,
          cookMinutes: demo.cook ?? null,
          restMinutes: demo.rest ?? null,
          servings: demo.servings ?? 4,
          steps: ['Préparer les ingrédients.', 'Cuisiner.', 'Servir.'],
          ownerGroupId: group.id,
          createdByMemberId: memberIds[demo.by],
          // Dates étalées pour que le tri « plus récentes » ait du sens.
          createdAt: new Date(Date.now() - (DEMO_RECIPES.length - index) * 86_400_000),
        })
        .returning()
        .get()
      tx.insert(recipeGroups)
        .values({ recipeId: recipe.id, groupId: group.id, addedByMemberId: memberIds[demo.by] })
        .run()

      let position = 0
      for (const raw of demo.ingredients) {
        const optional = raw.endsWith('?')
        const ingredientId = catalog.get(raw.replace(/\?$/, '').toLowerCase())
        if (!ingredientId) continue // Impossible : vérifié plus haut.
        tx.insert(recipeIngredients)
          .values({ recipeId: recipe.id, ingredientId, position: position++, optional })
          .run()
      }

      for (const name of demo.tags ?? []) {
        tx.insert(tags).values({ name }).onConflictDoNothing().run()
        const tag = tx
          .select()
          .from(tags)
          .where(sql`lower(${tags.name}) = lower(${name})`)
          .get()
        if (tag) tx.insert(recipeTags).values({ recipeId: recipe.id, tagId: tag.id }).run()
      }

      for (const who of demo.favoriteOf ?? []) {
        tx.insert(favorites).values({ memberId: memberIds[who], recipeId: recipe.id }).run()
      }
    })
  })

  return group
}
