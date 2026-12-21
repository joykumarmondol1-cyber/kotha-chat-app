import type { DemoData, Message, Mood, Profile, Thread } from './types'
import { createUuid } from './uuid'

const DEMO_KEY = 'kotha-demo-v1'
const now = Date.now()
const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString()

const demoProfiles: Profile[] = [
  { id: 'demo-rahul', phone: null, ghost_id: 'rahul_s', full_name: 'Rahul Sharma', avatar_url: null, mood: 'Studying', hide_phone: true, default_silent: false, default_vanish: false, is_demo: true },
  { id: 'demo-anika', phone: null, ghost_id: 'anika_k', full_name: 'Anika Rahman', avatar_url: null, mood: 'Free now', hide_phone: true, default_silent: false, default_vanish: false, is_demo: true },
  { id: 'demo-tahmid', phone: null, ghost_id: 'tahmid_n', full_name: 'Tahmid Noor', avatar_url: null, mood: 'Tea break', hide_phone: true, default_silent: true, default_vanish: false, is_demo: true },
  { id: 'demo-priya', phone: null, ghost_id: 'priya_m', full_name: 'Priya Menon', avatar_url: null, mood: 'Busy', hide_phone: true, default_silent: false, default_vanish: false, is_demo: true },
  { id: 'demo-sana', phone: null, ghost_id: 'sana_k', full_name: 'Sana Khan', avatar_url: null, mood: 'DND', hide_phone: true, default_silent: false, default_vanish: false, is_demo: true },
]

function message(thread: string, sender: string, content: string, minutes: number): Message {
  return {
    id: `${thread}-${minutes}-${sender}`,
    conversation_id: thread,
    sender_id: sender,
    content,
    image_url: null,
    is_silent: false,
    is_vanish: false,
    expires_at: null,
    created_at: ago(minutes),
  }
}

const demoThreads: Thread[] = [
  { id: 'demo-chat-anika', peer: demoProfiles[1], messages: [message('demo-chat-anika', 'demo-anika', 'That little street cafe looks so lovely ☕', 2)], unreadCount: 2 },
  { id: 'demo-chat-rahul', peer: demoProfiles[0], messages: [message('demo-chat-rahul', 'demo-rahul', 'Sent you the notes from class!', 12)], unreadCount: 1 },
  { id: 'demo-chat-tahmid', peer: demoProfiles[2], messages: [message('demo-chat-tahmid', 'demo-tahmid', 'Voice message · 0:18', 45)] },
  { id: 'demo-chat-priya', peer: demoProfiles[3], messages: [message('demo-chat-priya', 'demo-priya', 'Perfect, see you on Saturday ✨', 900)] },
]

export function readDemoData(): DemoData {
  try {
    const stored = localStorage.getItem(DEMO_KEY)
    if (stored) {
      const parsed = JSON.parse(stored) as DemoData
      return { currentProfile: parsed.currentProfile ?? null, threads: parsed.threads ?? demoThreads, profiles: demoProfiles }
    }
  } catch (error) {
    console.warn('Could not read the saved Kotha demo session.', error)
  }
  return { currentProfile: null, threads: demoThreads, profiles: demoProfiles }
}

export function saveDemoData(data: Pick<DemoData, 'currentProfile' | 'threads'>) {
  try {
    localStorage.setItem(DEMO_KEY, JSON.stringify({ ...data, profiles: demoProfiles }))
  } catch (error) {
    console.warn('Could not save the Kotha demo session.', error)
  }
}

export function updateDemoProfile(profile: Profile, update: Partial<Profile>): Profile {
  return { ...profile, ...update }
}

export function newDemoMessage(threadId: string, senderId: string, content: string | null, imageUrl: string | null, silent: boolean, vanish: boolean, audioUrl: string | null = null, videoUrl: string | null = null): Message {
  return {
    id: createUuid(),
    conversation_id: threadId,
    sender_id: senderId,
    content,
    image_url: imageUrl,
    video_url: videoUrl,
    audio_url: audioUrl,
    is_silent: silent,
    is_vanish: vanish,
    expires_at: vanish ? new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString() : null,
    created_at: new Date().toISOString(),
  }
}

export function createDemoThread(peer: Profile): Thread {
  return { id: `demo-chat-${peer.id}`, peer, messages: [] }
}

export function moodLabel(mood: Mood) {
  const labels: Record<Mood, string> = {
    'Free now': '☀️',
    Studying: '📚',
    'Tea break': '☕',
    Busy: '🌙',
    DND: '🔕',
  }
  return labels[mood]
}
