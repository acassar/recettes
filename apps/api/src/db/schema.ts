/**
 * Modèle de données (SQLite, via Drizzle).
 *
 * Vue d'ensemble :
 *  - groups           : un groupe (« Maison », « Club ») et son lien secret.
 *  - members          : les personnes d'un groupe, simple prénom, sans compte.
 *  - ingredients      : catalogue commun d'ingrédients (rayon, régime, saison).
 *  - seeded_ingredients : noms du catalogue de départ déjà insérés.
 *  - recipes          : une recette. Elle existe une seule fois, même si elle
 *                       est partagée entre plusieurs groupes.
 *  - recipe_groups    : dans quels groupes une recette apparaît (partage =
 *                       même entité ; une copie est une nouvelle recette avec
 *                       `copiedFromRecipeId`).
 *  - recipe_ingredients, recipe_tags, tags, favorites, recipe_notes (notes du
 *    groupe).
 *  - shopping_lists, shopping_list_recipes, shopping_list_items,
 *    shopping_list_item_recipes : les listes
 *    de courses d'un groupe, cochées à plusieurs en temps réel.
 *
 * Conventions : identifiants UUID (texte), dates en millisecondes (entier),
 * mois de saison en masque binaire (voir `@recettes/shared`).
 */
import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import {
  type AnySQLiteColumn,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core'
import {
  COURSES,
  DIETS,
  DIFFICULTIES,
  INGREDIENT_CATEGORIES,
  REPLACEABLE_MODES,
} from '@recettes/shared'

const id = () =>
  text('id')
    .primaryKey()
    .$defaultFn(() => randomUUID())

const createdAt = () =>
  integer('created_at', { mode: 'timestamp_ms' })
    .notNull()
    .default(sql`(unixepoch('subsec') * 1000)`)

export const groups = sqliteTable('groups', {
  id: id(),
  /** Nom public : liens, invitations et tout ce qui se voit hors du groupe. */
  name: text('name').notNull(),
  /** Nom privé, vu par toutes les personnes du groupe à la place du nom public. */
  privateName: text('private_name'),
  /** Jeton secret du lien d'invitation `/g/<token>`. Le régénérer coupe l'accès. */
  token: text('token').notNull().unique(),
  createdAt: createdAt(),
})

export const members = sqliteTable(
  'members',
  {
    id: id(),
    groupId: text('group_id')
      .notNull()
      .references(() => groups.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    color: text('color').notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('members_group_name_unique').on(t.groupId, sql`lower(${t.name})`)],
)

export const ingredients = sqliteTable(
  'ingredients',
  {
    id: id(),
    name: text('name').notNull(),
    category: text('category', { enum: INGREDIENT_CATEGORIES }).notNull(),
    diet: text('diet', { enum: DIETS }).notNull(),
    /** Masque des mois de saison (bit 0 = janvier). `null` : pas de saison. */
    seasonMask: integer('season_mask'),
    /** Icône : petit SVG validé par `illustrationInputSchema`. `null` : pas encore dessinée. */
    illustration: text('illustration'),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('ingredients_name_unique').on(sql`lower(${t.name})`)],
)

/**
 * Noms du catalogue de départ déjà insérés une fois. Sans cette trace, un
 * ingrédient renommé ou supprimé depuis l'écran Catalogue reviendrait sous son
 * nom d'origine au redémarrage de l'API.
 */
export const seededIngredients = sqliteTable('seeded_ingredients', {
  name: text('name').primaryKey(),
  /** Son dessin de départ a été posé une fois : retiré depuis, il ne revient pas. */
  illustrated: integer('illustrated', { mode: 'boolean' }).notNull().default(false),
})

export const recipes = sqliteTable(
  'recipes',
  {
    id: id(),
    title: text('title').notNull(),
    description: text('description'),
    servings: integer('servings').notNull().default(4),
    prepMinutes: integer('prep_minutes'),
    cookMinutes: integer('cook_minutes'),
    restMinutes: integer('rest_minutes'),
    course: text('course', { enum: COURSES }).notNull().default('plat'),
    difficulty: text('difficulty', { enum: DIFFICULTIES }),
    /** Étapes, dans l'ordre. */
    steps: text('steps', { mode: 'json' })
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'`),
    notes: text('notes'),
    sourceUrl: text('source_url'),
    /** Chemin de la photo compressée, relatif au dossier des photos. */
    photoPath: text('photo_path'),
    /**
     * Groupe qui possède la recette : celui où elle a été créée, ou celui qui en
     * a hérité quand ce dernier l'a supprimée chez lui (les autres la voient « liée »).
     */
    ownerGroupId: text('owner_group_id')
      .notNull()
      .references(() => groups.id, { onDelete: 'cascade' }),
    /** Recette d'origine quand celle-ci en est une copie indépendante. */
    copiedFromRecipeId: text('copied_from_recipe_id').references(
      (): AnySQLiteColumn => recipes.id,
      { onDelete: 'set null' },
    ),
    createdByMemberId: text('created_by_member_id').references(() => members.id, {
      onDelete: 'set null',
    }),
    updatedByMemberId: text('updated_by_member_id').references(() => members.id, {
      onDelete: 'set null',
    }),
    createdAt: createdAt(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .notNull()
      .default(sql`(unixepoch('subsec') * 1000)`)
      .$onUpdateFn(() => new Date()),
    /** Corbeille : une recette supprimée reste récupérable (tout le monde peut modifier). */
    deletedAt: integer('deleted_at', { mode: 'timestamp_ms' }),
  },
  (t) => [index('recipes_owner_group_idx').on(t.ownerGroupId)],
)

export const recipeGroups = sqliteTable(
  'recipe_groups',
  {
    recipeId: text('recipe_id')
      .notNull()
      .references(() => recipes.id, { onDelete: 'cascade' }),
    groupId: text('group_id')
      .notNull()
      .references(() => groups.id, { onDelete: 'cascade' }),
    addedByMemberId: text('added_by_member_id').references(() => members.id, {
      onDelete: 'set null',
    }),
    /** Nom de la recette propre à ce groupe ; `null` : titre commun (`recipes.title`). */
    title: text('title'),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.recipeId, t.groupId] }),
    index('recipe_groups_group_idx').on(t.groupId),
  ],
)

