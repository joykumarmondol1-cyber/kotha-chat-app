export const MOODS = ['Free now', 'Studying', 'Tea break', 'Busy', 'DND'] as const
export type Mood = (typeof MOODS)[number]

export interface Profile {
  id: string
  phone?: string | null
  email?: string | null
  first_name?: string | null
  last_name?: string | null
  gender?: 'Male' | 'Female' | 'Other' | null
  is_adult?: boolean | null
  ghost_id: string
  full_name: string
  avatar_url: string | null
  mood: Mood
  hide_phone: boolean
  default_silent: boolean
  default_vanish: boolean
  is_demo?: boolean
}

export interface Message {
  id: string
  conversation_id: string
  sender_id: string
  content: string | null
  image_url: string | null
  video_url?: string | null
  audio_url?: string | null
  is_silent: boolean
  is_vanish: boolean
  expires_at: string | null
  created_at: string
}

export interface Thread {
  id: string
  peer: Profile
  messages: Message[]
  unreadCount?: number
  peer_read_at?: string
  own_read_at?: string
}

export interface DemoData {
  currentProfile: Profile | null
  threads: Thread[]
  profiles: Profile[]
}
