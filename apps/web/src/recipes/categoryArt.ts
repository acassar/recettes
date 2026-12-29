import type { IngredientCategory } from '@recettes/shared'

/**
 * Dessin de chaque rayon, pour un ingrédient sans dessin à lui. Même style que
 * les dessins de départ du catalogue (`apps/api/src/db/starter-art.ts`).
 */
const svg = (content: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${content}</svg>`

export const CATEGORY_ART: Record<IngredientCategory, string> = {
  // Carotte
  legume: svg(
    '<path d="M42 20c-3-7-2-12 1-16 4 4 5 9 3 14zM45 21c3-7 8-10 15-9-1 7-6 11-13 12z" fill="#5C9A55"/><path d="M34 17c7-4 17 5 13 13-3 6-28 28-39 31-3 1-5-1-4-4C7 46 28 20 34 17z" fill="#E8833A"/><path d="M27 29l7 6M19 40l6 5" stroke="#C9652A" stroke-width="2.500" stroke-linecap="round" fill="none"/>',
  ),
  // Pomme
  fruit: svg(
    '<path d="M32 20c-9-6-24-2-24 14 0 14 10 26 18 26 3 0 4-1 6-1s3 1 6 1c8 0 18-12 18-26 0-16-15-20-24-14z" fill="#C8472A"/><path d="M32 20c0-6 1-10 4-14" stroke="#7D5232" stroke-width="3" stroke-linecap="round" fill="none"/><path d="M36 14c3-7 9-10 17-9-1 8-8 12-17 9z" fill="#3F7A45"/><path d="M15 33c1-5 4-8 9-8" stroke="#E98A6E" stroke-width="3.500" stroke-linecap="round" fill="none"/>',
  ),
  herbe: svg(
    '<path d="M32 60V22" stroke="#3F7A45" stroke-width="3" stroke-linecap="round" fill="none"/><path d="M32 26c-8-6-8-15 0-22 8 7 8 16 0 22zM31 42c-12 1-19-5-20-15 11-1 19 5 20 15zM33 42c12 1 19-5 20-15-11-1-19 5-20 15z" fill="#5C9A55"/><path d="M31 56c-9 1-15-3-17-11 9-1 15 3 17 11zM33 56c9 1 15-3 17-11-9-1-15 3-17 11z" fill="#3F7A45"/>',
  ),
  // Steak
  viande: svg(
    '<path d="M10 24C16 10 40 6 51 15c10 8 7 23-3 27-9 3-12 1-18 8-7 8-20 5-23-5-2-7 0-14 3-21z" fill="#F0C9B6"/><path d="M15 26c5-11 24-14 32-7 7 6 5 16-3 18-9 3-13 2-19 9-4 5-12 3-13-3-1-5 1-12 3-17z" fill="#B8402F"/><circle cx="39" cy="26" r="5" fill="#F0C9B6"/>',
  ),
  poisson: svg(
    '<path d="M43 32l16-13c-3 9-3 17 0 26z" fill="#5E8AA3"/><path d="M4 33c10-16 32-19 44-1-12 18-34 17-44 1z" fill="#86AFC4"/><path d="M4 33c10 16 32 17 44-1-14 7-29 8-44 1z" fill="#C9DDE6"/><path d="M20 23c4 6 4 13 0 20" stroke="#5E8AA3" stroke-width="2.500" stroke-linecap="round" fill="none"/><circle cx="13" cy="30" r="2.200" fill="#1E2A22"/>',
  ),
  // Bouteille de lait
  cremerie: svg(
    '<rect x="24" y="4" width="16" height="8" rx="2" fill="#86AFC4"/><path d="M25 12h14c0 9 8 11 8 21v22c0 3-2 5-5 5H22c-3 0-5-2-5-5V33c0-10 8-12 8-21z" fill="#E3ECEF"/><path d="M17 34c8 4 20-4 30 0v21c0 3-2 5-5 5H22c-3 0-5-2-5-5z" fill="#FFFDF6"/><path d="M23 41v11" stroke="#D5E0E4" stroke-width="3" stroke-linecap="round" fill="none"/>',
  ),
  // Épi de blé
  feculent: svg(
    '<path d="M32 60V16" stroke="#B98A35" stroke-width="3" stroke-linecap="round" fill="none"/><path d="M32 18c-6-5-6-10 0-15 6 5 6 10 0 15zM31 30c-9 0-13-5-13-12 8 0 13 5 13 12zM33 30c9 0 13-5 13-12-8 0-13 5-13 12z" fill="#E9BE5C"/><path d="M31 42c-9 0-13-5-13-12 8 0 13 5 13 12zM33 42c9 0 13-5 13-12-8 0-13 5-13 12z" fill="#DDAA45"/><path d="M31 54c-9 0-13-5-13-12 8 0 13 5 13 12zM33 54c9 0 13-5 13-12-8 0-13 5-13 12z" fill="#CC9738"/>',
  ),
  // Haricots secs
  legumineuse: svg(
    '<path d="M8 22c2-12 18-15 24-6 4 6 1 12-4 11-4-1-5 2-7 5-4 6-15 1-13-10z" fill="#B5634A"/><path d="M34 40c-3-11 8-22 18-17 6 3 6 10 1 11-4 1-4 4-3 8 1 8-13 9-16-2z" fill="#D49A6A"/><path d="M12 50c-1-9 9-15 17-11 6 3 6 9 2 10-3 1-4 3-4 6-1 7-14 5-15-5z" fill="#8C4634"/><path d="M14 21c1-4 4-6 8-6M40 34c0-3 3-6 6-6M17 48c1-3 4-4 7-4" stroke="#F0C9A6" stroke-width="2.500" stroke-linecap="round" fill="none"/>',
  ),
  // Bocal
  epicerie: svg(
    '<rect x="15" y="5" width="34" height="11" rx="3" fill="#C8472A"/><path d="M18 16h28c4 3 6 7 6 11v26c0 4-3 7-7 7H19c-4 0-7-3-7-7V27c0-4 2-8 6-11z" fill="#E3ECEF"/><path d="M12 30h40v23c0 4-3 7-7 7H19c-4 0-7-3-7-7z" fill="#DDAA45"/><rect x="19" y="36" width="26" height="15" rx="2" fill="#FFFDF6"/><path d="M25 43h14" stroke="#B98A35" stroke-width="2.500" stroke-linecap="round" fill="none"/>',
  ),
  // Mortier
  epice: svg(
    '<path d="M36 30L50 6" stroke="#B98A5E" stroke-width="7" stroke-linecap="round" fill="none"/><ellipse cx="32" cy="30" rx="25" ry="7" fill="#C8742A"/><path d="M7 30c6 6 44 6 50 0 0 13-6 20-14 23v7H21v-7C13 50 7 43 7 30z" fill="#8D978F"/><path d="M14 39c1 4 3 7 6 9" stroke="#B9C1BA" stroke-width="3" stroke-linecap="round" fill="none"/>',
  ),
  boisson: svg(
    '<path d="M14 12h36l-4 44c0 2-2 4-5 4H23c-3 0-5-2-5-4z" fill="#D6E6EC"/><path d="M16 26c10-4 22 4 32 0l-3 30c0 2-2 3-4 3H23c-2 0-4-1-4-3z" fill="#7FB4CC"/><path d="M34 34L43 4" stroke="#C8472A" stroke-width="3.500" stroke-linecap="round" fill="none"/><path d="M23 33l1 15" stroke="#B9DAE7" stroke-width="3" stroke-linecap="round" fill="none"/>',
  ),
  // Panier
  autre: svg(
    '<path d="M14 30C14 4 50 4 50 30" stroke="#A8743C" stroke-width="4" stroke-linecap="round" fill="none"/><path d="M8 30h48l-6 26c-1 3-3 4-5 4H19c-2 0-4-1-5-4z" fill="#D2A063"/><rect x="5" y="26" width="54" height="9" rx="4" fill="#A8743C"/><path d="M22 41l2 13M32 41v13M42 41l-2 13" stroke="#A8743C" stroke-width="3" stroke-linecap="round" fill="none"/>',
  ),
}
