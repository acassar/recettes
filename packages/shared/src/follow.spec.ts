import { describe, expect, it } from 'vitest'
import { findCatalogIngredient, findStepDurations, findStepIngredients } from './follow.js'
import { INGREDIENT_CATALOG } from './ingredients.js'

const names = (step: string, ingredients: string[]) =>
  findStepIngredients(
    step,
    ingredients.map((name) => ({ name })),
  ).map((i) => i.name)

describe('ingrédients cités dans une étape', () => {
  it('les trouve au pluriel, sans accents, dans l’ordre du texte', () => {
    expect(
      names('Fais fondre le beurre, ajoute les poireaux et l’oignon.', [
        'Poireau',
        'Oignon',
        'Beurre',
        'Lait',
      ]),
    ).toEqual(['Beurre', 'Poireau', 'Oignon'])
    expect(names('Casse les oeufs', ['Œuf'])).toEqual(['Œuf'])
  })

  it('reconnaît le début d’un nom ou son complément', () => {
    expect(names('Verse la crème puis le comté.', ['Crème fraîche', 'Comté râpé'])).toEqual([
      'Crème fraîche',
      'Comté râpé',
    ])
    expect(
      names('Fais dorer le poulet avec un filet d’huile.', ['Filet de poulet', "Huile d'olive"]),
    ).toEqual(['Filet de poulet', "Huile d'olive"])
  })

  it('ne confond pas deux noms qui commencent pareil', () => {
    expect(names('Épluche les pommes de terre.', ['Pomme', 'Pomme de terre'])).toEqual([
      'Pomme de terre',
    ])
    expect(names('Épluche les pommes.', ['Pomme', 'Pomme de terre'])).toEqual(['Pomme'])
    expect(names('Verse le lait de coco.', ['Lait'])).toEqual([])
    expect(names('Fais fondre le chocolat noir.', ['Chocolat'])).toEqual(['Chocolat'])
    expect(names('Ajoute la crème fraîche.', ['Crème épaisse'])).toEqual(['Crème épaisse'])
    expect(names('Ajoute les haricots verts.', ['Haricots'])).toEqual(['Haricots'])
    expect(names('Ajoute une noix de beurre.', ['Noix', 'Beurre'])).toEqual(['Beurre'])
    expect(names('Râpe la noix de muscade.', ['Noix', 'Muscade'])).toEqual(['Muscade'])
    expect(names('Ajoute le sucre roux.', ['Sucre', 'Sucre roux'])).toEqual(['Sucre roux'])
  })

  it('ne prend ni le moule pour des moules, ni la pâte pour des pâtes', () => {
    expect(names('Beurre un moule et étale la pâte.', ['Moule', 'Pâtes', 'Beurre'])).toEqual([
      'Beurre',
    ])
    expect(names('Étale la pâte.', ['Pâte brisée'])).toEqual(['Pâte brisée'])
    expect(names('Cuis les pâtes et les moules.', ['Moule', 'Pâtes'])).toEqual(['Pâtes', 'Moule'])
  })

  it('accepte n’importe quel nom saisi', () => {
    expect(names('Mélange.', ['constructor', '__proto__', '🥕', ''])).toEqual([])
  })

  it('ignore les mots vagues et comprend « sale et poivre »', () => {
    expect(
      names('Coupe les légumes, verse la sauce.', ['Bouillon de légumes', 'Sauce soja']),
    ).toEqual([])
    expect(names('Salez et poivrez.', ['Sel', 'Poivre'])).toEqual(['Sel', 'Poivre'])
  })
})

describe('blancs et jaunes', () => {
  it.each([
    ['Monte les blancs en neige.', ['Œuf']],
    ['Ajoute les 3 jaunes.', ['Œuf']],
    ['Sépare les blancs des jaunes.', ['Œuf']],
    ["Bats les blancs d'œufs.", ['Œuf']],
    ['Coupe les blancs de poulet en dés.', ['Poulet']],
    ['Émince les blancs de poireaux.', ['Poireau']],
    ['Émince les oignons jaunes.', ['Oignon']],
  ])('%s', (step, expected) =>
    expect(names(step, ['Œuf', 'Poulet', 'Poireau', 'Oignon'])).toEqual(expected),
  )
})

