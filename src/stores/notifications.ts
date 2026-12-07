import { defineStore } from 'pinia'
import { computed, ref } from 'vue'

import type { Comment } from '@/api/types'
import { savedFlag } from '@/utils/saved-flag'

const plainText = (html: string) =>
  new DOMParser().parseFromString(html, 'text/html').body.textContent ?? ''

/**
 * System notifications about replies while the site is open in another tab or behind another window.
 * Off until turned on in the header: browsers ask for the permission only after a click.
 */
export const useNotificationStore = defineStore('notifications', () => {
  // Both need https (or localhost)
  const supported = 'Notification' in window && 'serviceWorker' in navigator
  const permission = ref<NotificationPermission>(supported ? Notification.permission : 'denied')
  const { flag: wanted, set } = savedFlag('notifications', false)
  const enabled = computed(() => wanted.value && permission.value === 'granted')
  const blocked = computed(() => permission.value === 'denied')

  async function toggle() {
    if (enabled.value) return set(false)
    permission.value = await Notification.requestPermission()
    if (permission.value === 'granted') set(true)
  }

  async function show(reply: Comment) {
    if (!supported) return
    permission.value = Notification.permission // may have changed in another tab or in the settings
    if (!enabled.value || document.hasFocus()) return
    try {
      await navigator.serviceWorker.register('/sw.js')
      const worker = await navigator.serviceWorker.ready
      await worker.showNotification(`${reply.userName} replied to you`, {
        body: plainText(reply.text).slice(0, 200),
        icon: '/favicon.ico',
        tag: `reply-${reply.id}`, // several open tabs: one notification
        silent: true, // the site has its own sound with its own switch
        data: { url: `/c/${reply.id}` },
      })
    } catch {
      // the reply is on the page anyway
    }
  }

  return { supported, enabled, blocked, toggle, show }
})
