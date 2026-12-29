<script setup lang="ts">
import { RouterView } from 'vue-router'
import UpdateBanner from '@/components/UpdateBanner.vue'
import TimerBar from '@/components/TimerBar.vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
</script>

<template>
  <UpdateBanner />
  <RouterView />
  <TimerBar />
  <ConfirmDialog />
</template>