describe('fautes de frappe et noms incomplets', () => {
  it.each([
    ['Épluche la gousse d’ail', 'Ail'],
    ['Hache l’ail', 'Gousses d’ail'],
    ['Émince l’oigon', 'Oignon'],
    ['Émince les ognons', 'Oignon'],
    ['Coupe les echalottes', 'Échalote'],
    ['Ajoute les corgettes', 'Courgette'],
    ['Coupe la mozarella', 'Mozzarella'],
    ['Ajoute la mozza', 'Mozzarella'],
    ['Fais fondre le choco', 'Chocolat noir'],
    ['Verse les champis', 'Champignon de Paris'],
    ['Écrase les patates', 'Pomme de terre'],
    ['Parsème de fromage', 'Comté'],
    ['Égoutte les pâtes', 'Spaghetti'],
    ['Monte les blancs en neige', 'Œuf'],
    ['Saisis la viande', 'Bœuf haché'],
  ])('%s → %s', (step, name) => expect(names(step, [name, 'Lait'])).toEqual([name]))

  it.each([
    ['Ajoute les poires', 'Poireau'],
    ['Coupe la courge', 'Courgette'],
    ['Fais chauffer la poêle', 'Poulet'],
    ['Mélange bien et laisse reposer', 'Melon'],
    ['Verse dans une cocotte', 'Carotte'],
    ['Dans un moule fariné, étale la pâte', 'Spaghetti'],
    ['Ajoute une gousse', 'Gousse de vanille'],
    ['Retourne la crêpe', 'Crème fraîche'],
    ['Fais-le fondre', 'Lait'],
    ['Remue, mais pas trop', 'Maïs doux'],
    ['Coupe les tomates cerises', 'Cerise'],
  ])('%s ≠ %s', (step, name) => expect(names(step, [name])).toEqual([]))

  it('ne prend aucun mot courant de cuisine pour un ingrédient du catalogue', () => {
    const steps =
      'Préchauffe le four à 200 degrés et place la grille au milieu. Mélange dans un saladier puis ' +
      'fouette énergiquement. Laisse mijoter à couvert en remuant de temps en temps. Égoutte, réserve ' +
      'et assaisonne. Dispose sur une plaque avec du papier cuisson. Enfourne, sors du four, laisse ' +
      'refroidir puis démoule. Rince, sèche, coupe en rondelles, en dés, en lamelles, en quartiers. ' +
      'Porte à ébullition, baisse le feu, écume, filtre dans une passoire. Pétris, étale au rouleau, ' +
      'pique avec une fourchette, découpe des cercles. Fais revenir à la poêle, déglace, réduis, nappe. ' +
      'Mixe finement, tamise, incorpore délicatement à la spatule. Sers aussitôt, bien chaud, dans des ' +
      'assiettes creuses. Couvre avec un torchon, mouille à hauteur, retourne à mi-cuisson, presse, garnis.'
    expect(
      names(
        steps,
        INGREDIENT_CATALOG.map((i) => i.name),
      ),
    ).toEqual([])
  })

  it('trouve l’ingrédient du catalogue derrière un nom libre', () => {
    const drawn = (name: string) => findCatalogIngredient(name, INGREDIENT_CATALOG)?.name
    expect(drawn("2 gousses d'ail")).toBe('Ail')
    expect(drawn('Filet de poulet')).toBe('Poulet')
    expect(drawn('Lait demi-écrémé')).toBe('Lait')
    expect(drawn('Tomates cerises')).toBe('Tomate')
    expect(drawn('Sirop d’érable')).toBeUndefined()
  })
})

describe('durées citées dans une étape', () => {
  it.each([
    ['Laisse cuire 15 min à feu doux.', [900]],
    ['Enfourne 25 à 30 minutes.', [1500]],
    ['Enfourne 25-30 min', [1500]],
    ['Mijote 1 h 30.', [5400]],
    ['Mijote 1h30 puis repose 10min', [5400, 600]],
    ['Mijote une heure et demie', [5400]],
    ['Cuis 1 heure et 15 minutes', [4500]],
    ['Repos : une demi-heure', [1800]],
    ['Un quart d’heure au frais', [900]],
    ['Trois quarts d’heure au four', [2700]],
    ['Une dizaine de minutes', [600]],
    ['Fouette 30 secondes', [30]],
    ['Cuis 1 min 30 de chaque côté', [90]],
    ['Cuis 1,5 h', [5400]],
    ['Cuis 10 min et 5 min à couvert', [600, 300]],
    ['Cuis 2 min 30 g de beurre', [120]],
    ['Une nuit ou 12 h au frais', []],
    ['Remue toutes les 10 minutes', []],
    ['Four à 200 °C, 4 minis tartes, 2 hachis', []],
    ['Ajoute 20 cl de lait et 30 g de farine', []],
    ['Cuis quarante-cinq minutes', [2700]],
    ['Cuis vingt cinq minutes', [1500]],
    ['Cuis vingt à vingt-cinq minutes', [1200]],
    ['Cuis 20-25 min', [1200]],
    ['Enfourne entre 10 et 15 min', [600]],
    ['Cuis entre 45 min et 1 h', [2700]],
    ['Mijote 1 h à 1 h 30', [3600]],
    ['Mijote 1h30-2h puis repose 10 min', [5400, 600]],
    ['Mijote deux heures et quart', [8100]],
    ['Cuis 1 h trois quarts', [6300]],
    ['Saisis 45 s de chaque côté', [45]],
    ['Cuis 3/4 d’heure', [2700]],
    ['Cuis 1 ½ h', [5400]],
    ['Cuis 1 ¼ h', [4500]],
    ['Cuis 1 3/4 h', [6300]],
    ['Cuis ½ heure', [1800]],
    ['Repose 1 h et 30 g de sucre', [3600]],
    ['Repose 1 h 30 g de sucre', [3600]],
    ['Cuis 1 h 1/2', [5400]],
    ['Cuis 1 h 30 à feu doux', [5400]],
    ['Cuis 1 h et 5 min', [3900]],
    ['Cuis 1 min 30', [90]],
    ['Fais cuire 10 min 2 œufs', [600]],
  ])('%s', (step, expected) => expect(findStepDurations(step)).toEqual(expected))
})
