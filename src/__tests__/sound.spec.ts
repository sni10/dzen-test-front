import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import App from '@/App.vue'
import type { Comment } from '@/api/types'
import SoundToggle from '@/components/layout/SoundToggle.vue'
import router from '@/router'
import { useAuthStore } from '@/stores/auth'
import { useAuthorStore } from '@/stores/author'
import { useSoundStore } from '@/stores/sound'

import { graphqlFetch, makeComment, makePage, mockFetch } from './helpers/comments'
import { FakeWebSocket } from './setup'

const play = vi.fn<() => Promise<void>>()

beforeEach(() => {
  play.mockReset().mockResolvedValue()
  vi.stubGlobal(
    'Audio',
    class {
      play = play
    },
  )
})
afterEach(() => {
  vi.unstubAllGlobals()
  Reflect.deleteProperty(navigator, 'locks')
  Reflect.deleteProperty(navigator, 'userActivation')
})
enableAutoUnmount(afterEach)

const stubNavigator = (name: string, value: unknown) =>
  Object.defineProperty(navigator, name, { value, configurable: true })

const replyTo = (userName: string, overrides: Partial<Comment> = {}) =>
  makeComment({ parentId: '1', parent: { id: '1', userName, text: 'x' }, ...overrides })

async function openSite() {
  vi.stubGlobal('fetch', mockFetch(graphqlFetch({ comments: makePage([]) })))
  await router.push('/')
  mount(App, { global: { plugins: [router] } })
  await flushPromises()
  return async (comment: Comment) => {
    await flushPromises() // signing in reopens the socket
    FakeWebSocket.instances.at(-1)!.emit({ type: 'comment.created', comment })
    await flushPromises()
  }
}

describe('sound of a reply', () => {
  it('plays once for a reply to a guest, not for other comments or own replies', async () => {
    useAuthorStore().remember({ userName: 'Rum8', email: 'rum@example.com', homePage: '' })
    const receive = await openSite()

    await receive(makeComment())
    await receive(replyTo('Someone'))
    await receive(replyTo('Rum8', { userName: 'Rum8', email: 'rum@example.com' }))
    expect(play).not.toHaveBeenCalled()

    const reply = replyTo('Rum8')
    await receive(reply)
    await receive(reply) // a duplicate event
    expect(play).toHaveBeenCalledOnce()
  })

  it('knows a signed-in user by the account name', async () => {
    useAuthorStore().remember({ userName: 'OldGuest', email: 'old@example.com', homePage: '' })
    const receive = await openSite()
    useAuthStore().user = {
      id: '1',
      username: 'Rum8',
      email: 'rum@example.com',
      homePage: '',
      isModerator: false,
    }

    await receive(replyTo('OldGuest'))
    expect(play).not.toHaveBeenCalled()
    await receive(replyTo('Rum8'))
    expect(play).toHaveBeenCalledOnce()
  })

  it('is silent for a visitor who has never written', async () => {
    const receive = await openSite()
    await receive(replyTo(''))
    expect(play).not.toHaveBeenCalled()
  })

  it('can be turned off, and the choice is remembered', async () => {
    const sound = useSoundStore()
    const button = mount(SoundToggle).get('button')

    await button.trigger('click')
    await sound.play('1')
    expect(play).not.toHaveBeenCalled()
    expect(localStorage.getItem('sound')).toBe('off')

    await button.trigger('click')
    await sound.play('1')
    expect(play).toHaveBeenCalledOnce()
  })

  it('follows the choice made in another tab', () => {
    const sound = useSoundStore()
    localStorage.setItem('sound', 'off')
    window.dispatchEvent(new StorageEvent('storage', { key: 'sound' }))
    expect(sound.enabled).toBe(false)
  })

  it('plays in one tab only', async () => {
    type Callback = (lock: object | null) => Promise<void>
    const request = vi.fn<(name: string, options: object, run: Callback) => Promise<void>>(
      (_name, _options, run) => run(null), // another tab holds the lock
    )
    stubNavigator('locks', { request })
    await useSoundStore().play('7')
    expect(request.mock.calls[0]![0]).toBe('reply-sound-7')
    expect(play).not.toHaveBeenCalled()
  })

  it('leaves the sound to another tab until this one is clicked; a refusal is not an error', async () => {
    stubNavigator('userActivation', { hasBeenActive: false })
    await useSoundStore().play('1')
    expect(play).not.toHaveBeenCalled()

    stubNavigator('userActivation', { hasBeenActive: true })
    play.mockRejectedValue(new Error('NotAllowedError'))
    await expect(useSoundStore().play('1')).resolves.toBeUndefined()
    expect(play).toHaveBeenCalledOnce()
  })
})
