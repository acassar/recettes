import type { Directive } from 'vue'

/** Distance (px) à partir de laquelle un appui devient un glisser et non un clic. */
const DRAG_THRESHOLD = 5

interface DragScrollState {
  onMouseDown: (e: MouseEvent) => void
  onClickCapture: (e: MouseEvent) => void
  onDragStart: (e: DragEvent) => void
  cleanup: () => void
}

const states = new WeakMap<HTMLElement, DragScrollState>()

/**
 * `v-drag-scroll` : fait défiler horizontalement une liste en la glissant à la
 * souris (sur téléphone, le doigt fait déjà défiler nativement). Un glisser
 * n'active pas le bouton sous le curseur au relâchement.
 */
export const vDragScroll: Directive<HTMLElement> = {
  mounted(el) {
    let startX = 0
    let startScroll = 0
    let dragged = false
    let suppressClick = false

    const onMouseMove = (e: MouseEvent) => {
      // Bouton relâché sans mouseup reçu (Alt-Tab, menu contextuel…).
      if ((e.buttons & 1) === 0) return stop()
      const dx = e.clientX - startX
      if (!dragged && Math.abs(dx) < DRAG_THRESHOLD) return
      if (!dragged) {
        dragged = true
        el.classList.add('is-dragging')
        // Une sélection de texte a pu démarrer avant le seuil : on l'efface.
        window.getSelection()?.removeAllRanges()
      }
      e.preventDefault()
      el.scrollLeft = startScroll - dx
    }

    const stop = () => {
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('mouseup', stop)
      window.removeEventListener('blur', stop)
      el.classList.remove('is-dragging')
      if (dragged) {
        suppressClick = true
        // Le clic suit le mouseup dans la même boucle ; s'il n'arrive pas
        // (relâché hors de la liste), on n'en bloque pas un autre plus tard.
        setTimeout(() => (suppressClick = false), 0)
      }
      dragged = false
    }

    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0 || el.scrollWidth <= el.clientWidth) return
      startX = e.clientX
      startScroll = el.scrollLeft
      dragged = false
      window.addEventListener('mousemove', onMouseMove)
      window.addEventListener('mouseup', stop)
      window.addEventListener('blur', stop)
    }

    const onClickCapture = (e: MouseEvent) => {
      if (!suppressClick) return
      suppressClick = false
      e.preventDefault()
      e.stopPropagation()
    }

    // Empêche le glisser-déposer natif (liens, images) de prendre la main.
    const onDragStart = (e: DragEvent) => e.preventDefault()

    el.addEventListener('mousedown', onMouseDown)
    el.addEventListener('click', onClickCapture, true)
    el.addEventListener('dragstart', onDragStart)
    el.classList.add('drag-scroll')
    states.set(el, { onMouseDown, onClickCapture, onDragStart, cleanup: stop })
  },
  unmounted(el) {
    const s = states.get(el)
    if (!s) return
    s.cleanup()
    el.removeEventListener('mousedown', s.onMouseDown)
    el.removeEventListener('click', s.onClickCapture, true)
    el.removeEventListener('dragstart', s.onDragStart)
    states.delete(el)
  },
}
