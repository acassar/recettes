<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import {
  MONTH_NAMES,
  YEAR_ROUND_MASK,
  currentMonth,
  monthsToMask,
  type IngredientDto,
} from '@recettes/shared'
import { api } from '@/api/client'
import AppIcon from '@/components/AppIcon.vue'
import MemberAvatar from '@/components/MemberAvatar.vue'
import { useSessionStore } from '@/stores/session'

const session = useSessionStore()
const router = useRouter()
const month = currentMonth()

const ingredients = ref<IngredientDto[]>([])

/** Légumes de saison ce mois-ci, hors basiques disponibles toute l'année. */
const seasonalVegetables = computed(() =>
  ingredients.value.filter(
    (i) =>
      i.category === 'legume' &&
      i.seasonMonths !== null &&
      i.seasonMonths.includes(month) &&
      monthsToMask(i.seasonMonths) !== YEAR_ROUND_MASK,
  ),
)

onMounted(async () => {
  try {
    ingredients.value = await api<IngredientDto[]>('/ingredients')
  } catch {
    // Pas bloquant : l'accueil reste utilisable sans la liste des légumes.
  }
})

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
          Groupe « {{ session.group?.name }} »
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

    <section v-if="seasonalVegetables.length" class="home__section">
      <h2 class="eyebrow">Les légumes du moment</h2>
      <ul class="chips">
        <li v-for="v in seasonalVegetables" :key="v.id" class="chip">{{ v.name }}</li>
      </ul>
    </section>

    <section class="card home__empty">
      <AppIcon name="leaf" :size="28" />
      <h2>Vos recettes de saison arrivent bientôt</h2>
      <p class="muted">
        Dès que vous aurez ajouté vos premières recettes, celles de saison s'afficheront ici.
      </p>
    </section>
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

.chip {
  flex: none;
  padding: 8px 14px;
  border-radius: 20px;
  background: var(--c-accent-soft);
  font-size: 14px;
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
</style>
