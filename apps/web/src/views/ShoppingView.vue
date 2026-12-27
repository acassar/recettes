<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import {
  INGREDIENT_CATEGORIES,
  INGREDIENT_CATEGORY_LABELS,
  addShoppingItemSchema,
  formatQuantity,
  type IngredientCategory,
  type ShoppingItemDto,
  type ShoppingListDto,
} from '@recettes/shared'
import AppIcon from '@/components/AppIcon.vue'
import MemberAvatar from '@/components/MemberAvatar.vue'
import ShoppingListPicker from '@/components/ShoppingListPicker.vue'
import { useHoldUpdate } from '@/pwa/update'
import { useConfirm } from '@/composables/useConfirm'
import { useSessionStore } from '@/stores/session'
import { useShoppingStore } from '@/stores/shopping'
import { joinNames, listLabel } from '@/utils/shoppingLists'

const HIDE_KEY = 'recettes.shopping.hideChecked'

const session = useSessionStore()
const shopping = useShoppingStore()
const { confirm: ask, answer } = useConfirm()

const loading = ref(true)
const error = ref<string | null>(null)
const newLabel = ref('')
useHoldUpdate(() => newLabel.value !== '')
const addError = ref<string | null>(null)
const adding = ref(false)
/** Question posée avant de vider ou de supprimer la liste. */
const confirming = ref<'clear' | 'remove' | null>(null)
const shareNote = ref<string | null>(null)
function readHideChecked(): boolean {
  try {
    return localStorage.getItem(HIDE_KEY) === '1'
  } catch {
    return false
  }
}
const hideChecked = ref(readHideChecked())

watch(hideChecked, (hide) => {
  try {
    localStorage.setItem(HIDE_KEY, hide ? '1' : '0')
  } catch {
    // Stockage bloqué : le choix ne survivra pas au rechargement.
  }
})

const message = (e: unknown) => (e instanceof Error ? e.message : 'Une erreur est survenue.')

onMounted(async () => {
  shopping.connect()
  // Sans elles, il manque juste le choix « Avec qui ? ».
  shopping.loadRestricted().catch(() => undefined)
  try {
    await shopping.load()
  } catch (e) {
    error.value = message(e)
  } finally {
    loading.value = false
  }
})

onUnmounted(() => {
  shopping.disconnect()
  shopping.notice = null
})

const members = computed(() => session.group?.members ?? [])
const memberName = (id: string | null) =>
  id === session.memberId ? 'toi' : (members.value.find((m) => m.id === id)?.name ?? null)

/** Les autres personnes qui ont la liste ouverte. */
const companions = computed(() =>
  members.value.filter(
    (m) => m.id !== session.memberId && shopping.presentMemberIds.includes(m.id),
  ),
)
const companionsText = computed(() => {
  const names = companions.value.map((m) => m.name)
  if (names.length === 0) return null
  return `${joinNames(names)} ${names.length === 1 ? 'fait' : 'font'} les courses avec toi`
})

/** « Tout le groupe », « Avec Bruno » ou « Juste moi ». */
const audience = computed(() =>
  listLabel(shopping.list?.memberIds ?? null, members.value, session.memberId),
)
const isRestricted = computed(() => shopping.selectedId !== null)
const alone = computed(() => shopping.list?.memberIds?.length === 1)
const liveText = computed(() => {
  if (alone.value) return 'Cette liste est juste pour toi.'
  return isRestricted.value
    ? 'Les coches se mettent à jour en direct, seulement chez les personnes de cette liste.'
    : 'Les coches se mettent à jour en direct sur tous les téléphones du groupe.'
})

// La question portait sur la liste qu'on vient de quitter.
watch(
  () => shopping.selectedId,
  () => {
    confirming.value = null
    answer(false)
    error.value = null
    // Écrit pour la liste supprimée, l'article n'a pas à partir dans celle du groupe.
    if (shopping.notice) newLabel.value = ''
  },
)

const items = computed(() => shopping.list?.items ?? [])
const doneCount = computed(() => items.value.filter((i) => i.checked).length)

