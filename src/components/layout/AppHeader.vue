<script setup lang="ts">
import { computed, ref } from 'vue'
import { RouterLink, useRouter } from 'vue-router'

import AuthDialog from '@/components/auth/AuthDialog.vue'
import NotificationToggle from '@/components/layout/NotificationToggle.vue'
import SoundToggle from '@/components/layout/SoundToggle.vue'
import ThemeToggle from '@/components/layout/ThemeToggle.vue'
import UserAvatar from '@/components/ui/UserAvatar.vue'
import { type AuthMode, useAuthStore } from '@/stores/auth'
import { useLiveStore } from '@/stores/live'
import { pluralize } from '@/utils/format'

const auth = useAuthStore()
const live = useLiveStore()
const dialog = ref<AuthMode | null>(null)
const router = useRouter()
const search = ref('')

function submitSearch() {
  const q = search.value.trim()
  if (!q) return
  void router.push({ name: 'search', query: { q } })
  search.value = ''
}

const indicator = computed(
  () =>
    ({
      online: { label: 'Live', dot: 'bg-emerald-500' },
      connecting: { label: 'Connecting…', dot: 'bg-amber-400 animate-pulse' },
      offline: { label: 'Reconnecting…', dot: 'bg-amber-400 animate-pulse' },
    })[live.status],
)
</script>

<template>
  <header class="border-b border-line bg-card">
    <div class="mx-auto flex h-14 max-w-4xl items-center gap-2 px-4 sm:gap-4">
      <RouterLink to="/" class="text-lg font-bold text-ink hover:text-accent">Comments</RouterLink>
      <span
        class="flex items-center gap-2 text-xs text-muted"
        role="status"
        :title="live.status === 'online' ? 'New comments appear without reloading' : ''"
      >
        <span class="h-2 w-2 rounded-full" :class="indicator.dot" aria-hidden="true" />
        <!-- On a phone the long labels do not fit: the dot alone -->
        <span :class="{ 'max-sm:sr-only': live.status !== 'online' }">{{ indicator.label }}</span>
      </span>
      <!-- Outside role="status": a screen reader would read every change aloud -->
      <span
        v-if="live.online !== null"
        class="-ml-1 text-xs whitespace-nowrap text-muted sm:-ml-3"
        :title="`${pluralize(live.online, 'person', 'people')} on the site now`"
      >
        · {{ live.online }}<span class="max-sm:sr-only"> online</span>
      </span>

      <form class="ml-auto hidden md:block" role="search" @submit.prevent="submitSearch">
        <label for="header-search" class="sr-only">Search comments</label>
        <input
          id="header-search"
          v-model="search"
          type="search"
          maxlength="200"
          placeholder="Search…"
          class="field w-48 py-1 text-sm transition-all focus:w-64"
        />
      </form>

      <div class="flex items-center max-md:ml-auto">
        <NotificationToggle />
        <!-- No room on a phone, which has its own mute -->
        <SoundToggle class="max-sm:hidden" />
        <ThemeToggle />
      </div>

      <!-- Nothing until the session restore finishes: no "Sign in" flash for a signed-in user -->
      <div v-if="auth.ready" class="flex items-center gap-2 text-sm">
        <template v-if="auth.user">
          <RouterLink
            v-if="auth.user.isModerator"
            :to="{ name: 'moderation' }"
            class="rounded-lg px-2 py-1 font-medium text-accent hover:bg-card-header"
          >
            Moderation
          </RouterLink>
          <RouterLink
            :to="{ name: 'me' }"
            class="flex items-center gap-2 rounded-lg px-1 text-ink hover:text-accent"
            title="My cabinet"
          >
            <UserAvatar :name="auth.user.username" :size="30" />
            <span class="hidden font-semibold sm:inline">{{ auth.user.username }}</span>
          </RouterLink>
          <button
            type="button"
            class="btn-ghost px-2 py-1 whitespace-nowrap"
            @click="auth.logout()"
          >
            Sign out
          </button>
        </template>
        <template v-else>
          <button
            type="button"
            class="btn-ghost px-3 py-1 whitespace-nowrap"
            @click="dialog = 'login'"
          >
            Sign in
          </button>
          <!-- No room on a phone: the sign-in dialog leads to registration too -->
          <button
            type="button"
            class="btn-primary px-3 py-1 max-sm:hidden"
            @click="dialog = 'register'"
          >
            Sign up
          </button>
        </template>
      </div>
    </div>
    <AuthDialog v-model="dialog" />
  </header>
</template>