export const recipeIngredients = sqliteTable(
  'recipe_ingredients',
  {
    id: id(),
    recipeId: text('recipe_id')
      .notNull()
      .references(() => recipes.id, { onDelete: 'cascade' }),
    /** Ingrédient du catalogue, ou `null` pour un ingrédient hors catalogue (voir `name`). */
    ingredientId: text('ingredient_id').references(() => ingredients.id, { onDelete: 'restrict' }),
    /**
     * Nom saisi librement quand l'ingrédient n'est pas au catalogue : pas de
     * rayon dans les courses, ne compte ni pour la saison ni pour le régime.
     */
    name: text('name'),
    position: integer('position').notNull(),
    quantity: real('quantity'),
    unit: text('unit'),
    /** Précision libre : « en dés », « bien mûres »… */
    note: text('note'),
    /** Sous-partie de la recette : « Pour la pâte »… */
    section: text('section'),
    optional: integer('optional', { mode: 'boolean' }).notNull().default(false),
    /**
     * Remplaçable hors saison : `saison` (« ou tout autre légume de saison »)
     * ou `liste` (remplaçants choisis dans `substitute_ids`). `null` :
     * indispensable. Calcul : `recipeSeasonMask()` dans `@recettes/shared`.
     */
    replaceable: text('replaceable', { enum: REPLACEABLE_MODES }),
    /** Identifiants d'ingrédients du catalogue (mode `liste`), dans l'ordre. */
    substituteIds: text('substitute_ids', { mode: 'json' })
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'`),
  },
  (t) => [
    index('recipe_ingredients_recipe_idx').on(t.recipeId),
    index('recipe_ingredients_ingredient_idx').on(t.ingredientId),
  ],
)

/** Notes du groupe sur une recette : astuces, variantes, « testée avec… ». */
export const recipeNotes = sqliteTable(
  'recipe_notes',
  {
    id: id(),
    recipeId: text('recipe_id')
      .notNull()
      .references(() => recipes.id, { onDelete: 'cascade' }),
    memberId: text('member_id').references(() => members.id, { onDelete: 'set null' }),
    text: text('text').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('recipe_notes_recipe_idx').on(t.recipeId)],
)

export const tags = sqliteTable(
  'tags',
  {
    id: id(),
    name: text('name').notNull(),
  },
  (t) => [uniqueIndex('tags_name_unique').on(sql`lower(${t.name})`)],
)

