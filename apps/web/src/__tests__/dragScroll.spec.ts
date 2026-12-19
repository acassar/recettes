import { describe, expect, it, vi } from 'vitest'
import { defineComponent, h, withDirectives } from 'vue'
import { mount } from '@vue/test-utils'
import { vDragScroll } from '@/directives/dragScroll'

function mountList(onClick: () => void) {
  const Comp = defineComponent({
    setup: () => () =>
      withDirectives(h('ul', [h('li', [h('button', { onClick }, 'Chou')])]), [[vDragScroll]]),
  })
  const wrapper = mount(Comp, { attachTo: document.body })
  const ul = wrapper.get('ul').element as HTMLElement
  // jsdom ne calcule pas de mise en page : on simule une liste qui déborde.
  Object.defineProperty(ul, 'scrollWidth', { value: 1000 })
  Object.defineProperty(ul, 'clientWidth', { value: 300 })
  return { wrapper, ul, button: wrapper.get('button').element }
}

const mouse = (target: EventTarget, type: string, clientX: number, buttons = 1) =>
  target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX, buttons }))

describe('v-drag-scroll', () => {
  it('fait défiler la liste quand on la glisse à la souris', () => {
    const onClick = vi.fn<() => void>()
    const { wrapper, ul, button } = mountList(onClick)
    ul.scrollLeft = 100

    mouse(button, 'mousedown', 200)
    mouse(window, 'mousemove', 150)
    expect(ul.scrollLeft).toBe(150)
    expect(ul.classList.contains('is-dragging')).toBe(true)

    mouse(window, 'mouseup', 150)
    mouse(button, 'click', 150)
    expect(onClick).not.toHaveBeenCalled()
    expect(ul.classList.contains('is-dragging')).toBe(false)
    wrapper.unmount()
  })

  it('laisse passer un simple clic', () => {
    const onClick = vi.fn<() => void>()
    const { wrapper, ul, button } = mountList(onClick)

    mouse(button, 'mousedown', 200)
    mouse(window, 'mousemove', 202)
    mouse(window, 'mouseup', 202)
    mouse(button, 'click', 202)
    expect(onClick).toHaveBeenCalledOnce()
    expect(ul.scrollLeft).toBe(0)
    wrapper.unmount()
  })

  it('arrête de suivre la souris si le bouton a été relâché hors de la page', () => {
    const { wrapper, ul, button } = mountList(() => {})
    ul.scrollLeft = 100

    mouse(button, 'mousedown', 200)
    mouse(window, 'mousemove', 150)
    mouse(window, 'mousemove', 100, 0)
    mouse(window, 'mousemove', 50)
    expect(ul.scrollLeft).toBe(150)
    expect(ul.classList.contains('is-dragging')).toBe(false)
    wrapper.unmount()
  })
})
