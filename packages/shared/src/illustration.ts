import { z } from 'zod'

/**
 * Icône d'un ingrédient : un petit SVG autonome (cadre 64 × 64, aplats de
 * couleur), envoyé par l'API et gardé en base. Seuls les tracés simples sont
 * acceptés : ni script, ni style, ni image, ni lien, ni texte, ni entité.
 */
export const ILLUSTRATION_MAX_LENGTH = 4096
export const ILLUSTRATION_VIEW_BOX = '0 0 64 64'

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg'
const SHAPES = new Set(['g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon'])
const ATTRIBUTES = new Set(
  (
    'd points transform x y width height cx cy r rx ry x1 y1 x2 y2 ' +
    'fill fill-rule fill-opacity clip-rule opacity ' +
    'stroke stroke-width stroke-linecap stroke-linejoin stroke-opacity'
  ).split(' '),
)
const ROOT_ATTRIBUTES = new Set(['xmlns', 'viewBox', 'width', 'height', 'fill'])

/** Nombres, tracés, couleurs (`#5C9A55`, `none`) et transformations. */
const SAFE_VALUE = /^[\w \t\r\n#.,()+%-]*$/
// Espaces du XML seulement : `\s` accepterait l'espace insécable, illisible pour un navigateur.
const TAG = /<(\/?)([a-zA-Z]+)((?:[ \t\r\n]+[a-zA-Z][\w:-]*="[^"<&]*")*)[ \t\r\n]*(\/?)>/y
const ATTRIBUTE = /([a-zA-Z][\w:-]*)="([^"]*)"/g

/** Raison du refus d'une icône, ou `null` si elle est acceptée. */
export function illustrationError(svg: string): string | null {
  if (svg.length > ILLUSTRATION_MAX_LENGTH) {
    return `Icône trop lourde (${ILLUSTRATION_MAX_LENGTH} caractères au plus)`
  }
  const open: string[] = []
  let shapes = 0
  let position = 0
  while (position < svg.length) {
    TAG.lastIndex = position
    const match = TAG.exec(svg)
    if (!match) return 'SVG illisible : seules des balises de tracé sont acceptées, sans texte'
    position = TAG.lastIndex
    while (/[ \t\r\n]/.test(svg.charAt(position))) position++
    const [, closing, tag = '', attributes = '', selfClosing] = match

    if (closing) {
      if (attributes || selfClosing || open.pop() !== tag) return 'SVG mal formé'
      if (!open.length && position < svg.length) return 'Un seul élément <svg> est attendu'
      continue
    }

    const isRoot = open.length === 0
    if (isRoot !== (tag === 'svg')) {
      return isRoot ? 'L’icône doit commencer par <svg>' : 'Balise refusée : <svg> imbriqué'
    }
    if (isRoot && selfClosing) return 'Icône vide'
    if (!isRoot && !SHAPES.has(tag)) return `Balise refusée : <${tag}>`

    const values = new Map<string, string>()
    for (const [, name = '', value = ''] of attributes.matchAll(ATTRIBUTE)) {
      if (values.has(name)) return `Attribut en double : ${name}`
      if (!(isRoot ? ROOT_ATTRIBUTES : ATTRIBUTES).has(name)) return `Attribut refusé : ${name}`
      if (name !== 'xmlns' && (!SAFE_VALUE.test(value) || /url/i.test(value))) {
        return `Valeur refusée pour l’attribut ${name}`
      }
      values.set(name, value)
    }
    if (isRoot && values.get('xmlns') !== SVG_NAMESPACE) return `xmlns="${SVG_NAMESPACE}" attendu`
    if (isRoot && values.get('viewBox') !== ILLUSTRATION_VIEW_BOX) {
      return `viewBox="${ILLUSTRATION_VIEW_BOX}" attendu`
    }
    if (!isRoot && tag !== 'g') shapes++
    if (!selfClosing) open.push(tag)
  }
  if (open.length) return 'SVG mal formé'
  return shapes ? null : 'Icône vide'
}

/** Corps de `PUT /api/ingredients/:id/illustration`. */
export const illustrationInputSchema = z.object({
  svg: z
    .string()
    .trim()
    .superRefine((svg, ctx) => {
      const message = illustrationError(svg)
      if (message) ctx.addIssue({ code: 'custom', message })
    }),
})
export type IllustrationInput = z.infer<typeof illustrationInputSchema>

export interface IllustrationDto {
  svg: string
}
