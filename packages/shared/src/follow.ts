/**
 * Mode « Suivre la recette » : les étapes sont du texte libre, on y repère les
 * ingrédients à préparer et les durées à minuter. Rien n'est saisi en plus par
 * la personne : un oubli est possible, d'où la liste complète toujours à portée.
 */
import { INGREDIENT_CATALOG } from './ingredients.js'
import {
  allowedTypos,
  findSameIngredient,
  ingredientKey,
  keyWords,
  singular,
  typoDistance,
} from './ingredient-match.js'
import { normalizeText } from './search.js'

/** Autres mots qui désignent l'ingrédient : verbes, synonymes (au singulier, sans accents). */
const ALIASES = new Map<string, readonly string[]>(
  Object.entries({
    sel: ['sale', 'saler', 'salez', 'salant'],
    poivre: ['poivrer', 'poivrez', 'poivrant'],
    beurre: ['beurrer', 'beurrez'],
    farine: ['fariner', 'farinez'],
    sucre: ['sucrer', 'sucrez'],
    'pomme terre': ['patate'],
  }),
)

/** Mots de famille : « parsème de fromage » désigne le comté de la recette. */
const FAMILIES: Record<string, readonly string[]> = {
  fromage:
    'comte parmesan mozzarella chevre feta gruyere emmental cheddar roquefort ricotta raclette reblochon beaufort'.split(
      ' ',
    ),
  viande: 'boeuf veau porc agneau steak bavette'.split(' '),
  volaille: 'poulet canard dinde pintade'.split(' '),
  poisson: 'saumon cabillaud thon sardine maquereau colin lieu truite dorade merlu'.split(' '),
  pate: 'spaghetti tagliatelle penne macaroni coquillette fusilli lasagne linguine farfalle'.split(
    ' ',
  ),
}

/** Contenants et morceaux : « gousse d'ail » est de l'ail, mais « une gousse » ne dit rien. */
const VAGUE = new Set(
  (
    'sauce jus poudre filet blanc jaune feuille tranche morceau gousse tete botte bouquet boite pot ' +
    'sachet pincee cuillere cuilleree verre brin branche tige zeste escalope pave cuisse steak cote ' +
    'legume fruit viande poisson volaille fromage herbe graine petit gros grand demi melange eau terre'
  ).split(' '),
)

/** Reconnus seulement au pluriel : « un moule » et « la pâte » sont autre chose. */
const PLURAL_ONLY = new Set(['moule', 'pate'])

/** « une noix de beurre », « la noix de muscade » : seul le second mot compte. */
const NOT_NUTS = new Set(['muscade', 'coco', 'beurre'])

const catalogWords = INGREDIENT_CATALOG.map((i) => keyWords(i.name).map(singular))

/** Noms de plusieurs mots, à lire d'un bloc. */
const PHRASES = catalogWords.filter((words) => words.length > 1)

/**
 * Rien à voir avec leur premier mot : le lait de coco n'est pas du lait. Pour
 * les autres, « le chocolat noir » désigne le « Chocolat » de la recette.
 */
const APART = new Set(
  [
    'Lait de coco',
    'Pomme de terre',
    'Petit pois',
    'Pois chiches',
    'Fromage blanc',
    'Chou-fleur',
  ].map((name) => keyWords(name).map(singular).join(' ')),
)

/**
 * Mots bien écrits, à ne pas prendre pour une faute de frappe : ceux du
 * catalogue (« poire » n'est pas « poireau ») et les mots de cuisine proches.
 */
const KNOWN_WORDS = new Set([
  ...catalogWords.flat(),
  ...(
    'crepe poele poeler poule moule mouler mouiller chauffe chauffer chaude raison farci farcir farce ' +
    'rouler rouge mettre melanger menthol sauter sauteuse saute saucer raper range ranger monter moudre ' +
    'peler pelez presser presse press verser verse cerne cercle citronner creme cremer cremeux fouetter ' +
    'fraiche frais grain graine miette mousse mousser pointe pince piquer piler porter poser poudrer ' +
    'prendre rassis rapide sable sachet salade saladier semer sauge tamiser tamise tourte tourner ' +
    'filer fermer beurree sucree poivree citronnee aillee courgeon panier panner paner figer fume fumer ' +
    'cocotte carre casse casser casserole canneler orangee dorer douce comte compte compter couper ' +
    'coupe louche grille griller petrir plat plaque plate poche pocher boule bouillir bouillon bouquet'
  ).split(' '),
])

