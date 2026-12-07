<script setup lang="ts">
import { useProgressStore } from '@/stores/progress'

const progress = useProgressStore()
</script>

<template>
  <Transition name="progress">
    <div
      v-if="progress.active"
      class="progress pointer-events-none fixed inset-x-0 top-0 z-60 h-[3px] bg-accent"
      role="progressbar"
      aria-label="Sending"
    />
  </Transition>
</template>

<style scoped>
/* How long the work takes is unknown: run fast, slow down before the end, jump to the end when it is done */
.progress {
  transform: scaleX(0.9);
  transform-origin: left;
  transition: transform 10s cubic-bezier(0.1, 0.7, 0.1, 1);
}

.progress-enter-from {
  transform: scaleX(0);
}

.progress-leave-active {
  transition:
    transform 0.2s ease-out,
    opacity 0.3s 0.2s;
}

.progress-leave-to {
  transform: scaleX(1);
  opacity: 0;
}
</style>
