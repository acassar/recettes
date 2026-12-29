import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { routes } from '@/router'
import { useConfirm } from '@/composables/useConfirm'
import TimerBar from '@/components/TimerBar.vue'
import FollowRecipeView from '@/views/FollowRecipeView.vue'
import { FOLLOW_KEY, useFollowStore } from '@/stores/follow'
import { STORAGE_KEY } from '@/stores/session'
import type { RecipeDto } from '@recettes/shared'
import { group, mockFetch } from './helpers'
import { recipe } from './recipes'

const steps = [
  'Émince les oignons.',
  'Ajoute le potimarron et laisse cuire 25 min.',
  'Mixe et sers.',
]
const views: VueWrapper[] = []

async function mountView(path = '/recettes/r1/suivre', overrides: Partial<RecipeDto> = {}) {
  const calls: { url: string; init?: RequestInit }[] = []
  mockFetch((url, init) => {
    calls.push({ url, init })
    if (url === '/api/groups/secret') return { body: group }
    return { body: recipe({ steps, ...overrides }) }
  })
  const router = createRouter({ history: createMemoryHistory(), routes })
  await router.push(path)
  const wrapper = mount(FollowRecipeView, { props: { id: 'r1' }, global: { plugins: [router] } })
  views.push(wrapper)
  await flushPromises()
  const click = async (text: string) => {
    const button = wrapper.findAll('button').find((b) => b.text() === text)
    if (!button) throw new Error(`Bouton introuvable : ${text}`)
    await button.trigger('click')
    await flushPromises()
  }
  return { wrapper, router, calls, click }
}

