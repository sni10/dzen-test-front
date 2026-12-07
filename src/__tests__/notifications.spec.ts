import { readFileSync } from 'node:fs'

import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import App from '@/App.vue'
import NotificationToggle from '@/components/layout/NotificationToggle.vue'
import router from '@/router'
import { useAuthStore } from '@/stores/auth'
import { useNotificationStore } from '@/stores/notifications'

import { graphqlFetch, makePage, mockFetch } from './helpers/comments'

const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/abc'
const requestPermission = vi.fn<() => Promise<NotificationPermission>>()
let browser: { permission: NotificationPermission; requestPermission: typeof requestPermission }
let worker: EventTarget
let serverKey: string
let current: ReturnType<typeof makeSubscription> | null
const subscribe = vi.fn<(options: { applicationServerKey: string }) => Promise<typeof current>>()
const calls: { method: string; body: unknown }[] = []

function makeSubscription(key: string) {
  return {
    endpoint: ENDPOINT,
    options: { applicationServerKey: Uint8Array.from(atob(key), (c) => c.charCodeAt(0)).buffer },
    toJSON: () => ({ endpoint: ENDPOINT, keys: { p256dh: 'p', auth: 'a' } }),
    unsubscribe: vi.fn<() => Promise<boolean>>(async () => {
      current = null
      return true
    }),
  }
}

beforeEach(() => {
  calls.length = 0
  current = null
  serverKey = 'AQID'
  requestPermission.mockReset().mockImplementation(async () => (browser.permission = 'granted'))
  subscribe
    .mockReset()
    .mockImplementation(
      async (options) => (current = makeSubscription(options.applicationServerKey)),
    )
  browser = { permission: 'default', requestPermission }
  vi.stubGlobal('Notification', browser)
  vi.stubGlobal('PushManager', class {})
  const registration = { pushManager: { getSubscription: async () => current, subscribe } }
  worker = Object.assign(new EventTarget(), {
    register: async () => registration,
    getRegistration: async () => registration,
    ready: Promise.resolve(registration),
  })
  Object.defineProperty(navigator, 'serviceWorker', { value: worker, configurable: true })
  const graphql = graphqlFetch({ comments: makePage([]), comment: null })
  vi.stubGlobal(
    'fetch',
    mockFetch(async (url, init) => {
      if (url !== '/api/push/') return graphql(url, init)
      const method = init.method ?? 'GET'
      if (method === 'GET') return new Response(JSON.stringify({ public_key: serverKey }))
      calls.push({ method, body: JSON.parse(String(init.body)) })
      return new Response(null, { status: 204 })
    }),
  )
})
afterEach(() => {
  vi.unstubAllGlobals()
  Reflect.deleteProperty(navigator, 'serviceWorker')
})
enableAutoUnmount(afterEach)

const SAVED = { method: 'POST', body: { endpoint: ENDPOINT, keys: { p256dh: 'p', auth: 'a' } } }

async function openSite() {
  await router.push('/')
  mount(App, { global: { plugins: [router] } })
  await flushPromises()
}

