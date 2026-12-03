import { config } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, vi } from 'vitest'

// A fresh Pinia for every test, installed into every mount (merged with the test's own plugins)
beforeEach(() => {
  const pinia = createPinia()
  setActivePinia(pinia)
  config.global.plugins = [pinia]
  localStorage.clear()
})

// Object URLs for the local preview of a chosen image: Node's own implementation rejects jsdom's File
URL.createObjectURL = () => 'blob:preview'
URL.revokeObjectURL = () => {}

// The live token comes from the backend; tests do not need a real one
vi.mock('@/api/live', () => ({
  fetchLiveToken: vi.fn<() => Promise<string>>(async () => 'live-token'),
}))

/**
 * A Centrifugo socket that never touches the network; tests drive it with open() / emit() / drop().
 * open() also answers the client's connect command, as Centrifugo does.
 */
export class FakeWebSocket {
  static instances: FakeWebSocket[] = []
  onopen: (() => void) | null = null
  onmessage: ((message: { data: string }) => void) | null = null
  onclose: (() => void) | null = null
  closed = false
  sent: string[] = []

  constructor(readonly url: string) {
    FakeWebSocket.instances.push(this)
  }

  send(data: string) {
    this.sent.push(data)
  }

  open(ttl = 600) {
    this.onopen?.()
    this.reply({ id: 1, connect: { client: 'c1', ttl } })
  }

  /** A raw message from the server (a reply, a ping `{}`) */
  reply(message: unknown) {
    this.onmessage?.({ data: JSON.stringify(message) })
  }

  /** A live event, as Centrifugo pushes it on a channel */
  emit(event: unknown) {
    this.reply({ push: { channel: 'comments', pub: { data: event } } })
  }

  drop() {
    this.onclose?.()
  }

  close() {
    this.closed = true
    this.onclose?.()
  }
}

beforeEach(() => {
  FakeWebSocket.instances = []
  vi.stubGlobal('WebSocket', FakeWebSocket)
})
