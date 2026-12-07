import { request } from './rest'

export async function fetchPushKey(): Promise<string> {
  return (await request<{ public_key: string }>('/api/push/')).public_key
}

/** The device gets replies to whoever is signed in now (or to this guest) */
export async function savePushSubscription(subscription: PushSubscription): Promise<void> {
  await request('/api/push/', { method: 'POST', body: subscription.toJSON() })
}

export async function deletePushSubscription(endpoint: string): Promise<void> {
  await request('/api/push/', { method: 'DELETE', body: { endpoint } })
}
