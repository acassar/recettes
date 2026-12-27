<script setup lang="ts">
import { updateHeld, updateShown } from '@/pwa/update'

const reload = () => window.location.reload()
</script>

<template>
  <!-- La zone « status » existe avant son contenu, sinon les lecteurs d'écran ne l'annoncent pas. -->
  <div class="update" role="status">
    <div v-if="updateShown" class="update__bar">
      <p class="update__text">Nouvelle version disponible</p>
      <button type="button" class="update__btn" :disabled="updateHeld" @click="reload">
        Mettre à jour
      </button>
    </div>
  </div>
</template>

<style scoped>
/* En haut et dans le flux : le bandeau pousse la page au lieu de cacher un bouton. */
.update {
  position: sticky;
  top: 0;
  z-index: 20;
  background: var(--c-accent);
  color: #fff;
}

.update__bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  max-width: var(--page-max);
  margin: 0 auto;
  padding: calc(8px + env(safe-area-inset-top)) 20px 8px;
}

.update__text {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
}

.update__btn {
  flex: none;
  min-height: 44px;
  padding: 0 16px;
  border: 0;
  border-radius: var(--radius-s);
  background: var(--c-surface);
  color: var(--c-accent);
  font-size: 15px;
  font-weight: 600;
  cursor: pointer;
}

.update__btn:disabled {
  opacity: 0.6;
  cursor: default;
}

.update__btn:focus-visible {
  outline-color: #fff;
}
</style>
