<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { groupPrivateNameInputSchema, groupNameSchema } from '@recettes/shared'
import AppIcon from '@/components/AppIcon.vue'
import { useHoldUpdate } from '@/pwa/update'
import { groupDisplayName, useSessionStore, type DeviceGroup } from '@/stores/session'

const session = useSessionStore()
const router = useRouter()

onMounted(() => session.refreshGroups())

/** Message court après une action (« Lien copié »…), lu par les lecteurs d'écran. */
const notice = ref<string | null>(null)
const error = ref<string | null>(null)
const busy = ref(false)

const creating = ref(false)
const newName = ref('')
const createError = ref<string | null>(null)

const confirmingNewLink = ref(false)

const namingPrivately = ref(false)
const privateName = ref('')
const privateNameError = ref<string | null>(null)

const renaming = ref(false)
const renamedTo = ref('')
const renameError = ref<string | null>(null)

useHoldUpdate(
  () => renaming.value || namingPrivately.value || (creating.value && newName.value !== ''),
)

/** Place le curseur dans le champ dès qu'il apparaît. */
const vFocus = { mounted: (el: HTMLElement) => el.focus() }

function linkOf(token: string): string {
  return `${window.location.origin}/g/${token}`
}

function say(message: string) {
  error.value = null
  notice.value = message
}

function fail(e: unknown) {
  notice.value = null
  error.value = e instanceof Error ? e.message : 'Une erreur est survenue.'
}

async function shareLink(g: DeviceGroup) {
  const url = linkOf(g.token)
  try {
    if (navigator.share) {
      await navigator.share({ title: `Recettes · ${g.name}`, url })
      return
    }
    await navigator.clipboard.writeText(url)
    say(`Lien de « ${g.name} » copié.`)
  } catch (e) {
    // Partage annulé : rien à signaler.
    if (e instanceof DOMException && e.name === 'AbortError') return
    say(`Copie impossible ici. Voici le lien : ${url}`)
  }
}

async function open(g: DeviceGroup) {
  if (g.token === session.token) return
  busy.value = true
  renaming.value = false
  namingPrivately.value = false
  try {
    const ready = await session.switchGroup(g.token)
    await router.push(ready ? { name: 'home' } : { name: 'who', params: { token: g.token } })
  } catch (e) {
    fail(e)
  } finally {
    busy.value = false
  }
}

async function create() {
  createError.value = null
  const parsed = groupNameSchema.safeParse(newName.value)
  if (!parsed.success) {
    createError.value = parsed.error.issues[0]?.message ?? 'Nom invalide'
    return
  }
  busy.value = true
  try {
    const created = await session.createGroup(parsed.data)
    newName.value = ''
    creating.value = false
    say(`Groupe « ${created.name} » créé. Partage son lien pour inviter du monde.`)
  } catch (e) {
    createError.value = e instanceof Error ? e.message : 'Une erreur est survenue.'
  } finally {
    busy.value = false
  }
}

function startRename(g: DeviceGroup) {
  renamedTo.value = g.name
  renameError.value = null
  confirmingNewLink.value = false
  renaming.value = true
}

async function rename() {
  renameError.value = null
  const parsed = groupNameSchema.safeParse(renamedTo.value)
  if (!parsed.success) {
    renameError.value = parsed.error.issues[0]?.message ?? 'Nom invalide'
    return
  }
  busy.value = true
  try {
    const renamed = await session.renameGroup(parsed.data)
    renaming.value = false
    say(`Le groupe s’appelle maintenant « ${renamed.name} ».`)
  } catch (e) {
    renameError.value = e instanceof Error ? e.message : 'Une erreur est survenue.'
  } finally {
    busy.value = false
  }
}

function startPrivateName() {
  privateName.value = session.group?.privateName ?? ''
  privateNameError.value = null
  confirmingNewLink.value = false
  namingPrivately.value = true
}

