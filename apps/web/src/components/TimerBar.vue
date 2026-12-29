<script setup lang="ts">
import { computed, onScopeDispose, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { useFollowStore } from '@/stores/follow'
import { useSessionStore } from '@/stores/session'
import { formatClock } from '@/recipes/format'

/** Hors du mode suivi, rappelle les minuteurs lancés : ils sonnent dans toute l'app. */
const follow = useFollowStore()
const session = useSessionStore()
const route = useRoute()

const shown = computed(() =>
  follow.timers.filter(
    ({ recipe }) => !(route.name === 'follow' && route.params.id === recipe.recipeId),
  ),
)

/** Place à laisser au-dessus de la navigation (voir `--timers-height`, main.css). */
const reserve = (px: number) =>
  document.documentElement.style.setProperty('--timers-height', `${px}px`)
watch(
  () => shown.value.length * 60,
  (px) => reserve(px),
  { immediate: true },
)
onScopeDispose(() => reserve(0))
</script>

<template>
  <div v-if="shown.length" class="timers" :class="{ 'timers--follow': route.name === 'follow' }">
    <div
      v-for="{ recipe, timer } in shown"
      :key="`${recipe.recipeId}-${timer.id}`"
      class="timers__item"
      :class="{ 'timers__item--ringing': follow.isRinging(timer) }"
      :role="follow.isRinging(timer) ? 'alert' : undefined"
    >
      <component
        :is="recipe.groupId === session.group?.id ? RouterLink : 'span'"
        :to="{ name: 'follow', params: { id: recipe.recipeId } }"
        class="timers__link"
      >
        <span class="timers__title">
          {{ follow.isRinging(timer) ? 'C’est l’heure ! ' : '' }}{{ recipe.title }}
        </span>
        <strong class="timers__time">{{ formatClock(follow.secondsLeft(timer)) }}</strong>
      </component>
      <button
        v-if="follow.isRinging(timer)"
        type="button"
        class="timers__stop"
        @click="follow.stopTimer(recipe.recipeId, timer.id)"
      >
        Arrêter
      </button>
    </div>
  </div>
</template>

<style scoped>
.timers {
  position: fixed;
  inset: auto 0 calc(var(--nav-height) + var(--safe-bottom-max) + 8px);
  /* Suit la navigation (voir `--safe-bottom-max`, main.css). */
  transform: translateY(calc(var(--safe-bottom-max) - env(safe-area-inset-bottom, 0px)));
  will-change: transform;
  z-index: 15;
  max-width: var(--page-max);
  margin: 0 auto;
  padding: 0 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

/* Minuteur d'une autre recette pendant un suivi : tout en haut, loin des boutons d'étape. */
.timers--follow {
  inset: calc(env(safe-area-inset-top) + 8px) 0 auto;
  transform: none;
  z-index: 40;
}

.timers__item {
  display: flex;
  align-items: center;
  gap: 12px;
  height: 52px;
  padding: 0 6px 0 16px;
  border-radius: 14px;
  background: var(--c-ink);
  color: #fff;
  box-shadow: 0 6px 20px rgb(30 42 34 / 25%);
}

.timers__item--ringing {
  background: var(--c-tomato);
}

.timers__link {
  flex: 1;
  min-width: 0;
  min-height: 52px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.timers__title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 15px;
  font-weight: 600;
}

.timers__time {
  padding-right: 10px;
  font-size: 18px;
  font-variant-numeric: tabular-nums;
}

.timers__stop {
  min-height: 44px;
  padding: 0 14px;
  border: 0;
  border-radius: 10px;
  background: var(--c-surface);
  color: var(--c-ink);
  font-weight: 600;
  cursor: pointer;
}
</style>
