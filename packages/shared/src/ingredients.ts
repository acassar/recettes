import type { Diet } from './diet.js'
import { ALL_MONTHS, monthRange, monthsToMask, type Month } from './season.js'

/**
 * Rayons : servent à classer les ingrédients dans les filtres et à trier la
 * liste de courses par rayon du magasin.
 */
export const INGREDIENT_CATEGORIES = [
  'legume',
  'fruit',
  'herbe',
  'viande',
  'poisson',
  'cremerie',
  'feculent',
  'legumineuse',
  'epicerie',
  'epice',
  'boisson',
  'autre',
] as const
export type IngredientCategory = (typeof INGREDIENT_CATEGORIES)[number]

export const INGREDIENT_CATEGORY_LABELS: Record<IngredientCategory, string> = {
  legume: 'Légumes',
  fruit: 'Fruits',
  herbe: 'Herbes fraîches',
  viande: 'Viandes',
  poisson: 'Poissons & fruits de mer',
  cremerie: 'Crèmerie & œufs',
  feculent: 'Féculents',
  legumineuse: 'Légumineuses',
  epicerie: 'Épicerie',
  epice: 'Épices & condiments',
  boisson: 'Boissons',
  autre: 'Autres',
}

/** Rayons des produits frais, les seuls qui ont une saison. */
export const PRODUCE_CATEGORIES: readonly IngredientCategory[] = ['legume', 'fruit', 'herbe']

/**
 * Masque d'un remplaçant pour le calcul de saison (`SeasonalLine.substituteMasks`).
 * Un produit frais sans mois connus (ajouté par un groupe) n'apporte aucun
 * mois ; un produit sans saison (conserve, surgelé) vaut toute l'année.
 */
export function substituteSeasonMask(i: {
  seasonMask: number | null
  category: IngredientCategory
}): number | null {
  if (i.seasonMask === null && PRODUCE_CATEGORIES.includes(i.category)) return 0
  return i.seasonMask
}

/** Ingrédient du catalogue de départ (inséré au démarrage de l'API s'il manque). */
export interface CatalogIngredient {
  name: string
  category: IngredientCategory
  diet: Diet
  /** Masque des mois de saison, `null` si le produit n'a pas de saison. */
  seasonMask: number | null
}

const range = (from: Month, to: Month) => monthsToMask(monthRange(from, to))
const months = (...ranges: [Month, Month][]) =>
  monthsToMask(ranges.flatMap(([from, to]) => monthRange(from, to)))
const yearRound = monthsToMask(ALL_MONTHS)

function produce(category: 'legume' | 'fruit' | 'herbe', list: [string, number][]) {
  return list.map<CatalogIngredient>(([name, seasonMask]) => ({
    name,
    category,
    diet: 'vegan',
    seasonMask,
  }))
}

function pantry(category: IngredientCategory, diet: Diet, names: string[]) {
  return names.map<CatalogIngredient>((name) => ({ name, category, diet, seasonMask: null }))
}

/**
 * Calendrier des fruits et légumes de France métropolitaine (production
 * locale, conservation comprise pour les produits stockés comme la pomme).
 * Sources : calendriers ADEME « Mes fruits et légumes de saison » et Interfel.
 */
