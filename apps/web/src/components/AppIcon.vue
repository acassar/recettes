<script setup lang="ts">
/** Icônes au trait de la maquette (24×24, couleur du texte). */
export type IconName =
  | 'home'
  | 'search'
  | 'plus'
  | 'cart'
  | 'heart'
  | 'chevron-down'
  | 'chevron-right'
  | 'back'
  | 'leaf'
  | 'link'
  | 'edit'
  | 'trash'
  | 'camera'
  | 'close'
  | 'arrow-up'
  | 'arrow-down'
  | 'share'
  | 'check'
  | 'play'

defineProps<{ name: IconName; size?: number }>()
</script>

<template>
  <svg
    :width="size ?? 22"
    :height="size ?? 22"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path v-if="name === 'home'" d="M4 11l8-7 8 7v9H4z" />
    <template v-else-if="name === 'search'">
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-3.5-3.5" />
    </template>
    <path v-else-if="name === 'plus'" d="M12 5v14M5 12h14" />
    <template v-else-if="name === 'cart'">
      <path d="M3 4h2l2.5 11h10.5l2-8H6.5" />
      <circle cx="9" cy="19.5" r="1.3" />
      <circle cx="17" cy="19.5" r="1.3" />
    </template>
    <path
      v-else-if="name === 'heart'"
      d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.5-7 10-7 10z"
    />
    <path v-else-if="name === 'chevron-down'" d="M6 9l6 6 6-6" />
    <path v-else-if="name === 'chevron-right'" d="M9 6l6 6-6 6" />
    <path v-else-if="name === 'back'" d="M15 5l-7 7 7 7" />
    <path
      v-else-if="name === 'link'"
      d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"
    />
    <path v-else-if="name === 'leaf'" d="M5 19c0-8 5-13 14-14-1 9-6 14-14 14zM5 19l7-7" />
    <path v-else-if="name === 'edit'" d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4" />
    <path v-else-if="name === 'trash'" d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
    <template v-else-if="name === 'camera'">
      <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
      <circle cx="12" cy="13" r="3.5" />
    </template>
    <path v-else-if="name === 'close'" d="M6 6l12 12M18 6L6 18" />
    <path v-else-if="name === 'arrow-up'" d="M12 19V5M6 11l6-6 6 6" />
    <path v-else-if="name === 'arrow-down'" d="M12 5v14M6 13l6 6 6-6" />
    <path v-else-if="name === 'share'" d="M4 12v7h16v-7M12 3v12M7 8l5-5 5 5" />
    <path v-else-if="name === 'check'" d="M5 12l5 5 9-10" />
    <path v-else-if="name === 'play'" d="M7 5v14l11-7z" fill="currentColor" />
  </svg>
</template>
