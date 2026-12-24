<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import {
  DIET_LABELS,
  INGREDIENT_CATEGORIES,
  INGREDIENT_CATEGORY_LABELS,
  PRODUCE_CATEGORIES,
  matchIngredients,
  type IngredientCategory,
  type IngredientDto,
} from '@recettes/shared'
import { api } from '@/api/client'
import AppIcon from '@/components/AppIcon.vue'
import IngredientEditor from '@/components/IngredientEditor.vue'
import { seasonRanges } from '@/recipes/format'
import { useRecipesStore } from '@/stores/recipes'

/** Catalogue d'ingrédients commun à tous les groupes : on touche une ligne pour la modifier. */
const recipes = useRecipesStore()

const items = ref<IngredientDto[] | null>(null)
const error = ref<string | null>(null)
const search = ref('')
const category = ref<IngredientCategory | ''>('')
/** Fiche ouverte : un identifiant, `new` pour un ajout, `null` si aucune. */
const editing = ref<string | null>(null)
/** Enregistrement en cours dans la fiche ouverte : on ne la ferme pas. */
const busy = ref(false)
const savedId = ref<string | null>(null)
const notice = ref('')

onMounted(async () => {
  void recipes.load()
  try {
    items.value = await api<IngredientDto[]>('/ingredients')
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Une erreur est survenue.'
  }
})

const shown = computed(() => {
  const all = items.value ?? []
  const inCategory = category.value ? all.filter((i) => i.category === category.value) : all
  return search.value.trim()
    ? matchIngredients(search.value, inCategory, inCategory.length)
    : [...inCategory].sort((a, b) => a.name.localeCompare(b.name, 'fr'))
})

const sections = computed(() =>
  INGREDIENT_CATEGORIES.map((c) => ({
    category: c,
    items: shown.value.filter((i) => i.category === c),
  })).filter((s) => s.items.length),
)

function seasonLabel(i: IngredientDto): string | null {
  if (i.seasonMonths) return seasonRanges(i.seasonMonths)
  return PRODUCE_CATEGORIES.includes(i.category) ? 'saison à préciser' : null
}

const describe = (i: IngredientDto) =>
  [DIET_LABELS[i.diet], seasonLabel(i)].filter(Boolean).join(' · ')

/** Recettes du groupe où l'ingrédient sert, directement ou comme remplaçant. */
function usedIn(id: string): string[] {
  return recipes.summaries
    .filter((r) => r.ingredients.some((i) => i.id === id || i.substituteIds.includes(id)))
    .map((r) => `«\u00a0${r.title}\u00a0»`)
}

function open(id: string) {
  if (busy.value) return
  savedId.value = null
  notice.value = ''
  editing.value = id
}

async function close(focusId: string | null) {
  editing.value = null
  await nextTick()
  const row = focusId ? document.getElementById(`ingredient-${focusId}`) : null
  row?.focus({ preventScroll: true })
  row?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' })
}

async function onSaved(saved: IngredientDto) {
  items.value = [...(items.value ?? []).filter((i) => i.id !== saved.id), saved]
  // La ligne enregistrée reste visible, même renommée ou changée de rayon.
  if (!shown.value.some((i) => i.id === saved.id)) {
    search.value = ''
    category.value = ''
  }
  savedId.value = saved.id
  notice.value = `« ${saved.name} » enregistré.`
  await close(saved.id)
}

/** Quelqu'un d'autre a modifié le catalogue : on le recharge derrière la fiche ouverte. */
async function refresh() {
  try {
    items.value = await api<IngredientDto[]>('/ingredients')
  } catch {
    // Le refus du serveur est déjà affiché dans la fiche.
  }
}

async function onRemoved(removed: IngredientDto) {
  items.value = (items.value ?? []).filter((i) => i.id !== removed.id)
  notice.value = `« ${removed.name} » supprimé.`
  await close(null)
}
</script>

<template>
  <section class="page catalog">
    <h1 class="title-xl">Catalogue</h1>
    <p class="muted">
      Le rayon, le régime et la saison de chaque ingrédient. Il est commun à tous les groupes.
    </p>
    <p class="visually-hidden" role="status">{{ notice }}</p>

    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <p v-else-if="!items" class="muted">Chargement…</p>
    <template v-else>
      <div class="catalog__filters">
        <input
          v-model="search"
          type="search"
          class="field"
          placeholder="Chercher…"
          aria-label="Chercher un ingrédient"
          autocomplete="off"
        />
        <select v-model="category" class="field" aria-label="Rayon">
          <option value="">Tous les rayons</option>
          <option v-for="c in INGREDIENT_CATEGORIES" :key="c" :value="c">
            {{ INGREDIENT_CATEGORY_LABELS[c] }}
          </option>
        </select>
      </div>

      <IngredientEditor
        v-if="editing === 'new'"
        v-model:busy="busy"
        :ingredient="null"
        :catalog="items"
        :used-in="[]"
        @saved="onSaved"
        @stale="refresh"
        @cancel="close(null)"
      />
      <button v-else type="button" class="btn btn--ghost" @click="open('new')">
        <AppIcon name="plus" :size="18" />
        Ajouter un ingrédient
      </button>

      <p v-if="!sections.length" class="muted">Aucun ingrédient ne correspond.</p>
      <section v-for="s in sections" :key="s.category" class="catalog__section">
        <h2 class="eyebrow">{{ INGREDIENT_CATEGORY_LABELS[s.category] }}</h2>
        <ul class="catalog__list">
          <li v-for="i in s.items" :key="i.id">
            <IngredientEditor
              v-if="editing === i.id"
              v-model:busy="busy"
              :ingredient="i"
              :catalog="items"
              :used-in="usedIn(i.id)"
              @saved="onSaved"
              @stale="refresh"
              @removed="onRemoved(i)"
              @cancel="close(i.id)"
            />
            <button
              v-else
              :id="`ingredient-${i.id}`"
              type="button"
              class="card catalog__row"
              @click="open(i.id)"
            >
              <span class="catalog__text">
                <strong>{{ i.name }}</strong>
                <span class="muted">{{ describe(i) }}</span>
              </span>
              <span v-if="savedId === i.id" class="catalog__saved">
                <AppIcon name="check" :size="16" />
                Enregistré
              </span>
              <AppIcon v-else name="edit" :size="18" class="catalog__icon" />
            </button>
          </li>
        </ul>
      </section>
    </template>
  </section>
</template>

<style scoped>
.catalog {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.catalog > p {
  margin: 0;
}

.catalog__filters {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.catalog__section {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 6px;
}

.catalog__list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.catalog__row {
  width: 100%;
  min-height: 56px;
  padding: 8px 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  text-align: left;
  cursor: pointer;
  scroll-margin: 12px 0 calc(var(--nav-height) + 12px);
}

.catalog__text {
  min-width: 0;
  display: flex;
  flex-direction: column;
  overflow-wrap: anywhere;
}

.catalog__text .muted {
  font-size: 13px;
}

.catalog__icon {
  flex: none;
  color: var(--c-muted);
}

.catalog__saved {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--c-accent);
  font-size: 13px;
  font-weight: 600;
}
</style>
