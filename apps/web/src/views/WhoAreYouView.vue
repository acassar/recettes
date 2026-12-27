<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { memberNameSchema } from '@recettes/shared'
import { ApiError } from '@/api/client'
import MemberAvatar from '@/components/MemberAvatar.vue'
import { useHoldUpdate } from '@/pwa/update'
import { groupDisplayName, useSessionStore } from '@/stores/session'

const props = defineProps<{ token: string }>()

const session = useSessionStore()
const router = useRouter()

const loading = ref(true)
const loadError = ref<string | null>(null)
const newName = ref('')
useHoldUpdate(() => newName.value !== '')
const joinError = ref<string | null>(null)
const joining = ref(false)

onMounted(async () => {
  try {
    await session.openGroup(props.token)
  } catch (error) {
    loadError.value =
      error instanceof ApiError && error.status === 404
        ? 'Ce lien ne fonctionne pas, ou il a été changé. Redemande le lien à quelqu’un du groupe.'
        : error instanceof Error
          ? error.message
          : 'Une erreur est survenue.'
  } finally {
    loading.value = false
  }
})

async function choose(memberId: string) {
  session.chooseMember(memberId)
  await router.push({ name: 'home' })
}

/** Ouvert par erreur depuis l'écran Groupes : revenir au groupe d'avant. */
async function goBack() {
  const target = session.returnGroup
  if (!target) return
  try {
    if (await session.switchGroup(target.token)) await router.push({ name: 'home' })
  } catch (error) {
    joinError.value = error instanceof Error ? error.message : 'Une erreur est survenue.'
  }
}

async function join() {
  joinError.value = null
  const parsed = memberNameSchema.safeParse(newName.value)
  if (!parsed.success) {
    joinError.value = parsed.error.issues[0]?.message ?? 'Prénom invalide'
    return
  }
  joining.value = true
  try {
    await session.joinAs(parsed.data)
    await router.push({ name: 'home' })
  } catch (error) {
    joinError.value = error instanceof Error ? error.message : 'Une erreur est survenue.'
  } finally {
    joining.value = false
  }
}
</script>

<template>
  <section class="page who">
    <header class="who__intro">
      <span class="who__group">{{ session.group?.name ?? 'Nos recettes' }}</span>
      <h1 class="title-xl">Bienvenue&nbsp;!<br />Qui es-tu&nbsp;?</h1>
      <p class="muted">
        Pas de compte ni de mot de passe : choisis ton prénom pour retrouver tes favoris et signer
        tes recettes.
      </p>
    </header>

    <p v-if="loading" class="muted" role="status">Chargement…</p>
    <p v-else-if="loadError" class="error" role="alert">{{ loadError }}</p>

    <template v-else>
      <ul v-if="session.group?.members.length" class="who__list">
        <li v-for="m in session.group.members" :key="m.id">
          <button type="button" class="card who__member" @click="choose(m.id)">
            <MemberAvatar :name="m.name" :color="m.color" />
            <span class="who__name">{{ m.name }}</span>
          </button>
        </li>
      </ul>

      <form class="who__join" novalidate @submit.prevent="join">
        <label for="new-name" class="who__label">
          {{ session.group?.members.length ? 'Je ne suis pas dans la liste' : 'Ton prénom' }}
        </label>
        <div class="who__row">
          <input
            id="new-name"
            v-model="newName"
            class="field who__input"
            placeholder="Ton prénom"
            autocomplete="given-name"
            maxlength="40"
            :aria-invalid="joinError ? 'true' : undefined"
            :aria-describedby="joinError ? 'join-error' : undefined"
          />
          <button type="submit" class="btn" :disabled="joining">Entrer</button>
        </div>
        <p v-if="joinError" id="join-error" class="error" role="alert">{{ joinError }}</p>
      </form>
    </template>

    <button v-if="session.returnGroup" type="button" class="who__back" @click="goBack">
      Revenir à « {{ groupDisplayName(session.returnGroup) }} »
    </button>

    <p class="muted who__footer">
      Ton choix est retenu sur cet appareil. Tu pourras changer de personne à tout moment depuis la
      pastille en haut à droite.
    </p>
  </section>
</template>

<style scoped>
.who {
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
  gap: 28px;
  padding-top: 56px;
  padding-bottom: 32px;
}

.who__intro {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.who__intro p {
  margin: 0;
  font-size: 15px;
}

.who__group {
  font-family: var(--font-title);
  font-size: 15px;
  font-weight: 600;
  color: var(--c-accent);
}

.who__list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.who__member {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 12px 14px;
  text-align: left;
  cursor: pointer;
}

.who__name {
  font-weight: 600;
}

.who__join {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.who__label {
  font-size: 14px;
  font-weight: 600;
}

.who__row {
  display: flex;
  gap: 8px;
}

.who__input {
  flex: 1;
}

.who__back {
  min-height: 44px;
  border: 1px solid var(--c-border-strong);
  border-radius: var(--radius-s);
  background: var(--c-surface);
  font-weight: 500;
  cursor: pointer;
}

.who__footer {
  margin: auto 0 0;
  font-size: 13px;
}
</style>
