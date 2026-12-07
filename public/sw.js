// Only for notifications of replies (Web Push): no fetch handler, nothing is cached

// A new version works at once, without waiting for every tab to close
self.addEventListener('install', () => self.skipWaiting())

self.addEventListener('push', (event) => {
  const { title, body, tag, url } = event.data.json()
  event.waitUntil(
    (async () => {
      const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      // The visitor is looking at the site: the reply is already on the page
      if (tabs.some((tab) => tab.focused && tab.visibilityState === 'visible')) return
      // An open page rings itself, with its own switch. A phone freezes hidden pages: there the system rings
      const silent = tabs.length > 0 && !/Android/i.test(self.navigator.userAgent)
      await self.registration.showNotification(title, {
        body,
        tag,
        silent,
        icon: '/favicon.ico',
        data: { url },
      })
    })(),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const { url } = event.notification.data
  event.waitUntil(
    (async () => {
      const [tab] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      if (!tab) return self.clients.openWindow(url)
      tab.postMessage({ type: 'open', url }) // the app goes there itself, without reloading
      return tab.focus()
    })(),
  )
})
