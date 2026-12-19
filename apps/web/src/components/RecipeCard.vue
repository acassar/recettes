<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import { currentMonth, isSummaryInSeason, type RecipeSummaryDto } from '@recettes/shared'
import AppIcon from '@/components/AppIcon.vue'
import { useSessionStore } from '@/stores/session'
import { recipeMeta, recipeTint } from '@/utils/format'

/**
 * Carte d'une recette dans une liste. `feature` : grande carte avec photo
 * (recette de la semaine) ; `row` : ligne compacte (listes, résultats).
 */
const props = withDefaults(
  defineProps<{
    recipe: RecipeSummaryDto
    variant?: 'feature' | 'row'
    /** Pastille au-dessus du titre de la grande carte. */
    badge?: string
  }>(),
  { variant: 'row', badge: undefined },
)

const session = useSessionStore()

const author = computed(() =>
  session.group?.members.find((m) => m.id === props.recipe.createdByMemberId),
)
const inSeason = computed(() => isSummaryInSeason(props.recipe, currentMonth()))
const meta = computed(() => recipeMeta(props.recipe, { servings: props.variant === 'feature' }))
const tint = computed(() => recipeTint(props.recipe.id))
</script>

<template>
  <RouterLink
    :to="{ name: 'recipe', params: { id: recipe.id } }"
    class="card recipe-card"
    :class="`recipe-card--${variant}`"
  >
    <div class="recipe-card__photo" :style="{ background: tint }">
      <img v-if="recipe.photoUrl" :src="recipe.photoUrl" alt="" loading="lazy" />
      <AppIcon v-else name="leaf" :size="variant === 'feature' ? 40 : 24" />
    </div>
    <div class="recipe-card__body">
      <span v-if="badge" class="tag tag--accent">{{ badge }}</span>
      <span class="recipe-card__title">{{ recipe.title }}</span>
      <span class="recipe-card__meta">
        {{ meta
        }}<template v-if="variant === 'feature' && author">
          · ajoutée par {{ author.name }}</template
        >
      </span>
      <span v-if="variant === 'row' && (inSeason || author)" class="recipe-card__tags">
        <span v-if="inSeason" class="tag tag--accent">De saison</span>
        <span v-if="author" class="tag">{{ author.name }}</span>
      </span>
    </div>
  </RouterLink>
</template>

<style scoped>
.recipe-card {
  display: flex;
  overflow: hidden;
}

.recipe-card__photo {
  flex: none;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  /* Feuille discrète quand il n'y a pas de photo. */
  color: rgb(30 42 34 / 25%);
}

.recipe-card__photo img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.recipe-card__body {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.recipe-card__title {
  font-weight: 600;
  font-size: 15px;
  line-height: 1.3;
}

.recipe-card__meta {
  font-size: 13px;
  color: var(--c-muted);
}

.recipe-card__tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.recipe-card--row {
  gap: 12px;
  padding: 10px;
  align-items: center;
}

.recipe-card--row .recipe-card__photo {
  width: 84px;
  height: 84px;
  border-radius: var(--radius-s);
}

.recipe-card--feature {
  flex-direction: column;
  border-radius: var(--radius-l);
}

.recipe-card--feature .recipe-card__photo {
  width: 100%;
  aspect-ratio: 16 / 10;
}

.recipe-card--feature .recipe-card__body {
  padding: 14px 16px 16px;
  gap: 8px;
}

.recipe-card--feature .recipe-card__title {
  font-family: var(--font-title);
  font-size: 22px;
  font-weight: 700;
  line-height: 1.15;
}

.recipe-card--feature .recipe-card__meta {
  font-size: 14px;
}

.tag {
  align-self: flex-start;
  font-size: 12px;
  color: var(--c-muted);
  background: #eef0ea;
  padding: 3px 7px;
  border-radius: 6px;
}

.tag--accent {
  font-weight: 600;
  color: var(--c-accent);
  background: var(--c-accent-soft);
}
</style>
