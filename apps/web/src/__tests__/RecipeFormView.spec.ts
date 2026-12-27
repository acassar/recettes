import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { UNITS } from '@recettes/shared'
import { routes } from '@/router'
import { useConfirm } from '@/composables/useConfirm'
import RecipeFormView from '@/views/RecipeFormView.vue'
// Écran d'arrivée après l'enregistrement : chargé d'avance, sinon son premier import dépasse l'attente.
import '@/views/RecipeView.vue'
import { draftKey } from '@/recipes/draft'
import { group, mockFetch, setReadySession } from './helpers'
import { catalog, recipe } from './recipes'

async function mountView(id?: string) {
  const router = createRouter({ history: createMemoryHistory(), routes })
  await router.push(id ? `/recettes/${id}/modifier` : '/ajouter')
  const wrapper = mount(RecipeFormView, {
    props: id ? { id } : {},
    global: { plugins: [router] },
    attachTo: document.body,
  })
  await flushPromises()
  return { wrapper, router }
}

type Route = Parameters<typeof mockFetch>[0]
const mockGroupFetch = (route: Route) =>
  mockFetch((url, init) => (url === '/api/groups/secret' ? { body: group } : route(url, init)))

describe('Formulaire de recette', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    // Session complète : la navigation vers les autres écrans n'est pas redirigée.
    localStorage.clear()
    setReadySession()
  })

  it('crée une recette avec un ingrédient choisi dans le catalogue', async () => {
    let sent: unknown
    const fetch = mockGroupFetch((url, init) => {
      if (url === '/api/ingredients') return { body: catalog }
      if (init.method === 'POST') {
        sent = JSON.parse(String(init.body))
        return { status: 201, body: recipe({ id: 'new' }) }
      }
      return { body: recipe({ id: 'new' }) }
    })
    const { wrapper, router } = await mountView()

    await wrapper.get('input[placeholder="Velouté de potimarron"]').setValue('Soupe')
    // Recherche sans accent : « echa » trouve « Échalote ».
    await wrapper.get('[aria-label="Ingrédient 1"]').setValue('echa')
    const options = wrapper.findAll('.picker__option')
    expect(options.map((o) => o.text())).toEqual(['Échalote'])
    await options[0]!.trigger('click')
    await wrapper.get('[aria-label="Quantité de l\'ingrédient 1"]').setValue('1,5')
    await wrapper.get('[aria-label="Étape 1"]').setValue('Tout mixer.')
    await wrapper
      .findAll('.chip-toggle')
      .find((b) => b.text() === 'Sans four')!
      .trigger('click')

    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(sent).toMatchObject({
      title: 'Soupe',
      course: 'plat',
      servings: 4,
      steps: ['Tout mixer.'],
      tags: ['Sans four'],
      ingredients: [{ ingredientId: 'i3', quantity: 1.5 }],
    })
    expect(fetch).not.toHaveBeenCalledWith('/api/recipes/new/photo', expect.anything())
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/recettes/new'))
    wrapper.unmount()
  })

  it('explique les conséquences d’un ingrédient hors catalogue avant de l’enregistrer', async () => {
    let sent: { ingredients: unknown[] } | undefined
    const fetch = mockGroupFetch((url, init) => {
      if (url === '/api/ingredients') return { body: catalog }
      if (init.method === 'POST') {
        sent = JSON.parse(String(init.body))
        return { status: 201, body: recipe({ id: 'new' }) }
      }
      return { body: recipe({ id: 'new' }) }
    })
    const { wrapper, router } = await mountView()
    await wrapper.get('input[placeholder="Velouté de potimarron"]').setValue('Houmous')
    await wrapper.get('[aria-label="Ingrédient 1"]').setValue('Tahini')
    expect(wrapper.text()).toContain('Hors catalogue')
    expect(wrapper.text()).toContain('Ajouter « Tahini » au catalogue')

    await wrapper.get('form').trigger('submit')
    await flushPromises()
    const panel = wrapper.get('[role="alertdialog"]')
    expect(panel.text()).toContain('« Tahini »')
    expect(panel.text()).toContain('pas rangé par rayon dans la liste de courses')
    expect(panel.text()).toContain('pas pour la saison')
    expect(panel.text()).toContain('ne sortira plus dans les recettes végétariennes')
    expect(document.activeElement).toBe(panel.element)
    expect(fetch).toHaveBeenCalledTimes(1) // le catalogue seulement : rien n'est envoyé

    await panel
      .findAll('button')
      .find((b) => b.text() === 'Enregistrer quand même')!
      .trigger('click')
    await flushPromises()
    expect(sent?.ingredients).toEqual([
      expect.objectContaining({ ingredientId: null, name: 'Tahini' }),
    ])
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/recettes/new'))
    wrapper.unmount()
  })

  it('ramène sur la ligne pour ajouter l’ingrédient au catalogue', async () => {
    mockGroupFetch(() => ({ body: catalog }))
    const { wrapper } = await mountView()
    await wrapper.get('input[placeholder="Velouté de potimarron"]').setValue('Houmous')
    const input = wrapper.get('[aria-label="Ingrédient 1"]')
    await input.setValue('Tahini')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    await wrapper
      .findAll('[role="alertdialog"] button')
      .find((b) => b.text() === 'Ajouter au catalogue')!
      .trigger('click')
    await flushPromises()
    expect(wrapper.find('[role="alertdialog"]').exists()).toBe(false)
    expect(document.activeElement).toBe(input.element)
    expect(wrapper.find('.picker__create').exists()).toBe(true)
    wrapper.unmount()
  })

  it('reconnaît un ingrédient écrit autrement et propose la bonne orthographe', async () => {
    let sent: { ingredients: unknown[] } | undefined
    mockGroupFetch((url, init) => {
      if (url === '/api/ingredients') return { body: catalog }
      if (init.method === 'POST') {
        sent = JSON.parse(String(init.body))
        return { status: 201, body: recipe({ id: 'new' }) }
      }
      return { body: recipe({ id: 'new' }) }
    })
    const { wrapper } = await mountView()
    await wrapper.get('input[placeholder="Velouté de potimarron"]').setValue('Omelette')
    // Faute de frappe : une proposition d'un clic.
    await wrapper.get('[aria-label="Ingrédient 1"]').setValue('Potimaron')
    const fix = wrapper.findAll('.picker__link').find((b) => b.text().startsWith('Tu voulais dire'))
    expect(fix?.text()).toBe('Tu voulais dire « Potimarron » ?')
    await fix!.trigger('click')
    // « Oeufs » sans choisir dans la liste : c'est l'« Œuf » du catalogue.
    await wrapper
      .findAll('button')
      .find((b) => b.text() === 'Ajouter un ingrédient')!
      .trigger('click')
    await wrapper.get('[aria-label="Ingrédient 2"]').setValue('Oeufs')
    expect(wrapper.text()).not.toContain('Hors catalogue')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.find('[role="alertdialog"]').exists()).toBe(false)
    expect(sent?.ingredients).toEqual([
      expect.objectContaining({ ingredientId: 'i1', name: null }),
      expect.objectContaining({ ingredientId: 'i4', name: null }),
    ])
    wrapper.unmount()
  })

  it('amène sur le champ en erreur', async () => {
    mockGroupFetch(() => ({ body: catalog }))
    const { wrapper } = await mountView()
    const scrolled = vi.fn<(arg?: boolean | ScrollIntoViewOptions) => void>()
    const original = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = scrolled
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    const title = wrapper.get('input[placeholder="Velouté de potimarron"]')
    expect(document.activeElement).toBe(title.element)
    expect(title.attributes('aria-invalid')).toBe('true')
    const described = title.attributes('aria-describedby')!
    expect(document.getElementById(described)?.textContent?.trim()).toBe('Le titre est obligatoire')
    expect(scrolled).toHaveBeenCalled()

    // Quantité illisible : focus sur la quantité de la bonne ligne.
    await title.setValue('Soupe')
    await wrapper.get('[aria-label="Ingrédient 1"]').setValue('Oignon')
    const qty = wrapper.get('[aria-label="Quantité de l\'ingrédient 1"]')
    await qty.setValue('beaucoup')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(document.activeElement).toBe(qty.element)
    expect(wrapper.get('[role="alert"]').text()).toBe(
      "La quantité de « Oignon » n'est pas un nombre.",
    )
    Element.prototype.scrollIntoView = original
    wrapper.unmount()
  })

  it('reprend la recette existante pour la modifier', async () => {
    let sent: { title: string; ingredients: unknown[] } | undefined
    mockGroupFetch((url, init) => {
      if (url === '/api/ingredients') return { body: catalog }
      if (init.method === 'PUT') {
        sent = JSON.parse(String(init.body))
        return { body: recipe() }
      }
      return { body: recipe() }
    })
    const { wrapper, router } = await mountView('r1')
    expect(wrapper.find('h1').text()).toBe('Modifier la recette')
    const titleInput = wrapper.get('input[placeholder="Velouté de potimarron"]')
    expect((titleInput.element as HTMLInputElement).value).toBe('Velouté de potimarron')
    await titleInput.setValue('Velouté rapide')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(sent?.title).toBe('Velouté rapide')
    expect(sent?.ingredients).toHaveLength(2)
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/recettes/r1'))
    wrapper.unmount()
  })

  it('propose toutes les unités, même quand une est déjà choisie, et garde les unités libres', async () => {
    let sent: { ingredients: unknown[] } | undefined
    const existing = recipe()
    existing.ingredients[1]!.unit = 'bol'
    mockGroupFetch((url, init) => {
      if (url === '/api/ingredients') return { body: catalog }
      if (init.method === 'PUT') sent = JSON.parse(String(init.body))
      return { body: existing }
    })
    const { wrapper } = await mountView('r1')
    const unit = (n: number) => wrapper.get(`[aria-label="Unité de l'ingrédient ${n}"]`)
    const value = (n: number) => (unit(n).element as HTMLSelectElement).value
    const labels = (n: number) =>
      unit(n)
        .findAll('option')
        .map((o) => o.text())

    expect(value(1)).toBe('kg')
    expect(labels(1)).toEqual(['Sans unité', ...UNITS, 'Autre…'])
    // Unité libre d'une recette existante : affichée telle quelle.
    expect(value(2)).toBe('bol')
    expect(labels(2)).toContain('bol')

    const chooseOther = async () => {
      await unit(1)
        .findAll('option')
        .find((o) => o.text() === 'Autre…')!
        .setValue()
      await flushPromises()
      expect(unit(1).element.tagName).toBe('INPUT')
      expect(document.activeElement).toBe(unit(1).element)
    }
    // « Autre… » puis rien : l'unité d'avant reste.
    await chooseOther()
    await unit(1).trigger('blur')
    expect(value(1)).toBe('kg')
    await chooseOther()
    await unit(1).setValue('poignée ')
    await unit(1).trigger('blur')
    expect(unit(1).element.tagName).toBe('SELECT')
    expect(value(1)).toBe('poignée')

    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(sent?.ingredients).toEqual([
      expect.objectContaining({ unit: 'poignée' }),
      expect.objectContaining({ unit: 'bol' }),
    ])
    wrapper.unmount()
  })

  it('rend un légume remplaçable hors saison', async () => {
    let sent: { ingredients: unknown[] } | undefined
    const courgette = {
      id: 'i9',
      name: 'Courgette',
      category: 'legume' as const,
      diet: 'vegan' as const,
      seasonMonths: [6, 7, 8, 9] as const,
    }
    mockGroupFetch((url, init) => {
      if (url === '/api/ingredients') return { body: [...catalog, courgette] }
      if (init.method === 'PUT') {
        sent = JSON.parse(String(init.body))
        return { body: recipe() }
      }
      return { body: recipe() }
    })
    const { wrapper } = await mountView('r1')
    // Seul le potimarron (saison limitée) propose un remplacement, pas l'oignon.
    expect(wrapper.findAll('.replace')).toHaveLength(1)
    expect(wrapper.get('.replace').text()).toContain('De saison : sept. → janv.')
    const choice = (label: string) =>
      wrapper.findAll('.replace__choice').find((b) => b.text() === label)!
    expect(choice('Indispensable').attributes('aria-pressed')).toBe('true')

    await choice('Remplaçants au choix').trigger('click')
    expect(wrapper.get('.replace__result').text()).toBe('Choisis au moins un remplaçant.')
    await wrapper.get('form').trigger('submit')
    expect(wrapper.get('[role="alert"]').text()).toContain(
      'Choisis au moins un remplaçant pour « Potimarron »',
    )
    expect(sent).toBeUndefined()
    await wrapper.get('.replace__suggestion').trigger('click')
    expect(wrapper.get('.replace__tag').text()).toBe('Courgette')
    expect(wrapper.get('.replace__result').text()).toBe(
      'Avec ces remplaçants, de saison : juin → janv.',
    )

    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(sent?.ingredients[0]).toMatchObject({ replaceable: 'liste', substituteIds: ['i9'] })
    wrapper.unmount()
  })

  it('signale un temps qui n’est pas un nombre', async () => {
    mockGroupFetch(() => ({ body: catalog }))
    const { wrapper } = await mountView()
    await wrapper.get('input[placeholder="Velouté de potimarron"]').setValue('Soupe')
    await wrapper.get('input[placeholder="15"]').setValue('1h')
    await wrapper.get('form').trigger('submit')
    expect(wrapper.get('[role="alert"]').text()).toBe(
      'Le temps de préparation doit être un nombre de minutes.',
    )
    wrapper.unmount()
  })

  it('repart d’un formulaire vide quand on passe de la modification à l’ajout', async () => {
    mockGroupFetch((url) => (url === '/api/ingredients' ? { body: catalog } : { body: recipe() }))
    const { wrapper } = await mountView('r1')
    const titleInput = () =>
      wrapper.get('input[placeholder="Velouté de potimarron"]').element as HTMLInputElement
    expect(titleInput().value).toBe('Velouté de potimarron')
    await wrapper.setProps({ id: undefined })
    await flushPromises()
    expect(wrapper.find('h1').text()).toBe('Nouvelle recette')
    expect(titleInput().value).toBe('')
    wrapper.unmount()
  })

  describe('brouillon', () => {
    type Wrapper = Awaited<ReturnType<typeof mountView>>['wrapper']
    const titleOf = (w: Wrapper) => w.get('input[placeholder="Velouté de potimarron"]')
    const valueOf = (w: Wrapper, label: string) =>
      (w.get(`[aria-label="${label}"]`).element as HTMLInputElement).value
    const button = (w: Wrapper, text: string) => w.findAll('button').find((b) => b.text() === text)!
    const stored = () => localStorage.getItem(draftKey(group.id))

    async function startDraft() {
      const { wrapper } = await mountView()
      await titleOf(wrapper).setValue('Cookies')
      await wrapper.get('[aria-label="Ingrédient 1"]').setValue('echa')
      await wrapper.get('.picker__option').trigger('click')
      await wrapper.get('[aria-label="Quantité de l\'ingrédient 1"]').setValue('1,5')
      await button(wrapper, 'Ajouter une étape').trigger('click')
      await wrapper.get('[aria-label="Étape 2"]').setValue('Cuire.')
      return wrapper
    }

    it('retrouve la saisie après être sorti du formulaire', async () => {
      let sent: { ingredients: unknown[] } | undefined
      mockGroupFetch((url, init) => {
        if (url === '/api/ingredients') return { body: catalog }
        if (init.method === 'POST') sent = JSON.parse(String(init.body))
        return { status: 201, body: recipe({ id: 'new' }) }
      })
      ;(await startDraft()).unmount()

      const { wrapper } = await mountView()
      expect((titleOf(wrapper).element as HTMLInputElement).value).toBe('Cookies')
      expect(valueOf(wrapper, 'Ingrédient 1')).toBe('Échalote')
      expect(valueOf(wrapper, 'Étape 2')).toBe('Cuire.')
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      expect(sent?.ingredients).toEqual([
        expect.objectContaining({ ingredientId: 'i3', quantity: 1.5 }),
      ])
      // Enregistrée : le prochain ajout repart de zéro.
      expect(stored()).toBeNull()
      wrapper.unmount()
    })

    it('garde le brouillon si l’enregistrement échoue', async () => {
      mockGroupFetch((url) =>
        url === '/api/ingredients' ? { body: catalog } : { status: 500, body: {} },
      )
      const wrapper = await startDraft()
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      expect(wrapper.find('[role="alert"]').exists()).toBe(true)
      expect(stored()).toContain('Cookies')
      wrapper.unmount()
    })

    /** Faux serveur dont les écritures (POST, PUT) attendent `answer()`. */
    function slowSaves() {
      let answer = () => {}
      const answered = new Promise<void>((resolve) => (answer = resolve))
      const immediate = mockGroupFetch((url) =>
        url === '/api/ingredients' ? { body: catalog } : { body: recipe() },
      )
      vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
        if (init.method === 'POST' || init.method === 'PUT') await answered
        return immediate(url, init)
      })
      return answer
    }

    it('ne repropose pas une recette dont l’enregistrement est en cours', async () => {
      const answer = slowSaves()
      const first = await startDraft()
      await first.get('form').trigger('submit')
      await flushPromises()
      first.unmount()

      const { wrapper } = await mountView()
      expect(wrapper.find('form').exists()).toBe(false)
      answer()
      await vi.waitFor(() => expect(wrapper.find('form').exists()).toBe(true))
      expect((titleOf(wrapper).element as HTMLInputElement).value).toBe('')
      expect(stored()).toBeNull()
      wrapper.unmount()
    })

    it('garde le brouillon quand c’est une autre recette qui s’enregistre', async () => {
      const answer = slowSaves()
      ;(await startDraft()).unmount()
      const { wrapper } = await mountView('r1')
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      await wrapper.setProps({ id: undefined })
      await flushPromises()
      expect((titleOf(wrapper).element as HTMLInputElement).value).toBe('Cookies')
      answer()
      await flushPromises()
      expect(stored()).toContain('Cookies')
      wrapper.unmount()
    })

    it('prévient si l’appareil ne peut pas garder le brouillon', async () => {
      mockGroupFetch(() => ({ body: catalog }))
      const wrapper = await startDraft()
      const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new DOMException('plein', 'QuotaExceededError')
      })
      await titleOf(wrapper).setValue('Cookies au chocolat')
      expect(wrapper.text()).toContain("Cet appareil n'a pas pu garder ton brouillon.")
      expect(stored()).toBeNull()
      full.mockRestore()
      wrapper.unmount()
    })

    it('efface tout après confirmation', async () => {
      mockGroupFetch(() => ({ body: catalog }))
      const wrapper = await startDraft()
      await button(wrapper, 'Tout effacer').trigger('click')
      expect(stored()).toContain('Cookies')
      await button(wrapper, 'Effacer').trigger('click')
      expect((titleOf(wrapper).element as HTMLInputElement).value).toBe('')
      expect(wrapper.find('[aria-label="Étape 2"]').exists()).toBe(false)
      expect(stored()).toBeNull()
      expect(button(wrapper, 'Tout effacer').attributes('disabled')).toBeDefined()
      wrapper.unmount()
    })

    it('garde le nom d’un ingrédient supprimé du catalogue entre-temps', async () => {
      let current = catalog
      mockGroupFetch(() => ({ body: current }))
      ;(await startDraft()).unmount()
      current = catalog.filter((c) => c.id !== 'i3')
      const { wrapper } = await mountView()
      expect(valueOf(wrapper, 'Ingrédient 1')).toBe('Échalote')
      expect(wrapper.text()).toContain('Hors catalogue')
      wrapper.unmount()
    })

    it('ne mélange pas le brouillon avec la modification d’une recette', async () => {
      mockGroupFetch((url) => (url === '/api/ingredients' ? { body: catalog } : { body: recipe() }))
      const wrapper = await startDraft()
      const before = stored()
      await wrapper.setProps({ id: 'r1' })
      await flushPromises()
      expect(button(wrapper, 'Tout effacer')).toBeUndefined()
      await titleOf(wrapper).setValue('Velouté rapide')
      expect(stored()).toBe(before)
      await wrapper.setProps({ id: undefined })
      await flushPromises()
      expect((titleOf(wrapper).element as HTMLInputElement).value).toBe('Cookies')
      wrapper.unmount()
    })
  })

  describe('confirmations', () => {
    const { request, answer } = useConfirm()
    const reply = async (confirmed: boolean) => {
      answer(confirmed)
      await flushPromises()
    }

    it('demande avant de supprimer une étape ou un ingrédient rempli', async () => {
      mockGroupFetch((url) => (url === '/api/ingredients' ? { body: catalog } : { body: recipe() }))
      const { wrapper } = await mountView('r1')
      const count = (selector: string) => wrapper.findAll(selector).length
      const steps = count('.form__step')
      const rows = count('.form__row')
      const first = recipe()

      await wrapper.get('[aria-label="Supprimer l\'étape 1"]').trigger('click')
      expect(request.value).toMatchObject({
        title: "Supprimer l'étape 1 ?",
        text: `« ${first.steps[0]} »`,
      })
      await reply(false)
      expect(count('.form__step')).toBe(steps)
      await wrapper.get('[aria-label="Supprimer l\'étape 1"]').trigger('click')
      await reply(true)
      expect(
        wrapper
          .findAll('.form__step textarea')
          .map((t) => (t.element as HTMLTextAreaElement).value),
      ).not.toContain(first.steps[0])

      await wrapper.get('[aria-label="Retirer l\'ingrédient 1"]').trigger('click')
      expect(request.value?.title).toBe(`Retirer « ${first.ingredients[0]!.name} » ?`)
      await reply(false)
      expect(count('.form__row')).toBe(rows)
      await wrapper.get('[aria-label="Retirer l\'ingrédient 1"]').trigger('click')
      await reply(true)
      expect(
        (wrapper.get('[aria-label="Ingrédient 1"]').element as HTMLInputElement).value,
      ).not.toBe(first.ingredients[0]!.name)
      wrapper.unmount()
    })

    it('retire sans question une ligne encore vide', async () => {
      mockGroupFetch(() => ({ body: catalog }))
      const { wrapper } = await mountView()
      const add = (text: string) => wrapper.findAll('button').find((b) => b.text() === text)!
      await add('Ajouter une étape').trigger('click')
      await add('Ajouter un ingrédient').trigger('click')
      await wrapper.get('[aria-label="Supprimer l\'étape 2"]').trigger('click')
      await wrapper.get('[aria-label="Retirer l\'ingrédient 2"]').trigger('click')
      expect(request.value).toBeNull()
      expect(wrapper.findAll('.form__step')).toHaveLength(1)
      expect(wrapper.findAll('.form__row')).toHaveLength(1)
      wrapper.unmount()
    })

    it('demande avant de retirer la photo', async () => {
      mockGroupFetch((url) =>
        url === '/api/ingredients'
          ? { body: catalog }
          : { body: recipe({ photoUrl: '/api/photos/p.webp' }) },
      )
      const { wrapper } = await mountView('r1')
      await wrapper.get('.form__photo-remove').trigger('click')
      expect(wrapper.find('.form__photo img').exists()).toBe(true)
      await reply(true)
      expect(wrapper.find('.form__photo img').exists()).toBe(false)
      wrapper.unmount()
    })
  })
})
