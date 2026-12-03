import { request } from './rest'

/** A token for the live socket (Centrifugo): the backend lists in it the channels this visitor may receive */
export async function fetchLiveToken(): Promise<string> {
  return (await request<{ token: string }>('/api/live/token/')).token
}
