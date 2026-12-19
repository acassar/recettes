import {
  COURSES,
  COURSE_LABELS,
  DIET_FILTERS,
  DIET_FILTER_LABELS,
  DIET_TAGS,
  DIFFICULTIES,
  DIFFICULTY_LABELS,
  SEASON_FILTERS,
  SEASON_FILTER_LABELS,
  SUGGESTED_TAGS,
  TIME_BUCKETS,
  normalizeText,
  type MemberDto,
  type SearchFilters,
} from '@recettes/shared'

/** Une puce de filtre : son libellé, si elle est choisie, et comment la (dé)cocher. */
export interface FilterOption {
  key: string
  label: string
  isOn: (f: SearchFilters) => boolean
  toggle: (f: SearchFilters) => SearchFilters
}

export interface FilterSection {
  id: string
  label: string
  hint?: string
  options: FilterOption[]
}

export interface FilterContext {
  members: readonly MemberDto[]
  /** Personne courante : ses favoris s'appellent « Mes favoris ». */
  meId: string | null
  /** Étiquettes déjà utilisées dans les recettes du groupe. */
  usedTags: readonly string[]
  /** Noms des ingrédients, pour les puces « Avec … » / « Sans … ». */
  ingredientNames: ReadonlyMap<string, string>
}

type ListKey = {
  [K in keyof SearchFilters]: SearchFilters[K] extends string[] ? K : never
}[keyof SearchFilters]

function toggleIn(list: readonly string[], value: string): string[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value]
}

/** Puce d'une liste (plusieurs choix possibles). */
function listOption(key: ListKey, value: string, label: string): FilterOption {
  return {
    key: `${key}:${value}`,
    label,
    isOn: (f) => (f[key] as string[]).includes(value),
    toggle: (f) => ({ ...f, [key]: toggleIn(f[key] as string[], value) }),
  }
}

function tagOption(tag: string): FilterOption {
  const norm = normalizeText(tag)
  return {
    key: `tags:${norm}`,
    label: tag,
    isOn: (f) => f.tags.some((t) => normalizeText(t) === norm),
    toggle: (f) =>
      f.tags.some((t) => normalizeText(t) === norm)
        ? { ...f, tags: f.tags.filter((t) => normalizeText(t) !== norm) }
        : { ...f, tags: [...f.tags, tag] },
  }
}

function isDietTag(tag: string): boolean {
  return DIET_TAGS.some((t) => normalizeText(t) === normalizeText(tag))
}

/**
 * Les rubriques de l'écran de filtres, dans l'ordre de la maquette. Les
 * ingrédients (avec / sans) ont leur propre bloc de saisie : leurs puces
 * viennent de `ingredientOptions`.
 */
export function filterSections(ctx: FilterContext): FilterSection[] {
  const occasionTags = [...SUGGESTED_TAGS, ...ctx.usedTags].filter(
    (t, i, all) =>
      !isDietTag(t) && all.findIndex((o) => normalizeText(o) === normalizeText(t)) === i,
  )
  const me = ctx.members.find((m) => m.id === ctx.meId)
  const others = ctx.members.filter((m) => m.id !== ctx.meId)
  const people = me ? [me, ...others] : others

  return [
    {
      id: 'regime',
      label: 'Régime',
      hint: 'Calculé à partir des ingrédients',
      options: [
        ...DIET_FILTERS.map<FilterOption>((d) => ({
          key: `diet:${d}`,
          label: DIET_FILTER_LABELS[d],
          isOn: (f) => f.diet === d,
          toggle: (f) => ({ ...f, diet: f.diet === d ? null : d }),
        })),
        ...DIET_TAGS.map(tagOption),
      ],
    },
    {
      id: 'saison',
      label: 'Saison',
      hint: 'Calculée à partir des fruits et légumes de la recette',
      options: SEASON_FILTERS.map((s) => listOption('seasons', s, SEASON_FILTER_LABELS[s])),
    },
    {
      id: 'temps',
      label: 'Temps total',
      hint: 'Préparation, cuisson et repos',
      options: TIME_BUCKETS.map<FilterOption>((b) => ({
        key: `time:${b.id}`,
        label: b.label,
        isOn: (f) => f.time === b.id,
        toggle: (f) => ({ ...f, time: f.time === b.id ? null : b.id }),
      })),
    },
    {
      id: 'plat',
      label: 'Type de plat',
      options: COURSES.map((c) => listOption('courses', c, COURSE_LABELS[c])),
    },
    {
      id: 'difficulte',
      label: 'Difficulté',
      options: DIFFICULTIES.map((d) => listOption('difficulties', d, DIFFICULTY_LABELS[d])),
    },
    {
      id: 'occasion',
      label: 'Occasion',
      hint: 'Étiquettes des recettes',
      options: occasionTags.map(tagOption),
    },
    {
      id: 'personnes',
      label: 'Personnes',
      hint: 'Ajoutée par ou favorite de…',
      options: [
        ...people.map((m) =>
          listOption(
            'favoriteOf',
            m.id,
            m.id === ctx.meId ? 'Mes favoris' : `Favoris de ${m.name}`,
          ),
        ),
        ...people.map((m) =>
          listOption(
            'addedBy',
            m.id,
            m.id === ctx.meId ? 'Ajoutées par moi' : `Ajoutée par ${m.name}`,
          ),
        ),
      ],
    },
  ]
}

/** Puces « Avec poireau » / « Sans champignons » des ingrédients choisis. */
export function ingredientOptions(f: SearchFilters, ctx: FilterContext): FilterOption[] {
  const name = (id: string) => ctx.ingredientNames.get(id)?.toLowerCase() ?? 'ingrédient inconnu'
  return [
    ...f.withIngredients.map((id) => listOption('withIngredients', id, `Avec ${name(id)}`)),
    ...f.withoutIngredients.map((id) => listOption('withoutIngredients', id, `Sans ${name(id)}`)),
  ]
}

/** Toutes les puces choisies, pour les afficher (et les retirer) au-dessus des résultats. */
export function activeOptions(f: SearchFilters, ctx: FilterContext): FilterOption[] {
  const fromSections = filterSections(ctx).flatMap((s) => s.options.filter((o) => o.isOn(f)))
  // Une étiquette choisie hors des listes (lien partagé) reste visible et retirable.
  const shownTags = new Set(fromSections.filter((o) => o.key.startsWith('tags:')).map((o) => o.key))
  const extraTags = f.tags.map(tagOption).filter((o) => !shownTags.has(o.key))
  // Personne d'un autre groupe (lien partagé) : la puce reste là pour pouvoir la retirer.
  const known = new Set(ctx.members.map((m) => m.id))
  const unknownPeople = [
    ...f.favoriteOf
      .filter((id) => !known.has(id))
      .map((id) => listOption('favoriteOf', id, 'Favoris d’une personne inconnue')),
    ...f.addedBy
      .filter((id) => !known.has(id))
      .map((id) => listOption('addedBy', id, 'Ajoutée par une personne inconnue')),
  ]
  return [...fromSections, ...extraTags, ...unknownPeople, ...ingredientOptions(f, ctx)]
}
