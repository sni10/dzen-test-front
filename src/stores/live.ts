import { defineStore } from 'pinia'
import { reactive, ref, shallowRef, watch } from 'vue'

import { fetchSince } from '@/api/comments'
import type { Attachment, Comment } from '@/api/types'

import { useAuthStore } from './auth'
import { useAuthorStore } from './author'

type LiveEvent =
  | { type: 'comment.created'; comment: Comment }
  | { type: 'attachment.updated'; commentId: string; attachment: Attachment }
  | { type: 'comment.score'; commentId: string; score: number }
  | { type: 'comment.updated'; comment: Comment }
  | { type: 'online'; count: number }

export type LiveStatus = 'connecting' | 'online' | 'offline'

const MAX_BACKOFF_MS = 30_000
/** Stop waiting for an image: its event may be lost with a dropped connection */
const IMAGE_WAIT_MS = 30_000

/**
 * Live updates from /ws/comments/ (same origin). Components read what arrived:
 * `topLevel` — new top-level comments, `replies[parentId]` — new replies, `attachments[commentId]` — the
 * current attachments of a comment (e.g. an image that finished resizing). After a dropped connection the
 * gap is filled with GraphQL `commentsSince`.
 */
export const useLiveStore = defineStore('live', () => {
  const status = ref<LiveStatus>('offline')
  /** People on the site now; null while it is unknown (no connection) */
  const online = ref<number | null>(null)
  const topLevel = ref<Comment[]>([])
  const replies = reactive<Record<string, Comment[]>>({})
  const attachments = reactive<Record<string, Attachment[]>>({})
  /** The latest rating of a comment, from anyone's vote */
  const scores = reactive<Record<string, number>>({})
  /** A comment changed after it was loaded (hidden or restored by a moderator, shadowed): fields to overlay */
  const updates = reactive<Record<string, Partial<Comment>>>({})

  /** The latest reply to this visitor's comment, written by someone else */
  const replyToMe = shallowRef<Comment | null>(null)

  function patch(id: string, fields: Partial<Comment>) {
    updates[id] = { ...updates[id], ...fields }
  }

  let lastId = 0
  let socket: WebSocket | null = null
  let backoff = 1000
  let wasOnline = false
  let retry: ReturnType<typeof setTimeout> | undefined
  let stopped = false

  /** The newest comment id this page knows about: the start of the catch-up after a reconnect */
  function remember(ids: string[]) {
    for (const id of ids) lastId = Math.max(lastId, Number(id))
  }

  // ponytail: by name, the event has no owner of the parent. Account names are unique; two guests with one name get
  // each other's replies: send the parent's owner from the server if that matters
  function isReplyToMe(comment: Comment): boolean {
    const user = useAuthStore().user
    const guest = useAuthorStore().fields
    const me = user
      ? { name: user.username, email: user.email }
      : { name: guest.userName, email: guest.email }
    return Boolean(me.name) && comment.parent?.userName === me.name && comment.email !== me.email
  }

  function addComment(comment: Comment) {
    remember([comment.id])
    const list = comment.parentId ? (replies[comment.parentId] ??= []) : topLevel.value
    if (list.some((known) => known.id === comment.id)) return
    if (comment.parentId) list.push(comment)
    else topLevel.value = [comment, ...list]
    if (isReplyToMe(comment)) replyToMe.value = comment
  }

  function apply(event: LiveEvent) {
    if (event.type === 'comment.created') addComment(event.comment)
    else if (event.type === 'online') online.value = event.count
    else if (event.type === 'comment.score') scores[event.commentId] = event.score
    else if (event.type === 'comment.updated') {
      const { text, isUfo, attachments } = event.comment
      patch(event.comment.id, { text, isUfo, attachments })
    } else if (event.type === 'attachment.updated') {
      const current = attachments[event.commentId] ?? []
      attachments[event.commentId] = [
        ...current.filter((item) => item.id !== event.attachment.id),
        event.attachment,
      ]
    }
  }

  /** Resolves when the images of a just posted comment are resized (or failed), at the latest in 30 s */
  function imagesReady(comment: Comment): Promise<void> {
    const pending = (comment.attachments ?? []).filter((item) => item.status === 'processing')
    const isReady = () =>
      pending.every(({ id }) =>
        attachments[comment.id]?.some((item) => item.id === id && item.status !== 'processing'),
      )
    // The event may have come before the answer to the POST
    if (isReady()) return Promise.resolve()
    return new Promise((resolve) => {
      const finish = () => {
        stop()
        clearTimeout(timer)
        resolve()
      }
      const stop = watch(isReady, finish)
      const timer = setTimeout(finish, IMAGE_WAIT_MS)
    })
  }

  async function catchUp() {
    if (!lastId) return
    try {
      for (const comment of await fetchSince(String(lastId))) addComment(comment)
    } catch {
      // the next reconnect tries again
    }
  }

  async function connect() {
    stopped = false
    clearTimeout(retry)
    status.value = 'connecting'
    const scheme = location.protocol === 'https:' ? 'wss' : 'ws'
    // Browsers cannot set headers on a WebSocket: the access token goes in the query (signed-in users get
    // their own shadowed comments; the identity is fixed for the life of the connection)
    const token = await useAuthStore().token()
    if (stopped) return
    const query = token ? `?token=${encodeURIComponent(token)}` : ''
    const current = new WebSocket(`${scheme}://${location.host}/ws/comments/${query}`)
    socket = current
    // Handlers act only for the current socket: a replaced one may still report its close later
    current.onopen = () => {
      if (socket !== current) return
      status.value = 'online'
      backoff = 1000
      if (wasOnline) void catchUp()
      wasOnline = true
    }
    current.onmessage = (message) => {
      if (socket !== current) return
      try {
        apply(JSON.parse(String(message.data)) as LiveEvent)
      } catch {
        // ignore a malformed message
      }
    }
    current.onclose = () => {
      if (socket !== current) return
      socket = null
      status.value = 'offline'
      online.value = null
      if (stopped) return
      retry = setTimeout(() => void connect(), backoff)
      backoff = Math.min(backoff * 2, MAX_BACKOFF_MS)
    }
  }

  function disconnect() {
    stopped = true
    clearTimeout(retry)
    const closing = socket
    socket = null
    closing?.close()
    status.value = 'offline'
    online.value = null
  }

  /** After signing in or out: the server fixes who is listening when the socket opens */
  async function reconnect() {
    disconnect()
    await connect()
  }

  return {
    status,
    online,
    topLevel,
    replies,
    attachments,
    scores,
    updates,
    replyToMe,
    patch,
    remember,
    addComment,
    imagesReady,
    connect,
    disconnect,
    reconnect,
  }
})
