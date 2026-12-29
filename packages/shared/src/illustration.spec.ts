import { describe, expect, it } from 'vitest'
import { ILLUSTRATION_MAX_LENGTH, illustrationError } from './illustration.js'

const svg = (content: string, attributes = 'viewBox="0 0 64 64"') =>
  `<svg xmlns="http://www.w3.org/2000/svg" ${attributes}>${content}</svg>`
const PATH = '<path d="M5 34L46 12c8 3-1.5e1 10z" fill="#F6D98A"/>'

describe('icône d’ingrédient', () => {
  it('accepte des tracés en aplats', () => {
    expect(illustrationError(svg(PATH))).toBeNull()
    expect(
      illustrationError(
        svg(
          `\n<g transform="rotate(12 32 32)" opacity=".5">\n${PATH}\n</g>\n<circle cx="18" cy="43" r="3.5" fill="none" stroke="#000" stroke-width="2"></circle>`,
          'viewBox="0 0 64 64" width="128" height="128"',
        ),
      ),
    ).toBeNull()
  })

  it.each([
    ['script', '<script>alert(1)</script>'],
    ['script vide', '<script/>'],
    ['style', '<style/>'],
    ['image', '<image href="https://exemple.fr/a.png"/>'],
    ['use', '<use href="#a"/>'],
    ['HTML', '<foreignObject/>'],
    ['métadonnées', '<metadata/>'],
    ['gestionnaire', '<path d="M0 0" onload="alert(1)"/>'],
    ['attribut style', '<path d="M0 0" style="fill:red"/>'],
    ['lien externe', '<path d="M0 0" fill="url(https://exemple.fr)"/>'],
    ['référence interne', '<path d="M0 0" fill="url(#a)"/>'],
    ['entité', '<path d="&#77;0 0"/>'],
    ['commentaire', '<!-- a -->'],
    ['CDATA', '<![CDATA[a]]>'],
    ['texte', 'Bonjour'],
    ['svg imbriqué', '<svg/>'],
    ['attribut en double', '<path d="M0 0" d="M1 1"/>'],
    ['espace insécable entre attributs', '<path\u00a0d="M0 0"/>'],
    ['espace insécable entre balises', '\u00a0<path d="M0 0"/>'],
    ['espace insécable dans une valeur', '<path d="M0\u00a00"/>'],
    ['balise non fermée', '<g>'],
    ['balises croisées', '<g><path d="M0 0"></g></path>'],
  ])('refuse : %s', (_, content) => {
    expect(illustrationError(svg(PATH + content))).not.toBeNull()
  })

  it('refuse un cadre différent, une icône vide, trop lourde ou mal entourée', () => {
    expect(illustrationError(svg(PATH, 'viewBox="0 0 24 24"'))).toContain('viewBox')
    expect(illustrationError(`<svg viewBox="0 0 64 64">${PATH}</svg>`)).toContain('xmlns')
    expect(illustrationError(svg(PATH, 'viewBox="0 0 64 64" onload="a"'))).toContain('onload')
    expect(illustrationError(svg('<g></g>'))).toBe('Icône vide')
    expect(illustrationError('')).toBe('Icône vide')
    expect(illustrationError(PATH)).toContain('<svg>')
    expect(illustrationError(svg(PATH) + svg(PATH))).not.toBeNull()
    expect(illustrationError(`<!DOCTYPE svg>${svg(PATH)}`)).not.toBeNull()
    expect(illustrationError(svg(PATH.repeat(ILLUSTRATION_MAX_LENGTH / 20)))).toContain('lourde')
  })
})
