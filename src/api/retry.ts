/**
 * fetch that repeats a request the server turned away as too busy (503). The backend answers 503 only from its
 * queue, before any work, so nothing was done and nothing is spent (not even the CAPTCHA): it is safe to repeat.
 * At most RETRIES more tries, after Retry-After (1 s) plus up to a second at random, so tabs do not come back at once.
 */
const RETRIES = 2

const pause = (ms: number, signal?: AbortSignal | null) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms)
    signal?.addEventListener('abort', () => {
      clearTimeout(timer)
      reject(signal.reason)
    })
  })

export async function fetchRetrying(input: string, init: RequestInit = {}): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(input, init)
    if (response.status !== 503 || attempt >= RETRIES) return response
    const seconds = Number(response.headers.get('Retry-After')) || 1
    await pause(seconds * 1000 + Math.random() * 1000, init.signal)
  }
}
