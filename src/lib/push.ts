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

let registrationInFlight: Promise<PushSubscription | null> | null = null

export function registerPushNotifications(): Promise<PushSubscription | null> {
  if (!registrationInFlight) {
    registrationInFlight = registerPushSubscription().finally(() => {
      registrationInFlight = null
    })
  }
  return registrationInFlight
}

async function registerPushSubscription(): Promise<PushSubscription | null> {
  const permission = typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  if (permission !== 'granted') {
    return null
  }

  if (!isSupabaseConfigured || !supabase) {
    return null
  }

  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    return null
  }

  const vapidPublicKey = import.meta.env.VITE_VAPID_PUBLIC_KEY
  if (!vapidPublicKey) {
    return null
  }

  try {
    const { data: { session }, error: sessionError } = await supabase.auth.getSession()
    if (sessionError) throw sessionError
    if (!session?.user) throw new Error('Sign in before enabling push notifications.')

    const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' })
    await navigator.serviceWorker.ready
    let subscription = await registration.pushManager.getSubscription()
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
      })
    }

    const json = subscription.toJSON()
    const endpoint = json.endpoint
    const p256dh = json.keys?.p256dh
    const auth = json.keys?.auth

    if (!endpoint || !p256dh || !auth) {
      throw new Error('The browser returned an incomplete push subscription.')
    }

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

    if (error) throw error

    return subscription
  } catch (err) {
    console.error('[Kotha Push] Could not register or save the push subscription:', err)
    return null
  }
}




