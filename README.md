# Kotha

A mobile-first private messaging PWA built with React, TypeScript, Tailwind CSS, Lucide, and Supabase. It includes a local demo mode, phone OTP authentication, profile setup, live mood and privacy settings, private 1:1 conversations, photo and video sharing, silent messages, and expiring messages.

## Run locally

1. Install Node.js 20 or newer.
2. In this directory, run:

   ```sh
   npm install
   npm run dev
   ```

3. Open the Vite URL printed in the terminal. With no Supabase environment variables, Kotha opens in local demo mode. The demo OTP is `123456`; demo profiles, moods, and chats are saved in this browser.

## Connect Supabase

1. Create a Supabase project.
2. In **Project Settings → API**, copy the project URL and the **publishable/anon key**. Never put a `service_role` key in a browser app.
3. Copy `.env.example` to `.env.local` and fill in:

   ```dotenv
   VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
   VITE_SUPABASE_ANON_KEY=YOUR_PUBLISHABLE_OR_ANON_KEY
   ```

4. Apply [`supabase/migrations/20261221000000_kotha.sql`](./supabase/migrations/20261221000000_kotha.sql), [`supabase/migrations/20261221010000_voice_calls.sql`](./supabase/migrations/20261221010000_voice_calls.sql), [`supabase/migrations/20261221020000_voice_messages.sql`](./supabase/migrations/20261221020000_voice_messages.sql), [`supabase/migrations/20261222000000_video_messages.sql`](./supabase/migrations/20261222000000_video_messages.sql), [`supabase/migrations/20261222010000_increase_chat_media_limit.sql`](./supabase/migrations/20261222010000_increase_chat_media_limit.sql), and [`supabase/migrations/20261222020000_exact_contact_lookup.sql`](./supabase/migrations/20261222020000_exact_contact_lookup.sql) in order in the Supabase SQL Editor (or apply them with the Supabase CLI).
5. In **Authentication → Providers**, enable **Phone** and configure an SMS provider. Add the local and deployed app URLs under **Authentication → URL Configuration**. Supabase test phone numbers can be used during development if configured in Auth settings.
6. Restart `npm run dev`. Turn off **Demo mode** on the login screen to test real SMS authentication.

The migrations create the schema, RLS policies, storage buckets, direct-message, read-receipt, and exact-contact lookup RPCs, and Realtime publication entries. Profile queries intentionally omit `profiles.phone`; the exact phone lookup returns only public profile fields. Shared photos and videos use a private bucket and temporary signed URLs. The app expects all migrations to have been applied before real sign-in.

The Home tab shows moods only for people with an existing conversation, plus your own mood shortcut. Start chats by entering an exact `@username` or full phone number with country code in the top search or **New chat** search; profile lookup returns no phone number.

### Voice calls

Live internet calls are available between signed-in users when both are online in the same conversation. Apply the voice-call migration above for the phone-number lookup; call signaling uses public Realtime broadcast topics and does not require policies on `realtime.messages`. Each topic is keyed by the conversation UUID, so anyone who knows that ID can subscribe to its signaling (including WebRTC setup data); do not treat signaling as private. Browsers must allow microphone access in a secure context; use HTTPS or a browser-supported local network address. Calls use direct WebRTC audio and a public STUN service, so the other caller and that STUN service may learn network addresses. Some restrictive networks also require a TURN service, which is not configured by default. The call chooser also offers the device phone dialer when the other person has turned off **Hide phone number**; their number is returned only to members of that conversation for this action. Demo mode does not support live internet calls.

### Voice messages

Hold the microphone button beside the image button to record; release to preview, then send or discard. Recordings stop at 2 minutes and are limited to 5 MB. Apply `20261221020000_voice_messages.sql` to add audio message storage and message playback in Supabase mode. Demo recordings are stored in the browser with the rest of the demo data. Microphone access requires a secure browser context.

### Photo and video sharing

Use the attachment button to send photos or MP4, WebM, MOV, and M4V videos. Supabase chat media uploads are limited to 50 MB; demo media is limited to 1.5 MB. Select a sent photo or video to open it in the full-screen viewer. Apply `20261222000000_video_messages.sql` and `20261222010000_increase_chat_media_limit.sql` to enable video storage and 50 MB uploads in Supabase mode.

### Expiring messages

Vanish messages receive a server-generated 24-hour expiry. When the recipient opens a conversation, the app calls `mark_vanish_viewed`; the trigger removes the viewed message. To clear messages that reach 24 hours without being opened, enable `pg_cron` in Supabase and schedule the migration's `delete_expired_vanish_messages()` function to run regularly. For example, in projects where `pg_cron` is enabled:

```sql
select cron.schedule(
  'kotha-delete-expired-messages',
  '*/15 * * * *',
  $$select public.delete_expired_vanish_messages();$$
);
```

The demo also removes expired messages in the local browser. Browser demo mode is a UI prototype and does not provide server-backed delivery or cryptographic end-to-end encryption.

### Background message notifications

To receive Kotha message notifications while the app is in the background or closed:

1. Apply [`supabase/migrations/20261226120000_push_subscriptions.sql`](./supabase/migrations/20261226120000_push_subscriptions.sql). Use HTTPS (or localhost during development) and set `VITE_VAPID_PUBLIC_KEY` in the app's environment to your VAPID public key, then redeploy the app.
2. Generate a VAPID key pair with `npx web-push generate-vapid-keys`. In Supabase **Edge Functions → Secrets**, set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` (for example, `mailto:you@example.com`). Keep the private key server-side.
3. Deploy the function with `supabase functions deploy send-push`.
4. In Supabase **Database → Webhooks**, create an `INSERT` webhook for the `public.messages` table targeting `https://YOUR_PROJECT_REF.supabase.co/functions/v1/send-push`. Add `Authorization: Bearer YOUR_SUPABASE_SERVICE_ROLE_KEY` as a webhook header; keep this key only in Supabase and never put it in the app environment.
5. Sign in to Kotha, choose **Enable** for browser notifications, and allow the permission prompt. On phones, install Kotha as a PWA for the most reliable background delivery. Device/browser notification settings must also allow Kotha notifications.

Push delivery requires the deployed function, webhook, VAPID keys, and notification permission; enabling browser permission alone is not enough. Web push is not available in local demo mode.

## Build

```sh
npm run build
npm run preview
```

The production output is written to `dist/`.

## Deploy to Netlify

1. Push the project to a Git provider and import it in Netlify, or use the Netlify CLI.
2. Set **Build command** to `npm run build` and **Publish directory** to `dist`.
3. In **Site configuration → Environment variables**, add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` with your Supabase project URL and publishable/anon key. Trigger a fresh deploy after setting them.
4. Add the Netlify site URL (and any custom domain) to Supabase **Authentication → URL Configuration**. Set the production site URL as the Site URL.
5. Confirm the SQL migration has run and the Phone provider is configured before testing OTP login.

`public/manifest.webmanifest`, `public/kotha.svg`, and `public/sw.js` provide install metadata and an offline-cached app shell. Supabase authentication, realtime data, and private image storage still require an internet connection.
