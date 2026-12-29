import { supabase, isSupabaseConfigured } from './supabase'

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')

  const rawData = window.atob(base64)
  const outputArray = new Uint8Array(rawData.length)

  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i)
  }
  return outputArray as Uint8Array<ArrayBuffer>
}

export async function registerPushNotifications(): Promise<PushSubscription | null> {
  console.log('[Kotha Push] Starting registerPushNotifications()...')

  const permission = typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  console.log('[Kotha Push] Notification.permission status:', permission)

  if (permission !== 'granted') {
    console.warn('[Kotha Push] Notification permission is not granted (current:', permission, '); skipping push subscription.')
    return null
  }

  if (!isSupabaseConfigured || !supabase) {
    console.error('[Kotha Push] Supabase is not configured.')
    return null
  }

  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    console.error('[Kotha Push] Push messaging or serviceWorker is not supported in this browser.')
    return null
  }

  const vapidPublicKey = import.meta.env.VITE_VAPID_PUBLIC_KEY
  console.log('[Kotha Push] VITE_VAPID_PUBLIC_KEY present:', Boolean(vapidPublicKey), vapidPublicKey ? `(len: ${vapidPublicKey.length})` : '')
  if (!vapidPublicKey) {
    console.error('[Kotha Push] VITE_VAPID_PUBLIC_KEY is not set in environment variables.')
    return null
  }

  try {
    console.log('[Kotha Push] Fetching service worker registration...')
    let registration = await navigator.serviceWorker.getRegistration()
    if (!registration) {
      console.log('[Kotha Push] No active service worker registration found. Registering /sw.js...')
      registration = await navigator.serviceWorker.register('/sw.js')
    }
    console.log('[Kotha Push] Waiting for serviceWorker.ready...')
    await navigator.serviceWorker.ready
    console.log('[Kotha Push] Service worker is ready.')

    console.log('[Kotha Push] Checking for existing push subscription...')
    const existingSubscription = await registration.pushManager.getSubscription()

    let subscription = existingSubscription
    if (subscription) {
      console.log('[Kotha Push] Found existing push subscription:', subscription.endpoint)
    } else {
      console.log('[Kotha Push] No existing push subscription found. Subscribing via pushManager...')
      const applicationServerKey = urlBase64ToUint8Array(vapidPublicKey)
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey,
      })
      console.log('[Kotha Push] Successfully subscribed to push manager:', subscription.endpoint)
    }

    console.log('[Kotha Push] Fetching Supabase auth session...')
    const { data: { session }, error: sessionError } = await supabase.auth.getSession()
    if (sessionError) {
      console.error('[Kotha Push] Error getting Supabase auth session:', sessionError)
    }

    if (!session?.user) {
      console.error('[Kotha Push] User not authenticated; skipping push subscription sync to Supabase.')
      return subscription
    }
    console.log('[Kotha Push] Authenticated user found:', session.user.id)

    const json = subscription.toJSON()
    const endpoint = json.endpoint
    const p256dh = json.keys?.p256dh
    const auth = json.keys?.auth

    if (!endpoint || !p256dh || !auth) {
      console.error('[Kotha Push] Invalid push subscription keys received:', json)
      return subscription
    }

    console.log('[Kotha Push] Upserting push subscription to Supabase push_subscriptions table...')
    const { error } = await supabase
      .from('push_subscriptions')
      .upsert(
        {
          user_id: session.user.id,
          endpoint,
          p256dh,
          auth,
        },
        { onConflict: 'endpoint' }
      )

    if (error) {
      console.error('[Kotha Push] Failed to upsert push subscription to Supabase:', error)
    } else {
      console.log('[Kotha Push] Push subscription successfully registered and synced to Supabase.')
    }

    return subscription
  } catch (err) {
    console.error('[Kotha Push] Error registering push notifications:', err)
    return null
  }
}




