const CACHE_NAME = 'kotha-shell-v1'
const APP_SHELL = ['/', '/manifest.webmanifest', '/kotha.svg']

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith('kotha-shell-') && key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('push', (event) => {
  let data = {}
  try {
    if (event.data) {
      const payload = event.data.json()
      if (payload && typeof payload === 'object') data = payload
    }
  } catch (err) {
    console.error('[Kotha SW] Failed to parse push payload:', err)
  }

  const title = typeof data.title === 'string' && data.title ? data.title : 'Kotha Notification'
  const conversationId = typeof data.conversationId === 'string' ? data.conversationId : null
  const icon = typeof data.icon === 'string' && data.icon ? data.icon : '/kotha.svg'
  const options = {
    body: typeof data.body === 'string' ? data.body : '',
    icon,
    badge: icon,
    vibrate: [200, 100, 200],
    tag: conversationId || 'kotha-msg',
    requireInteraction: false,
    data: {
      conversationId,
    },
  }

  event.waitUntil(self.registration.showNotification(title, options))
})

self.addEventListener('notificationclick', (event) => {
  const conversationId = event.notification.data?.conversationId
  event.notification.close()

  const url = new URL('/', self.location.origin)
  if (typeof conversationId === 'string') url.searchParams.set('openChat', conversationId)

  event.waitUntil((async () => {
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const target = clients.find((client) => new URL(client.url).origin === self.location.origin)
    if (target) {
      try {
        await target.focus()
        target.postMessage({ type: 'kotha-open-chat', conversationId })
        return
      } catch (err) {
        console.warn('[Kotha SW] Could not focus the existing app window; opening a new one.', err)
      }
    }
    await self.clients.openWindow(url.href)
  })())
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin) return

  event.respondWith(
    fetch(request).then((response) => {
      if (response.ok && (request.mode === 'navigate' || url.pathname.startsWith('/assets/'))) {
        const copy = response.clone()
        void caches.open(CACHE_NAME).then((cache) => cache.put(request, copy))
      }
      return response
    }).catch(async () => {
      const cached = await caches.match(request)
      if (cached) return cached
      if (request.mode === 'navigate') {
        const shell = await caches.match('/')
        if (shell) return shell
      }
      return new Response('You are offline. Reconnect to load this page.', {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      })
    }),
  )
})