describe('Suivi d’une recette', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
    vi.setSystemTime(new Date(2026, 11, 29, 19))
    setActivePinia(createPinia())
    localStorage.clear()
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ activeToken: 'secret', members: { secret: 'm1' } }),
    )
  })
  afterEach(() => {
    views.splice(0).forEach((v) => v.unmount())
    vi.useRealTimers()
  })

  it('fait sortir les ingrédients, pour le nombre de parts choisi sur la fiche', async () => {
    const { wrapper, click } = await mountView('/recettes/r1/suivre?parts=8')
    expect(wrapper.get('h1').text()).toBe('Sors les ingrédients')
    expect(wrapper.text()).toContain('8 parts')
    const lines = wrapper.findAll('.follow__check')
    expect(lines[0]!.text()).toContain('2 kg')
    expect(wrapper.findAll('img.art')).toHaveLength(2)
    await lines[0]!.trigger('click')
    expect(lines[0]!.attributes('aria-pressed')).toBe('true')
    expect(wrapper.text()).toContain('1 sur 2 prêt')
    await click('Commencer la recette')
    expect(wrapper.get('h1').text()).toBe(steps[0])
  })

  it('montre à chaque étape ses ingrédients, au bouton comme au clavier', async () => {
    const { wrapper, click } = await mountView()
    await click('Commencer la recette')
    expect(wrapper.text()).toContain('Étape 1 sur 3')
    expect(wrapper.findAll('.follow__tile').map((t) => t.find('span').text())).toEqual(['Oignon'])
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
    await flushPromises()
    expect(wrapper.get('h1').text()).toBe(steps[1])
    expect(wrapper.findAll('.follow__tile').map((t) => t.find('span').text())).toEqual([
      'Potimarron',
    ])
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }))
    await flushPromises()
    expect(wrapper.get('h1').text()).toBe(steps[0])
  })

  it('décompte, met en pause, ajoute une minute et sonne', async () => {
    const { wrapper, click } = await mountView()
    await click('Commencer la recette')
    await click('Étape suivante')
    const time = () => wrapper.get('.follow__timer-time').text()
    expect(time()).toBe('25:00')
    await click('Démarrer')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(time()).toBe('24:00')
    await click('Pause')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(time()).toBe('24:00')
    await click('+1 min')
    expect(time()).toBe('25:00')
    await click('Reprendre')
    // Il continue pendant l'étape suivante, et prévient.
    await click('Étape suivante')
    expect(wrapper.get('.follow__other').text()).toContain('Minuteur de l’étape 2')
    await vi.advanceTimersByTimeAsync(25 * 60_000)
    expect(wrapper.get('.follow__other').text()).toContain('c’est l’heure !')
    await wrapper.get('.follow__other').trigger('click')
    expect(useFollowStore().timers).toEqual([])
    expect(wrapper.get('h1').text()).toBe(steps[1])
  })

  it('reprend où on en était, minuteur compris, mais pas le lendemain', async () => {
    const { click } = await mountView()
    await click('Commencer la recette')
    await click('Étape suivante')
    await click('Démarrer')
    await vi.advanceTimersByTimeAsync(5 * 60_000)

    setActivePinia(createPinia())
    const { wrapper } = await mountView()
    expect(wrapper.get('h1').text()).toBe(steps[1])
    expect(wrapper.get('.follow__timer-time').text()).toBe('20:00')

    vi.setSystemTime(new Date(2026, 11, 31, 19))
    setActivePinia(createPinia())
    const next = await mountView()
    expect(next.wrapper.get('h1').text()).toBe('Sors les ingrédients')
  })

  it('ajoute la note du groupe à la fin, puis oublie la progression', async () => {
    const { wrapper, router, calls, click } = await mountView()
    await click('Commencer la recette')
    await click('Étape suivante')
    await click('Étape suivante')
    await click('C’est prêt')
    expect(wrapper.get('h1').text()).toContain('à table')
    await wrapper.get('textarea').setValue('  Avec du cumin. ')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    const post = calls.find((c) => c.init?.method === 'POST')!
    expect(post.url).toBe('/api/recipes/r1/notes')
    expect(JSON.parse(post.init!.body as string)).toEqual({ text: 'Avec du cumin.' })
    // L'écran de la fiche se charge à la demande : la navigation peut tarder.
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('recipe'))
    await vi.waitFor(() => expect(localStorage.getItem(FOLLOW_KEY)).toBe('{}'))
  })

  it('demande avant d’arrêter un minuteur en terminant', async () => {
    const { wrapper, router, click } = await mountView()
    await click('Commencer la recette')
    await click('Étape suivante')
    await click('Démarrer')
    await click('Étape suivante')
    await click('C’est prêt')
    const { request, answer } = useConfirm()
    await wrapper.get('form').trigger('submit')
    expect(request.value?.title).toBe('Arrêter le minuteur ?')
    answer(false)
    await flushPromises()
    expect(router.currentRoute.value.name).toBe('follow')
    expect(useFollowStore().timers).toHaveLength(1)

    await wrapper.get('form').trigger('submit')
    answer(true)
    await vi.waitFor(() => expect(localStorage.getItem(FOLLOW_KEY)).toBe('{}'))
  })

  it('passe à une autre recette sans garder l’écran de fin ni la note', async () => {
    const { wrapper, click } = await mountView()
    await click('Commencer la recette')
    await click('Étape suivante')
    await click('Étape suivante')
    await click('C’est prêt')
    await wrapper.get('textarea').setValue('Pour r1')
    await wrapper.setProps({ id: 'r2' })
    await flushPromises()
    expect(wrapper.get('h1').text()).toBe('Sors les ingrédients')
  })

  it('oublie au réveil de l’app ce qui a expiré, sans sonner', async () => {
    const { wrapper, click } = await mountView()
    await click('Commencer la recette')
    await click('Étape suivante')
    await click('Démarrer')
    const follow = useFollowStore()
    // L'app dort deux heures : le minuteur est fini depuis trop longtemps.
    vi.setSystemTime(Date.now() + 2 * 3600_000)
    document.dispatchEvent(new Event('visibilitychange'))
    await flushPromises()
    expect(follow.timers).toEqual([])
    expect(wrapper.get('h1').text()).toBe(steps[1])
    // Trois jours : la recette repart du début.
    vi.setSystemTime(Date.now() + 3 * 24 * 3600_000)
    document.dispatchEvent(new Event('visibilitychange'))
    await flushPromises()
    expect(wrapper.get('h1').text()).toBe('Sors les ingrédients')
  })

  it('retrouve minuteur et ingrédients sortis après une modification de la recette', async () => {
    const first = await mountView()
    await first.wrapper.findAll('.follow__check')[0]!.trigger('click')
    await first.click('Commencer la recette')
    await first.click('Étape suivante')
    await first.click('Démarrer')
    first.wrapper.unmount()

    const { wrapper, click } = await mountView(undefined, {
      steps: [steps[0]!, 'Laisse reposer 10 min.', ...steps.slice(1)],
      ingredients: recipe().ingredients.map((i) => ({ ...i, id: `neuf-${i.id}` })),
    })
    expect(wrapper.get('h1').text()).toBe('Laisse reposer 10 min.')
    expect(wrapper.get('.follow__timer-time').text()).toBe('10:00')
    expect(wrapper.get('.follow__other').text()).toContain('Minuteur de l’étape 3')
    await wrapper.get('.follow__previous').trigger('click')
    await wrapper.get('.follow__previous').trigger('click')
    expect(wrapper.text()).toContain('1 sur 2 prêt')
    await click('Commencer la recette')
  })

  it('n’envoie la note qu’une fois, même en appuyant deux fois', async () => {
    const { wrapper, calls, click } = await mountView()
    await click('Commencer la recette')
    await click('Étape suivante')
    await click('Étape suivante')
    await click('C’est prêt')
    await wrapper.get('textarea').setValue('Avec du cumin.')
    await wrapper.get('form').trigger('submit')
    await wrapper.get('form').trigger('submit')
    await vi.waitFor(() => expect(localStorage.getItem(FOLLOW_KEY)).toBe('{}'))
    expect(calls.filter((c) => c.init?.method === 'POST')).toHaveLength(1)
  })

  it('revient à la fiche quand un autre onglet a terminé la recette', async () => {
    const { router, click } = await mountView()
    await click('Commencer la recette')
    localStorage.setItem(FOLLOW_KEY, '{}')
    window.dispatchEvent(new StorageEvent('storage', { key: FOLLOW_KEY }))
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('recipe'))
    expect(useFollowStore().progress('r1')).toBeUndefined()
  })

  it('garde distincts les minuteurs de deux étapes au même texte', () => {
    const follow = useFollowStore()
    const text = 'Laisse reposer 30 min.'
    follow.start({ recipeId: 'r1', groupId: 'g1', title: 'Pain', servings: 4 })
    follow.startTimer('r1', { id: '1-0', step: 1, text }, 1800)
    follow.startTimer('r1', { id: '3-0', step: 3, text }, 1800)
    follow.follows('r1', ['Pèse.', 'Pétris.', text, 'Façonne.', text])
    expect(follow.progress('r1')!.timers.map((t) => t.id)).toEqual(['2-0', '4-0'])
  })

  it('renvoie à la fiche une recette sans étapes', async () => {
    const { router } = await mountView(undefined, { steps: [] })
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('recipe'))
  })

  it('montre un minuteur en marche dans le reste de l’app', async () => {
    const follow = useFollowStore()
    follow.start({ recipeId: 'r1', groupId: 'g1', title: 'Velouté', servings: 4 })
    follow.startTimer('r1', { id: '1-0', step: 1, text: '' }, 90)
    const router = createRouter({ history: createMemoryHistory(), routes })
    await router.push('/recettes/r2')
    const bar = mount(TimerBar, { global: { plugins: [router] } })
    views.push(bar)
    expect(bar.text()).toContain('Velouté')
    expect(bar.text()).toContain('1:30')
  })
})
