import type { IngredientDto, RecipeDto } from '@recettes/shared'

export const catalog: IngredientDto[] = [
  {
    id: 'i1',
    name: 'Potimarron',
    category: 'legume',
    diet: 'vegan',
    seasonMonths: [9, 10, 11, 12, 1],
  },
  { id: 'i2', name: 'Oignon', category: 'legume', diet: 'vegan', seasonMonths: null },
  { id: 'i3', name: 'Échalote', category: 'legume', diet: 'vegan', seasonMonths: null },
  { id: 'i4', name: 'Œuf', category: 'cremerie', diet: 'vegetarien', seasonMonths: null },
]

export function recipe(overrides: Partial<RecipeDto> = {}): RecipeDto {
  return {
    id: 'r1',
    title: 'Velouté de potimarron',
    description: null,
    servings: 4,
    prepMinutes: 15,
    cookMinutes: 20,
    restMinutes: null,
    course: 'entree',
    difficulty: 'facile',
    steps: ['Couper.', 'Cuire.'],
    sourceUrl: null,
    photoUrl: null,
    ingredients: [
      {
        id: 'l1',
        ingredientId: 'i1',
        name: 'Potimarron',
        category: 'legume',
        diet: 'vegan',
        seasonMonths: [9, 10, 11, 12, 1],
        quantity: 1,
        unit: 'kg',
        note: null,
        section: null,
        optional: false,
      },
      {
        id: 'l2',
        ingredientId: 'i2',
        name: 'Oignon',
        category: 'legume',
        diet: 'vegan',
        seasonMonths: null,
        quantity: 2,
        unit: null,
        note: 'émincé',
        section: null,
        optional: false,
      },
    ],
    tags: ['Réconfort'],
    diet: 'vegan',
    seasonMonths: [9, 10, 11, 12, 1],
    notes: [
      {
        id: 'n1',
        text: 'Une pointe de muscade.',
        member: { id: 'm2', name: 'Bruno', color: '#C8472A' },
        createdAt: '2026-12-19T10:00:00.000Z',
      },
    ],
    ownerGroupId: 'g1',
    groups: [{ id: 'g1', name: 'Maison' }],
    createdBy: { id: 'm2', name: 'Bruno', color: '#C8472A' },
    updatedBy: { id: 'm2', name: 'Bruno', color: '#C8472A' },
    createdAt: '2026-12-19T10:00:00.000Z',
    updatedAt: '2026-12-19T10:00:00.000Z',
    deletedAt: null,
    ...overrides,
  }
}
