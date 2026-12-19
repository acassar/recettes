<template>
  <section class="page welcome">
    <span class="brand">Nos recettes</span>
    <h1 class="title-xl">Bienvenue&nbsp;!</h1>
    <p class="muted">
      Cette app se partage par lien. Demande à quelqu'un de ta famille le lien de votre groupe, puis
      ouvre-le sur ce téléphone.
    </p>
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
</style>
