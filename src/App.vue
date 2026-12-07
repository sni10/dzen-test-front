<script setup lang="ts">
import { onBeforeUnmount, onMounted, watch } from 'vue'
import { RouterView, useRouter } from 'vue-router'

import AppHeader from '@/components/layout/AppHeader.vue'
import AppLightbox from '@/components/ui/AppLightbox.vue'
import AppProgress from '@/components/ui/AppProgress.vue'
import { useAuthStore } from '@/stores/auth'
import { useLiveStore } from '@/stores/live'
import { useNotificationStore } from '@/stores/notifications'
import { useSoundStore } from '@/stores/sound'

const auth = useAuthStore()
// One WebSocket for the whole app: new comments and finished images arrive without reloading
const live = useLiveStore()
const sound = useSoundStore()
const notifications = useNotificationStore()
const router = useRouter()

watch(
  () => live.replyToMe,
  (reply) => reply && void sound.play(reply.id),
)

/** A click on a notification (public/sw.js): open the reply in this tab */
function onWorkerMessage(event: MessageEvent) {
  if (event.data?.type === 'open') void router.push(event.data.url)
}

onMounted(async () => {
  navigator.serviceWorker?.addEventListener('message', onWorkerMessage)
  await auth.restore() // the session from the refresh cookie first: the socket opens as the right user
  void notifications.sync()
  await live.connect()
  // Signing in or out changes what this visitor may see (own shadowed comments): reopen as the new user
  watch(
    () => auth.user?.id,
    () => {
      void notifications.sync()
      void live.reconnect()
    },
  )
})
onBeforeUnmount(() => {
  navigator.serviceWorker?.removeEventListener('message', onWorkerMessage)
  live.disconnect()
})
</script>

<template>
  <div class="flex min-h-screen flex-col">
    <AppProgress />
    <AppHeader />
    <main class="mx-auto w-full max-w-4xl flex-1 px-4 py-6">
      <!-- The feed stays alive while a thread is open: back to it without reloading or losing the place -->
      <RouterView v-slot="{ Component }">
        <KeepAlive include="HomeView">
          <component :is="Component" />
        </KeepAlive>
      </RouterView>
    </main>
    <AppLightbox />
  </div>
</template>