async function savePrivateName() {
  privateNameError.value = null
  const parsed = groupPrivateNameInputSchema.safeParse({ privateName: privateName.value })
  if (!parsed.success) {
    privateNameError.value = parsed.error.issues[0]?.message ?? 'Nom invalide'
    return
  }
  busy.value = true
  try {
    const updated = await session.setPrivateName(parsed.data.privateName)
    namingPrivately.value = false
    say(
      updated.privateName
        ? `Entre vous, ce groupe s’appelle « ${updated.privateName} ».`
        : `Nom privé enlevé : vous voyez le nom public « ${updated.name} ».`,
    )
  } catch (e) {
    privateNameError.value = e instanceof Error ? e.message : 'Une erreur est survenue.'
  } finally {
    busy.value = false
  }
}

async function regenerate() {
  busy.value = true
  try {
    await session.regenerateLink()
    confirmingNewLink.value = false
    say('Nouveau lien prêt. Envoie-le aux personnes du groupe : l’ancien ne marche plus.')
  } catch (e) {
    fail(e)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section class="page groups">
    <header class="groups__top">
      <button type="button" class="groups__back" aria-label="Retour" @click="router.back()">
        <AppIcon name="back" />
      </button>
      <h1 class="title-xl">Groupes</h1>
    </header>
    <p class="muted groups__intro">
      Chaque groupe a son propre lien et ses recettes. On passe d’un groupe à l’autre sans compte.
    </p>

    <p v-if="notice" class="groups__notice" role="status">{{ notice }}</p>
    <p v-if="error" class="error" role="alert">{{ error }}</p>

    <ul class="groups__list">
      <li
        v-for="g in session.deviceGroups"
        :key="g.token"
        class="card groups__card"
        :class="{ 'groups__card--current': g.token === session.token }"
      >
        <button
          type="button"
          class="groups__pick"
          :aria-current="g.token === session.token ? 'true' : undefined"
          :disabled="busy"
          @click="open(g)"
        >
          <span class="groups__name-wrap">
            <span class="groups__name">{{ groupDisplayName(g) }}</span>
            <span v-if="g.privateName" class="groups__meta groups__public">
              Nom public, pour les liens : {{ g.name }}
            </span>
            <span
              v-if="g.token === session.token && session.group"
              class="groups__meta groups__members"
            >
              {{ session.group.members.map((m) => m.name).join(', ') || 'Personne pour l’instant' }}
            </span>
          </span>
          <span class="groups__tag">
            {{ g.token === session.token ? 'Groupe actuel' : 'Ouvrir' }}
          </span>
        </button>
        <form
          v-if="g.token === session.token && renaming"
          class="groups__rename"
          novalidate
          @submit.prevent="rename"
        >
          <label for="group-rename" class="groups__label">Nom public du groupe</label>
          <input
            id="group-rename"
            v-model="renamedTo"
            v-focus
            class="field"
            autocomplete="off"
            :aria-invalid="renameError ? 'true' : undefined"
            aria-describedby="group-rename-error"
          />
          <p v-if="renameError" id="group-rename-error" class="error" role="alert">
            {{ renameError }}
          </p>
          <p class="muted groups__hint">
            Le nom change pour tout le groupe, le lien reste le même.
          </p>
          <div class="groups__actions">
            <button type="button" class="groups__action" @click="renaming = false">Annuler</button>
            <button type="submit" class="btn" :disabled="busy">Enregistrer</button>
          </div>
        </form>
        <form
          v-else-if="g.token === session.token && namingPrivately"
          class="groups__rename"
          novalidate
          @submit.prevent="savePrivateName"
        >
          <label for="group-private-name" class="groups__label">Nom privé du groupe</label>
          <input
            id="group-private-name"
            v-model="privateName"
            v-focus
            class="field"
            autocomplete="off"
            :placeholder="g.name"
            :aria-invalid="privateNameError ? 'true' : undefined"
            aria-describedby="group-private-name-error group-private-name-hint"
          />
          <p v-if="privateNameError" id="group-private-name-error" class="error" role="alert">
            {{ privateNameError }}
          </p>
          <p id="group-private-name-hint" class="muted groups__hint">
            Toutes les personnes du groupe le voient dans l’app. Les liens gardent le nom public.
            Laisse vide pour l’enlever.
          </p>
          <div class="groups__actions">
            <button type="button" class="groups__action" @click="namingPrivately = false">
              Annuler
            </button>
            <button type="submit" class="btn" :disabled="busy">Enregistrer</button>
          </div>
        </form>
        <div v-else class="groups__actions">
          <button type="button" class="groups__action" @click="shareLink(g)">
            Envoyer le lien
          </button>
          <button
            v-if="g.token === session.token && !confirmingNewLink"
            type="button"
            class="groups__action"
            @click="startRename(g)"
          >
            Renommer
          </button>
          <button
            v-if="g.token === session.token && !confirmingNewLink"
            type="button"
            class="groups__action"
            @click="startPrivateName"
          >
            Nom privé
          </button>
          <button
            v-if="g.token === session.token && !confirmingNewLink"
            type="button"
            class="groups__action"
            @click="confirmingNewLink = true"
          >
            Changer le lien
          </button>
        </div>
        <div v-if="g.token === session.token && confirmingNewLink" class="groups__confirm">
          <p>
            L’ancien lien ne marchera plus pour personne : il faudra renvoyer le nouveau à tout le
            groupe.
          </p>
          <div class="groups__actions">
            <button type="button" class="groups__action" @click="confirmingNewLink = false">
              Annuler
            </button>
            <button type="button" class="btn" :disabled="busy" @click="regenerate">
              Changer le lien
            </button>
          </div>
        </div>
      </li>
    </ul>

    <form v-if="creating" class="card groups__create" novalidate @submit.prevent="create">
      <label for="group-name" class="groups__label">Nom du nouveau groupe</label>
      <input
        id="group-name"
        v-model="newName"
        class="field"
        autocomplete="off"
        placeholder="Maison, Amis, Club de cuisine…"
        :aria-invalid="createError ? 'true' : undefined"
        aria-describedby="group-name-error"
      />
      <p v-if="createError" id="group-name-error" class="error" role="alert">{{ createError }}</p>
      <p class="muted groups__hint">Tu en feras partie sous le même prénom.</p>
      <div class="groups__actions">
        <button type="button" class="groups__action" @click="creating = false">Annuler</button>
        <button type="submit" class="btn" :disabled="busy">Créer</button>
      </div>
    </form>
    <button v-else type="button" class="groups__new" @click="creating = true">
      + Créer un groupe
    </button>
  </section>
</template>

<style scoped>
.groups {
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.groups__top {
  display: flex;
  align-items: center;
  gap: 8px;
}

.groups__back {
  width: 44px;
  height: 44px;
  margin-left: -12px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 0;
  background: transparent;
  cursor: pointer;
}

.groups__intro,
.groups__notice {
  margin: 0;
  font-size: 15px;
}

.groups__notice {
  color: var(--c-accent);
  font-weight: 500;
  overflow-wrap: anywhere;
}

.groups__list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.groups__card {
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  border-width: 2px;
  border-radius: 18px;
}

.groups__card--current {
  border-color: var(--c-accent);
}

.groups__pick {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  min-height: 44px;
  padding: 0;
  border: 0;
  background: transparent;
  text-align: left;
  cursor: pointer;
}

.groups__name-wrap {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.groups__name {
  font-family: var(--font-title);
  font-size: 20px;
  font-weight: 700;
}

.groups__meta,
.groups__tag {
  font-size: 13px;
  color: var(--c-muted);
}

.groups__tag {
  flex: none;
  font-weight: 600;
}

.groups__card--current .groups__tag {
  color: var(--c-accent);
}

.groups__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.groups__actions > * {
  flex: 1 1 auto;
}

.groups__action {
  min-height: 44px;
  border-radius: var(--radius-s);
  border: 1px solid var(--c-border-strong);
  background: var(--c-surface);
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
}

.groups__confirm {
  display: flex;
  flex-direction: column;
  gap: 10px;
  font-size: 14px;
}

.groups__confirm p {
  margin: 0;
}

.groups__create {
  padding: 16px;
}

.groups__create,
.groups__rename {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.groups__label {
  font-weight: 600;
}

.groups__hint {
  margin: 0;
  font-size: 13px;
}

.groups__new {
  min-height: 48px;
  border-radius: 14px;
  border: 1px dashed #9aa39c;
  background: transparent;
  font-size: 15px;
  font-weight: 500;
  cursor: pointer;
}
</style>
