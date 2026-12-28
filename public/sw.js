// App-Hülle zwischenspeichern, Push anzeigen. Zeitdaten werden nie gespeichert.
const CACHE = 'shell-v1'

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.add('/')).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== location.origin) return
  const cache = caches.open(CACHE)
  const fromNetwork = (key) =>
    fetch(request).then(async (res) => {
      if (res.ok) await (await cache).put(key, res.clone())
      return res
    })
  if (request.mode === 'navigate') {
    event.respondWith(fromNetwork('/').catch(async () => (await (await cache).match('/')) ?? Response.error()))
  } else if (url.pathname.startsWith('/assets/')) {
    // Dateinamen enthalten einen Hash, der Inhalt ändert sich also nie.
    event.respondWith(cache.then((c) => c.match(request)).then((hit) => hit ?? fromNetwork(request)))
  }
})

self.addEventListener('push', (event) => {
  const { title, body, tag } = event.data?.json() ?? {}
  event.waitUntil(
    self.registration.showNotification(title ?? 'Zeiterfassung', {
      body, tag, renotify: Boolean(tag), icon: '/icon-192.png', lang: 'de',
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows[0]
      if (!open) return self.clients.openWindow('/')
      open.postMessage('open-today')
      return open.focus()
    }),
  )
})