export const INGREDIENT_CATALOG: readonly CatalogIngredient[] = [
  ...produce('legume', [
    ['Ail', yearRound],
    ['Artichaut', range(5, 9)],
    ['Asperge', range(4, 6)],
    ['Aubergine', range(6, 9)],
    ['Betterave', yearRound],
    ['Blette', range(6, 11)],
    ['Brocoli', range(6, 11)],
    ['Carotte', yearRound],
    ['Céleri branche', range(7, 11)],
    ['Céleri-rave', range(9, 3)],
    ['Champignon de Paris', yearRound],
    ['Chou blanc', range(10, 3)],
    ['Chou de Bruxelles', range(10, 2)],
    ['Chou kale', range(10, 2)],
    ['Chou rouge', range(9, 3)],
    ['Chou vert', range(10, 3)],
    ['Chou-fleur', range(9, 4)],
    ['Concombre', range(5, 9)],
    ['Courge butternut', range(9, 1)],
    ['Courgette', range(6, 9)],
    ['Cresson', range(10, 4)],
    ['Échalote', yearRound],
    ['Endive', range(10, 4)],
    ['Épinard', months([3, 6], [9, 11])],
    ['Fenouil', range(6, 11)],
    ['Fève', range(5, 7)],
    ['Haricot vert', range(6, 9)],
    ['Laitue', range(4, 10)],
    ['Mâche', range(10, 3)],
    ['Maïs doux', range(8, 10)],
    ['Navet', range(10, 3)],
    ['Oignon', yearRound],
    ['Panais', range(10, 3)],
    ['Patate douce', range(9, 12)],
    ['Petit pois', range(5, 7)],
    ['Poireau', range(9, 4)],
    ['Poivron', range(7, 10)],
    ['Pomme de terre', yearRound],
    ['Potimarron', range(9, 1)],
    ['Potiron', range(9, 1)],
    ['Radis', range(4, 7)],
    ['Rhubarbe', range(4, 7)],
    ['Roquette', range(4, 10)],
    ['Salsifis', range(10, 2)],
    ['Tomate', range(6, 9)],
    ['Topinambour', range(10, 3)],
  ]),
  ...produce('fruit', [
    ['Abricot', range(6, 8)],
    ['Cassis', range(6, 8)],
    ['Cerise', range(5, 7)],
    ['Châtaigne', range(10, 12)],
    ['Citron', yearRound],
    ['Clémentine', range(11, 2)],
    ['Coing', range(10, 12)],
    ['Figue', range(8, 10)],
    ['Fraise', range(4, 7)],
    ['Framboise', range(6, 9)],
    ['Groseille', range(6, 8)],
    ['Kiwi', range(11, 4)],
    ['Melon', range(6, 9)],
    ['Mirabelle', range(8, 9)],
    ['Myrtille', range(7, 9)],
    ['Mûre', range(8, 9)],
    ['Nectarine', range(6, 9)],
    ['Orange', range(12, 3)],
    ['Pastèque', range(7, 9)],
    ['Pêche', range(6, 9)],
    ['Poire', range(8, 2)],
    ['Pomme', range(8, 4)],
    ['Prune', range(7, 9)],
    ['Raisin', range(8, 10)],
  ]),
  ...produce('herbe', [
    ['Aneth', range(5, 9)],
    ['Basilic', range(5, 9)],
    ['Ciboulette', range(3, 10)],
    ['Coriandre', yearRound],
    ['Laurier', yearRound],
    ['Menthe', range(5, 9)],
    ['Persil', yearRound],
    ['Romarin', yearRound],
    ['Thym', yearRound],
  ]),
  ...pantry('viande', 'viande', [
    'Bœuf',
    'Veau',
    'Porc',
    'Agneau',
    'Poulet',
    'Canard',
    'Dinde',
    'Lardons',
    'Jambon',
    'Saucisse',
    'Chorizo',
    'Bouillon de volaille',
    'Gélatine',
  ]),
  ...pantry('poisson', 'poisson', [
    'Saumon',
    'Cabillaud',
    'Thon',
    'Sardine',
    'Maquereau',
    'Crevette',
    'Moule',
    'Anchois',
    'Sauce poisson (nuoc-mâm)',
  ]),
  ...pantry('cremerie', 'vegetarien', [
    'Œuf',
    'Lait',
    'Beurre',
    'Crème fraîche',
    'Yaourt nature',
    'Fromage blanc',
    'Comté',
    'Parmesan',
    'Mozzarella',
    'Chèvre frais',
    'Feta',
    'Gruyère râpé',
    'Miel',
  ]),
  ...pantry('feculent', 'vegan', ['Pâtes', 'Riz', 'Semoule', 'Quinoa', 'Boulgour', 'Pain']),
  // Pâtes du commerce au beurre, chocolat souvent au lait : végétariens par prudence.
  ...pantry('feculent', 'vegetarien', ['Pâte brisée', 'Pâte feuilletée']),
  ...pantry('legumineuse', 'vegan', [
    'Lentilles vertes',
    'Lentilles corail',
    'Pois chiches',
    'Haricots rouges',
    'Haricots blancs',
    'Tofu',
  ]),
  ...pantry('epicerie', 'vegan', [
    'Farine',
    'Sucre',
    'Sucre roux',
    "Huile d'olive",
    'Huile de tournesol',
    'Vinaigre balsamique',
    'Vinaigre de vin',
    'Moutarde',
    'Concentré de tomate',
    'Tomates pelées en conserve',
    'Lait de coco',
    'Bouillon de légumes',
    'Levure chimique',
    'Noix',
    'Amandes',
    'Noisettes',
    'Sauce soja',
  ]),
  ...pantry('epicerie', 'vegetarien', ['Chocolat noir']),
  ...pantry('epice', 'vegan', [
    'Sel',
    'Poivre',
    'Cumin',
    'Curry',
    'Paprika',
    'Muscade',
    'Cannelle',
    'Gingembre',
    'Piment',
    'Herbes de Provence',
    'Vanille',
  ]),
  ...pantry('boisson', 'vegan', ['Vin blanc', 'Vin rouge']),
]