const aisles = computed(() => {
  const visible = items.value.filter((i) => !(hideChecked.value && i.checked))
  const byCategory = new Map<IngredientCategory, ShoppingItemDto[]>()
  for (const item of visible) {
    byCategory.set(item.category, [...(byCategory.get(item.category) ?? []), item])
  }
  return INGREDIENT_CATEGORIES.filter((c) => byCategory.has(c)).map((c) => ({
    category: c,
    label: INGREDIENT_CATEGORY_LABELS[c],
    items: byCategory.get(c) ?? [],
  }))
})

function note(item: ShoppingItemDto): string {
  if (item.checked) {
    const by = memberName(item.checkedByMemberId)
    return by ? `coché par ${by}` : 'coché'
  }
  return item.recipeTitles.join(', ')
}

async function run(action: () => Promise<unknown>) {
  error.value = null
  try {
    await action()
  } catch (e) {
    error.value = message(e)
  }
}

async function removeRecipe(recipe: ShoppingListDto['recipes'][number]) {
  const confirmed = await ask({
    title: `Retirer « ${recipe.title} » ?`,
    text: 'Ses ingrédients seront aussi retirés de la liste.',
    action: 'Retirer',
  })
  if (confirmed) await run(() => shopping.removeRecipe(recipe.recipeId))
}

async function removeItem(item: ShoppingItemDto) {
  const confirmed = await ask({
    title: `Retirer « ${item.label} » de la liste ?`,
    action: 'Retirer',
  })
  if (confirmed) await run(() => shopping.removeItem(item.id))
}

async function addItem() {
  addError.value = null
  const parsed = addShoppingItemSchema.safeParse({ label: newLabel.value })
  if (!parsed.success) {
    addError.value = parsed.error.issues[0]?.message ?? 'Article invalide'
    return
  }
  adding.value = true
  try {
    await shopping.addItem(parsed.data.label)
    newLabel.value = ''
  } catch (e) {
    addError.value = message(e)
  } finally {
    adding.value = false
  }
}

const confirmText = computed(() => {
  const removing = confirming.value === 'remove'
  if (alone.value) return removing ? 'Supprimer ta liste ?' : 'Vider toute ta liste ?'
  if (!isRestricted.value) return 'Vider toute la liste pour tout le groupe ?'
  const who = audience.value.replace(/^Avec /, '')
  return `${removing ? 'Supprimer la' : 'Vider toute la'} liste, aussi pour ${who} ?`
})

async function confirm() {
  const action = confirming.value === 'remove' ? shopping.removeRestricted : shopping.clear
  confirming.value = null
  await run(action)
}

/** Partage le lien du groupe : en l'ouvrant, on choisit qui on est puis l'onglet Courses. */
async function share() {
  if (!session.token) return
  const url = `${window.location.origin}/g/${session.token}`
  shareNote.value = null
  try {
    if (navigator.share) {
      await navigator.share({ title: 'Nos courses', url })
      return
    }
    await navigator.clipboard.writeText(url)
    shareNote.value = 'Lien du groupe copié : envoie-le à qui fait les courses avec toi.'
  } catch (e) {
    // Partage annulé par la personne : rien à signaler.
    if (e instanceof DOMException && e.name === 'AbortError') return
    shareNote.value = `Copie ce lien : ${url}`
  }
}
</script>

