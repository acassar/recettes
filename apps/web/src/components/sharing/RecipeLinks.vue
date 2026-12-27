<script setup lang="ts">
/**
 * Picto « liée » de la fiche recette : visible quand la recette est partagée
 * avec d'autres groupes (même recette, modifiable partout). Au clic, liste les
 * groupes et propose « Délier » (chaque groupe garde sa version).
 */
import { computed, ref, watch } from 'vue'
import type { RecipeLinksDto, UnlinkedRecipeDto } from '@recettes/shared'
import { api } from '@/api/client'
import AppIcon from '@/components/AppIcon.vue'
import { useSessionStore } from '@/stores/session'

const props = defineProps<{ recipeId: string }>()
const emit = defineEmits<{
  /** La recette a été déliée ; `recipeId` est celle du groupe courant (nouvel id possible). */
  unlinked: [recipeId: string]
}>()

const session = useSessionStore()
const links = ref<RecipeLinksDto | null>(null)
const open = ref(false)
const confirming = ref(false)
const busy = ref(false)
const error = ref<string | null>(null)

const otherGroups = computed(
  () => links.value?.groups.filter((g) => g.id !== session.group?.id) ?? [],
)
const isLinked = computed(() => otherGroups.value.length > 0)
/** Noms publics : le libellé privé d'un groupe n'apparaît jamais dans un lien. */
const summary = computed(() => otherGroups.value.map((g) => g.name).join(', '))

async function load() {
  const requested = props.recipeId
  let result: RecipeLinksDto | null = null
  try {
    result = await api<RecipeLinksDto>(`/recipes/${encodeURIComponent(requested)}/links`)
  } catch {
    // Pas bloquant : sans cette info, la fiche s'affiche sans picto.
  }
  // Une réponse arrivée après un changement de recette ne doit rien écraser.
  if (requested === props.recipeId) links.value = result
}

watch(
  () => props.recipeId,
  () => {
    links.value = null
    open.value = false
    confirming.value = false
    void load()
  },
  { immediate: true },
)

async function unlink() {
  busy.value = true
  error.value = null
  try {
    const result = await api<UnlinkedRecipeDto>(
      `/recipes/${encodeURIComponent(props.recipeId)}/unlink`,
      { method: 'POST' },
    )
    open.value = false
    confirming.value = false
    emit('unlinked', result.recipeId)
    if (result.recipeId === props.recipeId) await load()
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Une erreur est survenue.'
  } finally {
    busy.value = false
  }
}

/** Recharger après un partage fait ailleurs sur la fiche. */
defineExpose({ reload: load })
</script>

<template>
  <div v-if="isLinked" class="links">
    <button
      type="button"
      class="links__pill"
      :aria-expanded="open"
      aria-controls="recipe-links-panel"
      @click="open = !open"
    >
      <AppIcon name="link" :size="16" />
      Liée · {{ summary }}
    </button>

    <div v-if="open" id="recipe-links-panel" class="card links__panel">
      <p class="links__text">
        C’est la même recette dans ces groupes : une modification se voit partout.
      </p>
      <ul class="links__groups">
        <li v-for="g in links?.groups" :key="g.id">
          <strong>{{ g.name }}</strong>
          <span v-if="g.id === session.group?.id" class="muted"> · ce groupe</span>
          <span v-if="g.isOwner" class="muted"> · propriétaire</span>
        </li>
      </ul>

      <template v-if="confirming">
        <p class="links__text">
          Chaque groupe gardera sa propre version, et les modifications ne se verront plus de l’un à
          l’autre.
        </p>
        <div class="links__actions">
          <button type="button" class="links__secondary" @click="confirming = false">
            Annuler
          </button>
          <button type="button" class="btn" :disabled="busy" @click="unlink">Délier</button>
        </div>
      </template>
      <button v-else type="button" class="links__secondary" @click="confirming = true">
        Délier
      </button>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
    </div>
  </div>
</template>

<style scoped>
.links {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 10px;
}

.links__pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 44px;
  padding: 0 14px;
  border: 0;
  border-radius: 999px;
  background: var(--c-accent-soft);
  color: var(--c-accent);
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
}

.links__panel {
  align-self: stretch;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.links__text {
  margin: 0;
  font-size: 14px;
}

.links__groups {
  margin: 0;
  padding-left: 18px;
  font-size: 15px;
}

.links__actions {
  display: flex;
  gap: 8px;
}

.links__actions > * {
  flex: 1;
}

.links__secondary {
  min-height: 44px;
  padding: 0 16px;
  border-radius: var(--radius-s);
  border: 1px solid var(--c-border-strong);
  background: var(--c-surface);
  font-weight: 500;
  cursor: pointer;
}
</style>
