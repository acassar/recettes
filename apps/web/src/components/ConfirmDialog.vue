<script setup lang="ts">
import { ref, useId, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useConfirm } from '@/composables/useConfirm'

/** Fenêtre de confirmation de `useConfirm`, posée une seule fois dans `App`. */
const { request, answer } = useConfirm()
const route = useRoute()
const uid = useId()
const dialog = ref<HTMLDialogElement | null>(null)

// Après le rendu : le focus va sur « Annuler », premier bouton de la fenêtre.
watch(
  request,
  (question) => {
    if (question && !dialog.value?.open) dialog.value?.showModal()
    else if (!question && dialog.value?.open) dialog.value.close()
  },
  { flush: 'post' },
)

// La question portait sur l'écran qu'on vient de quitter.
watch(
  () => route.fullPath,
  () => answer(false),
)
</script>

<template>
  <!-- `close` : touche Échap ou bouton retour d'Android. Clic direct sur le dialog : le fond. -->
  <dialog
    ref="dialog"
    class="confirm"
    role="alertdialog"
    :aria-labelledby="`${uid}-title`"
    :aria-describedby="request?.text ? `${uid}-text` : undefined"
    @close="answer(false)"
    @click.self="answer(false)"
  >
    <div v-if="request" class="confirm__body">
      <h2 :id="`${uid}-title`" class="confirm__title">{{ request.title }}</h2>
      <p v-if="request.text" :id="`${uid}-text`" class="muted confirm__text">{{ request.text }}</p>
      <div class="confirm__actions">
        <button type="button" class="btn btn--ghost" @click="answer(false)">Annuler</button>
        <button type="button" class="btn btn--danger" @click="answer(true)">
          {{ request.action }}
        </button>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
.confirm {
  width: calc(100% - 40px);
  max-width: 400px;
  padding: 0;
  border: 1px solid var(--c-border);
  border-radius: var(--radius-l);
  background: var(--c-surface);
  color: var(--c-ink);
  box-shadow: 0 16px 48px rgb(30 42 34 / 25%);
}

.confirm::backdrop {
  background: rgb(30 42 34 / 50%);
}

.confirm__body {
  padding: 20px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.confirm__title {
  font-size: 20px;
  line-height: 1.25;
  overflow-wrap: anywhere;
}

/* Une étape peut être longue : on n'en montre que le début. */
.confirm__text {
  margin: 0;
  font-size: 15px;
  overflow: hidden;
  overflow-wrap: anywhere;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 4;
  line-clamp: 4;
}

.confirm__actions {
  display: flex;
  gap: 8px;
  margin-top: 8px;
}

.confirm__actions > * {
  flex: 1;
}
</style>
