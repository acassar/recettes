<script setup lang="ts">
import { RouterLink } from 'vue-router'
import AppIcon, { type IconName } from './AppIcon.vue'

const items: { to: string; label: string; icon: IconName }[] = [
  { to: '/', label: 'Accueil', icon: 'home' },
  { to: '/recherche', label: 'Chercher', icon: 'search' },
  { to: '/ajouter', label: 'Ajouter', icon: 'plus' },
  { to: '/courses', label: 'Courses', icon: 'cart' },
  { to: '/favoris', label: 'Favoris', icon: 'heart' },
]
</script>

<template>
  <nav class="nav" aria-label="Navigation principale">
    <RouterLink
      v-for="item in items"
      :key="item.to"
      :to="item.to"
      class="nav__item"
      exact-active-class="nav__item--active"
    >
      <AppIcon :name="item.icon" />
      {{ item.label }}
    </RouterLink>
  </nav>
</template>

<style scoped>
.nav {
  position: fixed;
  /* Taille fixe : la barre glisse avec celle du système au lieu de changer de hauteur. */
  inset: auto 0 0;
  transform: translateY(calc(var(--safe-bottom-max) - env(safe-area-inset-bottom, 0px)));
  will-change: transform;
  z-index: 10;
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  height: calc(var(--nav-height) + var(--safe-bottom-max));
  padding-bottom: var(--safe-bottom-max);
  background: var(--c-surface);
  border-top: 1px solid var(--c-border);
  font-size: 12px;
  font-weight: 500;
}

.nav__item {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  color: var(--c-muted);
}

.nav__item--active {
  color: var(--c-accent);
}
</style>