<template>
  <section class="page shop">
    <header class="shop__head">
      <h1 class="title-xl">Courses</h1>
      <button type="button" class="shop__share" @click="share">
        <AppIcon name="share" :size="16" />
        Partager
      </button>
    </header>
    <p v-if="shareNote" class="muted shop__small" role="status">{{ shareNote }}</p>

    <ShoppingListPicker />
    <p v-if="shopping.notice" class="shop__small" role="status">{{ shopping.notice }}</p>

    <div class="card shop__live" role="status">
      <template v-if="companionsText">
        <span class="shop__avatars">
          <MemberAvatar
            v-for="m in companions"
            :key="m.id"
            :name="m.name"
            :color="m.color"
            :size="32"
          />
        </span>
        <span>
          <strong>{{ companionsText }}</strong><br />
          <span class="muted">les coches se mettent à jour en direct</span>
        </span>
      </template>
      <span v-else-if="shopping.live" class="muted">
        {{ liveText }}
      </span>
      <span v-else-if="!loading" class="muted">Hors ligne : reconnexion en cours…</span>
    </div>

    <p v-if="loading" class="muted" role="status">Chargement…</p>
    <p v-if="error" class="error" role="alert">{{ error }}</p>

    <template v-if="shopping.list">
      <div v-if="shopping.list.recipes.length" class="shop__recipes">
        <span class="eyebrow">Pour ces recettes</span>
        <ul class="shop__chips">
          <li v-for="r in shopping.list.recipes" :key="r.recipeId" class="shop__chip">
            <RouterLink :to="{ name: 'recipe', params: { id: r.recipeId } }"
              >{{ r.title }} · {{ r.servings }} p.</RouterLink
            >
            <button
              type="button"
              class="shop__chip-remove"
              :aria-label="`Retirer ${r.title} de la liste`"
              @click="removeRecipe(r)"
            >
              <AppIcon name="close" :size="16" />
            </button>
          </li>
        </ul>
      </div>

      <div v-if="items.length" class="shop__progress">
        <span>{{ doneCount }} / {{ items.length }} dans le panier</span>
        <button type="button" class="shop__link" @click="hideChecked = !hideChecked">
          {{ hideChecked ? 'Afficher les cochés' : 'Masquer les cochés' }}
        </button>
      </div>

      <p v-if="!items.length" class="muted shop__empty">
        Ta liste est vide. Ajoute une recette depuis sa fiche avec « Ajouter aux courses », ou un
        article ci-dessous.
      </p>
      <p v-else-if="!aisles.length" class="muted shop__empty">Tout est dans le panier&nbsp;!</p>

      <section v-for="aisle in aisles" :key="aisle.category" class="shop__aisle">
        <h2 class="shop__aisle-title">{{ aisle.label }}</h2>
        <ul class="card shop__items">
          <li v-for="item in aisle.items" :key="item.id" class="shop__item">
            <button
              type="button"
              class="shop__toggle"
              :aria-pressed="item.checked ? 'true' : 'false'"
              @click="run(() => shopping.toggle(item))"
            >
              <span class="shop__box" :class="{ 'shop__box--on': item.checked }">
                <AppIcon v-if="item.checked" name="check" :size="14" />
              </span>
              <span class="shop__text">
                <span class="shop__label" :class="{ 'shop__label--done': item.checked }">{{
                  item.label
                }}</span>
                <span v-if="note(item)" class="shop__note">{{ note(item) }}</span>
              </span>
              <span class="shop__qty" :class="{ 'shop__label--done': item.checked }">{{
                formatQuantity(item.quantity, item.unit)
              }}</span>
            </button>
            <button
              type="button"
              class="shop__remove"
              :aria-label="`Retirer ${item.label}`"
              @click="removeItem(item)"
            >
              <AppIcon name="close" :size="18" />
            </button>
          </li>
        </ul>
      </section>

      <form class="shop__add" novalidate @submit.prevent="addItem">
        <label for="shop-add" class="shop__add-label">Ajouter un article</label>
        <div class="shop__add-row">
          <input
            id="shop-add"
            v-model="newLabel"
            class="field shop__add-input"
            placeholder="Pain, lessive…"
            maxlength="80"
            enterkeyhint="done"
            :aria-invalid="addError ? 'true' : undefined"
            :aria-describedby="addError ? 'shop-add-error' : undefined"
          />
          <button type="submit" class="btn" :disabled="adding">Ajouter</button>
        </div>
        <p v-if="addError" id="shop-add-error" class="error" role="alert">{{ addError }}</p>
      </form>

      <div v-if="items.length || shopping.list.recipes.length || isRestricted" class="shop__clear">
        <div v-if="confirming" class="shop__confirm">
          <p class="shop__small">{{ confirmText }}</p>
          <div class="shop__confirm-row">
            <button type="button" class="shop__outline" @click="confirming = null">Annuler</button>
            <button type="button" class="btn shop__danger" @click="confirm">
              {{ confirming === 'remove' ? 'Supprimer' : 'Vider' }}
            </button>
          </div>
        </div>
        <div v-else class="shop__confirm-row">
          <button
            v-if="items.length || shopping.list.recipes.length"
            type="button"
            class="shop__outline"
            @click="confirming = 'clear'"
          >
            Vider la liste
          </button>
          <button
            v-if="isRestricted"
            type="button"
            class="shop__outline"
            @click="confirming = 'remove'"
          >
            Supprimer la liste
          </button>
        </div>
      </div>
    </template>
  </section>
