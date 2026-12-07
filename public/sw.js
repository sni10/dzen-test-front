// Only for notifications (Android shows them through a service worker): no fetch handler, nothing is cached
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
