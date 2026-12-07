import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/rest'
import { postComment } from '@/api/posting'
import type { Attachment, Comment } from '@/api/types'
import CommentForm from '@/components/form/CommentForm.vue'
import AppProgress from '@/components/ui/AppProgress.vue'
import { useAuthStore } from '@/stores/auth'
import { useLiveStore } from '@/stores/live'
import { useProgressStore } from '@/stores/progress'

import { makeComment } from './helpers/comments'
import { FakeWebSocket } from './setup'

vi.mock('@/api/posting', async (original) => ({
  ...(await original<typeof import('@/api/posting')>()),
  postComment: vi.fn<typeof postComment>(),
}))

const image = (status: Attachment['status']): Attachment => ({
  id: '3',
  kind: 'image',
  url: '/media/a.png',
  originalName: 'cat.png',
  size: 5,
  width: null,
  height: null,
  status,
})

/** Send a comment; the returned functions answer the request */
async function send() {
  let resolve!: (comment: Comment) => void
  let reject!: (error: Error) => void
  vi.mocked(postComment).mockReturnValue(
    new Promise<Comment>((ok, fail) => {
      resolve = ok
      reject = fail
    }),
  )
  const bar = mount(AppProgress)
  const form = mount(CommentForm)
  const shown = () => bar.find('[role="progressbar"]').exists()
  expect(shown()).toBe(false)
  await form.find('textarea').setValue('Hello')
  await form.find('form').trigger('submit')
  expect(shown()).toBe(true)
  return { resolve, reject, shown, form }
}

beforeEach(() => {
  // Signed in: no CAPTCHA, the name and e-mail are filled
  useAuthStore().user = {
    id: '1',
    username: 'Rum8',
    email: 'rum@example.com',
    homePage: '',
    isModerator: false,
  }
})

afterEach(() => vi.useRealTimers())

describe('progress bar', () => {
  it('is shown until the comment is sent', async () => {
    const { resolve, shown } = await send()
    resolve(makeComment({ attachments: [] }))
    await flushPromises()
    expect(shown()).toBe(false)
  })

  it('goes away on an error', async () => {
    const { reject, shown } = await send()
    reject(new ApiError('Slow down.', 429))
    await flushPromises()
    expect(shown()).toBe(false)
  })

  it('waits for the image resized in the background, even after the form is closed', async () => {
    vi.spyOn(useAuthStore(), 'token').mockResolvedValue(null)
    await useLiveStore().connect()
    const { resolve, shown, form } = await send()
    resolve(makeComment({ id: '9', attachments: [image('processing')] }))
    await flushPromises()
    form.unmount()
    expect(shown()).toBe(true)

    FakeWebSocket.instances[0]!.emit({
      type: 'attachment.updated',
      commentId: '9',
      attachment: image('ready'),
    })
    await flushPromises()
    expect(shown()).toBe(false)
  })

  it('does not wait when the image was ready before the answer', async () => {
    useLiveStore().attachments['9'] = [image('failed')]
    const { resolve, shown } = await send()
    resolve(makeComment({ id: '9', attachments: [image('processing')] }))
    await flushPromises()
    expect(shown()).toBe(false)
  })

  it('gives up on a lost image event after 30 seconds', async () => {
    vi.useFakeTimers()
    const ready = vi.fn<() => void>()
    void useLiveStore()
      .imagesReady(makeComment({ attachments: [image('processing')] }))
      .then(ready)
    await vi.advanceTimersByTimeAsync(29_000)
    expect(ready).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(ready).toHaveBeenCalledOnce()
  })

  it('stays while anything is still running', () => {
    const progress = useProgressStore()
    const [first, second] = [progress.start(), progress.start()]
    first()
    first()
    expect(progress.active).toBe(true)
    second()
    expect(progress.active).toBe(false)
  })
})
