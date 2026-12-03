import { defineStore } from 'pinia'
import { reactive, ref } from 'vue'

import { fetchSince } from '@/api/comments'
import { fetchLiveToken } from '@/api/live'
import type { Attachment, Comment } from '@/api/types'

import { useStatsStore } from './stats'

type LiveEvent =
  | { type: 'comment.created'; comment: Comment }
  | { type: 'attachment.updated'; commentId: string; attachment: Attachment }
  | { type: 'comment.score'; commentId: string; score: number }
  | { type: 'comment.updated'; comment: Comment }

export type LiveStatus = 'connecting' | 'online' | 'offline'

const MAX_BACKOFF_MS = 30_000

/** Centrifugo's JSON protocol, the parts used here: replies to our commands, server pushes, and pings (`{}`) */
interface Reply {
  id?: number
  connect?: { ttl?: number }
  refresh?: { ttl?: number }
  error?: { code: number; message: string }
  push?: { channel: string; pub?: { data: LiveEvent } }
}

/** Renew the token this long before it expires */
const REFRESH_EARLY_S = 30

/**
 * Live updates from Centrifugo at /connection/websocket (same origin), with a token from the backend that lists
 * the channels this visitor may receive (own shadowed comments, everything for moderators). Components read what arrived:
 * `topLevel` — new top-level comments, `replies[parentId]` — new replies, `attachments[commentId]` — the
 * current attachments of a comment (e.g. an image that finished resizing). After a dropped connection the
 * gap is filled with GraphQL `commentsSince`.
 */
export const useLiveStore = defineStore('live', () => {
  const status = ref<LiveStatus>('offline')
  const topLevel = ref<Comment[]>([])
  const replies = reactive<Record<string, Comment[]>>({})
  const attachments = reactive<Record<string, Attachment[]>>({})
  /** The latest rating of a comment, from anyone's vote */
  const scores = reactive<Record<string, number>>({})
  /** A comment changed after it was loaded (hidden or restored by a moderator, shadowed): fields to overlay */
  const updates = reactive<Record<string, Partial<Comment>>>({})

  function patch(id: string, fields: Partial<Comment>) {
    updates[id] = { ...updates[id], ...fields }
  }

  let lastId = 0
  let socket: WebSocket | null = null
  let backoff = 1000
  let wasOnline = false
  let retry: ReturnType<typeof setTimeout> | undefined
  let renew: ReturnType<typeof setTimeout> | undefined
  let stopped = false

  /** The newest comment id this page knows about: the start of the catch-up after a reconnect */
  function remember(ids: string[]) {
    for (const id of ids) lastId = Math.max(lastId, Number(id))
  }

  /** false if the comment is already here (own one shown at once, an event that came on two channels) */
  function addComment(comment: Comment): boolean {
    remember([comment.id])
    const list = comment.parentId ? (replies[comment.parentId] ??= []) : topLevel.value
    if (list.some((known) => known.id === comment.id)) return false
    if (comment.parentId) list.push(comment)
    else topLevel.value = [comment, ...list]
    return true
  }

  /** Own new comment or reply: shown at once; the event that follows is a duplicate. My comments card changes */
  function addOwn(comment: Comment) {
    addComment(comment)
    useStatsStore().refresh()
  }

  function apply(event: LiveEvent) {
    if (event.type === 'comment.created') {
      if (addComment(event.comment)) useStatsStore().bump()
    } else if (event.type === 'comment.score') scores[event.commentId] = event.score
    else if (event.type === 'comment.updated') {
      const { text, isUfo, attachments } = event.comment
      patch(event.comment.id, { text, isUfo, attachments })
      useStatsStore().refresh() // hidden or restored by a moderator: the UFO and shadowed cards
    } else if (event.type === 'attachment.updated') {
      const current = attachments[event.commentId] ?? []
      attachments[event.commentId] = [
        ...current.filter((item) => item.id !== event.attachment.id),
        event.attachment,
      ]
    }
  }

  async function catchUp() {
    if (!lastId) return
    try {
      const missed = (await fetchSince(String(lastId))).filter(addComment)
      if (missed.length) useStatsStore().refresh()
    } catch {
      // the next reconnect tries again
    }
  }

  function retryLater() {
    retry = setTimeout(() => void connect(), backoff)
    backoff = Math.min(backoff * 2, MAX_BACKOFF_MS)
  }

  /** Centrifugo drops a connection whose token expired: send a fresh one before that */
  function renewIn(current: WebSocket, ttl: number | undefined) {
    clearTimeout(renew)
    if (!ttl) return
    renew = setTimeout(
      async () => {
        try {
          const token = await fetchLiveToken()
          if (socket === current) current.send(JSON.stringify({ id: 2, refresh: { token } }))
        } catch {
          // the server drops the connection at expiry; the reconnect gets a new token
        }
      },
      Math.max(ttl - REFRESH_EARLY_S, 1) * 1000,
    )
  }

  function handle(current: WebSocket, reply: Reply) {
    if (!Object.keys(reply).length)
      current.send('{}') // a ping: answer, or the server closes the connection
    else if (reply.push?.pub) apply(reply.push.pub.data)
    else if (reply.connect) {
      status.value = 'online'
      backoff = 1000
      if (wasOnline) void catchUp()
      wasOnline = true
      renewIn(current, reply.connect.ttl)
    } else if (reply.refresh) renewIn(current, reply.refresh.ttl)
    else if (reply.error) current.close() // e.g. too many connections: try again later
  }

  async function connect() {
    stopped = false
    clearTimeout(retry)
    status.value = 'connecting'
    // The identity (a signed-in user or the guest cookie) is fixed for the life of the connection
    let token: string
    try {
      token = await fetchLiveToken()
    } catch {
      if (!stopped) retryLater()
      return
    }
    if (stopped) return
    const scheme = location.protocol === 'https:' ? 'wss' : 'ws'
    const current = new WebSocket(`${scheme}://${location.host}/connection/websocket`)
    socket = current
    // Handlers act only for the current socket: a replaced one may still report its close later
    current.onopen = () => {
      if (socket !== current) return
      current.send(JSON.stringify({ id: 1, connect: { token } }))
    }
    current.onmessage = (message) => {
      if (socket !== current) return
      // One frame may carry several replies, one JSON per line
      for (const line of String(message.data).split('\n')) {
        if (!line) continue
        try {
          handle(current, JSON.parse(line) as Reply)
        } catch {
          // ignore a malformed message
        }
      }
    }
    current.onclose = () => {
      if (socket !== current) return
      socket = null
      clearTimeout(renew)
      status.value = 'offline'
      if (!stopped) retryLater()
    }
  }

  function disconnect() {
    stopped = true
    clearTimeout(retry)
    clearTimeout(renew)
    const closing = socket
    socket = null
    closing?.close()
    status.value = 'offline'
  }

  /** After signing in or out: the server fixes who is listening when the socket opens */
  async function reconnect() {
    disconnect()
    await connect()
  }

  return {
    status,
    topLevel,
    replies,
    attachments,
    scores,
    updates,
    patch,
    remember,
    addComment,
    addOwn,
    connect,
    disconnect,
    reconnect,
  }
})
