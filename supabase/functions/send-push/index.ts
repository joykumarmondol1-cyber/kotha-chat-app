import webpush from 'npm:web-push@3.6.7'
import { createClient } from 'npm:@supabase/supabase-js@2.39.8'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const payload = await req.json()
    console.log('[send-push] Received webhook payload:', JSON.stringify(payload))

    // Supabase Database Webhook structure for INSERT
    // payload = { type: 'INSERT', table: 'messages', record: { id, conversation_id, sender_id, body, ... }, schema: 'public', ... }
    const record = payload?.record
    if (!record || !record.sender_id || !record.conversation_id) {
      return new Response(JSON.stringify({ message: 'Invalid or missing message record' }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 400,
      })
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
    const supabaseServiceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    const vapidPublicKey = Deno.env.get('VAPID_PUBLIC_KEY') ?? Deno.env.get('VITE_VAPID_PUBLIC_KEY') ?? ''
    const vapidPrivateKey = Deno.env.get('VAPID_PRIVATE_KEY') ?? ''
    const vapidSubject = Deno.env.get('VAPID_SUBJECT') ?? 'mailto:support@kotha.app'

    if (!supabaseUrl || !supabaseServiceRoleKey || !vapidPublicKey || !vapidPrivateKey) {
      console.error('[send-push] Missing required environment variables (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY)')
      return new Response(JSON.stringify({ error: 'Server configuration error' }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 500,
      })
    }

    webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey)

    const supabase = createClient(supabaseUrl, supabaseServiceRoleKey)

    // 1. Find participants in the conversation except the sender
    const { data: participants, error: partError } = await supabase
      .from('conversation_members')
      .select('user_id')
      .eq('conversation_id', record.conversation_id)
      .neq('user_id', record.sender_id)

    if (partError || !participants || participants.length === 0) {
      console.log('[send-push] No other participants found for conversation:', record.conversation_id)
      return new Response(JSON.stringify({ success: true, delivered: 0 }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const recipientUserIds = participants.map((p) => p.user_id)

    // 2. Fetch sender profile name
    const { data: senderProfile } = await supabase
      .from('profiles')
      .select('full_name, ghost_id')
      .eq('id', record.sender_id)
      .single()

    const senderName = senderProfile?.full_name || senderProfile?.ghost_id || 'Someone'
    const messageBody = record.content
      || (record.audio_url ? 'Sent a voice message' : record.video_url ? 'Sent a video' : record.image_url ? 'Sent a photo' : 'Sent a message')

    // 3. Fetch push subscriptions for recipient users
    const { data: subscriptions, error: subError } = await supabase
      .from('push_subscriptions')
      .select('*')
      .in('user_id', recipientUserIds)

    if (subError || !subscriptions || subscriptions.length === 0) {
      console.log('[send-push] No push subscriptions found for recipients:', recipientUserIds)
      return new Response(JSON.stringify({ success: true, delivered: 0 }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // 4. Send web push to all subscriptions
    const notificationPayload = JSON.stringify({
      title: senderName,
      body: messageBody,
      conversationId: record.conversation_id,
      icon: '/kotha.svg',
    })

    let deliveredCount = 0
    const pushPromises = subscriptions.map(async (sub) => {
      const pushSub = {
        endpoint: sub.endpoint,
        keys: {
          p256dh: sub.p256dh,
          auth: sub.auth,
        },
      }

      try {
        await webpush.sendNotification(pushSub, notificationPayload)
        deliveredCount++
      } catch (err: any) {
        console.error(`[send-push] Failed to send push to endpoint ${sub.endpoint}:`, err)
        // If subscription is expired or invalid (404/410), delete it from database
        if (err?.statusCode === 404 || err?.statusCode === 410) {
          await supabase
            .from('push_subscriptions')
            .delete()
            .eq('id', sub.id)
        }
      }
    })

    await Promise.all(pushPromises)

    return new Response(JSON.stringify({ success: true, delivered: deliveredCount }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  } catch (err: any) {
    console.error('[send-push] Error processing push notification webhook:', err)
    return new Response(JSON.stringify({ error: err.message || 'Internal server error' }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 500,
    })
  }
})
