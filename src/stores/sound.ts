import { defineStore } from 'pinia'

// Inlined: nginx has no MIME type for .wav
import replySound from '@/assets/reply.wav?inline'
import { savedFlag } from '@/utils/saved-flag'

/** Other tabs get the same reply within this time and stay silent */
const ONE_TAB_MS = 2000

/** The sound of a reply to this visitor; on until turned off in the header */
export const useSoundStore = defineStore('sound', () => {
  const { flag: enabled, set } = savedFlag('sound', true)

  function toggle() {
    set(!enabled.value)
  }

  async function ring() {
    try {
      await new Audio(replySound).play()
    } catch {
      // the browser does not allow sound yet
    }
  }

  async function play(replyId: string) {
    // Browsers keep a page silent until the first click or key press: leave the sound to another tab
    if (!enabled.value || navigator.userActivation?.hasBeenActive === false) return
    if (!navigator.locks) return ring() // plain http
    await navigator.locks.request(`reply-sound-${replyId}`, { ifAvailable: true }, async (lock) => {
      if (!lock) return
      await ring()
      await new Promise((resolve) => setTimeout(resolve, ONE_TAB_MS))
    })
  }

  return { enabled, toggle, play }
})
