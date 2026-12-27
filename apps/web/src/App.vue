<script setup lang="ts">
import { RouterView } from 'vue-router'
import UpdateBanner from '@/components/UpdateBanner.vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
</script>

<template>
  <UpdateBanner />
  <RouterView />
  <ConfirmDialog />
</template>
