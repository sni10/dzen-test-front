import { afterEach, describe, expect, it, vi } from 'vitest'

import { fetchRetrying } from '@/api/retry'

import { mockFetch } from './helpers/comments'

const busy = () => new Response('Too busy', { status: 503, headers: { 'Retry-After': '1' } })

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('retry when the server is busy', () => {
  it('repeats after a 503 and returns the answer', async () => {
    vi.useFakeTimers()
    const answers = [busy(), new Response('ok')]
    const fetchMock = mockFetch(async () => answers.shift()!)
    vi.stubGlobal('fetch', fetchMock)

    const pending = fetchRetrying('/graphql', { method: 'POST' })
    await vi.advanceTimersByTimeAsync(2000)

    expect((await pending).status).toBe(200)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('gives up after two more tries', async () => {
    vi.useFakeTimers()
    const fetchMock = mockFetch(async () => busy())
    vi.stubGlobal('fetch', fetchMock)

    const pending = fetchRetrying('/graphql')
    await vi.advanceTimersByTimeAsync(4000)

    expect((await pending).status).toBe(503)
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('does not repeat other errors', async () => {
    const fetchMock = mockFetch(async () => new Response('', { status: 500 }))
    vi.stubGlobal('fetch', fetchMock)

    expect((await fetchRetrying('/graphql')).status).toBe(500)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
