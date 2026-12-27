<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import {
  MONTH_NAMES,
  YEAR_ROUND_MASK,
  currentMonth,
  emptyFilters,
  filtersToQuery,
  monthsToMask,
  recipeOfTheWeek,
  searchRecipes,
  seasonalRecipes,
  timelessRecipes,
  type IngredientDto,
  type RecipeSummaryDto,
  type SearchFilters,
} from '@recettes/shared'
import { api } from '@/api/client'
import AppIcon from '@/components/AppIcon.vue'
import MemberAvatar from '@/components/MemberAvatar.vue'
import RecipeCard from '@/components/RecipeCard.vue'
import { vDragScroll } from '@/directives/dragScroll'
import { useRecipesStore } from '@/stores/recipes'
import { groupDisplayName, useSessionStore } from '@/stores/session'
import { pluralRecipes } from '@/utils/format'

const session = useSessionStore()
const recipes = useRecipesStore()
const router = useRouter()
const month = currentMonth()

const ingredients = ref<IngredientDto[]>([])
/** Produit choisi dans « Les légumes du moment » (`null` : tous). */
const selectedProduce = ref<string | null>(null)

/** Fruits et légumes frais de saison ce mois-ci, hors basiques disponibles toute l'année. */
const seasonalProduce = computed(() =>
  ingredients.value.filter(
    (i) =>
      (i.category === 'legume' || i.category === 'fruit') &&
      i.seasonMonths !== null &&
      i.seasonMonths.includes(month) &&
      monthsToMask(i.seasonMonths) !== YEAR_ROUND_MASK,
  ),
)

const seasonal = computed(() => seasonalRecipes(recipes.summaries, month))

/** Puces cliquables : seulement les produits présents dans une recette de saison. */
const produceChips = computed(() => {
  const used = new Set(seasonal.value.flatMap((r) => r.ingredients.map((i) => i.id)))
  return seasonalProduce.value.filter((i) => used.has(i.id))
})

const featured = computed(() => (selectedProduce.value ? null : recipeOfTheWeek(seasonal.value)))

function withSelectedProduce(list: RecipeSummaryDto[]) {
  return selectedProduce.value
    ? list.filter((r) => r.ingredients.some((i) => i.id === selectedProduce.value))
    : list
}

const filteredSeasonal = computed(() => withSelectedProduce(seasonal.value))

/** Recettes sans produit saisonnier (cookies, crêpes…) : jamais « de saison », mais toujours faisables. */
const timeless = computed(() => withSelectedProduce(timelessRecipes(recipes.summaries, month)))

const others = computed(() =>
  filteredSeasonal.value.filter((r) => r.id !== featured.value?.id).slice(0, 5),
)

function searchLink(f: Partial<SearchFilters>) {
  return { name: 'search', query: filtersToQuery({ ...emptyFilters(), ...f }) }
}

const seeAllLink = computed(() =>
  searchLink({
    seasons: ['maintenant'],
    withIngredients: selectedProduce.value ? [selectedProduce.value] : [],
  }),
)

const seeTimelessLink = computed(() =>
  searchLink({
    seasons: ['intemporelle'],
    withIngredients: selectedProduce.value ? [selectedProduce.value] : [],
    sort: 'recentes',
  }),
)

const cravings = computed(() => {
  const tiles: { label: string; filters: Partial<SearchFilters> }[] = [
    { label: 'Vite fait', filters: { time: 'rapide' } },
    { label: 'Végétarien', filters: { diet: 'vegetarien' } },
    { label: 'Desserts', filters: { courses: ['dessert'] } },
  ]
  if (session.memberId) {
    tiles.push({ label: 'Mes favoris', filters: { favoriteOf: [session.memberId] } })
  }
  return tiles.map((t) => {
    const f = { ...emptyFilters(), ...t.filters }
    return { ...t, count: searchRecipes(recipes.summaries, f, month).length, to: searchLink(f) }
  })
})

onMounted(async () => {
  void recipes.load()
  void session.refreshGroups()
  try {
    ingredients.value = await api<IngredientDto[]>('/ingredients')
  } catch {
    // Pas bloquant : l'accueil reste utilisable sans la liste des légumes.
  }
})

function toggleProduce(id: string | null) {
  selectedProduce.value = selectedProduce.value === id ? null : id
}

async function switchPerson() {
  session.forgetMember()
  await router.push({ name: 'who', params: { token: session.token } })
}
</script>

