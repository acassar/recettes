<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import AppIcon from '@/components/AppIcon.vue'
import { useSessionStore } from '@/stores/session'
import { useShoppingStore } from '@/stores/shopping'
import { listLabel } from '@/utils/shoppingLists'

/**
 * « Ajouter aux courses » : ajoute les ingrédients d'une recette à la liste
 * choisie (tout le groupe ou quelques personnes), pour le nombre de parts choisi (sinon celui de la recette). Cliquer
 * de nouveau met à jour les parts sans doubler les quantités.
 */
const props = defineProps<{ recipeId: string; servings?: number }>()

const session = useSessionStore()
const shopping = useShoppingStore()
const state = ref<'idle' | 'saving' | 'done'>('idle')
const error = ref<string | null>(null)
/** Déjà dans la liste (ajoutée ici ou depuis un autre téléphone). */
const inList = computed(() => shopping.recipeIds.has(props.recipeId))

const lists = computed(() => {
  const all = [{ id: null, memberIds: null }, ...shopping.restricted].map(({ id, memberIds }) => ({
    id: id as string | null,
    label: listLabel(memberIds, session.group?.members ?? [], session.memberId),
  }))
  // Mes listes ne sont pas (encore) chargées : dire quand même où vont les ingrédients.
  if (!all.some((l) => l.id === shopping.selectedId)) {
    const memberIds = shopping.list?.memberIds
    all.push({
      id: shopping.selectedId,
      label: memberIds
        ? listLabel(memberIds, session.group?.members ?? [], session.memberId)
        : 'Liste restreinte',
    })
  }
  return all
})
async function choose(event: Event) {
  error.value = null
  try {
    await shopping.select((event.target as HTMLSelectElement).value || null)
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Une erreur est survenue.'
  }
}

// Le même bouton peut servir à une autre recette (navigation d'une fiche à
// l'autre) ou à une autre liste.
watch(
  () => [props.recipeId, shopping.selectedId],
  () => {
    state.value = 'idle'
    error.value = null
  },
)

onMounted(() => {
  // Pour savoir si la recette y est déjà ; sans réseau, le bouton reste utilisable.
  if (!shopping.list) shopping.load().catch(() => undefined)
  shopping.loadRestricted().catch(() => undefined)
})

async function add() {
  state.value = 'saving'
  shopping.notice = null
  error.value = null
  try {
    await shopping.addRecipe(props.recipeId, props.servings)
    state.value = 'done'
  } catch (e) {
    // Liste supprimée : le message du store dit déjà ce qui s'est passé.
    if (!shopping.notice) {
      error.value = e instanceof Error ? e.message : 'Une erreur est survenue.'
    }
    state.value = 'idle'
  }
}
</script>

<template>
  <div class="add-shop">
    <button type="button" class="btn add-shop__btn" :disabled="state === 'saving'" @click="add">
      <AppIcon :name="inList ? 'check' : 'cart'" :size="18" />
      {{ inList ? 'Dans la liste de courses' : 'Ajouter aux courses' }}
    </button>
    <label v-if="lists.length > 1" class="add-shop__list">
      <span>Liste</span>
      <select
        class="field add-shop__select"
        :value="shopping.selectedId ?? ''"
        :disabled="state === 'saving'"
        @change="choose"
      >
        <option v-for="l in lists" :key="l.id ?? 'groupe'" :value="l.id ?? ''">
          {{ l.label }}
        </option>
      </select>
    </label>
    <p v-if="shopping.notice" class="add-shop__note" role="status">{{ shopping.notice }}</p>
    <p v-if="state === 'done'" class="add-shop__note" role="status">
      Ingrédients ajoutés.
      <RouterLink :to="{ name: 'shopping' }" class="add-shop__link">Voir la liste</RouterLink>
    </p>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
  </div>
</template>

<style scoped>
.add-shop {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.add-shop__btn {
  width: 100%;
}

.add-shop__list {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 14px;
  font-weight: 500;
}

.add-shop__select {
  flex: 1;
}

.add-shop__note {
  margin: 0;
  font-size: 14px;
  color: var(--c-muted);
}

.add-shop__link {
  color: var(--c-accent);
  font-weight: 600;
  text-decoration: underline;
}
</style>
