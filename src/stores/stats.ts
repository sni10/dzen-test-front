import { defineStore } from 'pinia'
import { shallowRef } from 'vue'

import { type Stats, fetchStats } from '@/api/comments'

const DEBOUNCE_MS = 800

/**
 * The stats cards. A comment from someone else only adds one (bump, no request); own posts and moderation, which
 * change the personal and moderation cards, ask the server again (refresh: calls within a moment become one).
 */
export const useStatsStore = defineStore('stats', () => {
  const stats = shallowRef<Stats | null>(null)
  let timer: ReturnType<typeof setTimeout> | undefined

  async function load() {
    try {
      stats.value = await fetchStats()
    } catch {
      // keep the last numbers; the next event or reload tries again
    }
  }

  function refresh() {
    clearTimeout(timer)
    timer = setTimeout(() => void load(), DEBOUNCE_MS)
  }

  /** One more comment this viewer can see (a live event reaches only those who may see the comment) */
  function bump() {
    if (stats.value) stats.value = { ...stats.value, comments: stats.value.comments + 1 }
  }

  return { stats, load, refresh, bump }
})
