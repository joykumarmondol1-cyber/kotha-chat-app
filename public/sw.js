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
      data = event.data.json()
    }
  } catch (err) {
    console.error('[Kotha SW] Failed to parse push payload:', err)
  }

  const title = data.title || 'Kotha Notification'
  const options = {
    body: data.body || '',
    icon: data.icon || '/kotha.svg',
    badge: data.icon || '/kotha.svg',
    vibrate: [200, 100, 200],
    renotify: true,
    tag: data.conversationId || 'kotha-msg',
    requireInteraction: false,
    data: {
      conversationId: data.conversationId,
    },
  }

  event.waitUntil(
    self.registration.showNotification(title, options)
  )
})

self.addEventListener('notificationclick', (event) => {
  const conversationId = event.notification.data?.conversationId
  event.notification.close()
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      const target = clients.find((client) => 'focus' in client)
      if (target) {
        return target.focus().then((focusedClient) => {
          focusedClient.postMessage({ type: 'kotha-open-chat', conversationId })
        })
      }
      const url = new URL(conversationId ? `/?openChat=${encodeURIComponent(conversationId)}` : '/', self.location.origin)
      return self.clients.openWindow(url.href)
    }),
  )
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