interface Term {
  words: string[]
  /** Nom complet (`true`) ou seulement un de ses mots (« crème » pour « crème fraîche »). */
  full: boolean
}

function termsOf(name: string): Term[] {
  // « Sauce poisson (nuoc-mâm) » : la précision entre parenthèses n'est pas dans le nom.
  const base = name.replace(/\(.*?\)/g, ' ')
  const words = keyWords(base).map(singular)
  if (!words.length) return []
  const terms: Term[] = [{ words, full: true }]
  for (const alias of ALIASES.get(words.join(' ')) ?? []) terms.push({ words: [alias], full: true })
  const partial = new Set<string>()
  if (words.length > 1 && !VAGUE.has(words[0]!)) partial.add(words[0]!)
  // « Gousse d'ail », « filet de poulet » : les mots après « de » comptent aussi.
  for (const [, complement] of normalizeText(base).matchAll(
    /(?<=\s)(?:de |du |des |d['’])(?:la |l['’])?(\p{L}+)/gu,
  )) {
    if (!VAGUE.has(singular(complement!))) partial.add(singular(complement!))
  }
  for (const [family, members] of Object.entries(FAMILIES)) {
    if (words.some((w) => members.includes(w))) partial.add(family)
  }
  for (const word of partial) terms.push({ words: [word], full: false })
  return terms
}

const matchesAt = (words: readonly string[], at: number, wanted: readonly string[]) =>
  wanted.every((w, i) => words[at + i] === w)

/**
 * Le mot écrit de travers ou abrégé : « oigon » pour « oignon », « mozza »
 * pour « mozzarella ». La première lettre doit être bonne, et le mot assez long.
 */
function misspelled(word: string, wanted: string): number | null {
  if (word.length < 5 || word[0] !== wanted[0]) return null
  if (wanted.length >= word.length + 3 && wanted.startsWith(word)) return 1
  const distance = typoDistance(word, wanted)
  return distance <= allowedTypos(Math.min(word.length, wanted.length)) ? distance : null
}

