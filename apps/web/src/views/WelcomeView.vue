<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { parseGroupLink } from '@/utils/groupLink'

const router = useRouter()
const link = ref('')
const error = ref('')

/**
 * L'app installée sur l'écran d'accueil (surtout sur iPhone) ne voit pas
 * toujours les groupes ouverts dans le navigateur : on peut y coller le lien.
 */
async function open() {
  const token = parseGroupLink(link.value)
  if (!token) {
    error.value = 'Ce lien ne ressemble pas à un lien de groupe.'
    return
  }
  error.value = ''
  await router.push({ name: 'who', params: { token } })
}
</script>

<template>
  <section class="page welcome">
    <span class="brand">Nos recettes</span>
    <h1 class="title-xl">Bienvenue&nbsp;!</h1>
    <p class="muted">
      Cette app se partage par lien. Demande à quelqu'un de ta famille le lien de votre groupe, puis
      ouvre-le sur ce téléphone.
    </p>

    <form class="welcome__form" novalidate @submit.prevent="open">
      <label for="group-link" class="welcome__label">Tu as déjà le lien&nbsp;? Colle-le ici</label>
      <div class="welcome__row">
        <input
          id="group-link"
          v-model="link"
          class="field welcome__input"
          type="url"
          inputmode="url"
          placeholder="https://…/g/…"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          :aria-invalid="error ? 'true' : undefined"
          :aria-describedby="error ? 'link-error' : undefined"
        />
        <button type="submit" class="btn">Ouvrir</button>
      </div>
      <p v-if="error" id="link-error" class="error" role="alert">{{ error }}</p>
    </form>
  </section>
</template>

<style scoped>
.welcome {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding-top: 56px;
}

.brand {
  font-family: var(--font-title);
  font-weight: 600;
  font-size: 15px;
  color: var(--c-accent);
}

p {
  margin: 0;
  font-size: 15px;
}

.welcome__form {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 20px;
}

.welcome__label {
  font-weight: 600;
  font-size: 15px;
}

.welcome__row {
  display: flex;
  gap: 8px;
}

.welcome__input {
  flex: 1;
}
</style>
