<script setup lang="ts">
/**
 * Nom d'une recette propre au groupe courant. Proposé quand la recette est
 * liée à d'autres groupes : eux gardent leur nom, la recette reste la même.
 */
import { computed, ref } from 'vue'
import { recipeGroupTitleInputSchema, type RecipeDto } from '@recettes/shared'
import { api } from '@/api/client'
import { useHoldUpdate } from '@/pwa/update'
import { useRecipesStore } from '@/stores/recipes'

const props = defineProps<{ recipe: RecipeDto }>()
const emit = defineEmits<{ renamed: [groupTitle: string | null] }>()

const recipes = useRecipesStore()
const editing = ref(false)
useHoldUpdate(() => editing.value)
const title = ref('')
const busy = ref(false)
const error = ref<string | null>(null)

const available = computed(() => props.recipe.groups.length > 1 || props.recipe.groupTitle !== null)

/** Place le curseur dans le champ dès qu'il apparaît. */
const vFocus = { mounted: (el: HTMLElement) => el.focus() }

function start() {
  title.value = props.recipe.groupTitle ?? props.recipe.title
  error.value = null
  editing.value = true
}

async function save() {
  error.value = null
  const parsed = recipeGroupTitleInputSchema.safeParse({ title: title.value })
  if (!parsed.success) {
    error.value = parsed.error.issues[0]?.message ?? 'Nom invalide'
    return
  }
  busy.value = true
  try {
    const saved = await api<RecipeDto>(
      `/recipes/${encodeURIComponent(props.recipe.id)}/group-title`,
      { method: 'PUT', body: JSON.stringify(parsed.data) },
    )
    editing.value = false
    emit('renamed', saved.groupTitle)
    // Accueil, recherche et favoris affichent aussi ce nom.
    if (recipes.loaded) void recipes.load(true)
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Une erreur est survenue.'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div v-if="available" class="group-title">
    <p v-if="recipe.groupTitle" class="muted group-title__common">
      Nom propre à ce groupe · titre commun : {{ recipe.title }}
    </p>
    <form v-if="editing" class="card group-title__form" novalidate @submit.prevent="save">
      <label for="group-title" class="group-title__label">Nom dans ce groupe</label>
      <input
        id="group-title"
        v-model="title"
        v-focus
        class="field"
        maxlength="120"
        autocomplete="off"
        :placeholder="recipe.title"
        :aria-invalid="error ? 'true' : undefined"
        aria-describedby="group-title-error group-title-hint"
      />
      <p id="group-title-hint" class="muted group-title__hint">
        Seul ce groupe verra ce nom. Laisse vide pour reprendre le titre commun.
      </p>
      <p v-if="error" id="group-title-error" class="error" role="alert">{{ error }}</p>
      <div class="group-title__actions">
        <button type="button" class="btn btn--ghost" @click="editing = false">Annuler</button>
        <button type="submit" class="btn" :disabled="busy">Enregistrer</button>
      </div>
    </form>
    <button v-else type="button" class="group-title__open" @click="start">
      Renommer dans ce groupe
    </button>
  </div>
</template>

<style scoped>
.group-title {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
}

.group-title__common,
.group-title__hint {
  margin: 0;
  font-size: 13px;
}

.group-title__open {
  min-height: 44px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--c-accent);
  font-size: 14px;
  font-weight: 600;
  text-decoration: underline;
  cursor: pointer;
}

.group-title__form {
  align-self: stretch;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.group-title__label {
  font-weight: 600;
}

.group-title__actions {
  display: flex;
  gap: 8px;
}

.group-title__actions > * {
  flex: 1;
}
</style>