/** « blancs » ou « jaunes », avec le déterminant avant et l'espace d'un complément après. */
const EGG_PARTS =
  /(?<!\p{L})((?:les|des|aux|tes|vos|\d+|deux|trois|quatre|cinq|six) +)?(?:blancs|jaunes)(?!\p{L})(?: +(?=(?:de|du) |d['’]))?/giu

/**
 * Ingrédients cités dans le texte d'une étape, dans leur ordre d'apparition.
 * Un nom complet l'emporte sur un mot isolé : avec « Pomme » et « Pomme de
 * terre » dans la recette, « les pommes de terre » ne désigne que la seconde.
 * Un mot inconnu est comparé, aux fautes de frappe près, aux ingrédients de la
 * recette seulement.
 */
export function findStepIngredients<T extends { name: string }>(
  step: string,
  ingredients: readonly T[],
): T[] {
  // Sans tréma, « mais » est la conjonction, pas le légume.
  const text = step
    .replace(/(?<!\p{L})mais(?!\p{L})/giu, ' ')
    // « Blancs de poulet », « oignons jaunes » : au singulier, ce ne sont plus des œufs.
    .replace(EGG_PARTS, (part, before = '') =>
      before && !part.endsWith(' ') ? part : part.replace(/(blanc|jaune)s/iu, '$1'),
    )
  const raw = keyWords(text)
  const words = raw.map(singular)
  const candidates = ingredients.map((item) => ({ item, terms: termsOf(item.name) }))
  const found = new Set<T>()

  for (let at = 0; at < words.length;) {
    const word = words[at]!
    const isCherryTomato = word === 'cerise' && words[at - 1] === 'tomate'
    if (isCherryTomato || (raw[at] === 'noix' && NOT_NUTS.has(words[at + 1] ?? ''))) {
      at++
      continue
    }
    // Le plus long nom présent ici, qu'il soit ou non dans la recette.
    let length = 1
    for (const phrase of PHRASES) {
      if (phrase.length > length && matchesAt(words, at, phrase)) length = phrase.length
    }
    let full: T[] = []
    /** Nom complet, mais plus court que celui du texte : « Chocolat » pour « chocolat noir ». */
    const shorter: T[] = []
    const partial: T[] = []
    for (const { item, terms } of candidates) {
      for (const term of terms) {
        if (!matchesAt(words, at, term.words)) continue
        const isSingular = PLURAL_ONLY.has(term.words[0]!) && raw[at] === word
        if (!term.full) {
          if (!(
            isSingular &&
            term.words[0] === 'pate' &&
            !ingredientKey(item.name).startsWith('pate ')
          )) {
            partial.push(item)
          }
        } else if (term.words.length < length) {
          shorter.push(item)
        } else if (!(term.words.length === 1 && isSingular)) {
          if (term.words.length > length) full = []
          length = term.words.length
          full.push(item)
        }
      }
    }
    const isApart = length > 1 && APART.has(words.slice(at, at + length).join(' '))
    let matches = full.length ? full : isApart ? [] : shorter.length ? shorter : partial
    if (!matches.length && length === 1) {
      if (raw[at] === 'blancs' || raw[at] === 'jaunes') {
        // « Monte les blancs en neige », « ajoute les jaunes ».
        matches = ingredients.filter((i) => ingredientKey(i.name).split(' ').includes('oeuf'))
      } else if (!KNOWN_WORDS.has(word)) {
        matches = closest(word, candidates)
      }
    }
    for (const item of matches) found.add(item)
    at += length
  }
  return [...found]
}

function closest<T>(word: string, candidates: readonly { item: T; terms: Term[] }[]): T[] {
  let best = Infinity
  let items: T[] = []
  for (const { item, terms } of candidates) {
    for (const term of terms) {
      // Un nom de plusieurs mots se reconnaît déjà à son mot principal.
      if (term.words.length > 1 || PLURAL_ONLY.has(term.words[0]!)) continue
      const distance = misspelled(word, term.words[0]!)
      if (distance === null || distance > best) continue
      if (distance < best) items = []
      best = distance
      items.push(item)
    }
  }
  return items
}

/**
 * Ingrédient du catalogue que désigne un nom libre : « 2 gousses d'ail » → Ail,
 * « mozza râpée » → Mozzarella. Sert à lui donner un dessin, pas à le remplacer.
 */
export function findCatalogIngredient<T extends { name: string }>(
  name: string,
  catalog: readonly T[],
): T | undefined {
  return findSameIngredient(name, catalog) ?? findStepIngredients(name, catalog)[0]
}

const NUMBER_WORDS: Record<string, number> = {
  un: 1,
  une: 1,
  deux: 2,
  trois: 3,
  quatre: 4,
  cinq: 5,
  six: 6,
  sept: 7,
  huit: 8,
  neuf: 9,
  dix: 10,
  onze: 11,
  douze: 12,
  treize: 13,
  quatorze: 14,
  quinze: 15,
  seize: 16,
  vingt: 20,
  trente: 30,
  quarante: 40,
  cinquante: 50,
  soixante: 60,
  'soixante-dix': 70,
  'soixante-quinze': 75,
  'quatre-vingt': 80,
  'quatre-vingt-dix': 90,
  'une dizaine de': 10,
  'une quinzaine de': 15,
  'une vingtaine de': 20,
  'une trentaine de': 30,
}
// « vingt-cinq », « trente cinq » : à lire en entier, pas comme « 20 - 5 ».
const UNITS = ['deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf']
for (const ten of ['vingt', 'trente', 'quarante', 'cinquante']) {
  for (const unit of UNITS) {
    const value = NUMBER_WORDS[ten]! + NUMBER_WORDS[unit]!
    NUMBER_WORDS[`${ten}-${unit}`] = value
    NUMBER_WORDS[`${ten} ${unit}`] = value
  }
}
const NUMBER = `\\d+(?:[.,]\\d+)?|${Object.keys(NUMBER_WORDS)
  .sort((a, b) => b.length - a.length)
  .join('|')}`
const END = '(?![\\p{L}\\p{N}])'
const HOURS = `(?:heures?|h)`
const MINUTES = `(?:minutes?|mins?|mn)`
const SECONDS = `(?:secondes?|secs?|s(?!['’]))`
/** « 1 h 30 », « 1 min 30 » : sans unité, deux chiffres ronds qui ne comptent pas autre chose. */
const BARE = `[0-5][05](?! ?(?:h|mi?n|k?g|[cm]?l|cm|°|%|/|\\d|c\\.|cuill))`
const DURATION = new RegExp(
  `(?<![\\p{L}\\p{N}.,/])(?<every>(?:toutes les|chaque) )?(?:` +
    // « une demi-heure », « 1/2 h », « trois quarts d'heure », « un quart d'heure »
    `(?<half>(?:une )?demi[- ]heure|1/2 ?${HOURS})${END}|` +
    `(?<threeQuarters>(?:(?:trois|3) quarts|3/4) (?:d['’]heure|h))${END}|` +
    `(?<quarter>(?:un )?(?:quart|1/4) (?:d['’]heure|h))${END}|` +
    // « 15 à 20 min », « 1 h 30 », « 1 min 30 »
    `(?<n>${NUMBER})(?: (?<nfrac>1/2|1/4|3/4))?(?:(?: ?(?:a|ou) ?| ?[-–] ?(?=\\d)| et (?<=entre [^.;]{1,20} et ))(?:${NUMBER}))? ?` +
    `(?:(?<h>${HOURS})(?: ?(?:(?:et )?(?<hhalf>demie?|1/2)|(?:et (?:un )?|un )(?<hquarter>quart)|(?:et )?(?<hthree>trois quarts|3/4)| ?(?:et )?(?<hm>\\d{1,2}) ?${MINUTES}|(?<hb>${BARE})))?|` +
    `(?<m>${MINUTES})(?: ?(?:(?:et )?(?<ms>\\d{1,2}) ?${SECONDS}|(?<mb>${BARE})))?|(?<s>${SECONDS}))${END})`,
  'gu',
)

const FRACTIONS: Record<string, number> = { '1/2': 0.5, '1/4': 0.25, '3/4': 0.75 }

/** Au-delà, ce n'est plus un minuteur de cuisine (marinade, nuit au frais). */
const MAX_SECONDS = 6 * 3600

/**
 * Durées à minuter dans une étape, en secondes, dans l'ordre du texte. Pour
 * « 15 à 20 min », la plus courte : mieux vaut vérifier trop tôt que trop tard.
 */
export function findStepDurations(step: string): number[] {
  const text = normalizeText(
    step.replace(/[½¼¾]/g, (c) => ` ${{ '½': '1/2', '¼': '1/4', '¾': '3/4' }[c]} `),
  ).replace(/\s+/g, ' ')
  let end = -1
  const durations: number[] = []
  for (const match of text.matchAll(DURATION)) {
    const g = match.groups!
    // « 1 h à 1 h 30 », « entre 30 min et 1 h » : une seule cuisson, la durée la plus courte.
    const between = end < 0 ? '' : text.slice(end, match.index)
    const isRangeEnd =
      /^ ?(?:a|ou|-|–) ?$/.test(between) ||
      (between === ' et ' && /(?<!\p{L})entre [^.;]{1,20}$/u.test(text.slice(0, end)))
    end = match.index + match[0].length
    if (g.every || isRangeEnd) continue
    let seconds: number
    if (g.half) seconds = 1800
    else if (g.threeQuarters) seconds = 2700
    else if (g.quarter) seconds = 900
    else {
      const n =
        (NUMBER_WORDS[g.n!] ?? Number(g.n!.replace(',', '.'))) + (FRACTIONS[g.nfrac ?? ''] ?? 0)
      const minutes = g.hhalf ? 30 : g.hquarter ? 15 : g.hthree ? 45 : Number(g.hm ?? g.hb ?? 0)
      if (g.h) seconds = n * 3600 + minutes * 60
      else if (g.m) seconds = n * 60 + Number(g.ms ?? g.mb ?? 0)
      else seconds = n
    }
    seconds = Math.round(seconds)
    if (seconds >= 10 && seconds <= MAX_SECONDS) durations.push(seconds)
  }
  return durations
}
