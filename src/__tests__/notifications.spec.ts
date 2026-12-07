import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import App from '@/App.vue'
import NotificationToggle from '@/components/layout/NotificationToggle.vue'
import router from '@/router'
import { useAuthorStore } from '@/stores/author'
import { useNotificationStore } from '@/stores/notifications'

import { graphqlFetch, makeComment, makePage, mockFetch } from './helpers/comments'
import { FakeWebSocket } from './setup'

const showNotification = vi.fn<(title: string, options: NotificationOptions) => Promise<void>>()
const requestPermission = vi.fn<() => Promise<NotificationPermission>>()
let worker: EventTarget
let browser: { permission: NotificationPermission; requestPermission: typeof requestPermission }

beforeEach(() => {
  showNotification.mockReset().mockResolvedValue()
  requestPermission.mockReset().mockImplementation(async () => (browser.permission = 'granted'))
  browser = { permission: 'default', requestPermission }
  vi.stubGlobal('Notification', browser)
  worker = Object.assign(new EventTarget(), {
    register: vi.fn<() => Promise<void>>().mockResolvedValue(),
    ready: Promise.resolve({ showNotification }),
  })
  Object.defineProperty(navigator, 'serviceWorker', { value: worker, configurable: true })
  vi.spyOn(document, 'hasFocus').mockReturnValue(false)
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(navigator, 'serviceWorker')
})
enableAutoUnmount(afterEach)

async function openSite() {
  vi.stubGlobal('fetch', mockFetch(graphqlFetch({ comments: makePage([]), comment: null })))
  await router.push('/')
  mount(App, { global: { plugins: [router] } })
  await flushPromises()
}

describe('notifications of replies', () => {
  it('shows a reply as plain text when the visitor is elsewhere', async () => {
    useAuthorStore().remember({ userName: 'Rum8', email: 'rum@example.com', homePage: '' })
    await openSite()
    await useNotificationStore().toggle()

    FakeWebSocket.instances.at(-1)!.emit({
      type: 'comment.created',
      comment: makeComment({
        id: '77',
        userName: 'Anna',
        text: '<strong>Hi</strong> &amp; bye',
        parentId: '1',
        parent: { id: '1', userName: 'Rum8', text: 'x' },
      }),
    })
    await flushPromises()

    expect(showNotification).toHaveBeenCalledOnce()
    const [title, options] = showNotification.mock.calls[0]!
    expect(title).toBe('Anna replied to you')
    expect(options).toMatchObject({ body: 'Hi & bye', tag: 'reply-77', data: { url: '/c/77' } })
  })

  it('opens the reply in the tab when the notification is clicked', async () => {
    await openSite()
    worker.dispatchEvent(new MessageEvent('message', { data: { type: 'open', url: '/c/77' } }))
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/c/77'))
  })

  it('is off until turned on, and says nothing while the visitor looks at the site', async () => {
    const notifications = useNotificationStore()
    await notifications.show(makeComment())
    expect(showNotification).not.toHaveBeenCalled()

    await notifications.toggle()
    vi.mocked(document.hasFocus).mockReturnValue(true)
    await notifications.show(makeComment())
    expect(showNotification).not.toHaveBeenCalled()
  })

  it('turns on and off with the header button, and the choice is remembered', async () => {
    const button = mount(NotificationToggle).get('button')

    await button.trigger('click')
    await flushPromises()
    expect(button.attributes('aria-pressed')).toBe('true')
    expect(localStorage.getItem('notifications')).toBe('on')

    await button.trigger('click')
    expect(button.attributes('aria-pressed')).toBe('false')
    expect(requestPermission).toHaveBeenCalledOnce()
  })

  it('explains a refusal', async () => {
    requestPermission.mockImplementation(async () => (browser.permission = 'denied'))
    const button = mount(NotificationToggle).get('button')
    await button.trigger('click')
    await flushPromises()
    expect(button.attributes('aria-pressed')).toBe('false')
    expect(button.attributes('title')).toContain('blocked in the browser settings')
  })

  it('has no button where the browser cannot show notifications', () => {
    Reflect.deleteProperty(navigator, 'serviceWorker')
    expect(mount(NotificationToggle).find('button').exists()).toBe(false)
  })
})