describe('notifications of replies', () => {
  it('subscribes and unsubscribes the device with the header button', async () => {
    const button = mount(NotificationToggle).get('button')

    await button.trigger('click')
    await flushPromises()
    expect(button.attributes('aria-pressed')).toBe('true')
    expect(subscribe).toHaveBeenCalledWith({ userVisibleOnly: true, applicationServerKey: 'AQID' })
    expect(calls).toEqual([SAVED])
    expect(localStorage.getItem('notifications')).toBe('on')

    await button.trigger('click')
    await flushPromises()
    expect(button.attributes('aria-pressed')).toBe('false')
    expect(current).toBeNull()
    expect(calls[1]).toEqual({ method: 'DELETE', body: { endpoint: ENDPOINT } })
  })

  it('says when the browser could not subscribe', async () => {
    subscribe.mockRejectedValue(new Error('push service error'))
    const button = mount(NotificationToggle).get('button')
    await button.trigger('click')
    await flushPromises()
    expect(button.attributes('aria-pressed')).toBe('false')
    expect(button.attributes('title')).toContain('Could not turn notifications on')
  })

  it('explains a refusal', async () => {
    requestPermission.mockImplementation(async () => (browser.permission = 'denied'))
    const button = mount(NotificationToggle).get('button')
    await button.trigger('click')
    await flushPromises()
    expect(button.attributes('title')).toContain('blocked in the browser settings')
    expect(subscribe).not.toHaveBeenCalled()
  })

  it('has no button where the browser has no push', () => {
    Reflect.deleteProperty(navigator, 'serviceWorker')
    expect(mount(NotificationToggle).find('button').exists()).toBe(false)
  })

  it('gives the device to the current person on every visit and after signing in', async () => {
    localStorage.setItem('notifications', 'on')
    browser.permission = 'granted'
    await openSite()
    expect(calls).toEqual([SAVED])

    useAuthStore().user = {
      id: '1',
      username: 'Rum8',
      email: 'rum@example.com',
      homePage: '',
      isModerator: false,
    }
    await flushPromises()
    expect(calls).toEqual([SAVED, SAVED])
    expect(subscribe).toHaveBeenCalledOnce() // the same subscription
  })

  it('subscribes again when the server key has changed', async () => {
    localStorage.setItem('notifications', 'on')
    browser.permission = 'granted'
    const old = (current = makeSubscription('AQID'))
    serverKey = 'BAUG'
    await useNotificationStore().sync()
    expect(old.unsubscribe).toHaveBeenCalledOnce()
    expect(subscribe.mock.calls[0]![0].applicationServerKey).toBe('BAUG')
  })

  it('does nothing on a visit while turned off', async () => {
    await openSite()
    expect(subscribe).not.toHaveBeenCalled()
    expect(calls).toEqual([])
  })

  it('opens the reply in the tab when the notification is clicked', async () => {
    await openSite()
    worker.dispatchEvent(new MessageEvent('message', { data: { type: 'open', url: '/c/77' } }))
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/c/77'))
  })
})

describe('public/sw.js', () => {
  const PAYLOAD = { title: 'Anna replied to you', body: 'Hi', tag: 'reply-77', url: '/c/77' }

  /** Run the worker with these open tabs; returns the options of the notification it shows, if any */
  async function push(tabs: object[], userAgent = 'Windows') {
    const handlers: Record<string, (event: object) => void> = {}
    const showNotification = vi.fn<(title: string, options: object) => Promise<void>>()
    const self = {
      addEventListener: (type: string, handler: (event: object) => void) =>
        (handlers[type] = handler),
      clients: { matchAll: async () => tabs },
      navigator: { userAgent },
      registration: { showNotification },
    }
    new Function('self', readFileSync('public/sw.js', 'utf8'))(self)
    let done: Promise<void> | undefined
    handlers.push!({
      data: { json: () => PAYLOAD },
      waitUntil: (work: Promise<void>) => (done = work),
    })
    await done
    return showNotification.mock.calls[0]
  }

  it('shows a reply unless the visitor is looking at the site on a computer', async () => {
    const [title, options] = (await push([]))!
    expect(title).toBe('Anna replied to you')
    expect(options).toMatchObject({ body: 'Hi', tag: 'reply-77', data: { url: '/c/77' } })

    const watched = { focused: true, visibilityState: 'visible' }
    expect(await push([watched])).toBeUndefined()
    expect((await push([watched], 'Linux; Android 15'))![1]).toMatchObject({ silent: false })
    expect(await push([{ focused: false, visibilityState: 'visible' }])).toBeDefined()
    expect(await push([{ focused: true, visibilityState: 'hidden' }])).toBeDefined()
  })

  it('is silent only where an open page plays its own sound', async () => {
    const hidden = { focused: false, visibilityState: 'hidden' }
    expect((await push([hidden]))![1]).toMatchObject({ silent: true })
    expect((await push([]))![1]).toMatchObject({ silent: false })
    expect((await push([hidden], 'Linux; Android 15'))![1]).toMatchObject({ silent: false })
  })
})
