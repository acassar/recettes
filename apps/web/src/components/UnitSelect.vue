<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { UNITS } from '@recettes/shared'

/**
 * Unité d'une quantité : vraie liste du téléphone (toutes les unités à chaque
 * ouverture, fermeture gérée par le système), plus « Autre… » pour une unité libre.
 */
defineProps<{ label: string }>()
const unit = defineModel<string>({ required: true })

/** Valeur de « Autre… » : plus longue que les 30 caractères permis, donc jamais une unité. */
const OTHER = '__autre_unite_a_saisir_librement__'

const typing = ref(false)
const draft = ref('')
const input = ref<HTMLInputElement | null>(null)

/** Unité libre déjà saisie : elle a sa place dans la liste. */
const custom = computed(() =>
  unit.value && !(UNITS as readonly string[]).includes(unit.value) ? unit.value : null,
)

async function onSelect(event: Event) {
  const { value } = event.target as HTMLSelectElement
  if (value !== OTHER) {
    unit.value = value
    return
  }
  draft.value = custom.value ?? ''
  typing.value = true
  await nextTick()
  input.value?.focus()
}

function onType(event: Event) {
  draft.value = (event.target as HTMLInputElement).value
  unit.value = draft.value.trim()
}
</script>

<template>
  <!-- Quitter le champ sans rien taper garde l'unité d'avant. -->
  <input
    v-if="typing"
    ref="input"
    :value="draft"
    class="field"
    placeholder="Ton unité"
    maxlength="30"
    autocomplete="off"
    autocapitalize="off"
    :aria-label="label"
    @input="onType"
    @blur="typing = false"
  />
  <select v-else :value="unit" class="field" :aria-label="label" @change="onSelect">
    <option value="">Sans unité</option>
    <option v-if="custom" :value="custom">{{ custom }}</option>
    <option v-for="u in UNITS" :key="u" :value="u">{{ u }}</option>
    <option :value="OTHER">Autre…</option>
  </select>
</template>
