import { defineStore } from 'pinia'
import { computed, ref } from 'vue'

import { deletePushSubscription, fetchPushKey, savePushSubscription } from '@/api/push'
import { savedFlag } from '@/utils/saved-flag'

const toBase64Url = (bytes: ArrayBuffer | null | undefined) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes ?? new ArrayBuffer(0))))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')

/**
 * System notifications of replies (Web Push): the server sends them, public/sw.js shows them, so they come even when
 * a phone has put the browser to sleep. Off until turned on in the header: browsers ask only after a click.
 */
export const useNotificationStore = defineStore('notifications', () => {
  // All of them need https (or localhost)
  const supported =
    'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window
  const permission = ref<NotificationPermission>(supported ? Notification.permission : 'denied')
  const { flag: wanted, set } = savedFlag('notifications', false)
  const enabled = computed(() => wanted.value && permission.value === 'granted')
  const blocked = computed(() => permission.value === 'denied')
  const failed = ref(false)
  const busy = ref(false)

  async function subscribe() {
    await navigator.serviceWorker.register('/sw.js')
    const { pushManager } = await navigator.serviceWorker.ready
    const key = await fetchPushKey()
    let subscription = await pushManager.getSubscription()
    if (subscription && toBase64Url(subscription.options.applicationServerKey) !== key) {
      await subscription.unsubscribe() // the server has a new key
      subscription = null
    }
    subscription ??= await pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: key,
    })
    await savePushSubscription(subscription)
  }

  async function unsubscribe() {
    const registration = await navigator.serviceWorker.getRegistration()
    const subscription = await registration?.pushManager.getSubscription()
    if (!subscription) return
    await subscription.unsubscribe() // from here on nothing comes, even if the server is not told
    await deletePushSubscription(subscription.endpoint)
  }

  async function toggle() {
    if (busy.value) return
    busy.value = true
    failed.value = false
    try {
      if (enabled.value) {
        set(false)
        await unsubscribe().catch(() => {})
        return
      }
      permission.value = await Notification.requestPermission()
      if (permission.value !== 'granted') return
      await subscribe()
      set(true)
    } catch {
      failed.value = true
    } finally {
      busy.value = false
    }
  }

  /** On every visit and after signing in or out: the device belongs to the current person */
  async function sync() {
    if (!supported || !enabled.value) return
    try {
      await subscribe()
    } catch {
      // the next visit tries again
    }
  }

  return { supported, enabled, blocked, failed, toggle, sync }
})