</template>

<style scoped>
.shop {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.shop__head {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.shop__head .title-xl {
  font-size: 28px;
}

.shop__share {
  min-height: 44px;
  padding: 0 14px;
  border-radius: 22px;
  border: 1px solid var(--c-border-strong);
  background: var(--c-surface);
  font-size: 14px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
}

.shop__small {
  margin: 0;
  font-size: 14px;
}

.shop__live {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  font-size: 14px;
  line-height: 1.35;
  min-height: 56px;
}

.shop__avatars {
  display: flex;
}

.shop__avatars > * + * {
  margin-left: -8px;
}

.shop__avatars > * {
  border: 2px solid var(--c-surface);
}

.shop__recipes {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.shop__chips {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.shop__chip {
  display: inline-flex;
  align-items: center;
  border-radius: 22px;
  background: var(--c-accent-soft);
  font-size: 14px;
  padding-left: 12px;
}

.shop__chip a {
  padding: 10px 0;
}

.shop__chip-remove {
  width: 44px;
  height: 40px;
  border: 0;
  background: transparent;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.shop__progress {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 14px;
  color: var(--c-muted);
}

.shop__link {
  min-height: 44px;
  border: 0;
  background: transparent;
  padding: 0;
  font-size: 14px;
  font-weight: 500;
  color: var(--c-accent);
  cursor: pointer;
}

.shop__empty {
  margin: 8px 0;
}

.shop__aisle {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.shop__aisle-title {
  font-family: var(--font-body);
  font-size: 15px;
  font-weight: 600;
  letter-spacing: 0;
}

.shop__items {
  list-style: none;
  margin: 0;
  padding: 2px 4px 2px 14px;
}

.shop__item {
  display: flex;
  align-items: center;
}

.shop__item + .shop__item {
  border-top: 1px solid #eef0ea;
}

.shop__toggle {
  flex: 1;
  min-width: 0;
  min-height: 52px;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 0;
  border: 0;
  background: transparent;
  text-align: left;
  cursor: pointer;
}

.shop__box {
  flex: none;
  width: 24px;
  height: 24px;
  border-radius: 7px;
  border: 2px solid #8a948c;
  background: var(--c-surface);
  color: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
}

.shop__box--on {
  border-color: var(--c-accent);
  background: var(--c-accent);
}

.shop__text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.shop__label {
  font-size: 15px;
}

.shop__label--done {
  text-decoration: line-through;
  color: var(--c-muted);
}

.shop__note {
  font-size: 12px;
  color: var(--c-muted);
}

.shop__qty {
  font-size: 14px;
  font-weight: 600;
  white-space: nowrap;
}

.shop__remove {
  flex: none;
  width: 44px;
  height: 44px;
  border: 0;
  background: transparent;
  color: var(--c-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.shop__add {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.shop__add-label {
  font-size: 14px;
  font-weight: 600;
}

.shop__add-row {
  display: flex;
  gap: 8px;
}

.shop__add-input {
  flex: 1;
}

.shop__clear {
  padding-top: 10px;
}

.shop__outline {
  width: 100%;
  min-height: 48px;
  border-radius: 14px;
  border: 1px solid var(--c-border-strong);
  background: transparent;
  font-size: 15px;
  font-weight: 500;
  cursor: pointer;
}

.shop__confirm {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.shop__confirm-row {
  display: flex;
  gap: 8px;
}

.shop__confirm-row > * {
  flex: 1;
}

.shop__danger {
  background: var(--c-danger);
}
</style>