export const recipeTags = sqliteTable(
  'recipe_tags',
  {
    recipeId: text('recipe_id')
      .notNull()
      .references(() => recipes.id, { onDelete: 'cascade' }),
    tagId: text('tag_id')
      .notNull()
      .references(() => tags.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.recipeId, t.tagId] })],
)

export const favorites = sqliteTable(
  'favorites',
  {
    memberId: text('member_id')
      .notNull()
      .references(() => members.id, { onDelete: 'cascade' }),
    recipeId: text('recipe_id')
      .notNull()
      .references(() => recipes.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.memberId, t.recipeId] })],
)

export const shoppingLists = sqliteTable(
  'shopping_lists',
  {
    id: id(),
    groupId: text('group_id')
      .notNull()
      .references(() => groups.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /** Réservée aux personnes de `shopping_list_members`, sinon à tout le groupe. */
    restricted: integer('restricted', { mode: 'boolean' }).notNull().default(false),
    createdByMemberId: text('created_by_member_id').references(() => members.id, {
      onDelete: 'set null',
    }),
    createdAt: createdAt(),
    /** Liste terminée : masquée mais conservée. */
    archivedAt: integer('archived_at', { mode: 'timestamp_ms' }),
  },
  (t) => [index('shopping_lists_group_idx').on(t.groupId)],
)

/** Personnes d'une liste de courses restreinte. */
export const shoppingListMembers = sqliteTable(
  'shopping_list_members',
  {
    listId: text('list_id')
      .notNull()
      .references(() => shoppingLists.id, { onDelete: 'cascade' }),
    memberId: text('member_id')
      .notNull()
      .references(() => members.id, { onDelete: 'cascade' }),
  },
  (t) => [
    primaryKey({ columns: [t.listId, t.memberId] }),
    index('shopping_list_members_member_idx').on(t.memberId),
  ],
)

export const shoppingListRecipes = sqliteTable(
  'shopping_list_recipes',
  {
    listId: text('list_id')
      .notNull()
      .references(() => shoppingLists.id, { onDelete: 'cascade' }),
    recipeId: text('recipe_id')
      .notNull()
      .references(() => recipes.id, { onDelete: 'cascade' }),
    /** Nombre de parts voulu : les quantités sont mises à l'échelle. */
    servings: integer('servings').notNull(),
  },
  (t) => [primaryKey({ columns: [t.listId, t.recipeId] })],
)

export const shoppingListItems = sqliteTable(
  'shopping_list_items',
  {
    id: id(),
    listId: text('list_id')
      .notNull()
      .references(() => shoppingLists.id, { onDelete: 'cascade' }),
    /** Ingrédient du catalogue, ou `null` pour une ligne libre (« sacs poubelle »). */
    ingredientId: text('ingredient_id').references(() => ingredients.id, {
      onDelete: 'set null',
    }),
    label: text('label').notNull(),
    quantity: real('quantity'),
    unit: text('unit'),
    /** Rayon, pour trier la liste dans l'ordre du magasin. */
    category: text('category', { enum: INGREDIENT_CATEGORIES }).notNull().default('autre'),
    position: integer('position').notNull(),
    checked: integer('checked', { mode: 'boolean' }).notNull().default(false),
    checkedByMemberId: text('checked_by_member_id').references(() => members.id, {
      onDelete: 'set null',
    }),
    checkedAt: integer('checked_at', { mode: 'timestamp_ms' }),
    createdAt: createdAt(),
  },
  (t) => [index('shopping_list_items_list_idx').on(t.listId)],
)

/**
 * Part d'une ligne de courses apportée par une recette de la liste. Sert à
 * afficher « Velouté, Gratin » sous la ligne et à retirer la bonne quantité
 * quand on enlève une recette. Une ligne sans part est un article libre.
 */
export const shoppingListItemRecipes = sqliteTable(
  'shopping_list_item_recipes',
  {
    itemId: text('item_id')
      .notNull()
      .references(() => shoppingListItems.id, { onDelete: 'cascade' }),
    recipeId: text('recipe_id')
      .notNull()
      .references(() => recipes.id, { onDelete: 'cascade' }),
    /** Quantité déjà mise à l'échelle des parts voulues. */
    quantity: real('quantity'),
  },
  (t) => [
    primaryKey({ columns: [t.itemId, t.recipeId] }),
    index('shopping_list_item_recipes_recipe_idx').on(t.recipeId),
  ],
)
