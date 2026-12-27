<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { newGroupInputSchema } from '@recettes/shared'
import { useHoldUpdate } from '@/pwa/update'
import { useSessionStore, type DeviceGroup } from '@/stores/session'
import { parseGroupLink } from '@/utils/groupLink'

const session = useSessionStore()
const router = useRouter()

const groupName = ref('')
const memberName = ref('')
const error = ref<string | null>(null)
const busy = ref(false)
/** Groupe tout juste créé : on affiche son lien à partager avant d'entrer. */
const created = ref<DeviceGroup | null>(null)
const notice = ref<string | null>(null)

const link = computed(() =>
  created.value ? `${window.location.origin}/g/${created.value.token}` : '',
)

async function create() {
  error.value = null
  const parsed = newGroupInputSchema.safeParse({
    name: groupName.value,
    memberName: memberName.value,
  })
  if (!parsed.success) {
    error.value = parsed.error.issues[0]?.message ?? 'Champs invalides'
    return
  }
  busy.value = true
  try {
    created.value = await session.startGroup(parsed.data.name, parsed.data.memberName)
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Une erreur est survenue.'
  } finally {
    busy.value = false
  }
}

const pasted = ref('')
const pasteError = ref<string | null>(null)
// Le lien d'un groupe tout juste créé doit aussi rester à l'écran.
useHoldUpdate(
  () =>
    created.value !== null || [groupName, memberName, pasted].some((field) => field.value !== ''),
)

/**
 * L'app installée sur l'écran d'accueil (surtout sur iPhone) ne voit pas
 * toujours les groupes ouverts dans le navigateur : on peut y coller le lien.
 */
async function openPasted() {
  const token = parseGroupLink(pasted.value)
  if (!token) {
    pasteError.value = 'Ce lien ne ressemble pas à un lien de groupe.'
    return
  }
  pasteError.value = null
  await router.push({ name: 'who', params: { token } })
}

async function share() {
  if (!created.value) return
  try {
    if (navigator.share) {
      await navigator.share({ title: `Recettes · ${created.value.name}`, url: link.value })
      return
    }
    await navigator.clipboard.writeText(link.value)
    notice.value = 'Lien copié.'
  } catch (e) {
    // Partage annulé : rien à signaler.
    if (e instanceof DOMException && e.name === 'AbortError') return
    notice.value = 'Copie impossible ici : sélectionne le lien ci-dessus.'
  }
}
</script>

<template>
  <section class="page welcome">
    <span class="brand">Nos recettes</span>

    <template v-if="created">
      <h1 class="title-xl">« {{ created.name }} » est prêt&nbsp;!</h1>
      <p class="muted">
        Voici le lien secret du groupe. Envoie-le aux personnes avec qui tu veux partager tes
        recettes : avoir le lien, c'est faire partie du groupe. Tu le retrouveras dans l'écran
        Groupes.
      </p>
      <p class="card welcome__link" data-test="group-link">{{ link }}</p>
      <p v-if="notice" class="welcome__notice" role="status">{{ notice }}</p>
      <div class="welcome__actions">
        <button type="button" class="btn btn--ghost" @click="share">Envoyer le lien</button>
        <button type="button" class="btn" @click="router.push({ name: 'home' })">
          Entrer dans l'app
        </button>
      </div>
    </template>

    <template v-else>
      <h1 class="title-xl">Bienvenue&nbsp;!</h1>
      <p class="muted">
        Cette app se partage par lien, sans compte. Si on t'a envoyé le lien d'un groupe, ouvre-le
        sur ce téléphone. Sinon, crée ton groupe ici et partage son lien.
      </p>

      <form class="welcome__paste" novalidate @submit.prevent="openPasted">
        <label for="paste-link" class="welcome__label"
          >Tu as déjà le lien&nbsp;? Colle-le ici</label
        >
        <div class="welcome__row">
          <input
            id="paste-link"
            v-model="pasted"
            class="field welcome__input"
            type="url"
            inputmode="url"
            placeholder="https://…/g/…"
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
            :aria-invalid="pasteError ? 'true' : undefined"
            :aria-describedby="pasteError ? 'paste-error' : undefined"
          />
          <button type="submit" class="btn">Ouvrir</button>
        </div>
        <p v-if="pasteError" id="paste-error" class="error" role="alert">{{ pasteError }}</p>
      </form>

      <form class="card welcome__form" novalidate @submit.prevent="create">
        <label for="group-name" class="welcome__label">Nom du groupe</label>
        <input
          id="group-name"
          v-model="groupName"
          class="field"
          autocomplete="off"
          maxlength="60"
          placeholder="Ex. : À la maison"
        />
        <label for="member-name" class="welcome__label">Ton prénom</label>
        <input
          id="member-name"
          v-model="memberName"
          class="field"
          autocomplete="given-name"
          maxlength="40"
          placeholder="Ton prénom"
        />
        <p v-if="error" id="create-error" class="error" role="alert">{{ error }}</p>
        <button type="submit" class="btn" :disabled="busy">Créer le groupe</button>
      </form>
    </template>
  </section>
</template>

<style scoped>
.welcome {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding-top: 56px;
  padding-bottom: 32px;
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
  margin-top: 12px;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.welcome__paste {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 12px;
}

.welcome__row {
  display: flex;
  gap: 8px;
}

.welcome__input {
  flex: 1;
}

.welcome__form .btn {
  margin-top: 8px;
}

.welcome__label {
  font-weight: 600;
}

.welcome__link {
  margin-top: 8px;
  padding: 14px 16px;
  font-family: ui-monospace, monospace;
  font-size: 14px;
  overflow-wrap: anywhere;
  user-select: all;
}

.welcome__notice {
  color: var(--c-accent);
  font-weight: 500;
}

.welcome__actions {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-top: 8px;
}
</style>
