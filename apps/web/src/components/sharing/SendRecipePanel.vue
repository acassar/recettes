<script setup lang="ts">
/**
 * « Envoyer vers un autre groupe » : copie indépendante ou partage de la même
 * recette. Les groupes proposés sont ceux déjà ouverts sur l'appareil (il faut
 * connaître leur lien).
 */
import { onMounted, ref, watchEffect } from 'vue'
import { RouterLink } from 'vue-router'
import type { SendMode, SendRecipeInput, SentRecipeDto } from '@recettes/shared'
import { ApiError, api } from '@/api/client'
import { groupDisplayName, useSessionStore } from '@/stores/session'

const props = defineProps<{ recipeId: string; recipeTitle: string }>()
const emit = defineEmits<{ sent: [result: SentRecipeDto]; close: [] }>()

const session = useSessionStore()
const targetToken = ref<string | null>(null)
const mode = ref<SendMode>('copy')
const busy = ref(false)
const error = ref<string | null>(null)
const done = ref<string | null>(null)

const modes: { value: SendMode; label: string; text: string }[] = [
  {
    value: 'copy',
    label: 'Faire une copie',
    text: 'L’autre groupe a sa version ; vos modifs restent chez vous.',
  },
  {
    value: 'share',
    label: 'Partager la même recette',
    text: 'Une seule recette dans les deux groupes ; une modif se voit partout.',
  },
]

onMounted(() => session.refreshOtherGroups())

watchEffect(() => {
  if (!targetToken.value && session.otherGroups.length === 1) {
    targetToken.value = session.otherGroups[0]!.token
  }
})

/** Le lien du groupe cible ne marche plus (changé depuis un autre appareil) ? */
async function linkChanged(groupToken: string): Promise<boolean> {
  try {
    await api(`/groups/${encodeURIComponent(groupToken)}`)
    return false
  } catch (e) {
    return e instanceof ApiError && e.status === 404
  }
}

async function send() {
  error.value = null
  done.value = null
  const target = session.otherGroups.find((g) => g.token === targetToken.value)
  if (!target) {
    error.value = 'Choisis un groupe.'
    return
  }
  busy.value = true
  try {
    const body: SendRecipeInput = {
      targetToken: target.token,
      mode: mode.value,
      ...(target.memberId ? { targetMemberId: target.memberId } : {}),
    }
    const result = await api<SentRecipeDto>(`/recipes/${encodeURIComponent(props.recipeId)}/send`, {
      method: 'POST',
      body: JSON.stringify(body),
    })
    done.value =
      result.mode === 'share'
        ? `Recette partagée avec « ${groupDisplayName(target)} ».`
        : `Copie envoyée à « ${groupDisplayName(target)} ».`
    emit('sent', result)
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Une erreur est survenue.'
    if (e instanceof ApiError && e.status === 404 && (await linkChanged(target.token))) {
      session.forgetGroup(target.token)
      targetToken.value = null
      error.value = `Le lien de « ${groupDisplayName(target)} » a changé : ouvre le nouveau lien pour retrouver ce groupe.`
    }
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section class="card send" aria-labelledby="send-title">
    <h2 id="send-title" class="send__title">Envoyer « {{ recipeTitle }} »</h2>

    <p v-if="!session.otherGroups.length" class="send__text">
      Tu n’as pas d’autre groupe sur cet appareil. Ouvre le lien d’un autre groupe, ou
      <RouterLink to="/groupes" class="send__link">crée un groupe</RouterLink>.
    </p>

    <template v-else>
      <fieldset class="send__fieldset">
        <legend class="send__legend">Vers</legend>
        <label v-for="g in session.otherGroups" :key="g.token" class="send__option">
          <input v-model="targetToken" type="radio" name="send-target" :value="g.token" />
          <span>
            <strong>{{ groupDisplayName(g) }}</strong>
            <span v-if="g.privateName" class="send__hint"> · nom public : {{ g.name }}</span>
          </span>
        </label>
      </fieldset>

      <fieldset class="send__fieldset">
        <legend class="send__legend">Comment</legend>
        <label v-for="m in modes" :key="m.value" class="send__option send__option--mode">
          <input v-model="mode" type="radio" name="send-mode" :value="m.value" />
          <span>
            <strong>{{ m.label }}</strong>
            <span class="send__hint">{{ m.text }}</span>
          </span>
        </label>
      </fieldset>

      <button type="button" class="btn" :disabled="busy" @click="send">Envoyer</button>
    </template>

    <p v-if="done" class="send__done" role="status">{{ done }}</p>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <button type="button" class="send__close" @click="emit('close')">Fermer</button>
  </section>
</template>

<style scoped>
.send {
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  border-radius: 18px;
}

.send__title {
  font-size: 18px;
  font-weight: 700;
}

.send__text,
.send__done {
  margin: 0;
  font-size: 14px;
}

.send__done {
  color: var(--c-accent);
  font-weight: 500;
}

.send__link {
  color: var(--c-accent);
  text-decoration: underline;
}

.send__fieldset {
  margin: 0;
  padding: 0;
  border: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.send__legend {
  margin-bottom: 6px;
  font-size: 13px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.6px;
  color: var(--c-muted);
}

.send__option {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 48px;
  padding: 10px 12px;
  border: 2px solid var(--c-border);
  border-radius: var(--radius-s);
  cursor: pointer;
}

.send__option--mode {
  align-items: flex-start;
}

.send__option:has(input:checked) {
  border-color: var(--c-accent);
}

.send__option input {
  width: 20px;
  height: 20px;
  margin: 2px 0 0;
  accent-color: var(--c-accent);
}

.send__option--mode > span {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.send__hint {
  font-size: 13px;
  line-height: 1.4;
  color: var(--c-muted);
}

.send__close {
  min-height: 44px;
  border: 0;
  background: transparent;
  color: var(--c-muted);
  font-weight: 500;
  cursor: pointer;
}
</style>
