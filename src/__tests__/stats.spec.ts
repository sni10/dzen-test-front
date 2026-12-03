import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { Stats } from '@/api/comments'
import StatsBar from '@/components/comments/StatsBar.vue'
import { useLiveStore } from '@/stores/live'
import { useStatsStore } from '@/stores/stats'

import { makeComment, mockFetch } from './helpers/comments'
import { FakeWebSocket } from './setup'

const socket = () => FakeWebSocket.instances[FakeWebSocket.instances.length - 1]!

const answer = (stats: Stats) =>
  mockFetch(async () => new Response(JSON.stringify({ data: { stats } })))

const GUEST: Stats = { comments: 12, ufo: 2, shadowed: 4, myComments: null, myBookmarks: null }

async function mountBar(stats: Stats) {
  const fetchMock = answer(stats)
  vi.stubGlobal('fetch', fetchMock)
  const wrapper = mount(StatsBar, { attachTo: document.body })
  await flushPromises()
  return { wrapper, fetchMock }
}

/** "12 Comments": the number and the label of each card */
const labels = (wrapper: ReturnType<typeof mount>) =>
  wrapper.findAll('li').map((li) =>
    li
      .findAll('span.block')
      .map((part) => part.text())
      .join(' '),
  )

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  document.body.innerHTML = ''
})

describe('stats cards', () => {
  it('everyone sees the three public cards, shadowed included', async () => {
    const { wrapper } = await mountBar(GUEST)

    expect(labels(wrapper)).toEqual(['12 Comments', '2 Hidden by UFO', '4 Shadowed'])
  })

  it('a signed-in user also sees own comments and bookmarks', async () => {
    const { wrapper } = await mountBar({ ...GUEST, myComments: 3, myBookmarks: 5 })

    expect(labels(wrapper)).toEqual([
      '12 Comments',
      '2 Hidden by UFO',
      '4 Shadowed',
      '3 My comments',
      '5 My bookmarks',
    ])
  })

  it('counts comments from others without asking the server, each once', async () => {
    vi.useFakeTimers()
    const { wrapper, fetchMock } = await mountBar(GUEST)
    const live = useLiveStore()
    await live.connect()
    socket().open()

    for (const id of ['501', '502', '501']) {
      socket().emit({ type: 'comment.created', comment: makeComment({ id }) }) // 501 twice: two channels
    }
    await vi.advanceTimersByTimeAsync(1000)

    expect(labels(wrapper)[0]).toBe('14 Comments')
    expect(fetchMock).toHaveBeenCalledTimes(1) // the first load only
  })

  it('asks the server once after own comments and after moderation', async () => {
    vi.useFakeTimers()
    const { fetchMock } = await mountBar(GUEST)
    const live = useLiveStore()
    await live.connect()
    socket().open()

    live.addOwn(makeComment({ id: '601' }))
    socket().emit({ type: 'comment.created', comment: makeComment({ id: '601' }) }) // the own one again
    socket().emit({ type: 'comment.updated', comment: makeComment({ id: '7', isUfo: true }) })
    await vi.advanceTimersByTimeAsync(1000)

    expect(fetchMock).toHaveBeenCalledTimes(2) // the first load + one refresh for both
  })

  it('keeps the last numbers when a refresh fails', async () => {
    await mountBar(GUEST)
    vi.stubGlobal(
      'fetch',
      mockFetch(async () => Promise.reject(new TypeError('offline'))),
    )

    await useStatsStore().load()

    expect(useStatsStore().stats).toEqual(GUEST)
  })
})
