<script setup lang="ts">
import { computed } from 'vue'

import AppIcon from '@/components/ui/AppIcon.vue'
import { useNotificationStore } from '@/stores/notifications'

const notifications = useNotificationStore()

const title = computed(() => {
  if (notifications.blocked) return 'Notifications are blocked in the browser settings'
  if (notifications.failed) return 'Could not turn notifications on, try again'
  return notifications.enabled ? 'Notifications of replies: on' : 'Notifications of replies: off'
})
</script>

<template>
  <button
    v-if="notifications.supported"
    type="button"
    class="grid h-8 w-8 place-items-center rounded-lg text-muted transition-colors hover:bg-card-header hover:text-accent"
    aria-label="Notifications of replies"
    :aria-pressed="notifications.enabled"
    :title="title"
    :class="{ 'text-danger!': notifications.failed }"
    @click="notifications.toggle()"
  >
    <AppIcon :name="notifications.enabled ? 'bell' : 'bellOff'" :size="16" />
  </button>
</template>