<template>
  <div class="page home">
    <header class="home__top">
      <div class="home__hello">
        <span class="muted">Bonjour {{ session.member?.name }}</span>
        <RouterLink to="/groupes" class="home__group">
          Groupe « {{ session.group ? groupDisplayName(session.group) : '' }} »
          <AppIcon name="chevron-down" :size="16" />
        </RouterLink>
      </div>
      <button
        v-if="session.member"
        type="button"
        class="home__avatar"
        aria-label="Changer de personne"
        @click="switchPerson"
      >
        <MemberAvatar :name="session.member.name" :color="session.member.color" />
      </button>
    </header>

    <h1 class="title-xl">De saison<br />en {{ MONTH_NAMES[month] }}</h1>

    <RouterLink to="/recherche" class="home__search">
      <AppIcon name="search" :size="20" />
      Une recette, un ingrédient…
    </RouterLink>

    <section v-if="produceChips.length" class="home__section">
      <h2 class="eyebrow">Fruits et légumes du moment</h2>
      <ul v-drag-scroll class="chips">
        <li>
          <button
            type="button"
            class="chip"
            :aria-pressed="selectedProduce === null"
            @click="toggleProduce(null)"
          >
            Tous
          </button>
        </li>
        <li v-for="p in produceChips" :key="p.id">
          <button
            type="button"
            class="chip"
            :aria-pressed="selectedProduce === p.id"
            @click="toggleProduce(p.id)"
          >
            {{ p.name }}
          </button>
        </li>
      </ul>
    </section>
    <section v-else-if="seasonalProduce.length" class="home__section">
      <h2 class="eyebrow">Fruits et légumes du moment</h2>
      <ul v-drag-scroll class="chips">
        <li v-for="p in seasonalProduce" :key="p.id" class="chip chip--static">{{ p.name }}</li>
      </ul>
    </section>

    <p v-if="recipes.loading && !recipes.loaded" class="muted">Chargement des recettes…</p>

    <div v-else-if="recipes.error && !recipes.loaded" class="card home__empty" role="alert">
      <h2>Impossible de charger les recettes</h2>
      <p class="muted">{{ recipes.error }}</p>
      <button type="button" class="btn" @click="recipes.load(true)">Réessayer</button>
    </div>

    <template v-else-if="recipes.loaded">
      <section v-if="recipes.summaries.length === 0" class="card home__empty">
        <AppIcon name="leaf" :size="28" />
        <h2>Ajoute ta première recette</h2>
        <p class="muted">Dès que le groupe aura des recettes, elles s’afficheront ici.</p>
        <RouterLink to="/ajouter" class="btn">Ajouter une recette</RouterLink>
      </section>

      <section v-else-if="seasonal.length === 0" class="card home__empty">
        <AppIcon name="leaf" :size="28" />
        <h2>Rien de saison en {{ MONTH_NAMES[month] }} pour l’instant</h2>
        <p class="muted">
          Aucune recette du groupe n’a tous ses fruits et légumes de saison ce mois-ci.
        </p>
      </section>

      <template v-else>
        <RecipeCard
          v-if="featured"
          :recipe="featured"
          variant="feature"
          badge="Recette de la semaine"
        />

        <section v-if="others.length" class="home__section">
          <div class="home__section-head">
            <h2 class="home__h2">{{ featured ? 'Aussi de saison' : 'De saison' }}</h2>
            <RouterLink :to="seeAllLink" class="home__more">
              Tout voir ({{ filteredSeasonal.length }})
            </RouterLink>
          </div>
          <RecipeCard v-for="r in others" :key="r.id" :recipe="r" />
        </section>
      </template>

      <section v-if="timeless.length" class="home__section home__timeless">
        <div class="home__section-head">
          <h2 class="home__h2">Toute l’année</h2>
          <RouterLink :to="seeTimelessLink" class="home__more">
            Tout voir ({{ timeless.length }})
          </RouterLink>
        </div>
        <RecipeCard v-for="r in timeless.slice(0, 5)" :key="r.id" :recipe="r" />
      </section>

      <RouterLink
        v-if="recipes.summaries.length"
        :to="searchLink({})"
        class="btn btn--ghost home__all"
      >
        Voir toutes les recettes ({{ recipes.summaries.length }})
      </RouterLink>

      <section v-if="recipes.summaries.length" class="home__section">
        <h2 class="home__h2">Envie de…</h2>
        <div class="cravings">
          <RouterLink v-for="c in cravings" :key="c.label" :to="c.to" class="card craving">
            <span class="craving__label">{{ c.label }}</span>
            <span class="muted craving__count">{{ pluralRecipes(c.count) }}</span>
          </RouterLink>
        </div>
      </section>
    </template>
  </div>
</template>

<style scoped>
.home {
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.home__top {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.home__hello {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 14px;
}

.home__group {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 32px;
  font-family: var(--font-title);
  font-size: 15px;
  font-weight: 600;
  color: var(--c-accent);
}

.home__avatar {
  padding: 0;
  border: 0;
  background: none;
  border-radius: 50%;
  cursor: pointer;
}

.home__search {
  height: 50px;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 16px;
  border-radius: 14px;
  background: var(--c-surface);
  border: 1px solid var(--c-border);
  color: var(--c-muted);
  font-size: 15px;
}

.home__section {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-top: 6px;
}

.chips {
  list-style: none;
  margin: 0 -20px 0 0;
  padding: 0 20px 4px 0;
  display: flex;
  gap: 8px;
  overflow-x: auto;
  scrollbar-width: none;
}

.chips li {
  flex: none;
}

.chip {
  display: inline-flex;
  align-items: center;
  min-height: 40px;
  padding: 0 14px;
  border: 0;
  border-radius: 20px;
  background: var(--c-accent-soft);
  font-size: 14px;
  cursor: pointer;
}

.chip[aria-pressed='true'] {
  background: var(--c-accent);
  color: #fff;
  font-weight: 500;
}

.chip--static {
  cursor: default;
}

.home__section-head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
}

.home__h2 {
  font-size: 20px;
  font-weight: 700;
}

.home__more {
  font-size: 14px;
  font-weight: 500;
  color: var(--c-accent);
  min-height: 32px;
  display: inline-flex;
  align-items: center;
}

.cravings {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.craving {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 14px;
  border-radius: 14px;
}

.craving__label {
  font-weight: 600;
}

.craving__count {
  font-size: 13px;
}

.home__empty {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 20px;
  color: var(--c-accent);
}

.home__empty h2 {
  font-size: 20px;
  color: var(--c-ink);
}

.home__empty p {
  margin: 0;
  font-size: 15px;
}

.home__empty .btn {
  align-self: flex-start;
  margin-top: 4px;
}
</style>
