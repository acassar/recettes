<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  lineSeasonMask,
  maskToMonths,
  monthsToMask,
  substituteSeasonMask,
  type IngredientDto,
  type ReplaceableMode,
} from '@recettes/shared'
import AppIcon from '@/components/AppIcon.vue'
import IngredientPicker from '@/components/IngredientPicker.vue'
import { anySeasonalLabel, seasonRanges, substituteSuggestions } from '@/recipes/format'

/**
 * « Et hors saison ? » sous un fruit, légume ou herbe du formulaire : le
 * garder indispensable, accepter tout autre produit de saison, ou choisir des
 * remplaçants. La recette reste ainsi de saison plus longtemps.
 */
const props = defineProps<{ ingredient: IngredientDto; catalog: IngredientDto[]; label: string }>()
const replaceable = defineModel<ReplaceableMode | null>('replaceable', { required: true })
const substitutes = defineModel<IngredientDto[]>('substitutes', { required: true })
const emit = defineEmits<{ created: [ingredient: IngredientDto] }>()

const choices = computed(() => [
  { value: null, label: 'Indispensable' },
  { value: 'saison' as const, label: capitalize(anySeasonalLabel(props.ingredient.category)) },
  { value: 'liste' as const, label: 'Remplaçants au choix' },
])

function capitalize(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

const suggestions = computed(() =>
  substituteSuggestions(props.ingredient, props.catalog, {
    exclude: substitutes.value.map((s) => s.id),
    limit: 4,
  }),
)

/** Mois où la ligne peut se faire avec un produit de saison. */
const coveredMonths = computed(() => {
  const mask = lineSeasonMask({
    seasonMask: monthsToMask(props.ingredient.seasonMonths ?? []),
    replaceable: replaceable.value,
    substituteMasks: substitutes.value.map((s) =>
      substituteSeasonMask({
        category: s.category,
        seasonMask: s.seasonMonths === null ? null : monthsToMask(s.seasonMonths),
      }),
    ),
  })
  return maskToMonths(mask ?? 0)
})

function add(ingredient: IngredientDto) {
  if (ingredient.id === props.ingredient.id) return
  if (substitutes.value.some((s) => s.id === ingredient.id)) return
  substitutes.value = [...substitutes.value, ingredient]
}

function remove(id: string) {
  substitutes.value = substitutes.value.filter((s) => s.id !== id)
}

// Changer de produit sur la ligne repart de zéro.
watch(
  () => props.ingredient.id,
  () => {
    replaceable.value = null
    substitutes.value = []
  },
)

// Champ de recherche d'un autre remplaçant : vidé dès qu'un choix est fait.
const picked = ref<IngredientDto | null>(null)
const search = ref('')
watch(picked, (ingredient) => {
  if (!ingredient) return
  add(ingredient)
  picked.value = null
  search.value = ''
})
</script>

<template>
  <div class="replace" role="group" :aria-label="`Hors saison : ${label}`">
    <p class="replace__title">
      <AppIcon name="leaf" :size="14" />
      De saison : {{ seasonRanges(ingredient.seasonMonths ?? []) }} — et le reste de l’année ?
    </p>
    <div class="replace__choices">
      <button
        v-for="c in choices"
        :key="String(c.value)"
        type="button"
        class="replace__choice"
        :aria-pressed="replaceable === c.value"
        @click="replaceable = c.value"
      >
        {{ c.label }}
      </button>
    </div>

    <template v-if="replaceable === 'liste'">
      <ul v-if="substitutes.length" class="replace__chosen">
        <li v-for="s in substitutes" :key="s.id" class="replace__tag">
          {{ s.name }}
          <button
            type="button"
            class="replace__remove"
            :aria-label="`Retirer ${s.name} des remplaçants`"
            @click="remove(s.id)"
          >
            <AppIcon name="close" :size="14" />
          </button>
        </li>
      </ul>
      <div v-if="suggestions.length" class="replace__suggestions">
        <span class="muted">Idées :</span>
        <button
          v-for="s in suggestions"
          :key="s.id"
          type="button"
          class="replace__suggestion"
          @click="add(s)"
        >
          + {{ s.name }}
        </button>
      </div>
      <IngredientPicker
        v-model="picked"
        v-model:search="search"
        :catalog="catalog"
        :label="`Autre remplaçant pour ${ingredient.name}`"
        @created="emit('created', $event)"
      />
    </template>

    <p v-if="replaceable" class="replace__result">
      <template v-if="coveredMonths.length === 12"
        >La recette reste faisable toute l’année.</template
      >
      <template v-else-if="substitutes.length">
        Avec ces remplaçants, de saison : {{ seasonRanges(coveredMonths) }}
      </template>
      <template v-else>Choisis au moins un remplaçant.</template>
    </p>
  </div>
</template>

<style scoped>
.replace {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 12px;
  background: var(--c-accent-soft);
}

.replace__title {
  margin: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: var(--c-accent);
  font-weight: 600;
}

.replace__choices,
.replace__chosen,
.replace__suggestions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.replace__chosen {
  list-style: none;
  margin: 0;
  padding: 0;
}

.replace__choice {
  min-height: 36px;
  padding: 0 12px;
  border-radius: 18px;
  border: 1px solid var(--c-border-strong);
  background: var(--c-surface);
  font-size: 13px;
  cursor: pointer;
}

.replace__choice[aria-pressed='true'] {
  background: var(--c-accent);
  border-color: var(--c-accent);
  color: #fff;
}

.replace__tag {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  min-height: 32px;
  padding: 0 4px 0 12px;
  border-radius: 16px;
  background: var(--c-surface);
  font-size: 13px;
  font-weight: 500;
}

.replace__remove {
  display: inline-grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--c-muted);
  cursor: pointer;
}

.replace__suggestions {
  font-size: 13px;
}

.replace__suggestion {
  min-height: 32px;
  padding: 0 10px;
  border: 1px dashed var(--c-accent);
  border-radius: 16px;
  background: transparent;
  color: var(--c-accent);
  font-size: 13px;
  cursor: pointer;
}

.replace__result {
  margin: 0;
  font-size: 13px;
}
</style>
