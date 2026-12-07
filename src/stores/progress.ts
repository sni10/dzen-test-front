import { defineStore } from 'pinia'
import { computed, ref } from 'vue'

/** Work the visitor is waiting for: while any of it runs, the bar at the top of the screen is shown. */
export const useProgressStore = defineStore('progress', () => {
  const running = ref(0)
  const active = computed(() => running.value > 0)

  /** Returns the function that ends this piece of work (calling it twice is harmless) */
  function start(): () => void {
    let ended = false
    running.value += 1
    return () => {
      if (ended) return
      ended = true
      running.value -= 1
    }
  }

  return { active, start }
})
