<script setup lang="ts">
import AppIcon from '@/components/ui/AppIcon.vue'
import { useSoundStore } from '@/stores/sound'

const sound = useSoundStore()
</script>

<template>
  <button
    type="button"
    class="grid h-8 w-8 place-items-center rounded-lg text-muted transition-colors hover:bg-card-header hover:text-accent"
    aria-label="Sound of replies"
    :aria-pressed="sound.enabled"
    :title="sound.enabled ? 'Sound of replies: on' : 'Sound of replies: off'"
    @click="sound.toggle()"
  >
    <AppIcon :name="sound.enabled ? 'sound' : 'soundOff'" :size="16" />
  </button>
</template>
