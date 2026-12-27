<script setup lang="ts">
import { computed, ref } from 'vue'
import AppIcon from '@/components/AppIcon.vue'
import MemberAvatar from '@/components/MemberAvatar.vue'
import { useSessionStore } from '@/stores/session'
import { useShoppingStore } from '@/stores/shopping'
import { listLabel } from '@/utils/shoppingLists'

/**
 * « Avec qui ? » : passe de la liste de tout le groupe à une liste restreinte à
 * quelques personnes, ou en ouvre une nouvelle.
 */
const session = useSessionStore()
const shopping = useShoppingStore()

const choosing = ref(false)
const picked = ref<string[]>([])
const saving = ref(false)
const error = ref<string | null>(null)

const members = computed(() => session.group?.members ?? [])
const others = computed(() => members.value.filter((m) => m.id !== session.memberId))

const choices = computed(() => [
  { id: null, label: listLabel(null, members.value, session.memberId), remaining: 0 },
  ...shopping.restricted.map((l) => ({
    id: l.id,
    label: listLabel(l.memberIds, members.value, session.memberId),
    // Le compte de la liste ouverte est déjà affiché en dessous, et à jour.
    remaining: l.id === shopping.selectedId ? 0 : l.remaining,
  })),
])

const everyone = computed(() => others.value.every((m) => picked.value.includes(m.id)))
const submitLabel = computed(() => {
  if (everyone.value) return 'Prendre la liste du groupe'
  return picked.value.length ? 'Ouvrir cette liste' : 'Ouvrir une liste juste pour moi'
})

async function run(action: () => Promise<unknown>) {
  error.value = null
  saving.value = true
  try {
    await action()
    choosing.value = false
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Une erreur est survenue.'
  } finally {
    saving.value = false
  }
}

async function toggleForm() {
  picked.value = []
  error.value = null
  if (choosing.value) {
    choosing.value = false
    return
  }
  // Quelqu'un a pu rejoindre le groupe depuis l'ouverture de l'app : sans lui,
  // « tout le monde » voudrait dire autre chose que la liste du groupe.
  saving.value = true
  try {
    if (session.token) await session.openGroup(session.token)
    choosing.value = true
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Une erreur est survenue.'
  } finally {
    saving.value = false
  }
}

/** Tout le monde coché, c'est la liste du groupe : pas la peine d'en ouvrir une autre. */
const submit = () =>
  run(() => (everyone.value ? shopping.select(null) : shopping.createRestricted(picked.value)))
</script>

<template>
  <section v-if="others.length || shopping.restricted.length" class="who" aria-labelledby="who">
    <h2 id="who" class="eyebrow who__title">Avec qui&nbsp;?</h2>
    <div class="who__lists">
      <button
        v-for="c in choices"
        :key="c.id ?? 'groupe'"
        type="button"
        class="chip-toggle who__list"
        :aria-pressed="c.id === shopping.selectedId ? 'true' : 'false'"
        :disabled="saving"
        @click="run(() => shopping.select(c.id))"
      >
        {{ c.label }}
        <span v-if="c.remaining" class="who__count" :aria-label="`${c.remaining} à acheter`">{{
          c.remaining
        }}</span>
      </button>
      <button
        v-if="others.length"
        type="button"
        class="chip-toggle who__list"
        :aria-expanded="choosing ? 'true' : 'false'"
        :disabled="saving"
        @click="toggleForm"
      >
        <AppIcon :name="choosing ? 'close' : 'plus'" :size="16" />
        {{ choosing ? 'Annuler' : 'Choisir' }}
      </button>
    </div>

    <form v-if="choosing" class="card who__form" @submit.prevent="submit">
      <fieldset class="who__people">
        <legend class="who__legend">Qui fait les courses avec toi&nbsp;?</legend>
        <label v-for="m in others" :key="m.id" class="who__person">
          <MemberAvatar :name="m.name" :color="m.color" :size="32" />
          <span class="who__name">{{ m.name }}</span>
          <input v-model="picked" type="checkbox" :value="m.id" class="who__check" />
        </label>
      </fieldset>
      <p class="muted who__hint">Seules les personnes choisies verront cette liste.</p>
      <button type="submit" class="btn" :disabled="saving">{{ submitLabel }}</button>
    </form>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
  </section>
</template>

<style scoped>
.who {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.who__title {
  font-family: var(--font-body);
}

.who__lists {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.who__list {
  min-height: 44px;
  border-radius: 22px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.who__count {
  min-width: 22px;
  padding: 0 6px;
  border-radius: 11px;
  background: var(--c-accent-soft);
  color: var(--c-accent);
  font-size: 13px;
  font-weight: 600;
  line-height: 22px;
  text-align: center;
}

.who__form {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px;
}

.who__people {
  margin: 0;
  padding: 0;
  border: 0;
  min-width: 0;
}

.who__legend {
  padding: 0;
  font-size: 15px;
  font-weight: 600;
}

.who__person {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 48px;
  cursor: pointer;
}

.who__name {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}

.who__check {
  width: 22px;
  height: 22px;
  accent-color: var(--c-accent);
}

.who__hint {
  margin: 0;
  font-size: 14px;
}
</style>
