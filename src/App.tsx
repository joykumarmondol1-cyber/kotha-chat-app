import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react'
import {
  Archive, ArrowLeft, ArrowUpRight, Bell, BellOff, Camera, Check, CheckCheck, CheckSquare,
  ChevronDown, ChevronLeft, Ghost, Home as HomeIcon, Image, ImagePlus, Lock, LockKeyhole, MessageCircle, MessageSquare, Mic, MicOff, Newspaper, Pause, Play,
  MoreHorizontal, MoreVertical, Palette, Phone, PhoneCall, PhoneOff, Repeat2, Rocket, Search, Send, Settings,
  Eye, EyeOff, Shield, ShieldCheck, Sparkles, Star, ThumbsUp, Trash2, User, UserRound, Users, Video, VideoOff, Volume2, X,
} from 'lucide-react'
import { isSupabaseConfigured, supabase } from './lib/supabase'
import { createDemoThread, moodLabel, newDemoMessage, readDemoData, saveDemoData } from './lib/demo'
import { useVoiceCall } from './lib/useVoiceCall'
import { MAX_VOICE_MESSAGE_SECONDS, useVoiceMessageRecorder, type VoiceMessagePreview } from './lib/useVoiceMessageRecorder'
import { createUuid } from './lib/uuid'
import { type DemoData, type Message, type Profile, type Thread } from './lib/types'
import type { RealtimeChannel } from '@supabase/supabase-js'
import ProfilePage from './components/ProfilePage'
import { registerPushNotifications } from './lib/push'
import { Avatar, Brand, Toggle } from './components/ui'

type Screen = 'login' | 'otp' | 'setup' | 'app'
type Tab = 'Home' | 'Chats' | 'Feed' | 'Profile'
type Country = 'IN' | 'BD'
type ChatWallpaper = 'default' | 'lavender' | 'mint' | 'sand'

type FeedPostRow = {
  id: string
  user_id: string
  content: string | null
  image_url: string | null
  shares_count: number
  shared_from_post_id: string | null
  created_at: string
}

type FeedPost = FeedPostRow & {
  author: Profile
  sharedFromAuthor: Profile | null
  image_src: string | null
  starCount: number
  starredByMe: boolean
}

type FollowStats = {
  followers: number
  following: number
}

type FeedComment = {
  id: string
  post_id: string
  user_id: string
  content: string
  created_at: string
  author: Profile
}

type ConfessionCategory = 'crush' | 'confession'

type ConfessionFeedItem = {
  id: string
  category: ConfessionCategory
  content: string
  is_anonymous: boolean
  created_at: string
  author_handle: string | null
  star_count: number
  is_starred: boolean
}

type ConfessionComment = {
  id: string
  confession_id: string
  user_id: string
  content: string
  created_at: string
  author: Profile
}

type IncomingMessageBanner = {
  id: string
  conversationId: string
  peer: Profile
  preview: string
}

function FollowButton({ following, disabled, onClick }: { following: boolean; disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      className={`follow-button ${following ? 'is-following' : ''}`}
      onClick={onClick}
      disabled={disabled}
      aria-pressed={following}
    >
      {following ? 'Following' : 'Follow'}
    </button>
  )
}

const countryConfig: Record<Country, { name: string; prefix: string; flag: string; digits: number[] }> = {
  IN: { name: 'India', prefix: '+91', flag: '🇮🇳', digits: [10] },
  BD: { name: 'Bangladesh', prefix: '+880', flag: '🇧🇩', digits: [10, 11] },
}
const QUICK_EMOJIS = ['❤️', '😂', '😮', '😢', '🙏', '🔥', '👏', '🎉', '😍', '👍', '🤔', '🥰']
const CHAT_WALLPAPERS: { id: ChatWallpaper; name: string; color: string }[] = [
  { id: 'default', name: 'Default', color: '#ffffff' },
  { id: 'lavender', name: 'Lavender', color: '#f5f4ff' },
  { id: 'mint', name: 'Mint', color: '#f1faf6' },
  { id: 'sand', name: 'Sand', color: '#faf6ef' },
]
const MAX_VOICE_MESSAGE_BYTES = 5 * 1024 * 1024
const MAX_CHAT_MEDIA_BYTES = 50 * 1024 * 1024
const DEMO_MEDIA_LIMIT_BYTES = 1_500_000
const SUPPORTED_VIDEO_TYPES = new Set(['video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v'])
const VIDEO_TYPE_BY_EXTENSION: Record<string, string> = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  m4v: 'video/x-m4v',
}

const seedDemo = readDemoData()
const savedProfileComplete = Boolean(seedDemo.currentProfile?.full_name && seedDemo.currentProfile.ghost_id)
const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? '').join('') || 'K'
const blankProfile = (id: string, phone: string): Profile => ({
  id, phone, ghost_id: '', full_name: '', avatar_url: null, mood: 'Free now',
  hide_phone: true, default_silent: false, default_vanish: false,
})

function timeLabel(value?: string) {
  if (!value) return ''
  const date = new Date(value)
  const diff = Date.now() - date.getTime()
  if (diff < 60_000) return 'now'
  if (diff < 24 * 60 * 60_000) return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  if (diff < 48 * 60 * 60_000) return 'Yesterday'
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' })
}

function relativeTime(value: string) {
  const seconds = Math.max(0, Math.floor((Date.now() - Date.parse(value)) / 1000))
  if (seconds < 10) return 'now'
  if (seconds < 60) return `${seconds}s ago`
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`
  if (seconds < 604800) return `${Math.floor(seconds / 86400)}d ago`
  return new Date(value).toLocaleDateString([], { month: 'short', day: 'numeric' })
}

function dateLabel(value: string) {
  const date = new Date(value)
  return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}

function formatDuration(seconds: number) {
  const minutes = Math.floor(seconds / 60)
  return `${minutes}:${String(seconds % 60).padStart(2, '0')}`
}

function audioContextIsRunning(context: AudioContext) {
  return context.state === 'running'
}

function blobToDataUrl(blob: Blob, failureMessage = 'Could not read the voice recording.'): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error(failureMessage))
    reader.readAsDataURL(blob)
  })
}

async function compressAvatarImage(file: File): Promise<Blob> {
  const imageUrl = URL.createObjectURL(file)
  try {
    const image = new window.Image()
    image.decoding = 'async'
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error('The selected avatar image could not be decoded.'))
      image.src = imageUrl
    })

    const sourceWidth = image.naturalWidth
    const sourceHeight = image.naturalHeight
    if (!sourceWidth || !sourceHeight) throw new Error('The selected avatar image has no valid dimensions.')
    const scale = Math.min(1, 1024 / sourceWidth, 1024 / sourceHeight)
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(sourceWidth * scale))
    canvas.height = Math.max(1, Math.round(sourceHeight * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Your browser could not prepare the avatar image.')
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob)
        else reject(new Error('Your browser could not compress the avatar image.'))
      }, 'image/jpeg', 0.85)
    })
  } finally {
    URL.revokeObjectURL(imageUrl)
  }
}

function audioFileExtension(mimeType: string) {
  if (mimeType.startsWith('audio/ogg')) return 'ogg'
  if (mimeType.startsWith('audio/mp4')) return 'm4a'
  return 'webm'
}

function VoiceMessagePlayer({ src, own = false }: { src: string; own?: boolean }) {
  const audioRef = useRef<HTMLAudioElement>(null)
  const [isPlaying, setIsPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)

  useEffect(() => {
    const audio = audioRef.current
    if (!audio) return

    const updateTime = () => setCurrentTime(audio.currentTime)
    const updateDuration = () => setDuration(Number.isFinite(audio.duration) ? audio.duration : 0)
    const handlePlay = () => setIsPlaying(true)
    const handlePause = () => setIsPlaying(false)
    const handleEnded = () => {
      setIsPlaying(false)
      setCurrentTime(audio.duration)
    }

    updateTime()
    updateDuration()
    audio.addEventListener('timeupdate', updateTime)
    audio.addEventListener('loadedmetadata', updateDuration)
    audio.addEventListener('durationchange', updateDuration)
    audio.addEventListener('play', handlePlay)
    audio.addEventListener('pause', handlePause)
    audio.addEventListener('ended', handleEnded)
    return () => {
      audio.removeEventListener('timeupdate', updateTime)
      audio.removeEventListener('loadedmetadata', updateDuration)
      audio.removeEventListener('durationchange', updateDuration)
      audio.removeEventListener('play', handlePlay)
      audio.removeEventListener('pause', handlePause)
      audio.removeEventListener('ended', handleEnded)
    }
  }, [src])

  function togglePlayback() {
    const audio = audioRef.current
    if (!audio) return
    if (!audio.paused) {
      audio.pause()
      return
    }
    if (Number.isFinite(audio.duration) && audio.currentTime >= audio.duration) audio.currentTime = 0
    void audio.play().catch((reason: unknown) => {
      console.error('Could not play this voice message:', reason)
      setIsPlaying(false)
    })
  }

  function seekAudio(event: ChangeEvent<HTMLInputElement>) {
    const audio = audioRef.current
    if (!audio) return
    const nextTime = Number(event.target.value)
    audio.currentTime = nextTime
    setCurrentTime(nextTime)
  }

  const progress = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0
  const shownTime = isPlaying ? currentTime : duration

  return (
    <div className={`voice-player ${own ? 'voice-player-own' : 'voice-player-peer'}`}>
      <audio ref={audioRef} className="voice-player-audio" preload="metadata" src={src} aria-hidden="true" />
      <button type="button" className="voice-player-play" onClick={togglePlayback} aria-label={isPlaying ? 'Pause voice message' : 'Play voice message'}>
        {isPlaying ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
      </button>
      <div className="voice-player-main">
        <div className="voice-progress-track">
          <span style={{ width: `${progress}%` }} />
          <input
            type="range"
            min="0"
            max={duration || 0}
            step="0.1"
            value={Math.min(currentTime, duration)}
            onChange={seekAudio}
            disabled={!duration}
            aria-label="Seek voice message"
            aria-valuetext={`${formatDuration(Math.floor(currentTime))} of ${formatDuration(Math.floor(duration))}`}
          />
        </div>
        <span className="voice-player-time">{formatDuration(Math.floor(shownTime))}</span>
      </div>
    </div>
  )
}

function visibleName(profile: Profile) {
  return profile.hide_phone ? `@${profile.ghost_id}` : profile.full_name
}

function parseExactContactLookup(value: string) {
  const query = value.trim()
  if (!query) return null
  if (query.startsWith('@')) {
    const username = query.slice(1).toLowerCase()
    return /^[a-z0-9_]{3,24}$/.test(username) ? { kind: 'username' as const, value: username } : null
  }
  if (/^\+?[\d\s().-]+$/.test(query)) {
    const phone = query.replace(/\D/g, '')
    return phone.length >= 7 && phone.length <= 15 ? { kind: 'phone' as const, value: phone } : null
  }
  const username = query.toLowerCase()
  return /^[a-z0-9_]{3,24}$/.test(username) ? { kind: 'username' as const, value: username } : null
}

function getErrorMessage(reason: unknown, fallback: string) {
  if (reason instanceof Error) return reason.message
  if (reason && typeof reason === 'object' && 'message' in reason && typeof reason.message === 'string') {
    return reason.message
  }
  return fallback
}

const KOTHA_CACHE_KEY = 'kotha_offline_cache_v1'

function readLocalCache(): { profile: Profile | null; threads: Thread[]; tab: Tab } | null {
  try {
    const raw = localStorage.getItem(KOTHA_CACHE_KEY)
    if (!raw) return null
    return JSON.parse(raw) as { profile: Profile | null; threads: Thread[]; tab: Tab }
  } catch (err) {
    console.warn('[Kotha Cache] Could not read localStorage cache:', err)
    return null
  }
}

function saveLocalCache(data: { profile: Profile | null; threads: Thread[]; tab: Tab }) {
  try {
    localStorage.setItem(KOTHA_CACHE_KEY, JSON.stringify(data))
  } catch (err) {
    console.warn('[Kotha Cache] Could not save localStorage cache:', err)
  }
}

  const cachedData = useMemo(() => readLocalCache(), [])

export default function App() {
  const [screen, setScreen] = useState<Screen>(
    cachedData?.profile?.full_name ? 'app' : cachedData?.profile ? 'setup' : savedProfileComplete ? 'app' : seedDemo.currentProfile ? 'setup' : 'login'
  )
  const [tab, setTab] = useState<Tab>(cachedData?.tab ?? 'Home')
  const [profile, setProfile] = useState<Profile | null>(cachedData?.profile ?? seedDemo.currentProfile)
  const [threads, setThreads] = useState<Thread[]>(cachedData?.threads ?? seedDemo.threads)
  const [contacts, setContacts] = useState<Profile[]>(seedDemo.profiles)
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null)
  const [demoMode, setDemoMode] = useState(!isSupabaseConfigured || Boolean(cachedData?.profile) || Boolean(seedDemo.currentProfile))

  const [demoData, setDemoData] = useState<DemoData>(seedDemo)
  const [screen, setScreen] = useState<Screen>(savedProfileComplete ? 'app' : seedDemo.currentProfile ? 'setup' : 'login')
  const [tab, setTab] = useState<Tab>('Home')
  const [profile, setProfile] = useState<Profile | null>(seedDemo.currentProfile)
  const [threads, setThreads] = useState<Thread[]>(seedDemo.threads)
  const [contacts, setContacts] = useState<Profile[]>(seedDemo.profiles)
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null)
  const [demoMode, setDemoMode] = useState(!isSupabaseConfigured || Boolean(seedDemo.currentProfile))
  const [country, setCountry] = useState<Country>('IN')
  const [phone, setPhone] = useState('')
  const [otp, setOtp] = useState('')
  const [pendingPhone, setPendingPhone] = useState('')
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login')
  const [loginMode, setLoginMode] = useState<'email' | 'phone'>('email')
  const [loginEmail, setLoginEmail] = useState('')
  const [loginPassword, setLoginPassword] = useState('')
  const [showLoginPassword, setShowLoginPassword] = useState(false)
  const [signupFirstName, setSignupFirstName] = useState('')
  const [signupLastName, setSignupLastName] = useState('')
  const [signupEmail, setSignupEmail] = useState('')
  const [signupPassword, setSignupPassword] = useState('')
  const [signupConfirmPassword, setSignupConfirmPassword] = useState('')
  const [signupGender, setSignupGender] = useState<'Male' | 'Female' | 'Other' | ''>('')
  const [signupIsAdult, setSignupIsAdult] = useState<boolean | null>(null)
  const [showSignupPassword, setShowSignupPassword] = useState(false)
  const [showSignupConfirmPassword, setShowSignupConfirmPassword] = useState(false)
  const [signupEmailError, setSignupEmailError] = useState('')
  const [signupConfirmation, setSignupConfirmation] = useState('')
  const [resendSeconds, setResendSeconds] = useState(0)
  const [displayName, setDisplayName] = useState(seedDemo.currentProfile?.full_name ?? '')
  const [ghostId, setGhostId] = useState(seedDemo.currentProfile?.ghost_id ?? '')
  const [avatarUrl, setAvatarUrl] = useState<string | null>(seedDemo.currentProfile?.avatar_url ?? null)
  const [search, setSearch] = useState('')
  const [threadSearch, setThreadSearch] = useState('')
  const [newChatSearch, setNewChatSearch] = useState('')
  const [topSearchResult, setTopSearchResult] = useState<Profile | null>(null)
  const [newChatSearchResult, setNewChatSearchResult] = useState<Profile | null>(null)
  const [topSearchBusy, setTopSearchBusy] = useState(false)
  const [newChatSearchBusy, setNewChatSearchBusy] = useState(false)
  const [topSearchError, setTopSearchError] = useState('')
  const [newChatSearchError, setNewChatSearchError] = useState('')
  const [messageText, setMessageText] = useState('')
  const [vanishMode, setVanishMode] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [notificationPermission, setNotificationPermission] = useState<NotificationPermission | 'unsupported'>(
    () => typeof Notification === 'undefined' ? 'unsupported' : Notification.permission,
  )
  const [audioUnlocked, setAudioUnlocked] = useState(false)
  const [incomingMessageBanner, setIncomingMessageBanner] = useState<IncomingMessageBanner | null>(null)
  const [showNewChat, setShowNewChat] = useState(false)
  const [showChatMenu, setShowChatMenu] = useState(false)
  const [showActiveChatMenu, setShowActiveChatMenu] = useState(false)
  const [showPeerProfile, setShowPeerProfile] = useState(false)
  const [showMediaPanel, setShowMediaPanel] = useState(false)
  const [showWallpaperPicker, setShowWallpaperPicker] = useState(false)
  const [chatSearchOpen, setChatSearchOpen] = useState(false)
  const [chatSearchQuery, setChatSearchQuery] = useState('')
  const [mutedConversationIds, setMutedConversationIds] = useState<string[]>([])
  const [chatWallpapers, setChatWallpapers] = useState<Record<string, ChatWallpaper>>({})
  const [fullscreenMedia, setFullscreenMedia] = useState<{ kind: 'image' | 'video'; src: string } | null>(null)
  const [showCallOptions, setShowCallOptions] = useState(false)
  const [callMinimized, setCallMinimized] = useState(false)
  const [callElapsed, setCallElapsed] = useState(0)
  const [callStartedAt, setCallStartedAt] = useState<number | null>(null)
  const [speakerOn, setSpeakerOn] = useState(true)
  const [showEmojiPicker, setShowEmojiPicker] = useState(false)
  const [startingPhoneCall, setStartingPhoneCall] = useState(false)
  const [sendingVoiceMessage, setSendingVoiceMessage] = useState(false)
  const [feedPosts, setFeedPosts] = useState<FeedPost[]>([])
  const [feedLoaded, setFeedLoaded] = useState(false)
  const [feedLoading, setFeedLoading] = useState(false)
  const [followingIds, setFollowingIds] = useState<string[]>([])
  const [followsLoaded, setFollowsLoaded] = useState(false)
  const [followStats, setFollowStats] = useState<Record<string, FollowStats>>({})
  const [followBusyId, setFollowBusyId] = useState<string | null>(null)
  const [viewedProfile, setViewedProfile] = useState<Profile | null>(null)
  const [showProfileSettings, setShowProfileSettings] = useState(false)
  const [profilePosts, setProfilePosts] = useState<FeedPost[]>([])
  const [profilePostsLoading, setProfilePostsLoading] = useState(false)
  const [feedPostText, setFeedPostText] = useState('')
  const [feedImageFile, setFeedImageFile] = useState<File | null>(null)
  const [feedImagePreview, setFeedImagePreview] = useState<string | null>(null)
  const [feedPosting, setFeedPosting] = useState(false)
  const [feedComments, setFeedComments] = useState<Record<string, FeedComment[]>>({})
  const [openFeedComments, setOpenFeedComments] = useState<string | null>(null)
  const [feedCommentText, setFeedCommentText] = useState('')
  const [feedCommentBusy, setFeedCommentBusy] = useState(false)
  const [feedActionBusy, setFeedActionBusy] = useState<string | null>(null)
  const [confessions, setConfessions] = useState<ConfessionFeedItem[]>([])
  const [confessionsLoading, setConfessionsLoading] = useState(false)
  const [confessionCategory, setConfessionCategory] = useState<ConfessionCategory>('confession')
  const [confessionContent, setConfessionContent] = useState('')
  const [confessionAnonymous, setConfessionAnonymous] = useState(true)
  const [confessionPosting, setConfessionPosting] = useState(false)
  const [confessionComments, setConfessionComments] = useState<Record<string, ConfessionComment[]>>({})
  const [openConfessionComments, setOpenConfessionComments] = useState<string | null>(null)
  const [confessionCommentText, setConfessionCommentText] = useState('')
  const [confessionCommentBusy, setConfessionCommentBusy] = useState(false)
  const [confessionStarBusy, setConfessionStarBusy] = useState<string | null>(null)
  const [showSecretCrushModal, setShowSecretCrushModal] = useState(false)
  const [secretCrushUsername, setSecretCrushUsername] = useState('')
  const [secretCrushBusy, setSecretCrushBusy] = useState(false)
  const [secretCrushMatch, setSecretCrushMatch] = useState<boolean | null>(null)
  const [peerTyping, setPeerTyping] = useState(false)
  const typingChannel = useRef<RealtimeChannel | null>(null)
  const typingStopTimer = useRef<number | null>(null)
  const imageInput = useRef<HTMLInputElement>(null)
  const feedImageInput = useRef<HTMLInputElement>(null)
  const profilePostsRequest = useRef(0)
  const profilePostsOwner = useRef<string | null>(null)
  const avatarInput = useRef<HTMLInputElement>(null)
  const otpInput = useRef<HTMLInputElement>(null)
  const chatMenuRef = useRef<HTMLDivElement>(null)
  const chatMenuTriggerRef = useRef<HTMLButtonElement>(null)
  const activeChatMenuRef = useRef<HTMLDivElement>(null)
  const activeChatMenuTriggerRef = useRef<HTMLButtonElement>(null)
  const chatSearchInputRef = useRef<HTMLInputElement>(null)
  const topSearchTimer = useRef<number | null>(null)
  const newChatSearchTimer = useRef<number | null>(null)
  const topSearchRequest = useRef(0)
  const newChatSearchRequest = useRef(0)
  const chatEnd = useRef<HTMLDivElement>(null)
  const localVideo = useRef<HTMLVideoElement>(null)
  const miniLocalVideo = useRef<HTMLVideoElement>(null)
  const miniRemoteVideo = useRef<HTMLVideoElement>(null)
  const audioContextRef = useRef<AudioContext | null>(null)
  const audioUnlockedRef = useRef(false)
  const activeThreadIdRef = useRef(activeThreadId)
  const threadsRef = useRef(threads)
  const openThreadRef = useRef<(peer: Profile) => Promise<void>>(async () => undefined)
  const pendingNotificationConversationId = useRef<string | null>(null)
  const mutedConversationIdsRef = useRef(mutedConversationIds)
  const seenIncomingMessageIds = useRef(new Set<string>())
  const emojiPressTimer = useRef<number | null>(null)
  const longPressTriggered = useRef(false)
  const authUserId = useRef<string | null>(null)
  const realMode = Boolean(supabase && !demoMode)
  const activeProfile = viewedProfile && viewedProfile.id !== profile?.id ? viewedProfile : profile

  const activeThread = threads.find((thread) => thread.id === activeThreadId) ?? null
  const followProfileTarget = showPeerProfile && activeThread
    ? activeThread.peer
    : tab === 'Profile'
      ? activeProfile
      : null
  const unreadTotal = threads.reduce((total, thread) => total + (thread.unreadCount ?? 0), 0)
  activeThreadIdRef.current = activeThreadId
  threadsRef.current = threads
  openThreadRef.current = openThread
  mutedConversationIdsRef.current = mutedConversationIds
  const visibleMessages = activeThread?.messages.filter((item) => {
    const query = chatSearchQuery.trim().toLowerCase()
    return !query || item.content?.toLowerCase().includes(query)
  }) ?? []
  const sharedItems = activeThread?.messages.filter((item) =>
    Boolean(item.image_url || item.video_url || item.audio_url || (item.content && /https?:\/\/\S+/i.test(item.content)))) ?? []

  const unlockAudio = useCallback(async () => {
    if (typeof window === 'undefined' || !window.AudioContext) return
    let context = audioContextRef.current
    if (!context || context.state === 'closed') {
      context = new window.AudioContext()
      audioContextRef.current = context
    }
    if (context.state === 'running') {
      if (!audioUnlockedRef.current) {
        audioUnlockedRef.current = true
        setAudioUnlocked(true)
      }
      return
    }
    await context.resume()
    audioUnlockedRef.current = audioContextIsRunning(context)
    setAudioUnlocked(audioUnlockedRef.current)
  }, [])

  const playNotificationTone = useCallback((kind: 'message' | 'call') => {
    const context = audioContextRef.current
    if (!context || context.state !== 'running') return
    const notes = kind === 'call'
      ? [{ frequency: 660, offset: 0 }, { frequency: 880, offset: 0.2 }, { frequency: 660, offset: 0.4 }]
      : [{ frequency: 740, offset: 0 }, { frequency: 988, offset: 0.13 }]
    const duration = kind === 'call' ? 0.19 : 0.28
    const startAt = context.currentTime
    notes.forEach(({ frequency, offset }) => {
      const oscillator = context.createOscillator()
      const gain = context.createGain()
      const start = startAt + offset
      oscillator.type = 'sine'
      oscillator.frequency.setValueAtTime(frequency, start)
      gain.gain.setValueAtTime(0.0001, start)
      gain.gain.exponentialRampToValueAtTime(kind === 'call' ? 0.045 : 0.055, start + 0.025)
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration)
      oscillator.connect(gain)
      gain.connect(context.destination)
      oscillator.start(start)
      oscillator.stop(start + duration + 0.02)
    })
  }, [])

  const notifyInBackground = useCallback(async (title: string, body: string, conversationId: string, tag: string) => {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted' || !document.hidden) return
    const options: NotificationOptions = {
      body,
      icon: '/kotha-logo.jpg',
      tag,
      data: { conversationId },
    }
    if ('serviceWorker' in navigator) {
      try {
        const registration = await navigator.serviceWorker.getRegistration()
        if (registration) {
          await registration.showNotification(title, options)
          return
        }
      } catch (reason) {
        console.warn('Kotha could not display a service-worker notification; using the browser notification instead.', reason)
      }
    }
    try {
      const notification = new Notification(title, options)
      notification.onclick = () => {
        notification.close()
        window.focus()
        window.dispatchEvent(new CustomEvent('kotha-open-chat', { detail: { conversationId } }))
      }
    } catch (reason) {
      console.warn('Kotha could not display a browser notification.', reason)
    }
  }, [])

  useEffect(() => {
    const handleFirstInteraction = () => {
      void unlockAudio().catch((reason: unknown) => console.warn('Kotha could not unlock notification audio.', reason))
    }
    document.addEventListener('pointerdown', handleFirstInteraction, { passive: true })
    return () => document.removeEventListener('pointerdown', handleFirstInteraction)
  }, [unlockAudio])

  useEffect(() => () => {
    const context = audioContextRef.current
    if (context && context.state !== 'closed') void context.close()
  }, [])

  useEffect(() => {
    document.title = unreadTotal > 0 ? `(${unreadTotal > 99 ? '99+' : unreadTotal}) Kotha` : 'Kotha'
  }, [unreadTotal])

  useEffect(() => {
    if (!incomingMessageBanner) return
    const timer = window.setTimeout(() => setIncomingMessageBanner(null), 6500)
    return () => window.clearTimeout(timer)
  }, [incomingMessageBanner?.id])

  useEffect(() => {
    if (!showChatMenu) return

    function handleOutsideClick(event: globalThis.MouseEvent) {
      if (!chatMenuRef.current?.contains(event.target as Node)) setShowChatMenu(false)
    }

    function handleEscape(event: globalThis.KeyboardEvent) {
      if (event.key !== 'Escape') return
      setShowChatMenu(false)
      chatMenuTriggerRef.current?.focus()
    }

    document.addEventListener('mousedown', handleOutsideClick)
    document.addEventListener('keydown', handleEscape)
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick)
      document.removeEventListener('keydown', handleEscape)
    }
  }, [showChatMenu])

  useEffect(() => {
    if (!showActiveChatMenu) return

    function handleOutsideClick(event: globalThis.PointerEvent) {
      if (!activeChatMenuRef.current?.contains(event.target as Node)) setShowActiveChatMenu(false)
    }

    function handleEscape(event: globalThis.KeyboardEvent) {
      if (event.key !== 'Escape') return
      setShowActiveChatMenu(false)
      activeChatMenuTriggerRef.current?.focus()
    }

    document.addEventListener('pointerdown', handleOutsideClick)
    document.addEventListener('keydown', handleEscape)
    return () => {
      document.removeEventListener('pointerdown', handleOutsideClick)
      document.removeEventListener('keydown', handleEscape)
    }
  }, [showActiveChatMenu])

  useEffect(() => {
    if (chatSearchOpen) chatSearchInputRef.current?.focus()
  }, [chatSearchOpen])

  useEffect(() => {
    if (!fullscreenMedia) return
    function handleEscape(event: globalThis.KeyboardEvent) {
      if (event.key === 'Escape') setFullscreenMedia(null)
    }
    document.addEventListener('keydown', handleEscape)
    return () => document.removeEventListener('keydown', handleEscape)
  }, [fullscreenMedia])

  const filteredThreads = useMemo(() => threads
    .map((thread) => ({
      thread,
      latestMessage: thread.messages.reduce<Message | undefined>((latest, message) =>
        !latest || (Date.parse(message.created_at) || 0) > (Date.parse(latest.created_at) || 0) ? message : latest, undefined),
    }))
    .filter(({ thread, latestMessage }) => {
      const query = threadSearch.toLowerCase().trim()
      return !query || thread.peer.full_name.toLowerCase().includes(query) || thread.peer.ghost_id.toLowerCase().includes(query) ||
        latestMessage?.content?.toLowerCase().includes(query)
    })
    .sort((left, right) => {
      const leftTime = Date.parse(left.latestMessage?.created_at ?? '') || 0
      const rightTime = Date.parse(right.latestMessage?.created_at ?? '') || 0
      return rightTime - leftTime
    }), [threads, threadSearch])
  const moodThreads = useMemo(() => {
    const seenPeers = new Set<string>()
    return threads.filter(({ peer }) => {
      if (!peer.id || peer.id === profile?.id || seenPeers.has(peer.id)) return false
      seenPeers.add(peer.id)
      return true
    })
  }, [threads, profile?.id])

  const setErrorMessage = (reason: unknown, fallback: string) => {
    setError(reason instanceof Error ? reason.message : fallback)
  }
  const refreshFeed = useCallback(async () => {
    if (!supabase || !realMode || !profile) {
      setFeedPosts([])
      setFeedLoaded(false)
      setFeedLoading(false)
      setFollowingIds([])
      setFollowsLoaded(false)
      return
    }
    const client = supabase

    setFeedLoading(true)
    try {
      const [{ data: postData, error: postError }, { data: followData, error: followError }] = await Promise.all([
        client.rpc('latest_followed_feed_posts'),
        client.from('follows').select('following_id').eq('follower_id', profile.id),
      ])
      if (postError) throw postError
      if (followError) throw followError
      const nextFollowingIds = (followData ?? []).map((follow) => follow.following_id)
      setFollowingIds(nextFollowingIds)
      setFollowsLoaded(true)

      const newestByAuthor = new Map<string, FeedPostRow>()
      for (const post of (postData ?? []) as FeedPostRow[]) {
        const current = newestByAuthor.get(post.user_id)
        if (!current || post.created_at > current.created_at) newestByAuthor.set(post.user_id, post)
      }
      const posts = [...newestByAuthor.values()].sort((left, right) =>
        right.created_at.localeCompare(left.created_at) || right.id.localeCompare(left.id))
      if (!posts.length) {
        setFeedPosts([])
        setFeedLoaded(true)
        return
      }

      const postIds = posts.map((post) => post.id)
      const sharedIds = [...new Set(posts.flatMap((post) => post.shared_from_post_id ? [post.shared_from_post_id] : []))]
      const [{ data: stars, error: starsError }, { data: originals, error: originalsError }] = await Promise.all([
        supabase.from('post_stars').select('post_id,user_id').in('post_id', postIds),
        sharedIds.length
          ? supabase.from('posts').select('id,user_id').in('id', sharedIds)
          : Promise.resolve({ data: [], error: null }),
      ])
      if (starsError) throw starsError
      if (originalsError) throw originalsError

      const profileIds = [...new Set([
        ...posts.map((post) => post.user_id),
        ...((originals ?? []) as { id: string; user_id: string }[]).map((post) => post.user_id),
      ])]
      const { data: profiles, error: profilesError } = await supabase
        .from('profiles')
        .select('id,ghost_id,full_name,avatar_url,mood,hide_phone,default_silent,default_vanish')
        .in('id', profileIds)
      if (profilesError) throw profilesError
      const profileMap = new Map((profiles ?? []).map((item) => [item.id, item as Profile]))
      const originalAuthorIds = new Map(((originals ?? []) as { id: string; user_id: string }[]).map((post) => [post.id, post.user_id]))
      const starRows = (stars ?? []) as { post_id: string; user_id: string }[]

      const mappedPosts = await Promise.all(posts.map(async (post): Promise<FeedPost> => {
        const author = profileMap.get(post.user_id)
        if (!author) throw new Error('A feed post author could not be found.')
        const sharedAuthorId = post.shared_from_post_id ? originalAuthorIds.get(post.shared_from_post_id) : undefined
        const sharedFromAuthor = sharedAuthorId ? profileMap.get(sharedAuthorId) ?? null : null
        let imageSrc: string | null = null
        if (post.image_url) {
          if (/^https?:\/\//i.test(post.image_url)) {
            imageSrc = post.image_url
          } else {
            const { data, error: imageError } = await client.storage.from('post-images').createSignedUrl(post.image_url, 3600)
            if (imageError) throw imageError
            imageSrc = data.signedUrl
          }
        }
        const postStars = starRows.filter((star) => star.post_id === post.id)
        return {
          ...post,
          author,
          sharedFromAuthor,
          image_src: imageSrc,
          starCount: postStars.length,
          starredByMe: postStars.some((star) => star.user_id === profile.id),
        }
      }))
      setFeedPosts(mappedPosts)
      setFeedLoaded(true)
    } catch (reason) {
      setErrorMessage(reason, 'Could not load the feed.')
    } finally {
      setFeedLoading(false)
    }
  }, [profile?.id, realMode])

  const refreshFollowStats = useCallback(async (targetId: string) => {
    if (!supabase || !realMode) {
      setFollowStats((current) => ({ ...current, [targetId]: { followers: 0, following: 0 } }))
      return
    }

    const [followersResult, followingResult] = await Promise.all([
      supabase.from('follows').select('follower_id', { count: 'exact', head: true }).eq('following_id', targetId),
      supabase.from('follows').select('following_id', { count: 'exact', head: true }).eq('follower_id', targetId),
    ])
    if (followersResult.error) throw followersResult.error
    if (followingResult.error) throw followingResult.error
    setFollowStats((current) => ({
      ...current,
      [targetId]: {
        followers: followersResult.count ?? 0,
        following: followingResult.count ?? 0,
      },
    }))
  }, [realMode])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 3000)
    return () => window.clearTimeout(timer)
  }, [notice])

  const refreshProfilePosts = useCallback(async (target: Profile | null) => {
    const requestId = ++profilePostsRequest.current
    if (!target || !supabase || !realMode) {
      profilePostsOwner.current = null
      setProfilePosts([])
      setProfilePostsLoading(false)
      return
    }

    const client = supabase
    const pageSize = 500
    if (profilePostsOwner.current !== target.id) {
      profilePostsOwner.current = target.id
      setProfilePosts([])
    }
    setProfilePostsLoading(true)
    try {
      const postRows: FeedPostRow[] = []
      for (let offset = 0; ; offset += pageSize) {
        const { data, error: postError } = await client
          .from('posts')
          .select('id,user_id,content,image_url,shares_count,shared_from_post_id,created_at')
          .eq('user_id', target.id)
          .order('created_at', { ascending: false })
          .range(offset, offset + pageSize - 1)
        if (postError) throw postError
        const page = (data ?? []) as FeedPostRow[]
        postRows.push(...page)
        if (page.length < pageSize) break
      }

      if (!postRows.length) {
        if (requestId === profilePostsRequest.current) setProfilePosts([])
        return
      }

      const sourcePostIds = [...new Set(postRows.flatMap((post) => post.shared_from_post_id ? [post.shared_from_post_id] : []))]
      const sourceRows: { id: string; user_id: string }[] = []
      for (let offset = 0; offset < sourcePostIds.length; offset += pageSize) {
        const { data, error: sourceError } = await client
          .from('posts')
          .select('id,user_id')
          .in('id', sourcePostIds.slice(offset, offset + pageSize))
        if (sourceError) throw sourceError
        sourceRows.push(...(data ?? []) as { id: string; user_id: string }[])
      }

      const profileIds = [...new Set([
        target.id,
        ...sourceRows.map((post) => post.user_id),
      ])]
      const profileRows: Profile[] = []
      for (let offset = 0; offset < profileIds.length; offset += pageSize) {
        const { data, error: profilesError } = await client
          .from('profiles')
          .select('id,ghost_id,full_name,avatar_url,mood,hide_phone,default_silent,default_vanish')
          .in('id', profileIds.slice(offset, offset + pageSize))
        if (profilesError) throw profilesError
        profileRows.push(...(data ?? []) as Profile[])
      }
      const profileMap = new Map(profileRows.map((item) => [item.id, item]))
      const sourceAuthors = new Map(sourceRows.map((post) => [post.id, post.user_id]))

      const starRows: { post_id: string; user_id: string }[] = []
      const postIds = postRows.map((post) => post.id)
      for (let offset = 0; offset < postIds.length; offset += pageSize) {
        const { data, error: starsError } = await client
          .from('post_stars')
          .select('post_id,user_id')
          .in('post_id', postIds.slice(offset, offset + pageSize))
        if (starsError) throw starsError
        starRows.push(...(data ?? []) as { post_id: string; user_id: string }[])
      }
      const starsByPost = new Map<string, { post_id: string; user_id: string }[]>()
      starRows.forEach((star) => starsByPost.set(star.post_id, [...(starsByPost.get(star.post_id) ?? []), star]))

      const mappedPosts = await Promise.all(postRows.map(async (post): Promise<FeedPost> => {
        const author = profileMap.get(post.user_id)
        if (!author) throw new Error('A profile post author could not be found.')
        const sourceAuthorId = post.shared_from_post_id ? sourceAuthors.get(post.shared_from_post_id) : undefined
        let imageSrc: string | null = null
        if (post.image_url) {
          if (/^https?:\/\//i.test(post.image_url)) {
            imageSrc = post.image_url
          } else {
            const { data, error: imageError } = await client.storage.from('post-images').createSignedUrl(post.image_url, 3600)
            if (imageError) throw imageError
            imageSrc = data.signedUrl
          }
        }
        const postStars = starsByPost.get(post.id) ?? []
        return {
          ...post,
          author,
          sharedFromAuthor: sourceAuthorId ? profileMap.get(sourceAuthorId) ?? null : null,
          image_src: imageSrc,
          starCount: postStars.length,
          starredByMe: postStars.some((star) => star.user_id === profile?.id),
        }
      }))
      if (requestId === profilePostsRequest.current) setProfilePosts(mappedPosts)
    } catch (reason) {
      if (requestId === profilePostsRequest.current) setErrorMessage(reason, 'Could not load this profile’s posts.')
    } finally {
      if (requestId === profilePostsRequest.current) setProfilePostsLoading(false)
    }
  }, [profile?.id, realMode])

  const loadFeedComments = useCallback(async (postId: string) => {
    if (!supabase) return
    const { data: commentData, error: commentsError } = await supabase
      .from('post_comments')
      .select('id,post_id,user_id,content,created_at')
      .eq('post_id', postId)
      .order('created_at', { ascending: true })
    if (commentsError) {
      setErrorMessage(commentsError, 'Could not load post comments.')
      return
    }
    const comments = commentData ?? []
    if (!comments.length) {
      setFeedComments((current) => ({ ...current, [postId]: [] }))
      return
    }
    const authorIds = [...new Set(comments.map((comment) => comment.user_id))]
    const { data: profiles, error: profilesError } = await supabase
      .from('profiles')
      .select('id,ghost_id,full_name,avatar_url,mood,hide_phone,default_silent,default_vanish')
      .in('id', authorIds)
    if (profilesError) {
      setErrorMessage(profilesError, 'Could not load comment authors.')
      return
    }
    const profileMap = new Map((profiles ?? []).map((item) => [item.id, item as Profile]))
    const mappedComments = comments.flatMap((comment): FeedComment[] => {
      const author = profileMap.get(comment.user_id)
      return author ? [{ ...comment, author }] : []
    })
    setFeedComments((current) => ({ ...current, [postId]: mappedComments }))
  }, [])

  const refreshConfessions = useCallback(async () => {
    if (!supabase || !realMode || !profile) {
      setConfessions([])
      setConfessionsLoading(false)
      return
    }
    setConfessionsLoading(true)
    try {
      const { data, error: confessionError } = await supabase
        .from('confession_feed')
        .select('id,category,content,is_anonymous,created_at,author_handle,star_count,is_starred')
        .order('created_at', { ascending: false })
      if (confessionError) throw confessionError
      setConfessions((data ?? []) as ConfessionFeedItem[])
    } catch (reason) {
      setErrorMessage(reason, 'Could not load Crush & Confession.')
    } finally {
      setConfessionsLoading(false)
    }
  }, [profile?.id, realMode])

  const loadConfessionComments = useCallback(async (confessionId: string) => {
    if (!supabase) return
    const { data, error: commentsError } = await supabase
      .from('confession_comments')
      .select('id,confession_id,user_id,content,created_at')
      .eq('confession_id', confessionId)
      .order('created_at', { ascending: true })
      .limit(100)
    if (commentsError) {
      setErrorMessage(commentsError, 'Could not load confession comments.')
      return
    }
    const comments = data ?? []
    if (!comments.length) {
      setConfessionComments((current) => ({ ...current, [confessionId]: [] }))
      return
    }
    const authorIds = [...new Set(comments.map((comment) => comment.user_id))]
    const { data: profiles, error: profilesError } = await supabase
      .from('profiles')
      .select('id,ghost_id,full_name,avatar_url,mood,hide_phone,default_silent,default_vanish')
      .in('id', authorIds)
    if (profilesError) {
      setErrorMessage(profilesError, 'Could not load confession comment authors.')
      return
    }
    const profileMap = new Map((profiles ?? []).map((item) => [item.id, item as Profile]))
    const mappedComments = comments.flatMap((comment): ConfessionComment[] => {
      const author = profileMap.get(comment.user_id)
      return author ? [{ ...comment, author }] : []
    })
    setConfessionComments((current) => ({ ...current, [confessionId]: mappedComments }))
  }, [])

  useEffect(() => {
    void refreshFeed()
  }, [refreshFeed])

  useEffect(() => {
    if (!realMode || !profile || !supabase) {
      setFollowingIds([])
      setFollowsLoaded(true)
      return
    }

    let active = true
    setFollowsLoaded(false)
    void (async () => {
      try {
        const { data, error: followError } = await supabase.from('follows').select('following_id').eq('follower_id', profile.id)
        if (!active) return
        if (followError) throw followError
        setFollowingIds((data ?? []).map((follow) => follow.following_id))
        setFollowsLoaded(true)
      } catch (reason) {
        if (!active) return
        setErrorMessage(reason, 'Could not load your following list.')
        setFollowsLoaded(true)
      }
    })()
    return () => { active = false }
  }, [profile?.id, realMode])

  useEffect(() => {
    if (!followProfileTarget) return
    void refreshFollowStats(followProfileTarget.id).catch((reason: unknown) =>
      setErrorMessage(reason, 'Could not load follower and following counts.'))
  }, [followProfileTarget?.id, refreshFollowStats])

  useEffect(() => {
    void refreshConfessions()
  }, [refreshConfessions])

  useEffect(() => {
    if (!realMode || !profile || !supabase) return
    const client = supabase
    const channel = client.channel('crush-confessions', { config: { private: true } })
    const refresh = () => {
      void refreshConfessions()
      if (openConfessionComments) void loadConfessionComments(openConfessionComments)
    }
    channel
      .on('broadcast', { event: 'confession_changed' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'confession_stars' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'confession_comments' }, refresh)
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setError('Crush & Confession live updates could not be established.')
        }
      })
    return () => { void client.removeChannel(channel) }
  }, [realMode, profile?.id, openConfessionComments, refreshConfessions, loadConfessionComments])

  useEffect(() => {
    if (!realMode || !profile || !supabase) return
    const client = supabase
    const channel = client.channel(`kotha-feed-${profile.id}`)
    const refresh = () => {
      void refreshFeed()
      if (openFeedComments) void loadFeedComments(openFeedComments)
    }
    channel
      .on('postgres_changes', { event: '*', schema: 'public', table: 'posts' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'post_stars' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'post_comments' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'follows', filter: `follower_id=eq.${profile.id}` }, refresh)
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setError('Feed realtime updates could not be established.')
        }
      })
    return () => { void client.removeChannel(channel) }
  }, [realMode, profile?.id, openFeedComments, refreshFeed, loadFeedComments])

  useEffect(() => {
    if (tab !== 'Profile' || showProfileSettings) return
    void refreshProfilePosts(activeProfile)
  }, [tab, showProfileSettings, activeProfile?.id, refreshProfilePosts])

  useEffect(() => {
    if (!realMode || !activeProfile || tab !== 'Profile' || showProfileSettings || !supabase) return
    const client = supabase
    const channel = client.channel(`kotha-profile-posts-${activeProfile.id}`)
    const refresh = () => {
      void refreshProfilePosts(activeProfile)
      if (openFeedComments) void loadFeedComments(openFeedComments)
    }
    channel
      .on('postgres_changes', { event: '*', schema: 'public', table: 'posts' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'post_stars' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'post_comments' }, refresh)
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setError('Profile timeline realtime updates could not be established.')
        }
      })
    return () => { void client.removeChannel(channel) }
  }, [realMode, activeProfile?.id, tab, showProfileSettings, openFeedComments, refreshProfilePosts, loadFeedComments])

  useEffect(() => {
    if (!feedImagePreview) return
    return () => URL.revokeObjectURL(feedImagePreview)
  }, [feedImagePreview])

  useEffect(() => {
    if (window.location.hash.startsWith('#feed/')) setTab('Feed')
  }, [])

  useEffect(() => {
    if (tab !== 'Feed' || !feedPosts.length || !window.location.hash.startsWith('#feed/')) return
    const postId = window.location.hash.slice('#feed/'.length)
    document.getElementById(`feed-post-${postId}`)?.scrollIntoView({ block: 'center' })
  }, [tab, feedPosts])

  function chooseFeedImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
      setError('Choose a JPG, PNG, WebP, or GIF image.')
      return
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('Feed images must be smaller than 5 MB.')
      return
    }
    setError('')
    setFeedImageFile(file)
    setFeedImagePreview(URL.createObjectURL(file))
  }

  async function publishFeedPost(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase || !realMode || !profile || (!feedPostText.trim() && !feedImageFile) || feedPosting) return
    setError('')
    setFeedPosting(true)
    let uploadedPath: string | null = null
    try {
      if (feedImageFile) {
        const extension: Record<string, string> = {
          'image/jpeg': 'jpg',
          'image/png': 'png',
          'image/webp': 'webp',
          'image/gif': 'gif',
        }
        const path = `${profile.id}/${createUuid()}.${extension[feedImageFile.type]}`
        const { error: uploadError } = await supabase.storage
          .from('post-images')
          .upload(path, feedImageFile, { contentType: feedImageFile.type })
        if (uploadError) throw uploadError
        uploadedPath = path
      }

      const { error: postError } = await supabase.from('posts').insert({
        user_id: profile.id,
        content: feedPostText.trim() || null,
        image_url: uploadedPath,
      })
      if (postError) throw postError

      setFeedPostText('')
      setFeedImageFile(null)
      setFeedImagePreview(null)
      setNotice('Posted to your feed.')
      void refreshFeed()
    } catch (reason) {
      if (uploadedPath) {
        const { error: cleanupError } = await supabase.storage.from('post-images').remove([uploadedPath])
        if (cleanupError) console.warn('Could not remove an unsent feed image.', cleanupError)
      }
      setErrorMessage(reason, 'Your post could not be published.')
    } finally {
      setFeedPosting(false)
    }
  }

  async function togglePostStar(post: FeedPost) {
    if (!supabase || !profile || feedActionBusy) return
    setFeedActionBusy(post.id)
    setError('')
    try {
      const result = post.starredByMe
        ? await supabase.from('post_stars').delete().eq('post_id', post.id).eq('user_id', profile.id)
        : await supabase.from('post_stars').insert({ post_id: post.id, user_id: profile.id })
      if (result.error) throw result.error
      setFeedPosts((current) => current.map((item) => item.id === post.id
        ? { ...item, starredByMe: !post.starredByMe, starCount: Math.max(0, item.starCount + (post.starredByMe ? -1 : 1)) }
        : item))
      setProfilePosts((current) => current.map((item) => item.id === post.id
        ? { ...item, starredByMe: !post.starredByMe, starCount: Math.max(0, item.starCount + (post.starredByMe ? -1 : 1)) }
        : item))
    } catch (reason) {
      setErrorMessage(reason, 'Could not update your star.')
    } finally {
      setFeedActionBusy(null)
    }
  }

  async function quickSharePost(post: FeedPost) {
    if (!supabase || feedActionBusy) return
    setFeedActionBusy(post.id)
    setError('')
    try {
      const { error: shareError } = await supabase.rpc('quick_share_post', { target_post_id: post.id })
      if (shareError) throw shareError
      setNotice('Shared to your feed!')
      void refreshFeed()
      if (tab === 'Profile') void refreshProfilePosts(activeProfile)
    } catch (reason) {
      setErrorMessage(reason, 'Could not share this post.')
    } finally {
      setFeedActionBusy(null)
    }
  }

  async function sharePostLink(post: FeedPost) {
    const url = `${window.location.origin}${window.location.pathname}#feed/${post.id}`
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Kotha feed post', text: post.content ?? 'A photo shared on Kotha', url })
      } else {
        await navigator.clipboard.writeText(url)
        setNotice('Post link copied.')
      }
    } catch (reason) {
      if (reason instanceof DOMException && reason.name === 'AbortError') return
      setErrorMessage(reason, 'Could not share or copy the post link.')
    }
  }

  async function toggleFeedComments(postId: string) {
    if (openFeedComments === postId) {
      setOpenFeedComments(null)
      setFeedCommentText('')
      return
    }
    setOpenFeedComments(postId)
    setFeedCommentText('')
    await loadFeedComments(postId)
  }

  async function addFeedComment(event: FormEvent<HTMLFormElement>, postId: string) {
    event.preventDefault()
    if (!supabase || !profile || !feedCommentText.trim() || feedCommentBusy) return
    setFeedCommentBusy(true)
    setError('')
    try {
      const { error: commentError } = await supabase.from('post_comments').insert({
        post_id: postId,
        user_id: profile.id,
        content: feedCommentText.trim(),
      })
      if (commentError) throw commentError
      setFeedCommentText('')
      await loadFeedComments(postId)
    } catch (reason) {
      setErrorMessage(reason, 'Could not add your comment.')
    } finally {
      setFeedCommentBusy(false)
    }
  }

  async function deleteProfilePost(post: FeedPost) {
    if (!supabase || !profile || post.user_id !== profile.id || feedActionBusy) return
    setFeedActionBusy(post.id)
    setError('')
    try {
      const { error: deleteError } = await supabase.from('posts').delete().eq('id', post.id).eq('user_id', profile.id)
      if (deleteError) throw deleteError
      setProfilePosts((current) => current.filter((item) => item.id !== post.id))
      setFeedPosts((current) => current.filter((item) => item.id !== post.id))
      setNotice('Post deleted.')
      void refreshFeed()
    } catch (reason) {
      setErrorMessage(reason, 'Could not delete this post.')
    } finally {
      setFeedActionBusy(null)
    }
  }

  function openUserProfile(target: Profile) {
    setViewedProfile(target)
    setShowProfileSettings(false)
    setActiveThreadId(null)
    setTab('Profile')
  }

  async function toggleFollow(target: Profile) {
    if (!supabase || !realMode || !profile || target.id === profile.id || followBusyId) return
    const alreadyFollowing = followingIds.includes(target.id)
    setFollowBusyId(target.id)
    setError('')
    try {
      const { error: followError } = alreadyFollowing
        ? await supabase.from('follows').delete().eq('follower_id', profile.id).eq('following_id', target.id)
        : await supabase.from('follows').insert({ follower_id: profile.id, following_id: target.id })
      if (followError) throw followError

      setFollowingIds((current) => alreadyFollowing
        ? current.filter((id) => id !== target.id)
        : current.includes(target.id) ? current : [...current, target.id])
      await Promise.all([refreshFollowStats(target.id), refreshFollowStats(profile.id)])
      void refreshFeed()
      setNotice(alreadyFollowing ? `You unfollowed ${visibleName(target)}.` : `You are now following ${visibleName(target)}.`)
    } catch (reason) {
      setErrorMessage(reason, 'Could not update this follow.')
    } finally {
      setFollowBusyId(null)
    }
  }

  async function submitConfession(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase || !realMode || !profile || !confessionContent.trim() || confessionPosting) return
    setConfessionPosting(true)
    setError('')
    try {
      const { error: insertError } = await supabase.from('confessions').insert({
        category: confessionCategory,
        content: confessionContent.trim(),
        is_anonymous: confessionAnonymous,
      })
      if (insertError) throw insertError
      setConfessionContent('')
      setNotice(confessionAnonymous ? 'Your anonymous post is live.' : 'Your post is live.')
      await refreshConfessions()
    } catch (reason) {
      setErrorMessage(reason, 'Could not post your confession.')
    } finally {
      setConfessionPosting(false)
    }
  }

  async function toggleConfessionStar(confession: ConfessionFeedItem) {
    if (!supabase || confessionStarBusy) return
    setConfessionStarBusy(confession.id)
    setError('')
    try {
      const { error: starError } = await supabase.rpc('toggle_confession_star', { target_confession_id: confession.id })
      if (starError) throw starError
      await refreshConfessions()
    } catch (reason) {
      setErrorMessage(reason, 'Could not update your star.')
    } finally {
      setConfessionStarBusy(null)
    }
  }

  async function toggleConfessionCommentList(confessionId: string) {
    if (openConfessionComments === confessionId) {
      setOpenConfessionComments(null)
      setConfessionCommentText('')
      return
    }
    setOpenConfessionComments(confessionId)
    setConfessionCommentText('')
    await loadConfessionComments(confessionId)
  }

  async function addConfessionComment(event: FormEvent<HTMLFormElement>, confessionId: string) {
    event.preventDefault()
    if (!supabase || !profile || !confessionCommentText.trim() || confessionCommentBusy) return
    setConfessionCommentBusy(true)
    setError('')
    try {
      const { error: insertError } = await supabase.from('confession_comments').insert({
        confession_id: confessionId,
        content: confessionCommentText.trim(),
      })
      if (insertError) throw insertError
      setConfessionCommentText('')
      await loadConfessionComments(confessionId)
    } catch (reason) {
      setErrorMessage(reason, 'Could not add your comment.')
    } finally {
      setConfessionCommentBusy(false)
    }
  }

  async function submitSecretCrush(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase || !secretCrushUsername.trim() || secretCrushBusy) return
    setSecretCrushBusy(true)
    setSecretCrushMatch(null)
    setError('')
    try {
      const { data, error: crushError } = await supabase.rpc('submit_secret_crush', {
        target_username: secretCrushUsername.trim(),
      })
      if (crushError) throw crushError
      const matched = data === true
      setSecretCrushMatch(matched)
      setNotice(matched ? "It's a Match! 💕" : 'Your secret crush is saved. We’ll only tell you if it’s mutual.')
    } catch (reason) {
      setErrorMessage(reason, 'Could not submit your secret crush.')
    } finally {
      setSecretCrushBusy(false)
    }
  }

  const reportCallError = useCallback((reason: unknown, fallback: string) => {
    setErrorMessage(reason, fallback)
  }, [])
  const requestNotifications = useCallback(async () => {
    if (typeof Notification === 'undefined') {
      setNotificationPermission('unsupported')
      setNotice('Browser notifications are not supported here.')
      return
    }
    void unlockAudio().catch((reason: unknown) => console.warn('Kotha could not unlock notification audio.', reason))
    try {
      const permission = await Notification.requestPermission()
      setNotificationPermission(permission)
      if (permission === 'granted') setNotice('Notifications are enabled for Kotha.')
      else if (permission === 'denied') setNotice('Notifications are blocked. Allow them for Kotha in your browser settings.')
      else setNotice('Notification permission was not granted.')
    } catch (reason) {
      setErrorMessage(reason, 'Could not request notification permission.')
    }
  }, [unlockAudio])

  const focusIncomingCall = useCallback((thread: Thread) => {
    setActiveThreadId(thread.id)
    setTab('Chats')
  }, [])
  useEffect(() => {
    console.log('[Kotha App] Push registration effect triggered. realMode:', realMode, 'profileId:', profile?.id, 'notificationPermission:', notificationPermission)
    if (realMode && profile && notificationPermission === 'granted') {
      console.log('[Kotha App] Conditions met for push registration. Calling registerPushNotifications()...')
      void registerPushNotifications()
    }
  }, [realMode, profile, notificationPermission])
  useEffect(() => {
    if (realMode && profile && notificationPermission === 'granted') {
      void registerPushNotifications()
    }
  }, [realMode, profile, notificationPermission])

  const { call, startCall, answerCall, declineCall, hangUp, retryCall, toggleMute, toggleVideo, flipCamera, facingMode, remoteAudio, remoteVideo, localStream, remoteStream, audioNeedsTap, enableRemoteAudio } = useVoiceCall({
    userId: profile?.id ?? '',
    threads,
    enabled: realMode && Boolean(profile && !profile.is_demo),
    onError: reportCallError,
    onIncoming: focusIncomingCall,
    onNotice: setNotice,
  })

  useEffect(() => {
    if (!call) {
      setCallMinimized(false)
      setCallStartedAt(null)
      setCallElapsed(0)
      return
    }
    if (call.status === 'connected' && callStartedAt === null) setCallStartedAt(Date.now())
  }, [call, callStartedAt])

  useEffect(() => {
    if (!callStartedAt) return
    const update = () => setCallElapsed(Math.max(0, Math.floor((Date.now() - callStartedAt) / 1000)))
    update()
    const timer = window.setInterval(update, 1000)
    return () => window.clearInterval(timer)
  }, [callStartedAt])

  useEffect(() => {
    for (const video of [localVideo.current, miniLocalVideo.current]) {
      if (video) video.srcObject = localStream
    }
  }, [localStream, callMinimized, call, facingMode])

  useEffect(() => {
    for (const video of [remoteVideo.current, miniRemoteVideo.current]) {
      if (video && remoteStream) {
        video.srcObject = remoteStream
        void video.play().catch(() => undefined)
      }
    }
  }, [remoteStream, callMinimized, call])

  useEffect(() => {
    if (!remoteAudio.current) return
    remoteAudio.current.volume = speakerOn ? 1 : 0.55
  }, [speakerOn, call])

  useEffect(() => {
    if (!call || call.direction !== 'incoming' || call.status !== 'ringing') return
    const senderName = call.thread.peer.ghost_id ? `@${call.thread.peer.ghost_id}` : visibleName(call.thread.peer)
    void notifyInBackground(
      `Incoming call from ${senderName}`,
      `${call.media === 'video' ? 'Video' : 'Voice'} call`,
      call.thread.id,
      `kotha-call-${call.thread.id}`,
    )
  }, [call?.direction, call?.status, call?.thread.id, call?.thread.peer.ghost_id, call?.thread.peer.full_name, call?.media, notifyInBackground])

  useEffect(() => {
    if (!audioUnlocked || !call || call.direction !== 'incoming' || call.status !== 'ringing') return
    playNotificationTone('call')
    const ringtone = window.setInterval(() => playNotificationTone('call'), 1800)
    return () => window.clearInterval(ringtone)
  }, [audioUnlocked, call?.direction, call?.status, call?.thread.id, playNotificationTone])

  const voiceRecorder = useVoiceMessageRecorder({ onError: reportCallError, onNotice: setNotice })
  const { isStarting: isStartingVoice, isRecording: isRecordingVoice, elapsedSeconds: voiceDuration, preview: voicePreview } = voiceRecorder

  useEffect(() => {
    const video = localVideo.current
    if (!video || !localStream) return
    video.srcObject = localStream
    void video.play().catch((reason: unknown) => setErrorMessage(reason, 'Could not play your camera preview.'))
    return () => {
      if (video.srcObject === localStream) video.srcObject = null
    }
  }, [localStream, facingMode])

  useEffect(() => () => {
    if (emojiPressTimer.current !== null) window.clearTimeout(emojiPressTimer.current)
  }, [])
  useEffect(() => {
    voiceRecorder.stopRecording()
    voiceRecorder.discardPreview()
    setShowEmojiPicker(false)
  }, [activeThreadId, voiceRecorder.discardPreview, voiceRecorder.stopRecording])

  const loadSupabaseData = useCallback(async (userId: string) => {
    if (!supabase) return
    const [{ data: profileData, error: profileError }, { data: membershipRows, error: memberError }] = await Promise.all([
      supabase.from('profiles').select('id,ghost_id,full_name,avatar_url,mood,hide_phone,default_silent,default_vanish,updated_at').eq('id', userId).maybeSingle(),
      supabase.from('conversation_members').select('conversation_id').eq('user_id', userId),
    ])
    if (profileError) throw profileError
    if (memberError) throw memberError
    if (profileData) {
      const { data: authData } = await supabase.auth.getUser()
      const current = { ...profileData, phone: authData.user?.phone ?? null } as Profile
      setProfile(current)
      setDisplayName(current.full_name)
      setGhostId(current.ghost_id)
      setAvatarUrl(current.avatar_url)
    } else {
      const { data: user } = await supabase.auth.getUser()
      const newProfile = blankProfile(userId, user.user?.phone ?? pendingPhone)
      setProfile(newProfile)
      setContacts([])
      setDisplayName('')
      setGhostId('')
      setScreen('setup')
      return
    }

    setContacts([])

    const conversationIds = (membershipRows ?? []).map((row) => row.conversation_id as string)
    if (!conversationIds.length) {
      setThreads([])
    } else {
      const [{ data: members, error: membersError }, { data: messages, error: messagesError }] = await Promise.all([
        supabase.from('conversation_members').select('conversation_id,user_id,last_read_at').in('conversation_id', conversationIds),
        supabase.from('messages').select('*').in('conversation_id', conversationIds).order('created_at', { ascending: true }),
      ])
      if (membersError) throw membersError
      if (messagesError) throw messagesError
      const peerIds = [...new Set((members ?? []).map((member) => member.user_id as string).filter((id) => id !== userId))]
      const { data: peers, error: peersError } = peerIds.length
        ? await supabase.from('profiles').select('id,ghost_id,full_name,avatar_url,mood,hide_phone,default_silent,default_vanish,updated_at').in('id', peerIds)
        : { data: [], error: null }
      if (peersError) throw peersError
      const profileMap = new Map((peers ?? []).map((peer) => [peer.id, peer as Profile]))
      const nextThreads = conversationIds.flatMap((id) => {
        const peerId = (members ?? []).find((member) => member.conversation_id === id && member.user_id !== userId)?.user_id as string | undefined
        const peer = peerId ? profileMap.get(peerId) : undefined
        if (!peer) return []
        const threadMessages = ((messages ?? []) as Message[]).filter((item) => item.conversation_id === id)
        const ownMembership = (members ?? []).find((member) => member.conversation_id === id && member.user_id === userId)
        const peerMembership = (members ?? []).find((member) => member.conversation_id === id && member.user_id !== userId)
        const lastReadAt = ownMembership?.last_read_at as string | undefined
        const peerReadAt = peerMembership?.last_read_at as string | undefined
        const unreadCount = threadMessages.filter((item) => item.sender_id !== userId && (!lastReadAt || item.created_at > lastReadAt)).length
        return [{ id, peer, messages: threadMessages, unreadCount, peer_read_at: peerReadAt, own_read_at: lastReadAt }]
      })
      const signedThreads = await Promise.all(nextThreads.map(async (thread) => ({
        ...thread,
        messages: await Promise.all(thread.messages.map(async (item) => {
          let signedItem = item
          if (item.image_url && supabase) {
            const { data, error: signedError } = await supabase.storage.from('chat-images').createSignedUrl(item.image_url, 3600)
            if (signedError) console.warn('Could not create a temporary link for a shared image.', signedError)
            else signedItem = { ...signedItem, image_url: data.signedUrl }
          }
          if (item.video_url && supabase) {
            const { data, error: signedError } = await supabase.storage.from('chat-images').createSignedUrl(item.video_url, 3600)
            if (signedError) console.warn('Could not create a temporary link for a shared video.', signedError)
            else signedItem = { ...signedItem, video_url: data.signedUrl }
          }
          if (item.audio_url && supabase) {
            const { data, error: signedError } = await supabase.storage.from('chat-images').createSignedUrl(item.audio_url, 3600)
            if (signedError) console.warn('Could not create a temporary link for a voice message.', signedError)
            else signedItem = { ...signedItem, audio_url: data.signedUrl }
          }
          return signedItem
        })),
      })))
      setThreads(signedThreads)
    }
    setScreen('app')
  }, [pendingPhone])

  useEffect(() => {
    if (!supabase || demoMode) return
    let active = true
    void supabase.auth.getSession().then(async ({ data, error: sessionError }) => {
      if (!active) return
      if (sessionError) {
        setErrorMessage(sessionError, 'Could not restore your sign-in session.')
        return
      }
      if (data.session) {
        authUserId.current = data.session.user.id
        try {
          await loadSupabaseData(data.session.user.id)
        } catch (reason) {
          if (active) setErrorMessage(reason, 'Could not load your account.')
        }
      }
    })
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session && active) {
        authUserId.current = session.user.id
        window.setTimeout(() => {
          if (active) void loadSupabaseData(session.user.id).catch((reason: unknown) => setErrorMessage(reason, 'Could not load your account.'))
        }, 0)
      }
    })
    return () => {
      active = false
      listener.subscription.unsubscribe()
    }
  }, [demoMode, loadSupabaseData])


  const [showSearch, setShowSearch] = useState(false)

  // SPA Routing and Back Button Navigation State Management
  const isInitialMount = useRef(true)

  // 1. Initial URL Load restoration (on refresh/load)
  useEffect(() => {
    const path = window.location.pathname
    const params = new URLSearchParams(window.location.search)
    const chatParam = params.get('chat') || params.get('openChat')

    if (chatParam) {
      setActiveThreadId(chatParam)
      setTab('Chats')
    } else if (path.startsWith('/chats')) {
      setTab('Chats')
    } else if (path.startsWith('/feed')) {
      setTab('Feed')
    } else if (path.startsWith('/profile')) {
      setTab('Profile')
    } else if (path.startsWith('/home')) {
      setTab('Home')
    }
  }, [])

  // 2. Push history state & URL updates on tab, chat, or modal state changes
  useEffect(() => {
    if (isInitialMount.current) {
      isInitialMount.current = false
      return
    }

    let url = '/'
    if (activeThreadId) {
      url = `/chats?chat=${encodeURIComponent(activeThreadId)}`
    } else if (showProfileSettings) {
      url = `/profile/settings`
    } else if (showNewChat) {
      url = `/chats/new`
    } else if (showSearch) {
      url = `/search`
    } else if (openFeedComments) {
      url = `/feed/comments/${openFeedComments}`
    } else if (tab === 'Chats') {
      url = '/chats'
    } else if (tab === 'Feed') {
      url = '/feed'
    } else if (tab === 'Profile') {
      url = '/profile'
    } else if (tab === 'Home') {
      url = '/home'
    }

    if (window.location.pathname + window.location.search !== url) {
      window.history.pushState({ tab, activeThreadId, showProfileSettings, showNewChat, showSearch, openFeedComments }, '', url)
    }
  }, [tab, activeThreadId, showProfileSettings, showNewChat, showSearch, openFeedComments])

  // 3. Popstate listener for mobile/browser Back button to close modals/chats instead of exiting app
  useEffect(() => {
    const handlePopState = (event: PopStateEvent) => {
      if (activeThreadId) {
        setActiveThreadId(null)
        window.history.pushState(null, '', window.location.href)
      } else if (showProfileSettings) {
        setShowProfileSettings(false)
        window.history.pushState(null, '', window.location.href)
      } else if (showNewChat) {
        setShowNewChat(false)
        window.history.pushState(null, '', window.location.href)
      } else if (showSearch) {
        setShowSearch(false)
        window.history.pushState(null, '', window.location.href)
      } else if (openFeedComments) {
        setOpenFeedComments(null)
        window.history.pushState(null, '', window.location.href)
      } else if (event.state?.tab) {
        setTab(event.state.tab)
      } else {
        const path = window.location.pathname
        if (path.startsWith('/chats')) setTab('Chats')
        else if (path.startsWith('/feed')) setTab('Feed')
        else if (path.startsWith('/profile')) setTab('Profile')
        else setTab('Home')
      }
    }

    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [activeThreadId, showProfileSettings, showNewChat, showSearch, openFeedComments])


  useEffect(() => {
    if (!profile || !profile.is_demo) return
    setDemoData((current) => ({ ...current, currentProfile: profile, threads }))
    saveDemoData({ currentProfile: profile, threads })
  }, [profile, threads])

  useEffect(() => {
    const cleanupExpired = () => {
      const currentTime = Date.now()
      setThreads((current) => current.map((thread) => ({
        ...thread,
        messages: thread.messages.filter((item) => !item.expires_at || new Date(item.expires_at).getTime() > currentTime),
      })))
    }
    const timer = window.setInterval(cleanupExpired, 60_000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    chatEnd.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [activeThread?.messages.length, activeThreadId])

  useEffect(() => {
    if (!realMode || !profile || !supabase) return
    const client = supabase
    const channel = client.channel(`kotha-live-${profile.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, (payload) => {
        if (payload.eventType === 'INSERT') {
          const message = payload.new as Message
          const thread = threadsRef.current.find((item) => item.id === message.conversation_id)
          if (
            thread
            && message.id
            && message.sender_id !== profile.id
            && activeThreadIdRef.current !== message.conversation_id
            && !seenIncomingMessageIds.current.has(message.id)
          ) {
            seenIncomingMessageIds.current.add(message.id)
            if (seenIncomingMessageIds.current.size > 500) {
              const oldestIds = [...seenIncomingMessageIds.current].slice(0, 250)
              oldestIds.forEach((id) => seenIncomingMessageIds.current.delete(id))
            }
            const preview = message.video_url
              ? 'Video'
              : message.image_url
                ? 'Photo'
                : message.audio_url
                  ? 'Voice message'
                  : message.content?.trim() || 'New message'
            const muted = mutedConversationIdsRef.current.includes(message.conversation_id)
            if (!muted) {
              setIncomingMessageBanner({ id: message.id, conversationId: thread.id, peer: thread.peer, preview })
              setThreads((current) => current.map((item) => item.id === thread.id
                ? { ...item, unreadCount: (item.unreadCount ?? 0) + 1 }
                : item))
              if (!message.is_silent) {
                playNotificationTone('message')
                const senderName = thread.peer.ghost_id ? `@${thread.peer.ghost_id}` : visibleName(thread.peer)
                void notifyInBackground(`Message from ${senderName}`, preview, thread.id, `kotha-message-${thread.id}`)
              }
            }
          }
        }
        void loadSupabaseData(profile.id).catch((reason: unknown) => setErrorMessage(reason, 'Realtime refresh failed.'))
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, () => {
        void loadSupabaseData(profile.id).catch((reason: unknown) => setErrorMessage(reason, 'Could not refresh profiles.'))
      })
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') setError('Realtime connection could not be established. Check your Supabase Realtime settings.')
      })
    return () => { void client.removeChannel(channel) }
  }, [realMode, profile?.id, loadSupabaseData, playNotificationTone, notifyInBackground])

  useEffect(() => {
    if (!realMode || !profile || !supabase) return
    const client = supabase
    const channel = client.channel(`kotha-read-receipts-${profile.id}`)

    channel.on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'conversation_members' },
      (payload) => {
        const membership = payload.new as {
          conversation_id?: string
          user_id?: string
          last_read_at?: string
        }
        console.log('[Kotha read receipts] conversation_members UPDATE received:', membership)
        const conversationId = membership.conversation_id
        const memberId = membership.user_id
        const readAt = membership.last_read_at
        if (!conversationId || !memberId || !readAt) return

        setThreads((current) => current.map((thread) => {
          if (thread.id !== conversationId) return thread
          if (memberId === profile.id) {
            const unreadCount = thread.messages.filter((item) =>
              item.sender_id !== profile.id && Date.parse(item.created_at) > Date.parse(readAt)).length
            return { ...thread, own_read_at: readAt, unreadCount }
          }
          return { ...thread, peer_read_at: readAt }
        }))
      },
    )

    channel.subscribe((status, err) => {
      console.log('[Kotha read receipts] Realtime channel status:', status, 'error:', err ?? null)
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        setError('Realtime read receipts could not be established. Check your Supabase Realtime settings.')
      }
    })
    return () => { void client.removeChannel(channel) }
  }, [realMode, profile?.id])

  useEffect(() => {
    if (!realMode || !activeThread || !profile || !supabase) return
    const client = supabase
    const unseen = activeThread.messages.filter((item) => item.is_vanish && item.sender_id !== profile.id)
    if (!unseen.length) return
    const ids = unseen.map((item) => item.id)
    void client.rpc('mark_vanish_viewed', { message_ids: ids }).then(({ error: rpcError }) => {
      if (rpcError) setErrorMessage(rpcError, 'Could not mark temporary messages as viewed.')
    })
  }, [realMode, activeThreadId, activeThread?.messages, profile?.id])

  useEffect(() => {
    if (!realMode || !activeThread || !profile || !supabase) {
      setPeerTyping(false)
      return
    }
    const client = supabase
    const channel = client.channel(`kotha-typing-${activeThread.id}`)
      .on('broadcast', { event: 'typing' }, ({ payload }) => {
        if (payload?.userId && payload.userId !== profile.id) {
          setPeerTyping(Boolean(payload.typing))
        }
      })
      .subscribe()
    typingChannel.current = channel

    return () => {
      typingChannel.current = null
      void client.removeChannel(channel)
      setPeerTyping(false)
    }
  }, [realMode, activeThread?.id, profile?.id])

  useEffect(() => {
    if (!realMode || !activeThread || !profile || !supabase) return
    const hasUnreadIncoming = activeThread.messages.some((item) =>
      item.sender_id !== profile.id && (!activeThread.own_read_at || item.created_at > activeThread.own_read_at))
    if (!hasUnreadIncoming) return

    console.log('[Kotha read receipts] Marking active conversation read:', activeThread.id)
    void supabase.rpc('mark_conversation_read', { target_conversation_id: activeThread.id }).then(({ error: readError }) => {
      console.log('[Kotha read receipts] mark_conversation_read result:', activeThread.id, readError ?? 'success')
      if (readError) {
        setErrorMessage(readError, 'Could not update your unread messages.')
        return
      }
      const readAt = new Date().toISOString()
      setThreads((current) => current.map((thread) => thread.id === activeThread.id
        ? { ...thread, unreadCount: 0, own_read_at: readAt }
        : thread))
    })
  }, [realMode, activeThread?.id, activeThread?.messages, activeThread?.own_read_at, profile?.id])

  useEffect(() => {
    if (resendSeconds <= 0) return
    const timer = window.setInterval(() => setResendSeconds((value) => Math.max(0, value - 1)), 1000)
    return () => window.clearInterval(timer)
  }, [resendSeconds > 0])

  async function emailLogin(event: FormEvent) {
    event.preventDefault()
    setError('')
    setNotice('')
    if (!loginEmail.trim() || !loginPassword) {
      setError('Enter your email and password.')
      return
    }
    if (!realMode) {
      const nextDemoProfile = profile?.is_demo ? profile : {
        ...blankProfile('demo-me', ''),
        full_name: 'Kotha Guest',
        ghost_id: 'kotha_guest',
        is_demo: true,
      }
      setProfile(nextDemoProfile)
      setDisplayName(nextDemoProfile.full_name)
      setGhostId(nextDemoProfile.ghost_id)
      setScreen('app')
      setNotice('Signed in with the demo account.')
      return
    }
    if (!supabase) return
    setBusy(true)
    try {
      const { data, error: loginError } = await supabase.auth.signInWithPassword({
        email: loginEmail.trim(),
        password: loginPassword,
      })
      if (loginError) throw loginError
      if (!data.user) throw new Error('Sign-in did not return an account.')
      authUserId.current = data.user.id
      await loadSupabaseData(data.user.id)
    } catch (reason) {
      setErrorMessage(reason, 'Could not sign in with email.')
    } finally {
      setBusy(false)
    }
  }

  async function signUp(event: FormEvent) {
    event.preventDefault()
    setError('')
    setNotice('')
    setSignupEmailError('')
    setSignupConfirmation('')
    if (!signupFirstName.trim() || !signupLastName.trim() || !phone.trim() || !signupGender || signupIsAdult === null) {
      setError('Complete every sign-up field and choose an age option.')
      return
    }
    if (signupPassword.length < 6) {
      setError('Password must be at least 6 characters.')
      return
    }
    if (signupPassword !== signupConfirmPassword) {
      setError('Passwords do not match.')
      return
    }
    const email = signupEmail.trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setSignupEmailError('Enter a valid email address.')
      return
    }
    const digits = phone.replace(/\D/g, '')
    if (!countryConfig[country].digits.includes(digits.length)) {
      setError(country === 'IN' ? 'Enter a valid 10-digit Indian phone number.' : 'Enter a valid 10–11 digit Bangladesh phone number.')
      return
    }
    if (!realMode || !supabase) {
      setError('Sign Up requires a configured Supabase account. Switch off demo mode to continue.')
      return
    }

    const fullPhone = `${countryConfig[country].prefix}${digits}`
    setBusy(true)
    try {
      const { error: signUpError } = await supabase.auth.signUp({
        email,
        password: signupPassword,
        options: {
          data: {
            first_name: signupFirstName.trim(),
            last_name: signupLastName.trim(),
            phone: fullPhone,
            gender: signupGender,
            is_adult: signupIsAdult,
          },
        },
      })
      if (signUpError) throw signUpError
      setSignupConfirmation('Account created! Please check your email inbox (or Spam folder) and click the confirmation link to verify your email and log in.')
    } catch (reason) {
      setErrorMessage(reason, 'Could not create your account.')
    } finally {
      setBusy(false)
    }
  }

  async function sendOtp(event: FormEvent) {
    event.preventDefault()
    setError('')
    setNotice('')
    const digits = phone.replace(/\D/g, '')
    if (!countryConfig[country].digits.includes(digits.length)) {
      setError(country === 'IN' ? 'Enter a valid 10-digit Indian phone number.' : 'Enter a valid 10–11 digit Bangladesh phone number.')
      return
    }
    const fullPhone = `${countryConfig[country].prefix}${digits}`
    setPendingPhone(fullPhone)
    setResendSeconds(60)
    if (!realMode) {
      setScreen('otp')
      setOtp('123456')
      setNotice('Demo code: 123456')
      return
    }
    if (!supabase) return
    setBusy(true)
    try {
      const { error: authError } = await supabase.auth.signInWithOtp({ phone: fullPhone })
      if (authError) throw authError
      setScreen('otp')
      setNotice('We sent a 6-digit code by SMS.')
    } catch (reason) {
      setErrorMessage(reason, 'Could not send your verification code.')
    } finally {
      setBusy(false)
    }
  }

  async function resendPhoneOtp() {
    if (resendSeconds > 0 || !pendingPhone || !supabase) return
    setBusy(true)
    setError('')
    try {
      const { error: authError } = await supabase.auth.signInWithOtp({ phone: pendingPhone })
      if (authError) throw authError
      setResendSeconds(60)
      setNotice('A new 6-digit SMS code was sent.')
    } catch (reason) {
      setErrorMessage(reason, 'Could not resend the SMS code.')
    } finally {
      setBusy(false)
    }
  }

  async function verifyOtp(event: FormEvent) {
    event.preventDefault()
    setError('')
    if (!/^\d{6}$/.test(otp)) {
      setError('Enter the 6-digit verification code.')
      return
    }
    if (!realMode) {
      if (otp !== '123456') {
        setError('Use the demo verification code 123456.')
        return
      }
      setNotice('')
      setScreen(profile?.full_name ? 'app' : 'setup')
      if (profile?.full_name) return
      setProfile({ ...blankProfile('demo-me', pendingPhone), is_demo: true })
      return
    }
    if (!supabase) return
    setBusy(true)
    try {
      const { data, error: verifyError } = await supabase.auth.verifyOtp({ phone: pendingPhone, token: otp, type: 'sms' })
      if (verifyError) throw verifyError
      if (!data.user) throw new Error('Verification did not return an account. Please try again.')
      authUserId.current = data.user.id
      await loadSupabaseData(data.user.id)
    } catch (reason) {
      setErrorMessage(reason, 'That code could not be verified.')
    } finally {
      setBusy(false)
    }
  }

  function useDemoMode(next: boolean) {
    setDemoMode(next)
    setError('')
    if (next) {
      setProfile(demoData.currentProfile)
      setThreads(demoData.threads)
      setContacts(demoData.profiles)
      setScreen(demoData.currentProfile ? 'app' : 'login')
    } else {
      setProfile(null)
      setScreen('login')
    }
  }

  async function chooseAvatar(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setError('Choose an image file for your avatar.')
      return
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('Choose an image under 5 MB.')
      return
    }
    setBusy(true)
    try {
      let compressedImage: Blob
      try {
        compressedImage = await compressAvatarImage(file)
      } catch (reason) {
        setErrorMessage(reason, 'Could not prepare the selected avatar image.')
        return
      }
      if (realMode && supabase && authUserId.current) {
        try {
          const path = `${authUserId.current}/avatar-${Date.now()}`
          const { error: uploadError } = await supabase.storage.from('avatars').upload(path, compressedImage, { upsert: true, contentType: 'image/jpeg' })
          if (uploadError) throw uploadError
          const { data } = supabase.storage.from('avatars').getPublicUrl(path)
          setAvatarUrl(data.publicUrl)
        } catch (reason) {
          setErrorMessage(reason, 'Avatar upload failed. Create the public avatars storage bucket first.')
        }
      } else {
        try {
          setAvatarUrl(await blobToDataUrl(compressedImage, 'Could not read the selected avatar image.'))
        } catch (reason) {
          setErrorMessage(reason, 'Could not read the selected avatar image.')
        }
      }
    } finally {
      setBusy(false)
    }
  }

  async function finishProfile(event: FormEvent) {
    event.preventDefault()
    setError('')
    const normalized = ghostId.trim().replace(/^@/, '').toLowerCase()
    if (displayName.trim().length < 2) {
      setError('Your display name needs at least 2 characters.')
      return
    }
    if (!/^[a-z0-9_]{3,24}$/.test(normalized)) {
      setError('Ghost ID must be 3–24 characters: lowercase letters, numbers, or underscores.')
      return
    }
    if (!realMode && contacts.some((item) => item.ghost_id.toLowerCase() === normalized)) {
      setError('That Ghost ID is already taken. Try another one.')
      return
    }
    const next: Profile = {
      ...(profile ?? blankProfile(authUserId.current ?? 'demo-me', pendingPhone)),
      id: authUserId.current ?? profile?.id ?? 'demo-me',
      phone: profile?.phone ?? pendingPhone,
      full_name: displayName.trim(),
      ghost_id: normalized,
      avatar_url: avatarUrl,
      is_demo: !realMode,
    }
    setBusy(true)
    try {
      if (realMode && supabase) {
        const { error: saveError } = await supabase.from('profiles').upsert({
          id: next.id, ghost_id: next.ghost_id, full_name: next.full_name,
          avatar_url: next.avatar_url, mood: next.mood, hide_phone: next.hide_phone,
          default_silent: next.default_silent, default_vanish: next.default_vanish,
        })
        if (saveError) throw saveError
      }
      setProfile(next)
      setNotice('')
      setScreen('app')
      setTab('Home')
    } catch (reason) {
      setErrorMessage(reason, 'Could not save your profile.')
    } finally {
      setBusy(false)
    }
  }

  async function updateProfile(update: Partial<Profile>) {
    if (!profile) return
    const next = { ...profile, ...update }
    setProfile(next)
    if (!realMode || !supabase) return
    const { error: updateError } = await supabase.from('profiles').update(update).eq('id', profile.id)
    if (updateError) {
      setProfile(profile)
      setErrorMessage(updateError, 'Could not update your profile.')
    }
  }

  async function openThread(peer: Profile) {
    setError('')
    scheduleProfileSearch('', 'top')
    scheduleProfileSearch('', 'new-chat')
    setSearch('')
    setThreadSearch('')
    setNewChatSearch('')
    let thread = threads.find((item) => item.peer.id === peer.id)
    if (!thread && realMode && supabase) {
      setBusy(true)
      try {
        const { data, error: rpcError } = await supabase.rpc('create_direct_conversation', { other_user_id: peer.id })
        if (rpcError) throw rpcError
        thread = { id: data as string, peer, messages: [] }
        setThreads((current) => [...current, thread!])
      } catch (reason) {
        setErrorMessage(reason, 'Could not open this conversation.')
        setBusy(false)
        return
      } finally {
        setBusy(false)
      }
    } else if (!thread) {
      thread = createDemoThread(peer)
      setThreads((current) => [...current, thread!])
    }
    if (realMode && supabase) {
      console.log('[Kotha read receipts] Opening conversation and marking read:', thread.id)
      const { error: readError } = await supabase.rpc('mark_conversation_read', { target_conversation_id: thread.id })
      console.log('[Kotha read receipts] open conversation read result:', thread.id, readError ?? 'success')
      if (readError) setErrorMessage(readError, 'Could not update your unread messages.')
      setThreads((current) => current.map((item) => item.id === thread!.id ? { ...item, unreadCount: 0 } : item))
    } else {
      setThreads((current) => current.map((item) => item.id === thread!.id ? { ...item, unreadCount: 0 } : item))
    }
    setActiveThreadId(thread.id)
    setVanishMode(profile?.default_vanish ?? false)
    setShowActiveChatMenu(false)
    setShowPeerProfile(false)
    setShowMediaPanel(false)
    setShowWallpaperPicker(false)
    setFullscreenMedia(null)
    setChatSearchOpen(false)
    setChatSearchQuery('')
    setShowNewChat(false)
    setTab('Chats')
  }

  useEffect(() => {
    const url = new URL(window.location.href)
    const conversationId = url.searchParams.get('openChat')
    if (!conversationId) return
    pendingNotificationConversationId.current = conversationId
    url.searchParams.delete('openChat')
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`)
  }, [])

  useEffect(() => {
    const openFromNotification = (event: Event) => {
      const detail = (event as CustomEvent<{ conversationId?: unknown }>).detail
      if (typeof detail?.conversationId !== 'string') return
      const thread = threadsRef.current.find((item) => item.id === detail.conversationId)
      if (thread) void openThreadRef.current(thread.peer)
      else pendingNotificationConversationId.current = detail.conversationId
    }
    const handleServiceWorkerMessage = (event: MessageEvent) => {
      if (event.data?.type !== 'kotha-open-chat' || typeof event.data.conversationId !== 'string') return
      window.dispatchEvent(new CustomEvent('kotha-open-chat', { detail: { conversationId: event.data.conversationId } }))
    }
    window.addEventListener('kotha-open-chat', openFromNotification)
    if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', handleServiceWorkerMessage)
    return () => {
      window.removeEventListener('kotha-open-chat', openFromNotification)
      if ('serviceWorker' in navigator) navigator.serviceWorker.removeEventListener('message', handleServiceWorkerMessage)
    }
  }, [])

  useEffect(() => {
    const conversationId = pendingNotificationConversationId.current
    if (!conversationId) return
    const thread = threads.find((item) => item.id === conversationId)
    if (!thread) return
    pendingNotificationConversationId.current = null
    void openThreadRef.current(thread.peer)
  }, [threads])

  async function sendMessage(silent: boolean, mediaFile?: File, contentOverride?: string) {
    const content = contentOverride === undefined ? messageText.trim() || null : contentOverride
    if (!profile || !activeThread || (!content && !mediaFile)) return
    setError('')
    if (contentOverride === undefined) setMessageText('')
    if (typingStopTimer.current) window.clearTimeout(typingStopTimer.current)
    if (typingChannel.current && profile) {
      void typingChannel.current.send({ type: 'broadcast', event: 'typing', payload: { userId: profile.id, typing: false } })
    }
    let imageUrl: string | null = null
    let videoUrl: string | null = null
    let imagePath: string | null = null
    let videoPath: string | null = null
    let mediaPath: string | null = null
    try {
      if (mediaFile) {
        const fileType = mediaFile.type.toLowerCase()
        const extension = mediaFile.name.split('.').pop()?.toLowerCase() ?? ''
        const inferredVideoType = VIDEO_TYPE_BY_EXTENSION[extension]
        const mediaType = !fileType || fileType === 'application/octet-stream' ? inferredVideoType ?? fileType : fileType
        const isVideo = mediaType.startsWith('video/')
        if (!mediaType.startsWith('image/') && !isVideo) throw new Error('Choose an image or video file to share.')
        if (isVideo && !SUPPORTED_VIDEO_TYPES.has(mediaType)) throw new Error('Use an MP4, WebM, MOV, or M4V video.')
        const maxFileSize = realMode ? MAX_CHAT_MEDIA_BYTES : DEMO_MEDIA_LIMIT_BYTES
        if (mediaFile.size > maxFileSize) throw new Error(realMode ? 'Photos and videos must be smaller than 50 MB.' : 'Demo photos and videos must be smaller than 1.5 MB.')
        if (realMode && supabase) {
          const path = `${activeThread.id}/${profile.id}/${createUuid()}-${mediaFile.name.replace(/[^\w.-]/g, '_')}`
          const { error: uploadError } = await supabase.storage.from('chat-images').upload(path, mediaFile, { contentType: mediaType })
          if (uploadError) throw uploadError
          mediaPath = path
          if (isVideo) videoPath = path
          else imagePath = path
          const { data, error: signedError } = await supabase.storage.from('chat-images').createSignedUrl(path, 3600)
          if (signedError) throw signedError
          if (isVideo) videoUrl = data.signedUrl
          else imageUrl = data.signedUrl
        } else {
          imageUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader()
            reader.onload = () => resolve(String(reader.result))
            reader.onerror = () => reject(new Error('Could not read the selected media file.'))
            reader.readAsDataURL(mediaFile)
          })
          if (isVideo) {
            videoUrl = imageUrl
            imageUrl = null
          }
        }
      }
      const isVanish = vanishMode
      if (realMode && supabase) {
        const { data, error: insertError } = await supabase.from('messages').insert({
          conversation_id: activeThread.id, sender_id: profile.id, content, image_url: imagePath, video_url: videoPath,
          is_silent: silent || profile.default_silent, is_vanish: isVanish,
          expires_at: isVanish ? new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString() : null,
        }).select().single()
        if (insertError) throw insertError
        setThreads((current) => current.map((thread) => thread.id === activeThread.id
          ? { ...thread, messages: [...thread.messages, { ...(data as Message), image_url: imageUrl, video_url: videoUrl }] } : thread))
      } else {
        const nextMessage = newDemoMessage(activeThread.id, profile.id, content, imageUrl, silent || profile.default_silent, isVanish, null, videoUrl)
        setThreads((current) => current.map((thread) => thread.id === activeThread.id
          ? { ...thread, messages: [...thread.messages, nextMessage] } : thread))
      }
    } catch (reason) {
      console.error('Your message could not be sent:', reason)
      if (mediaPath && realMode && supabase) {
        try {
          const { error: cleanupError } = await supabase.storage.from('chat-images').remove([mediaPath])
          if (cleanupError) console.warn('Could not remove an unsent media file from storage.', cleanupError)
        } catch (cleanupReason) {
          console.warn('Could not remove an unsent media file from storage.', cleanupReason)
        }
      }
      const errorMessage = reason instanceof Error
        ? reason.message
        : typeof reason === 'object' && reason !== null && 'message' in reason && typeof reason.message === 'string'
          ? reason.message
          : 'Your message could not be sent.'
      setError(errorMessage || 'Your message could not be sent.')
      if (content && contentOverride === undefined) setMessageText(content)
    }
  }

  async function sendVoiceMessage(preview: VoiceMessagePreview) {
    if (!profile || !activeThread || sendingVoiceMessage) return
    if (preview.blob.size > MAX_VOICE_MESSAGE_BYTES) {
      setError('Voice recordings must be smaller than 5 MB.')
      return
    }

    setError('')
    setSendingVoiceMessage(true)
    let uploadedPath: string | null = null
    try {
      const contentType = preview.mimeType.split(';', 1)[0].trim().toLowerCase() || 'audio/webm'
      let audioUrl: string
      if (realMode && supabase) {
        const path = `${activeThread.id}/${profile.id}/${createUuid()}.${audioFileExtension(contentType)}`
        const { error: uploadError } = await supabase.storage.from('chat-images').upload(path, preview.blob, { contentType })
        if (uploadError) throw uploadError
        uploadedPath = path
        const { data: signedData, error: signedError } = await supabase.storage.from('chat-images').createSignedUrl(path, 3600)
        if (signedError) throw signedError
        const { data, error: insertError } = await supabase.from('messages').insert({
          conversation_id: activeThread.id,
          sender_id: profile.id,
          content: null,
          image_url: null,
          audio_url: path,
          is_silent: profile.default_silent,
          is_vanish: vanishMode,
          expires_at: vanishMode ? new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString() : null,
        }).select().single()
        if (insertError) throw insertError
        audioUrl = signedData.signedUrl
        setThreads((current) => current.map((thread) => thread.id === activeThread.id
          ? { ...thread, messages: [...thread.messages, { ...(data as Message), audio_url: audioUrl }] } : thread))
      } else {
        audioUrl = await blobToDataUrl(preview.blob)
        const nextMessage = newDemoMessage(activeThread.id, profile.id, null, null, profile.default_silent, vanishMode, audioUrl)
        setThreads((current) => current.map((thread) => thread.id === activeThread.id
          ? { ...thread, messages: [...thread.messages, nextMessage] } : thread))
      }
      voiceRecorder.discardPreview()
    } catch (reason) {
      if (uploadedPath && realMode && supabase) {
        try {
          const { error: cleanupError } = await supabase.storage.from('chat-images').remove([uploadedPath])
          if (cleanupError) console.warn('Could not remove an unsent voice recording from storage.', cleanupError)
        } catch (cleanupReason) {
          console.warn('Could not remove an unsent voice recording from storage.', cleanupReason)
        }
      }
      setErrorMessage(reason, 'Your voice message could not be sent.')
    } finally {
      setSendingVoiceMessage(false)
    }
  }

  function startVoicePointer(event: PointerEvent<HTMLButtonElement>) {
    if (voicePreview || sendingVoiceMessage) return
    event.preventDefault()
    void voiceRecorder.startRecording()
  }

  function endVoicePointer() {
    voiceRecorder.stopRecording()
  }

  function voiceButtonClick(event: MouseEvent<HTMLButtonElement>) {
    if (event.detail !== 0 || voicePreview || sendingVoiceMessage) return
    if (isStartingVoice || isRecordingVoice) voiceRecorder.stopRecording()
    else void voiceRecorder.startRecording()
  }

  function startLikePress() {
    longPressTriggered.current = false
    if (emojiPressTimer.current !== null) window.clearTimeout(emojiPressTimer.current)
    emojiPressTimer.current = window.setTimeout(() => {
      longPressTriggered.current = true
      emojiPressTimer.current = null
      setShowEmojiPicker(true)
    }, 500)
  }

  function endLikePress() {
    if (emojiPressTimer.current !== null) {
      window.clearTimeout(emojiPressTimer.current)
      emojiPressTimer.current = null
    }
  }

  function clickLike() {
    if (longPressTriggered.current) {
      longPressTriggered.current = false
      return
    }
    setShowEmojiPicker(false)
    void sendMessage(profile?.default_silent ?? false, undefined, '👍')
  }

  async function callPhoneNumber() {
    const thread = activeThread
    setShowCallOptions(false)
    if (!thread || !realMode || !supabase) {
      setNotice('Phone network calls require a signed-in account.')
      return
    }
    if (thread.peer.hide_phone) {
      setNotice('This person has chosen to keep their phone number private.')
      return
    }
    setStartingPhoneCall(true)
    try {
      const { data, error: phoneError } = await supabase.rpc('get_peer_phone_for_call', {
        target_conversation_id: thread.id,
        target_user_id: thread.peer.id,
      })
      if (phoneError) throw phoneError
      if (typeof data !== 'string' || !/^\+?[0-9]{7,15}$/.test(data)) {
        setNotice('This person has not made a phone number available.')
        return
      }
      window.location.assign(`tel:${data}`)
    } catch (reason) {
      setErrorMessage(reason, 'Could not open the phone dialer.')
    } finally {
      setStartingPhoneCall(false)
    }
  }

  async function signOut() {
    if (call) await hangUp()
    if (realMode && supabase) {
      const { error: signOutError } = await supabase.auth.signOut()
      if (signOutError) {
        setErrorMessage(signOutError, 'Could not sign out.')
        return
      }
    }
    authUserId.current = null
    if (profile?.is_demo) {
      const nextDemo = { ...demoData, currentProfile: null }
      setDemoData(nextDemo)
      saveDemoData(nextDemo)
    }
    setProfile(null)
    setActiveThreadId(null)
    setScreen('login')
    setTab('Home')
  }

  function handleMessageKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      void sendMessage(profile?.default_silent ?? false)
    }
  }

  function updateMessageText(value: string) {
    setMessageText(value)
    if (!profile || !typingChannel.current) return
    void typingChannel.current.send({
      type: 'broadcast',
      event: 'typing',
      payload: { userId: profile.id, typing: value.length > 0 },
    })
    if (typingStopTimer.current) window.clearTimeout(typingStopTimer.current)
    typingStopTimer.current = window.setTimeout(() => {
      if (typingChannel.current) {
        void typingChannel.current.send({
          type: 'broadcast',
          event: 'typing',
          payload: { userId: profile.id, typing: false },
        })
      }
    }, 1800)
  }

  function startNewChat() {
    scheduleProfileSearch('', 'top')
    scheduleProfileSearch('', 'new-chat')
    setSearch('')
    setThreadSearch('')
    setNewChatSearch('')
    setShowNewChat(true)
    setTab('Chats')
  }

  async function findExactContact(query: string): Promise<Profile | null> {
    const lookup = parseExactContactLookup(query)
    if (!lookup) return null
    if (realMode && supabase) {
      const { data, error: lookupError } = await supabase.rpc('find_kotha_profile', {
        search_term: lookup.value,
        search_kind: lookup.kind,
      })
      if (lookupError) throw lookupError
      const match = (data as Profile[] | null)?.[0]
      return match && match.id !== profile?.id ? { ...match, phone: null } : null
    }

    const candidates = demoData.profiles.filter((contact) => contact.id !== profile?.id)
    if (lookup.kind === 'username') {
      return candidates.find((contact) => contact.ghost_id.toLowerCase() === lookup.value) ?? null
    }
    return candidates.find((contact) => contact.phone?.replace(/\D/g, '') === lookup.value) ?? null
  }

  function scheduleProfileSearch(query: string, target: 'top' | 'new-chat') {
    const request = target === 'top' ? topSearchRequest : newChatSearchRequest
    const timer = target === 'top' ? topSearchTimer : newChatSearchTimer
    const setResult = target === 'top' ? setTopSearchResult : setNewChatSearchResult
    const setBusyState = target === 'top' ? setTopSearchBusy : setNewChatSearchBusy
    const setLookupError = target === 'top' ? setTopSearchError : setNewChatSearchError
    const requestId = ++request.current
    if (timer.current !== null) window.clearTimeout(timer.current)
    timer.current = null
    setResult(null)
    setLookupError('')

    if (!query.trim()) {
      setBusyState(false)
      return
    }

    setBusyState(true)
    timer.current = window.setTimeout(() => {
      void findExactContact(query)
        .then((result) => {
          if (requestId === request.current) setResult(result)
        })
        .catch((reason: unknown) => {
          if (requestId !== request.current) return
          console.error('Exact contact lookup failed:', reason)
          setLookupError(getErrorMessage(reason, 'Could not search for that contact.'))
        })
        .finally(() => {
          if (requestId === request.current) {
            setBusyState(false)
            timer.current = null
          }
        })
    }, 250)
  }

  function updateTopSearch(query: string) {
    setSearch(query)
    scheduleProfileSearch(query, 'top')
  }

  function updateNewChatSearch(query: string) {
    setNewChatSearch(query)
    scheduleProfileSearch(query, 'new-chat')
  }

  function handleActiveChatMenuAction(action: 'profile' | 'search' | 'media' | 'mute' | 'wallpaper') {
    setShowActiveChatMenu(false)
    activeChatMenuTriggerRef.current?.focus()
    if (!activeThread) return

    if (action === 'profile') setShowPeerProfile(true)
    if (action === 'search') {
      setChatSearchQuery('')
      setChatSearchOpen(true)
    }
    if (action === 'media') setShowMediaPanel(true)
    if (action === 'wallpaper') setShowWallpaperPicker(true)
    if (action === 'mute') {
      const isMuted = mutedConversationIds.includes(activeThread.id)
      setMutedConversationIds((current) => isMuted
        ? current.filter((conversationId) => conversationId !== activeThread.id)
        : [...current, activeThread.id])
      setNotice(isMuted ? 'Notifications unmuted for this chat.' : 'Notifications muted for this chat.')
    }
  }

  function changeChatWallpaper(wallpaper: ChatWallpaper) {
    if (!activeThread) return
    setChatWallpapers((current) => ({ ...current, [activeThread.id]: wallpaper }))
    setShowWallpaperPicker(false)
  }

  async function markAllChatsRead() {
    setShowChatMenu(false)
    chatMenuTriggerRef.current?.focus()
    setError('')
    const unreadThreads = threads.filter((thread) => thread.unreadCount)
    if (!unreadThreads.length) {
      setNotice('All chats are already read.')
      return
    }
    if (realMode && supabase) {
      try {
        for (const thread of unreadThreads) {
          const { error: readError } = await supabase.rpc('mark_conversation_read', { target_conversation_id: thread.id })
          if (readError) throw readError
        }
      } catch (reason) {
        setErrorMessage(reason, 'Could not mark all chats as read.')
        return
      }
    }
    setThreads((current) => current.map((thread) => ({ ...thread, unreadCount: 0 })))
    setNotice('All chats marked as read.')
  }

  function handleChatMenuAction(action: 'new-group' | 'select-chats' | 'archived' | 'locked' | 'starred' | 'privacy' | 'settings') {
    setShowChatMenu(false)
    chatMenuTriggerRef.current?.focus()
    if (action === 'privacy' || action === 'settings') {
      setTab('Profile')
      setViewedProfile(profile)
      setShowProfileSettings(true)
      setNotice(action === 'privacy' ? 'Privacy and security options are in your Profile.' : 'Settings are in your Profile.')
      return
    }
    const messages = {
      'new-group': 'Group chats are not available yet.',
      'select-chats': 'Selecting multiple chats is not available yet.',
      archived: 'Archived chats are not available yet.',
      locked: 'Locked chats are not available yet.',
      starred: 'Starred messages are not available yet.',
    }
    setNotice(messages[action])
  }

  if (screen === 'login') {
    return (
      <main className="auth-page">
        <div className="auth-card auth-glow-card">
          <div className="auth-brand"><Brand /></div>
          <div className="auth-tabs" role="tablist" aria-label="Authentication mode">
            <button type="button" className={authMode === 'login' ? 'active' : ''} role="tab" aria-selected={authMode === 'login'} onClick={() => { setAuthMode('login'); setError(''); setNotice('') }}>Log In</button>
            <button type="button" className={authMode === 'signup' ? 'active' : ''} role="tab" aria-selected={authMode === 'signup'} onClick={() => { setAuthMode('signup'); setError(''); setNotice('') }}>Sign Up</button>
          </div>
          {authMode === 'signup' ? (
            <>
              <div className="auth-intro auth-intro-centered"><h1>Create your<br /><span>Kotha account.</span></h1></div>
              <form className="kotha-auth-form" onSubmit={signUp}>
                <div className="auth-name-grid">
                  <div><label className="field-label" htmlFor="signup-first-name">First Name</label><input id="signup-first-name" className="form-input" required value={signupFirstName} onChange={(event) => setSignupFirstName(event.target.value)} placeholder="First name" /></div>
                  <div><label className="field-label" htmlFor="signup-last-name">Last Name</label><input id="signup-last-name" className="form-input" required value={signupLastName} onChange={(event) => setSignupLastName(event.target.value)} placeholder="Last name" /></div>
                </div>
                <label className="field-label" htmlFor="signup-phone">Phone Number</label>
                <div className="phone-field">
                  <label className="country-select" htmlFor="signup-country"><span>{countryConfig[country].flag}</span><select id="signup-country" value={country} onChange={(event) => setCountry(event.target.value as Country)} aria-label="Country code"><option value="IN">India +91</option><option value="BD">Bangladesh +880</option></select><ChevronDown size={15} /></label>
                  <span className="phone-prefix">{countryConfig[country].prefix}</span>
                  <input id="signup-phone" className="phone-input" type="tel" required inputMode="numeric" autoComplete="tel-national" placeholder={country === 'IN' ? '98765 43210' : '1712 345678'} value={phone} onChange={(event) => setPhone(event.target.value.replace(/[^\d\s-]/g, ''))} />
                </div>
                <label className="field-label" htmlFor="signup-email">Email</label>
                <input id="signup-email" className="form-input" type="email" required autoComplete="email" aria-invalid={Boolean(signupEmailError)} aria-describedby={signupEmailError ? 'signup-email-error' : undefined} placeholder="you@example.com" value={signupEmail} onChange={(event) => { setSignupEmail(event.target.value); setSignupEmailError(''); setSignupConfirmation('') }} onInvalid={() => setSignupEmailError(signupEmail.trim() ? 'Enter a valid email address.' : 'Enter your email address.')} />
                {signupEmailError && <p id="signup-email-error" className="signup-email-error" role="alert">{signupEmailError}</p>}
                <label className="field-label" htmlFor="signup-password">Password</label>
                <div className="password-field"><input id="signup-password" className="form-input" type={showSignupPassword ? 'text' : 'password'} required minLength={6} autoComplete="new-password" value={signupPassword} onChange={(event) => setSignupPassword(event.target.value)} placeholder="Minimum 6 characters" /><button type="button" aria-label={showSignupPassword ? 'Hide password' : 'Show password'} onClick={() => setShowSignupPassword((value) => !value)}>{showSignupPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button></div>
                <label className="field-label" htmlFor="signup-confirm-password">Confirm Password</label>
                <div className="password-field"><input id="signup-confirm-password" className="form-input" type={showSignupConfirmPassword ? 'text' : 'password'} required minLength={6} autoComplete="new-password" value={signupConfirmPassword} onChange={(event) => setSignupConfirmPassword(event.target.value)} placeholder="Repeat password" /><button type="button" aria-label={showSignupConfirmPassword ? 'Hide password' : 'Show password'} onClick={() => setShowSignupConfirmPassword((value) => !value)}>{showSignupConfirmPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button></div>
                <label className="field-label" htmlFor="signup-gender">Gender</label>
                <select id="signup-gender" className="form-input auth-select" required value={signupGender} onChange={(event) => setSignupGender(event.target.value as 'Male' | 'Female' | 'Other')}><option value="" disabled>Select gender</option><option value="Male">Male</option><option value="Female">Female</option><option value="Other">Other</option></select>
                <div className="age-confirmation" role="group" aria-label="Age confirmation">
                  <label><input type="checkbox" checked={signupIsAdult === true} onChange={() => setSignupIsAdult((value) => value === true ? null : true)} /><span>I am 18 years or older</span></label>
                  <label><input type="checkbox" checked={signupIsAdult === false} onChange={() => setSignupIsAdult((value) => value === false ? null : false)} /><span>I am under 18</span></label>
                </div>
                {error && <p className="form-error" role="alert">{error}</p>}
                {notice && <p className="form-notice">{notice}</p>}
                <button className="button-primary auth-submit" disabled={busy}>{busy ? 'Creating account…' : 'Create Account'}<ArrowUpRight size={17} /></button>
              </form>
              {signupConfirmation && <div className="signup-confirmation" role="status"><p>{signupConfirmation}</p><button type="button" className="text-button" onClick={() => { setAuthMode('login'); setSignupConfirmation('') }}>Go to Log In</button></div>}
            </>
          ) : (
            <>
              <div className="auth-intro auth-intro-centered"><h1>Welcome back to<br /><span>Kotha.</span></h1></div>
              <div className="login-mode-toggle" role="tablist" aria-label="Log in method">
                <button type="button" className={loginMode === 'email' ? 'active' : ''} role="tab" aria-selected={loginMode === 'email'} onClick={() => { setLoginMode('email'); setError(''); setNotice('') }}>Email</button>
                <button type="button" className={loginMode === 'phone' ? 'active' : ''} role="tab" aria-selected={loginMode === 'phone'} onClick={() => { setLoginMode('phone'); setError(''); setNotice('') }}>Phone Number</button>
              </div>
              {loginMode === 'email' ? (
                <form className="kotha-auth-form" onSubmit={emailLogin}>
                  <label className="field-label" htmlFor="login-email">Email</label>
                  <input id="login-email" className="form-input" type="email" required autoComplete="email" placeholder="you@example.com" value={loginEmail} onChange={(event) => setLoginEmail(event.target.value)} />
                  <label className="field-label" htmlFor="login-password">Password</label>
                  <div className="password-field"><input id="login-password" className="form-input" type={showLoginPassword ? 'text' : 'password'} required autoComplete="current-password" placeholder="Your password" value={loginPassword} onChange={(event) => setLoginPassword(event.target.value)} /><button type="button" aria-label={showLoginPassword ? 'Hide password' : 'Show password'} onClick={() => setShowLoginPassword((value) => !value)}>{showLoginPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button></div>
                  {error && <p className="form-error" role="alert">{error}</p>}
                  {notice && <p className="form-notice">{notice}</p>}
                  <button className="button-primary auth-submit" disabled={busy}>{busy ? 'Signing in…' : 'Log In'}<ArrowUpRight size={17} /></button>
                </form>
              ) : (
                <form className="kotha-auth-form" onSubmit={sendOtp}>
                  <label className="field-label" htmlFor="login-phone">Phone Number</label>
                  <div className="phone-field"><label className="country-select" htmlFor="login-country"><span>{countryConfig[country].flag}</span><select id="login-country" value={country} onChange={(event) => setCountry(event.target.value as Country)} aria-label="Country code"><option value="IN">India +91</option><option value="BD">Bangladesh +880</option></select><ChevronDown size={15} /></label><span className="phone-prefix">{countryConfig[country].prefix}</span><input id="login-phone" className="phone-input" type="tel" required inputMode="numeric" autoComplete="tel-national" placeholder={country === 'IN' ? '98765 43210' : '1712 345678'} value={phone} onChange={(event) => setPhone(event.target.value.replace(/[^\d\s-]/g, ''))} /></div>
                  {error && <p className="form-error" role="alert">{error}</p>}
                  {notice && <p className="form-notice">{notice}</p>}
                  <button className="button-primary auth-submit" disabled={busy}>{busy ? 'Sending OTP…' : 'Send OTP'}<ArrowUpRight size={17} /></button>
                </form>
              )}
            </>
          )}
          <div className="auth-security"><ShieldCheck size={16} /><span>Your account stays yours. Always.</span></div>
          <div className="demo-setting"><span className="demo-symbol"><Sparkles size={16} /></span><span><strong>Try the demo</strong><small>{isSupabaseConfigured ? 'Explore without external verification' : 'Supabase is not set up yet'}</small></span>{isSupabaseConfigured && <Toggle checked={demoMode} onChange={() => useDemoMode(!demoMode)} label="Demo mode" />}</div>
          <p className="legal-copy">By continuing, you agree to keep things kind and private.</p>
        </div>
      </main>
    )
  }

  if (screen === 'otp') {
    return (
      <main className="auth-page flex">
        <div className="auth-card otp-card">
          <button type="button" className="back-button" onClick={() => { setScreen('login'); setError(''); setNotice('') }} aria-label="Back"><ArrowLeft size={19} /></button>
          <div className="otp-logo"><Brand compact /></div>
          <div className="auth-intro"><h1>Check your<br /><span>messages.</span></h1><p>Enter the 6-digit code sent to<br /><strong>{pendingPhone || 'your demo account'}</strong></p></div>
          <form onSubmit={verifyOtp}>
            <label htmlFor="otp" className="field-label">Verification code</label>
            <input ref={otpInput} id="otp" className="otp-input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="· · · · · ·" value={otp} onChange={(event) => setOtp(event.target.value.replace(/\D/g, '').slice(0, 6))} />
            <button className="button-primary auth-submit" disabled={busy}>{busy ? 'Verifying…' : 'Verify & continue'}<ArrowUpRight size={17} /></button>
          </form>
          {error && <p className="form-error" role="alert">{error}</p>}
          {notice && <p className="form-notice">{notice}</p>}
          {demoMode && <p className="demo-hint"><Sparkles size={14} /> Use <strong>123456</strong> for this demo</p>}
          <button type="button" className="text-button" onClick={() => void resendPhoneOtp()} disabled={busy || resendSeconds > 0}>{resendSeconds > 0 ? `Resend in ${resendSeconds}s` : 'Resend OTP'}</button>
          <button type="button" className="text-button" onClick={() => { setScreen('login'); setOtp(''); setNotice(''); setResendSeconds(0) }}>Use a different number</button>
        </div>
        <div className="auth-footer"><LockKeyhole size={13} /> Your privacy, always in your hands</div>
      </main>
    )
  }

  if (screen === 'setup') {
    return (
      <main className="auth-page flex">
        <div className="auth-card setup-card">
          <div className="setup-top"><Brand compact /><span className="step-count">A fresh start · 01/01</span></div>
          <div className="auth-intro setup-intro"><h1>Make it<br /><span>your Kotha.</span></h1><p>Choose how your people will know you.</p></div>
          <form onSubmit={finishProfile}>
            <div className="avatar-upload">
              <button type="button" className="avatar-picker" onClick={() => avatarInput.current?.click()} aria-label="Upload an avatar">
                {avatarUrl ? <img src={avatarUrl} alt="Avatar preview" /> : <span>{initials(displayName) || 'K'}</span>}
                <i><Camera size={15} /></i>
              </button>
              <div><strong>Your photo</strong><small>Pick a photo or keep your initials</small></div>
              <input ref={avatarInput} type="file" accept="image/*" hidden onChange={(event) => void chooseAvatar(event)} />
            </div>
            <label className="field-label" htmlFor="display-name">Display name</label>
            <input id="display-name" className="form-input" required minLength={2} maxLength={50} placeholder="What should friends call you?" value={displayName} onChange={(event) => setDisplayName(event.target.value)} />
            <label className="field-label field-label-gap" htmlFor="ghost-id">Ghost ID</label>
            <div className="ghost-input"><span>@</span><input id="ghost-id" className="form-input" required minLength={3} maxLength={24} pattern="[a-zA-Z0-9_]+" placeholder="your_unique_name" value={ghostId} onChange={(event) => setGhostId(event.target.value.replace(/^@/, '').replace(/[^a-zA-Z0-9_]/g, '').toLowerCase())} /></div>
            <p className="field-hint">Only your Ghost ID is visible when Ghost Mode is on.</p>
            {error && <p className="form-error" role="alert">{error}</p>}
            <button className="button-primary auth-submit" disabled={busy}>{busy ? 'Saving your profile…' : 'Create my profile'}<ArrowUpRight size={17} /></button>
          </form>
          <p className="legal-copy">You can change these details any time.</p>
        </div>
      </main>
    )
  }

  if (!profile) return null

  return (
    <main className="app-backdrop flex">
      <section className="app-shell" aria-label="Kotha messaging app">
        <header className="app-header">
          {activeThread ? (
            <div className="conversation-header">
              <button className="header-icon back-chat" onClick={() => {
                setActiveThreadId(null)
                setShowActiveChatMenu(false)
                setShowPeerProfile(false)
                setShowMediaPanel(false)
                setShowWallpaperPicker(false)
                setFullscreenMedia(null)
                setChatSearchOpen(false)
                setChatSearchQuery('')
              }} aria-label="Back to chats"><ChevronLeft size={23} /></button>
              <Avatar profile={activeThread.peer} size="small" />
              <div className="contact-heading">
                <strong>{visibleName(activeThread.peer)}</strong>
                {peerTyping ? (
                  <span className="typing-status"><i /><i /><i /> typing...</span>
                ) : (
                  <span><i className="online-indicator" />{activeThread.peer.mood}</span>
                )}
              </div>
              <button className="header-icon" aria-label="Voice call options" onClick={() => setShowCallOptions(true)}><Phone size={18} /></button>
              <div className="active-chat-menu-wrap" ref={activeChatMenuRef}>
                <button
                  ref={activeChatMenuTriggerRef}
                  type="button"
                  className="header-icon"
                  aria-label="More conversation options"
                  aria-haspopup="menu"
                  aria-expanded={showActiveChatMenu}
                  aria-controls="active-chat-menu"
                  onClick={() => setShowActiveChatMenu((open) => !open)}
                >
                  <MoreHorizontal size={20} />
                </button>
                <div id="active-chat-menu" className={`chat-menu active-chat-menu ${showActiveChatMenu ? 'is-open' : ''}`} role="menu" aria-hidden={!showActiveChatMenu}>
                  <button type="button" className="chat-menu-item" role="menuitem" tabIndex={showActiveChatMenu ? 0 : -1} onClick={() => handleActiveChatMenuAction('profile')}><User size={16} /><span>View profile</span></button>
                  <button type="button" className="chat-menu-item" role="menuitem" tabIndex={showActiveChatMenu ? 0 : -1} onClick={() => handleActiveChatMenuAction('search')}><Search size={16} /><span>Search in chat</span></button>
                  <button type="button" className="chat-menu-item" role="menuitem" tabIndex={showActiveChatMenu ? 0 : -1} onClick={() => handleActiveChatMenuAction('media')}><Image size={16} /><span>Media, links &amp; docs</span></button>
                  <button type="button" className="chat-menu-item" role="menuitemcheckbox" aria-checked={mutedConversationIds.includes(activeThread.id)} tabIndex={showActiveChatMenu ? 0 : -1} onClick={() => handleActiveChatMenuAction('mute')}><BellOff size={16} /><span>Mute notifications</span>{mutedConversationIds.includes(activeThread.id) && <Check size={14} />}</button>
                  <button type="button" className="chat-menu-item" role="menuitem" tabIndex={showActiveChatMenu ? 0 : -1} onClick={() => handleActiveChatMenuAction('wallpaper')}><Palette size={16} /><span>Change wallpaper / theme</span></button>
                </div>
              </div>
            </div>
          ) : (
            <>
              <div className="header-top">
                <div className="header-brand">
                  <Brand compact />
                  <strong className="header-brand-name">Kotha</strong>
                  <p className="header-greeting">A little more personal.</p>
                </div>
                <div className="header-actions">
                  <button className="header-icon" aria-label="Search" onClick={() => document.getElementById('search-people')?.focus()}><Search size={19} /></button>
                  <button className="profile-shortcut" aria-label="Open profile" onClick={() => openUserProfile(profile)}><Avatar profile={profile} size="small" /></button>
                </div>
              </div>
              <div className="top-search-wrap">
                <label className="search-field" htmlFor="search-people"><Search size={16} /><input id="search-people" placeholder="Exact @username or phone with country code" value={search} onChange={(event) => updateTopSearch(event.target.value)} /><kbd>⌘ K</kbd></label>
                {search.trim() && (
                  <div className="profile-search-results">
                    {topSearchBusy ? <p className="contact-empty">Searching for an exact match…</p>
                      : topSearchError ? <p className="contact-empty search-error">{topSearchError}</p>
                        : topSearchResult ? (
                        <div className="contact-row">
                          <button type="button" className="contact-open" onClick={() => void openThread(topSearchResult)}>
                            <Avatar profile={topSearchResult} size="small" />
                            <span><strong>{topSearchResult.full_name}</strong><small>@{topSearchResult.ghost_id} · {topSearchResult.mood}</small></span>
                            <ArrowUpRight size={16} />
                          </button>
                          <FollowButton
                            following={followingIds.includes(topSearchResult.id)}
                            disabled={!realMode || !followsLoaded || followBusyId !== null}
                            onClick={() => void toggleFollow(topSearchResult)}
                          />
                        </div>
                        ) : <p className="contact-empty">No exact match. Use an exact @username or full phone number with country code.</p>}
                  </div>
                )}
              </div>
            </>
          )}
        </header>

        {incomingMessageBanner && (
          <div className="incoming-message-banner" role="status" aria-live="polite">
            <button type="button" className="incoming-message-open" onClick={() => {
              const { peer } = incomingMessageBanner
              setIncomingMessageBanner(null)
              void openThread(peer)
            }}>
              <Avatar profile={incomingMessageBanner.peer} size="small" />
              <span><strong>New message · {incomingMessageBanner.peer.ghost_id ? `@${incomingMessageBanner.peer.ghost_id}` : visibleName(incomingMessageBanner.peer)}</strong><small>{incomingMessageBanner.preview}</small></span>
            </button>
            <button type="button" className="incoming-message-dismiss" aria-label="Dismiss message alert" onClick={() => setIncomingMessageBanner(null)}><X size={15} /></button>
          </div>
        )}
        {error && <div className="app-alert" role="alert"><span>{error}</span><button aria-label="Dismiss error" onClick={() => setError('')}><X size={15} /></button></div>}
        {notice && <div className="app-notice"><span>{notice}</span><button aria-label="Dismiss notice" onClick={() => setNotice('')}><X size={15} /></button></div>}

        {activeThread ? (
          <section className="chat-view" data-wallpaper={chatWallpapers[activeThread.id] ?? 'default'}>
            <div className="chat-context">
              <span><LockKeyhole size={13} /> Only conversation members can access this chat</span>
              <label className="vanish-control"><span>Vanish mode</span><Toggle checked={vanishMode} onChange={() => setVanishMode(!vanishMode)} label="Vanish mode" /></label>
            </div>
            {chatSearchOpen && (
              <div className="search-field in-chat-search">
                <Search size={15} />
                <input ref={chatSearchInputRef} value={chatSearchQuery} onChange={(event) => setChatSearchQuery(event.target.value)} placeholder="Search messages…" aria-label="Search messages in this chat" />
                <button type="button" className="close-chat-search" aria-label="Close chat search" onClick={() => { setChatSearchOpen(false); setChatSearchQuery('') }}><X size={15} /></button>
              </div>
            )}
            <div className="messages-area">
              {activeThread.messages.length === 0 && (
                <div className="empty-chat"><span className="empty-chat-icon"><MessageCircle size={23} /></span><strong>It’s a little quiet here.</strong><span>Say hello to {activeThread.peer.full_name.split(' ')[0]}.</span></div>
              )}
              {activeThread.messages.length > 0 && chatSearchQuery.trim() && visibleMessages.length === 0 && (
                <div className="empty-chat search-empty"><strong>No matching messages</strong><span>Try a different search.</span></div>
              )}
              {visibleMessages.map((item) => {
                const own = item.sender_id === profile.id
                return (
                  <div className={`message-line ${own ? 'outgoing' : 'incoming'}`} key={item.id}>
                    {!own && <Avatar profile={activeThread.peer} size="tiny" />}
                    <div className={`message-bubble ${own ? 'bubble-own' : 'bubble-peer'} ${item.is_vanish ? 'bubble-vanish' : ''} ${item.audio_url ? 'message-bubble-audio' : ''}`}>
                      {item.image_url && <button type="button" className="message-media-button" aria-label="View image full screen" onClick={() => { if (item.image_url) setFullscreenMedia({ kind: 'image', src: item.image_url }) }}><img className="message-image" src={item.image_url} alt="Shared image" /></button>}
                      {item.video_url && <button type="button" className="message-media-button video-message-button" aria-label="Play video full screen" onClick={() => { if (item.video_url) setFullscreenMedia({ kind: 'video', src: item.video_url }) }}><video className="message-video" src={item.video_url} muted preload="metadata" playsInline /><span className="video-play-overlay"><Play size={22} fill="currentColor" /></span></button>}
                      {item.audio_url && <VoiceMessagePlayer src={item.audio_url} own={own} />}
                      {item.content && <p>{item.content}</p>}
                      <span className="message-meta">
                        {item.is_vanish && <span className="ephemeral-mark">◌ </span>}
                        {item.is_silent && <BellOff size={10} />}
                        {dateLabel(item.created_at)}
                        {own && (
                          activeThread.peer_read_at &&
                          Date.parse(activeThread.peer_read_at) >= Date.parse(item.created_at)
                            ? <CheckCheck className="message-seen" size={12} />
                            : <Check size={11} />
                        )}
                      </span>
                    </div>
                  </div>
                )
              })}
              <div ref={chatEnd} />
            </div>
            <form className="message-composer" onSubmit={(event) => {
              event.preventDefault()
              if (voicePreview) void sendVoiceMessage(voicePreview)
              else void sendMessage(profile.default_silent)
            }}>
              <input ref={imageInput} type="file" accept="image/*,video/mp4,video/webm,video/quicktime,video/x-m4v,.mp4,.webm,.mov,.m4v" hidden onChange={(event) => {
                const file = event.target.files?.[0]
                if (file) void sendMessage(profile.default_silent, file)
                event.target.value = ''
              }} />
              <button type="button" className="composer-icon" aria-label="Attach image or video" title={`Share a photo or video (max ${demoMode ? '1.5' : '5'} MB)`} disabled={isStartingVoice || isRecordingVoice || Boolean(voicePreview) || sendingVoiceMessage} onClick={() => imageInput.current?.click()}><ImagePlus size={19} /></button>
              <button type="button" className={`voice-record-button ${isRecordingVoice ? 'recording' : ''}`} aria-label={isRecordingVoice || isStartingVoice ? 'Stop voice message recording' : 'Hold to record a voice message'} title="Hold to record; release to preview (max 2 minutes)" disabled={Boolean(voicePreview) || sendingVoiceMessage} onPointerDown={startVoicePointer} onPointerUp={endVoicePointer} onPointerLeave={endVoicePointer} onPointerCancel={endVoicePointer} onContextMenu={(event) => event.preventDefault()} onClick={voiceButtonClick}><Mic size={17} /></button>
              {isStartingVoice || isRecordingVoice ? (
                <div className={`voice-recording-status ${isRecordingVoice ? 'recording' : ''}`} aria-live="polite">
                  {isRecordingVoice && <i />}
                  <span>{isStartingVoice ? 'Starting microphone…' : `Recording ${formatDuration(voiceDuration)} / ${formatDuration(MAX_VOICE_MESSAGE_SECONDS)} · Release to preview`}</span>
                </div>
              ) : voicePreview ? (
                <div className="voice-preview-control">
                  <audio controls preload="metadata" src={voicePreview.url} aria-label="Voice message preview" />
                  <span>{formatDuration(voicePreview.durationSeconds)}</span>
                </div>
              ) : (
                <input className="composer-input" value={messageText} onChange={(event) => updateMessageText(event.target.value)} onKeyDown={handleMessageKey} placeholder="Write a message…" aria-label="Message" />
              )}
              {!voicePreview && !isStartingVoice && !isRecordingVoice && (
                <div className="reaction-picker-wrap" onBlur={(event) => {
                  if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setShowEmojiPicker(false)
                }}>
                  {showEmojiPicker && (
                    <div className="reaction-picker" role="dialog" aria-label="Choose an emoji to send">
                      <div className="reaction-picker-heading"><span>Send an emoji</span><button type="button" aria-label="Close emoji picker" onClick={() => setShowEmojiPicker(false)}><X size={14} /></button></div>
                      <div className="reaction-emoji-grid">
                        {QUICK_EMOJIS.map((emoji) => <button type="button" key={emoji} aria-label={`Send ${emoji}`} onClick={() => {
                          setShowEmojiPicker(false)
                          void sendMessage(profile.default_silent, undefined, emoji)
                        }}>{emoji}</button>)}
                      </div>
                    </div>
                  )}
                  <button type="button" className="reaction-button" aria-label="Send like. Hold to choose an emoji" onPointerDown={startLikePress} onPointerUp={endLikePress} onPointerLeave={endLikePress} onPointerCancel={endLikePress} onContextMenu={(event) => event.preventDefault()} onClick={clickLike}><ThumbsUp size={17} /></button>
                </div>
              )}
              {voicePreview && <button type="button" className="composer-icon" aria-label="Discard voice message" disabled={sendingVoiceMessage} onClick={voiceRecorder.discardPreview}><X size={18} /></button>}
              <button type="submit" className="send-button" disabled={sendingVoiceMessage || (!voicePreview && !messageText.trim())} aria-label={voicePreview ? 'Send voice message' : 'Send message'}><Send size={17} /></button>
            </form>
            <p className="composer-footnote">{vanishMode ? 'Vanish mode is on · messages expire after 24 hours' : `Private, always. Only you and ${activeThread.peer.full_name.split(' ')[0]} can see this chat.`}</p>
          </section>
        ) : tab === 'Profile' ? (
          showProfileSettings ? (
            <section className="profile-settings-screen">
              <button type="button" className="profile-back-button" onClick={() => setShowProfileSettings(false)}><ArrowLeft size={15} />Back to timeline</button>
              <ProfilePage profile={profile} followers={followStats[profile.id]?.followers ?? 0} following={followStats[profile.id]?.following ?? 0} updateProfile={updateProfile} signOut={signOut} notificationPermission={notificationPermission} requestNotifications={requestNotifications} onEdit={() => {
                setDisplayName(profile.full_name)
                setGhostId(profile.ghost_id)
                setAvatarUrl(profile.avatar_url)
                setScreen('setup')
              }} />
            </section>
          ) : activeProfile ? (
            <section className="profile-timeline-view" aria-label={`${activeProfile.full_name}'s profile`}>
              <header className="profile-timeline-heading">
                <Avatar profile={activeProfile} size="large" />
                <div className="profile-timeline-identity">
                  <h2>{activeProfile.full_name}</h2>
                  <span>@{activeProfile.ghost_id}</span>
                  <small>{profilePosts.length} {profilePosts.length === 1 ? 'post' : 'posts'}</small>
                  <div className="profile-follow-stats" aria-label="Follower and following counts">
                    <span><strong>{followStats[activeProfile.id]?.followers ?? 0}</strong> Followers</span>
                    <span><strong>{followStats[activeProfile.id]?.following ?? 0}</strong> Following</span>
                  </div>
                </div>
                {activeProfile.id !== profile.id && (
                  <FollowButton
                    following={followingIds.includes(activeProfile.id)}
                    disabled={!realMode || !followsLoaded || followBusyId !== null}
                    onClick={() => void toggleFollow(activeProfile)}
                  />
                )}
                {activeProfile.id === profile.id && (
                  <>
                    <button type="button" className="notification-enable-button profile-notification-button" aria-label="Enable browser notifications" title="Enable browser notifications" onClick={() => void requestNotifications()} disabled={notificationPermission !== 'default'}>
                      <Bell size={12} />{notificationPermission === 'granted' ? 'On' : notificationPermission === 'denied' ? 'Blocked' : notificationPermission === 'unsupported' ? 'N/A' : 'Enable'}
                    </button>
                    <button type="button" className="edit-profile" onClick={() => setShowProfileSettings(true)}>Edit profile</button>
                  </>
                )}
              </header>
              <div className="profile-timeline-title"><span className="section-kicker">TIMELINE</span><h3>Posts</h3></div>
              {profilePostsLoading && !profilePosts.length && <div className="feed-empty"><span className="feed-loading-dot" />Loading posts…</div>}
              {!profilePostsLoading && profilePosts.length === 0 && (
                <div className="feed-empty"><Newspaper size={25} /><strong>No posts yet</strong><span>Posts and Quick Shares will appear here.</span></div>
              )}
              <div className="feed-post-list profile-post-list">
                {profilePosts.map((post) => (
                  <article className="feed-post" id={`profile-post-${post.id}`} key={post.id}>
                    {post.sharedFromAuthor && <div className="feed-shared-label"><Repeat2 size={13} />Shared from {visibleName(post.sharedFromAuthor)}</div>}
                    <header className="feed-post-header">
                      <button type="button" className="feed-author-avatar-button" onClick={() => openUserProfile(post.author)} aria-label={`Open ${visibleName(post.author)}'s profile`}><Avatar profile={post.author} size="small" /></button>
                      <div className="feed-post-author">
                        <button type="button" className="feed-author-name-button" onClick={() => openUserProfile(post.author)}>{visibleName(post.author)}</button>
                        <time dateTime={post.created_at}>{relativeTime(post.created_at)}</time>
                      </div>
                    </header>
                    {post.content && <p className="feed-post-content">{post.content}</p>}
                    {post.image_src && <button type="button" className="feed-post-image-button" onClick={() => setFullscreenMedia({ kind: 'image', src: post.image_src! })} aria-label="View post image full screen"><img className="feed-post-image" src={post.image_src} alt="Image attached to post" /></button>}
                    <div className="feed-action-bar">
                      <button type="button" className={`feed-action-button ${post.starredByMe ? 'is-starred' : ''}`} onClick={() => void togglePostStar(post)} disabled={feedActionBusy !== null} aria-pressed={post.starredByMe} aria-label={post.starredByMe ? 'Remove star' : 'Star post'}>
                        <Star size={16} fill={post.starredByMe ? 'currentColor' : 'none'} /><span>{post.starCount || 'Star'}</span>
                      </button>
                      <button type="button" className="feed-action-button" onClick={() => void toggleFeedComments(post.id)} aria-expanded={openFeedComments === post.id}>
                        <MessageSquare size={16} /><span>Comment</span>
                      </button>
                      <button type="button" className="feed-action-button" onClick={() => void quickSharePost(post)} disabled={feedActionBusy !== null}>
                        <Repeat2 size={16} /><span>Quick Share</span>
                      </button>
                      <button type="button" className="feed-action-button feed-external-share" onClick={() => void sharePostLink(post)} aria-label="Share post link">
                        <Rocket size={16} /><span>Share</span>
                      </button>
                      {post.user_id === profile.id && <button type="button" className="feed-action-button feed-delete-button" onClick={() => void deleteProfilePost(post)} disabled={feedActionBusy !== null} aria-label="Delete post"><Trash2 size={16} /><span>Delete</span></button>}
                    </div>
                    {openFeedComments === post.id && (
                      <div className="feed-comments">
                        {(feedComments[post.id] ?? []).map((comment) => (
                          <div className="feed-comment" key={comment.id}>
                            <Avatar profile={comment.author} size="tiny" />
                            <div><strong>{visibleName(comment.author)}</strong><p>{comment.content}</p><time>{relativeTime(comment.created_at)}</time></div>
                          </div>
                        ))}
                        <form className="feed-comment-form" onSubmit={(event) => void addFeedComment(event, post.id)}>
                          <input value={feedCommentText} onChange={(event) => setFeedCommentText(event.target.value)} maxLength={2000} placeholder="Write a comment…" aria-label="Write a comment" />
                          <button type="submit" disabled={feedCommentBusy || !feedCommentText.trim()} aria-label="Send comment"><Send size={15} /></button>
                        </form>
                      </div>
                    )}
                  </article>
                ))}
              </div>
            </section>
          ) : null
        ) : tab === 'Feed' ? (
          <section className="feed-view" aria-label="News feed">
            {realMode ? (
              <>
                <form className="feed-composer" onSubmit={(event) => void publishFeedPost(event)}>
                  <div className="feed-composer-top">
                    <Avatar profile={profile} size="small" />
                    <textarea
                      value={feedPostText}
                      onChange={(event) => setFeedPostText(event.target.value)}
                      placeholder="What's on your mind?"
                      maxLength={4000}
                      aria-label="What's on your mind?"
                    />
                  </div>
                  {feedImagePreview && (
                    <div className="feed-image-preview">
                      <img src={feedImagePreview} alt="Selected post attachment" />
                      <button type="button" aria-label="Remove attached image" onClick={() => {
                        setFeedImageFile(null)
                        setFeedImagePreview(null)
                      }}><X size={15} /></button>
                    </div>
                  )}
                  <div className="feed-composer-actions">
                    <input ref={feedImageInput} type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden onChange={chooseFeedImage} />
                    <button type="button" className="feed-attach-button" onClick={() => feedImageInput.current?.click()}><ImagePlus size={16} />Photo</button>
                    <button type="submit" className="feed-post-button" disabled={feedPosting || (!feedPostText.trim() && !feedImageFile)}>
                      {feedPosting ? 'Posting…' : 'Post'}<Send size={14} />
                    </button>
                  </div>
                </form>

                {feedLoading && !feedPosts.length && <div className="feed-empty"><span className="feed-loading-dot" />Loading your feed…</div>}
                {!feedLoading && feedLoaded && feedPosts.length === 0 && (
                  <div className="feed-empty">
                    <Newspaper size={25} />
                    {followingIds.length === 0 ? (
                      <><strong>Your feed is quiet.</strong><span>Search for friends by @username or phone number and follow them to see their posts.</span></>
                    ) : (
                      <><strong>No posts from your people yet.</strong><span>Posts from people you follow will appear here.</span></>
                    )}
                  </div>
                )}
                <div className="feed-post-list">
                  {feedPosts.map((post) => (
                    <article className="feed-post" id={`feed-post-${post.id}`} key={post.id}>
                      {post.sharedFromAuthor && <div className="feed-shared-label"><Repeat2 size={13} />Shared from {visibleName(post.sharedFromAuthor)}</div>}
                      <header className="feed-post-header">
                        <button type="button" className="feed-author-avatar-button" onClick={() => openUserProfile(post.author)} aria-label={`Open ${visibleName(post.author)}'s profile`}><Avatar profile={post.author} size="small" /></button>
                        <div className="feed-post-author">
                          <button type="button" className="feed-author-name-button" onClick={() => openUserProfile(post.author)}>{visibleName(post.author)}</button>
                          <time dateTime={post.created_at}>{relativeTime(post.created_at)}</time>
                        </div>
                      </header>
                      {post.content && <p className="feed-post-content">{post.content}</p>}
                      {post.image_src && <button type="button" className="feed-post-image-button" onClick={() => setFullscreenMedia({ kind: 'image', src: post.image_src! })} aria-label="View post image full screen"><img className="feed-post-image" src={post.image_src} alt="Image attached to post" /></button>}
                      <div className="feed-action-bar">
                        <button type="button" className={`feed-action-button ${post.starredByMe ? 'is-starred' : ''}`} onClick={() => void togglePostStar(post)} disabled={feedActionBusy !== null} aria-pressed={post.starredByMe} aria-label={post.starredByMe ? 'Remove star' : 'Star post'}>
                          <Star size={16} fill={post.starredByMe ? 'currentColor' : 'none'} /><span>{post.starCount || 'Star'}</span>
                        </button>
                        <button type="button" className="feed-action-button" onClick={() => void toggleFeedComments(post.id)} aria-expanded={openFeedComments === post.id}>
                          <MessageSquare size={16} /><span>Comment</span>
                        </button>
                        <button type="button" className="feed-action-button" onClick={() => void quickSharePost(post)} disabled={feedActionBusy !== null}>
                          <Repeat2 size={16} /><span>Quick Share</span>
                        </button>
                        <button type="button" className="feed-action-button feed-external-share" onClick={() => void sharePostLink(post)} aria-label="Share post link">
                          <Rocket size={16} /><span>Share</span>
                        </button>
                      </div>
                      {openFeedComments === post.id && (
                        <div className="feed-comments">
                          {(feedComments[post.id] ?? []).map((comment) => (
                            <div className="feed-comment" key={comment.id}>
                              <Avatar profile={comment.author} size="tiny" />
                              <div><strong>{visibleName(comment.author)}</strong><p>{comment.content}</p><time>{relativeTime(comment.created_at)}</time></div>
                            </div>
                          ))}
                          <form className="feed-comment-form" onSubmit={(event) => void addFeedComment(event, post.id)}>
                            <input value={feedCommentText} onChange={(event) => setFeedCommentText(event.target.value)} maxLength={2000} placeholder="Write a comment…" aria-label="Write a comment" />
                            <button type="submit" disabled={feedCommentBusy || !feedCommentText.trim()} aria-label="Send comment"><Send size={15} /></button>
                          </form>
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              </>
            ) : (
              <div className="feed-empty"><Newspaper size={25} /><strong>Feed needs a signed-in account</strong><span>Switch from demo mode to post and see community updates.</span></div>
            )}
          </section>
        ) : (
          <div className="home-view">
            {tab === 'Home' && (
              <section className="moods-section">
                <div className="section-title-row"><div><span className="section-kicker">IN THE MOMENT</span><h2>Live moods <span className="live-dot" /></h2></div><button className="text-button" onClick={() => { setThreadSearch(''); setTab('Chats') }}>See all <ArrowUpRight size={13} /></button></div>
                <div className="mood-rail">
                  {moodThreads.map(({ peer: person, id }) => (
                    <button className="mood-person" key={id} onClick={() => void openThread(person)}>
                      <span className="mood-avatar-wrap"><Avatar profile={person} /><span className="mood-indicator">{moodLabel(person.mood)}</span></span>
                      <strong>{person.full_name.split(' ')[0]}</strong><small>{person.mood}</small>
                    </button>
                  ))}
                  <button className="mood-person add-mood" onClick={() => { setViewedProfile(profile); setShowProfileSettings(true); setTab('Profile') }}><span className="add-mood-avatar">+</span><strong>Your mood</strong><small>Set a status</small></button>
                </div>
              </section>
            )}
            {tab === 'Home' && (
              <section className="crush-section" aria-label="Crush and confession feed">
                <div className="crush-section-heading">
                  <div><span className="section-kicker">SAY IT SAFELY</span><h2>Crush &amp; Confession</h2></div>
                  <button type="button" className="secret-crush-button" disabled={!realMode} onClick={() => {
                    setSecretCrushUsername('')
                    setSecretCrushMatch(null)
                    setShowSecretCrushModal(true)
                  }}><Sparkles size={15} />Secret Crush Match</button>
                </div>

                {realMode ? (
                  <>
                    <form className="confession-composer" onSubmit={(event) => void submitConfession(event)}>
                      <div className="confession-type-tabs" role="group" aria-label="Choose a post type">
                        <button type="button" className={confessionCategory === 'confession' ? 'selected' : ''} aria-pressed={confessionCategory === 'confession'} onClick={() => setConfessionCategory('confession')}>Confession</button>
                        <button type="button" className={confessionCategory === 'crush' ? 'selected' : ''} aria-pressed={confessionCategory === 'crush'} onClick={() => setConfessionCategory('crush')}>Crush</button>
                      </div>
                      <textarea value={confessionContent} onChange={(event) => setConfessionContent(event.target.value)} maxLength={2000} placeholder={confessionCategory === 'crush' ? 'Share a sweet crush thought…' : 'Share what’s on your mind…'} aria-label={`${confessionCategory} text`} />
                      <div className="confession-composer-footer">
                        <label className="anonymous-toggle"><input type="checkbox" checked={confessionAnonymous} onChange={(event) => setConfessionAnonymous(event.target.checked)} /><span>Post Anonymously</span></label>
                        <button type="submit" className="confession-post-button" disabled={confessionPosting || !confessionContent.trim()}>{confessionPosting ? 'Posting…' : 'Post'}<Send size={14} /></button>
                      </div>
                    </form>

                    {confessionsLoading && !confessions.length && <div className="confession-empty"><span className="feed-loading-dot" />Loading confessions…</div>}
                    {!confessionsLoading && !confessions.length && <div className="confession-empty"><Ghost size={24} /><strong>Nothing confessed yet</strong><span>Be the first to share a thought, anonymously or by handle.</span></div>}
                    <div className="confession-list">
                      {confessions.map((confession) => (
                        <article className="confession-card" key={confession.id}>
                          <header className="confession-card-header">
                            <span className={`confession-author-icon ${confession.is_anonymous ? 'anonymous' : ''}`}>
                              {confession.is_anonymous ? <Ghost size={15} /> : <UserRound size={15} />}
                            </span>
                            <strong>{confession.is_anonymous ? 'Anonymous' : `@${confession.author_handle ?? ''}`}</strong>
                            <span className={`confession-category ${confession.category}`}>{confession.category === 'crush' ? 'Crush' : 'Confession'}</span>
                            <time dateTime={confession.created_at}>{relativeTime(confession.created_at)}</time>
                          </header>
                          <p className="confession-content">{confession.content}</p>
                          <div className="confession-actions">
                            <button type="button" className={`confession-action ${confession.is_starred ? 'is-starred' : ''}`} onClick={() => void toggleConfessionStar(confession)} disabled={confessionStarBusy !== null} aria-pressed={confession.is_starred} aria-label={confession.is_starred ? 'Remove star' : 'Star confession'}>
                              <Star size={15} fill={confession.is_starred ? 'currentColor' : 'none'} /><span>{confession.star_count || 'Star'}</span>
                            </button>
                            <button type="button" className="confession-action" onClick={() => void toggleConfessionCommentList(confession.id)} aria-expanded={openConfessionComments === confession.id}>
                              <MessageSquare size={15} /><span>Comment</span>
                            </button>
                          </div>
                          {openConfessionComments === confession.id && (
                            <div className="confession-comments">
                              {(confessionComments[confession.id] ?? []).map((comment) => (
                                <div className="confession-comment" key={comment.id}>
                                  <Avatar profile={comment.author} size="tiny" />
                                  <div><strong>{visibleName(comment.author)}</strong><p>{comment.content}</p><time>{relativeTime(comment.created_at)}</time></div>
                                </div>
                              ))}
                              <form className="confession-comment-form" onSubmit={(event) => void addConfessionComment(event, confession.id)}>
                                <input value={confessionCommentText} onChange={(event) => setConfessionCommentText(event.target.value)} maxLength={1000} placeholder="Write a kind comment…" aria-label="Write a comment" />
                                <button type="submit" disabled={confessionCommentBusy || !confessionCommentText.trim()} aria-label="Send comment"><Send size={14} /></button>
                              </form>
                            </div>
                          )}
                        </article>
                      ))}
                    </div>
                  </>
                ) : (
                  <div className="confession-empty"><Ghost size={24} /><strong>Sign in to join in</strong><span>Crush &amp; Confession is available for signed-in accounts.</span></div>
                )}

              </section>
            )}
            {tab === 'Chats' && <section className="chats-section">
              <div className="section-title-row chats-title">
                <div><span className="section-kicker">YOUR PEOPLE</span><h2>All chats</h2></div>
                <div className="chat-list-actions">
                  <button className="new-chat-button" onClick={startNewChat} aria-label="Start a new chat"><MessageCircle size={17} /><span>New chat</span></button>
                  {tab === 'Chats' && (
                    <div className="chat-menu-wrap" ref={chatMenuRef}>
                      <button
                        ref={chatMenuTriggerRef}
                        type="button"
                        className="chat-menu-trigger"
                        aria-label="Chat list options"
                        aria-haspopup="menu"
                        aria-expanded={showChatMenu}
                        aria-controls="chat-list-menu"
                        onClick={() => setShowChatMenu((open) => !open)}
                      >
                        <MoreVertical size={18} />
                      </button>
                      <div id="chat-list-menu" className={`chat-menu ${showChatMenu ? 'is-open' : ''}`} role="menu" aria-hidden={!showChatMenu}>
                        <button type="button" className="chat-menu-item" role="menuitem" tabIndex={showChatMenu ? 0 : -1} onClick={() => handleChatMenuAction('new-group')}><Users size={16} /><span>New group</span></button>
                        <button type="button" className="chat-menu-item" role="menuitem" tabIndex={showChatMenu ? 0 : -1} onClick={() => handleChatMenuAction('select-chats')}><CheckSquare size={16} /><span>Select chats</span></button>
                        <button type="button" className="chat-menu-item" role="menuitem" tabIndex={showChatMenu ? 0 : -1} onClick={() => void markAllChatsRead()}><CheckCheck size={16} /><span>Read all</span></button>
                        <button type="button" className="chat-menu-item" role="menuitem" tabIndex={showChatMenu ? 0 : -1} onClick={() => handleChatMenuAction('archived')}><Archive size={16} /><span>Archived chats</span></button>
                        <button type="button" className="chat-menu-item" role="menuitem" tabIndex={showChatMenu ? 0 : -1} onClick={() => handleChatMenuAction('locked')}><Lock size={16} /><span>Locked chats</span></button>
                        <button type="button" className="chat-menu-item" role="menuitem" tabIndex={showChatMenu ? 0 : -1} onClick={() => handleChatMenuAction('starred')}><Star size={16} /><span>Starred messages</span></button>
                        <div className="chat-menu-divider" />
                        <button type="button" className="chat-menu-item" role="menuitem" tabIndex={showChatMenu ? 0 : -1} onClick={() => handleChatMenuAction('privacy')}><Shield size={16} /><span>Privacy &amp; Security</span></button>
                        <button type="button" className="chat-menu-item" role="menuitem" tabIndex={showChatMenu ? 0 : -1} onClick={() => handleChatMenuAction('settings')}><Settings size={16} /><span>Settings</span></button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
              {tab === 'Chats' && <label className="search-field chat-search" htmlFor="chat-search"><Search size={15} /><input id="chat-search" placeholder="Search your chats" value={threadSearch} onChange={(event) => setThreadSearch(event.target.value)} /></label>}
              {filteredThreads.length ? (
                <div className="thread-list">
                  {filteredThreads.map(({ thread, latestMessage }, index) => {
                    const last = latestMessage
                    return (
                      <button className="thread-row" key={thread.id} onClick={() => void openThread(thread.peer)}>
                        <span className="thread-avatar-wrap"><Avatar profile={thread.peer} /><i className={`presence-dot ${index < 2 ? 'present' : ''}`} /></span>
                        <span className="thread-main"><span className="thread-name-line"><strong>{visibleName(thread.peer)}</strong><time>{timeLabel(last?.created_at)}</time></span><span className="thread-preview">{last?.video_url ? '▶ Video' : last?.image_url ? '▧ Photo' : last?.audio_url ? '🎙 Voice message' : last?.content ?? 'Start a conversation'}</span><span className="mood-tag"><span>{moodLabel(thread.peer.mood)}</span>{thread.peer.mood}</span></span>
                        {!!thread.unreadCount && <span className="unread-count">{thread.unreadCount > 9 ? '9+' : thread.unreadCount}</span>}
                      </button>
                    )
                  })}
                </div>
              ) : (
                <div className="empty-state"><span className="empty-state-icon"><Users size={20} /></span><strong>{threadSearch ? 'No matches just yet' : 'No conversations yet'}</strong><p>{threadSearch ? 'Try another name or username in your chats.' : 'Start a private conversation with someone you know.'}</p><button className="button-secondary" onClick={startNewChat}>Find your people <ArrowUpRight size={14} /></button></div>
              )}
            </section>}
          </div>
        )}

        {showSecretCrushModal && (
          <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowSecretCrushModal(false) }}>
            <section className="new-chat-modal secret-crush-modal" role="dialog" aria-modal="true" aria-labelledby="secret-crush-title">
              <div className="modal-title-row"><div><span className="section-kicker">JUST BETWEEN YOU TWO</span><h2 id="secret-crush-title">Secret Crush Match</h2></div><button type="button" className="header-icon" onClick={() => setShowSecretCrushModal(false)} aria-label="Close"><X size={19} /></button></div>
              <p className="secret-crush-description">Enter their @username. Your crush stays private unless they’ve added you too.</p>
              <form onSubmit={(event) => void submitSecretCrush(event)}>
                <label className="field-label" htmlFor="secret-crush-username">Their username</label>
                <div className="secret-crush-input"><span>@</span><input id="secret-crush-username" value={secretCrushUsername} onChange={(event) => setSecretCrushUsername(event.target.value.replace(/^@/, '').replace(/[^a-zA-Z0-9_]/g, '').toLowerCase())} minLength={3} maxLength={24} pattern="[a-zA-Z0-9_]+" placeholder="username" required /></div>
                <button type="submit" className="secret-crush-submit" disabled={secretCrushBusy || secretCrushUsername.length < 3}>{secretCrushBusy ? 'Checking privately…' : 'Send secret crush'}<Sparkles size={15} /></button>
              </form>
              {secretCrushMatch === true && <div className="secret-crush-match" role="status"><span>💕</span><strong>It’s a Match!</strong><small>You both secretly chose each other.</small></div>}
              {secretCrushMatch === false && <div className="secret-crush-private" role="status"><LockKeyhole size={15} /><span>Your crush stays secret. We’ll only tell you if it’s mutual.</span></div>}
            </section>
          </div>
        )}

        {!activeThread && <nav className="bottom-nav" aria-label="Main navigation">
          {([
            { name: 'Home' as const, Icon: HomeIcon },
            { name: 'Chats' as const, Icon: Users },
            { name: 'Feed' as const, Icon: Newspaper },
            { name: 'Profile' as const, Icon: UserRound },
          ]).map(({ name, Icon }) => (
            <button key={name} className={`nav-item ${tab === name ? 'active' : ''}`} onClick={() => {
              setTab(name)
              setSearch('')
              setThreadSearch('')
              scheduleProfileSearch('', 'top')
              if (name === 'Feed') void refreshFeed()
              if (name === 'Profile') {
                setViewedProfile(profile)
                setShowProfileSettings(false)
              }
            }} aria-current={tab === name ? 'page' : undefined}>
              <span className="nav-icon-wrap"><Icon size={19} strokeWidth={tab === name ? 2.2 : 1.8} fill={name === 'Home' && tab === 'Home' ? '#5b5fef24' : 'none'} />{name === 'Chats' && unreadTotal > 0 && <span className="nav-unread-badge" aria-label={`${unreadTotal} unread messages`}>{unreadTotal > 9 ? '9+' : unreadTotal}</span>}</span><span>{name}</span>
            </button>
          ))}
        </nav>}

        {showNewChat && (
          <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowNewChat(false) }}>
            <section className="new-chat-modal" role="dialog" aria-modal="true" aria-labelledby="new-chat-title">
              <div className="modal-title-row"><div><span className="section-kicker">YOUR PEOPLE</span><h2 id="new-chat-title">Start a conversation</h2></div><button className="header-icon" onClick={() => setShowNewChat(false)} aria-label="Close"><X size={19} /></button></div>
              <label className="search-field modal-search" htmlFor="new-chat-search"><Search size={16} /><input id="new-chat-search" autoFocus placeholder="Exact @username or full phone number" value={newChatSearch} onChange={(event) => updateNewChatSearch(event.target.value)} /></label>
              <div className="contact-list">
                {!newChatSearch.trim() && <p className="contact-empty">Search by exact @username or full phone number with country code.</p>}
                {newChatSearch.trim() && newChatSearchBusy && <p className="contact-empty">Searching for an exact match…</p>}
                {newChatSearch.trim() && !newChatSearchBusy && newChatSearchError && <p className="contact-empty search-error">{newChatSearchError}</p>}
                {newChatSearch.trim() && !newChatSearchBusy && !newChatSearchError && newChatSearchResult && (
                  <div className="contact-row">
                    <button type="button" className="contact-open" onClick={() => void openThread(newChatSearchResult)}><Avatar profile={newChatSearchResult} size="small" /><span><strong>{newChatSearchResult.full_name}</strong><small>@{newChatSearchResult.ghost_id} · {newChatSearchResult.mood}</small></span><ArrowUpRight size={16} /></button>
                    <FollowButton
                      following={followingIds.includes(newChatSearchResult.id)}
                      disabled={!realMode || !followsLoaded || followBusyId !== null}
                      onClick={() => void toggleFollow(newChatSearchResult)}
                    />
                  </div>
                )}
                {newChatSearch.trim() && !newChatSearchBusy && !newChatSearchError && !newChatSearchResult && <p className="contact-empty">No exact match found. Check the username or phone number.</p>}
              </div>
              <p className="modal-privacy"><LockKeyhole size={13} /> Only people with a Kotha profile appear here.</p>
            </section>
          </div>
        )}
        {showCallOptions && activeThread && (
          <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowCallOptions(false) }}>
            <section className="new-chat-modal call-options-modal" role="dialog" aria-modal="true" aria-labelledby="call-options-title">
              <div className="modal-title-row"><div><span className="section-kicker">CALL {visibleName(activeThread.peer).toUpperCase()}</span><h2 id="call-options-title">Choose how to call</h2></div><button className="header-icon" onClick={() => setShowCallOptions(false)} aria-label="Close"><X size={19} /></button></div>
              <button className="call-option" onClick={() => { setShowCallOptions(false); void startCall(activeThread) }}><PhoneCall size={18} /><span><strong>Internet voice call</strong><small>Call in Kotha using your microphone</small></span><ArrowUpRight size={16} /></button>
              <button className="call-option" onClick={() => { setShowCallOptions(false); void startCall(activeThread, 'video') }}><Video size={18} /><span><strong>Video call</strong><small>Call with your camera and microphone</small></span><ArrowUpRight size={16} /></button>
              {!activeThread.peer.hide_phone && <button className="call-option" onClick={() => void callPhoneNumber()} disabled={startingPhoneCall}><Phone size={18} /><span><strong>Phone network call</strong><small>{startingPhoneCall ? 'Opening phone number…' : 'Open your device phone dialer'}</small></span><ArrowUpRight size={16} /></button>}
              <p className="call-privacy"><LockKeyhole size={13} /> Public call signaling is visible to anyone who knows this conversation ID. Direct audio may reveal network addresses to the other caller and STUN service.</p>
            </section>
          </div>
        )}
        {showPeerProfile && activeThread && (
          <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowPeerProfile(false) }}>
            <section className="new-chat-modal call-options-modal" role="dialog" aria-modal="true" aria-labelledby="peer-profile-title">
              <div className="modal-title-row"><div><span className="section-kicker">CONTACT PROFILE</span><h2 id="peer-profile-title">{visibleName(activeThread.peer)}</h2></div><button className="header-icon" onClick={() => setShowPeerProfile(false)} aria-label="Close"><X size={19} /></button></div>
              <div className="peer-profile-card">
                <Avatar profile={activeThread.peer} size="large" />
                <div><strong>{activeThread.peer.full_name}</strong><span>@{activeThread.peer.ghost_id}</span><small>{activeThread.peer.mood}</small></div>
              </div>
              <div className="profile-follow-stats peer-follow-stats" aria-label="Follower and following counts">
                <span><strong>{followStats[activeThread.peer.id]?.followers ?? 0}</strong> Followers</span>
                <span><strong>{followStats[activeThread.peer.id]?.following ?? 0}</strong> Following</span>
              </div>
              {activeThread.peer.id !== profile.id && (
                <FollowButton
                  following={followingIds.includes(activeThread.peer.id)}
                  disabled={!realMode || !followsLoaded || followBusyId !== null}
                  onClick={() => void toggleFollow(activeThread.peer)}
                />
              )}
            </section>
          </div>
        )}
        {showMediaPanel && activeThread && (
          <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowMediaPanel(false) }}>
            <section className="new-chat-modal call-options-modal media-panel" role="dialog" aria-modal="true" aria-labelledby="shared-items-title">
              <div className="modal-title-row"><div><span className="section-kicker">SHARED IN THIS CHAT</span><h2 id="shared-items-title">Media, links &amp; docs</h2></div><button className="header-icon" onClick={() => setShowMediaPanel(false)} aria-label="Close"><X size={19} /></button></div>
              <div className="shared-items-list">
                {sharedItems.length ? sharedItems.slice().reverse().map((item) => (
                  <div className="shared-item" key={item.id}>
                    {item.image_url && <button type="button" className="shared-media-preview" aria-label="View shared image full screen" onClick={() => { if (item.image_url) setFullscreenMedia({ kind: 'image', src: item.image_url }) }}><img src={item.image_url} alt="Shared in chat" /></button>}
                    {item.video_url && <button type="button" className="shared-media-preview shared-video-preview" aria-label="Play shared video full screen" onClick={() => { if (item.video_url) setFullscreenMedia({ kind: 'video', src: item.video_url }) }}><video src={item.video_url} muted preload="metadata" playsInline /><span className="video-play-overlay"><Play size={22} fill="currentColor" /></span></button>}
                    {item.audio_url && <VoiceMessagePlayer src={item.audio_url} />}
                    {item.content?.match(/https?:\/\/[^\s]+/g)?.map((url, index) => <a className="shared-link" href={url} target="_blank" rel="noreferrer" key={`${item.id}-${index}`}>{url}</a>)}
                    <small>{dateLabel(item.created_at)}</small>
                  </div>
                )) : <p className="shared-items-empty">No media, links, or documents shared yet.</p>}
              </div>
            </section>
          </div>
        )}
        {showWallpaperPicker && activeThread && (
          <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowWallpaperPicker(false) }}>
            <section className="new-chat-modal call-options-modal" role="dialog" aria-modal="true" aria-labelledby="wallpaper-title">
              <div className="modal-title-row"><div><span className="section-kicker">PERSONALIZE THIS CHAT</span><h2 id="wallpaper-title">Wallpaper &amp; theme</h2></div><button className="header-icon" onClick={() => setShowWallpaperPicker(false)} aria-label="Close"><X size={19} /></button></div>
              <div className="wallpaper-choices">
                {CHAT_WALLPAPERS.map((wallpaper) => (
                  <button type="button" className={`wallpaper-choice ${(chatWallpapers[activeThread.id] ?? 'default') === wallpaper.id ? 'selected' : ''}`} aria-pressed={(chatWallpapers[activeThread.id] ?? 'default') === wallpaper.id} onClick={() => changeChatWallpaper(wallpaper.id)} key={wallpaper.id}>
                    <span className="wallpaper-swatch" style={{ backgroundColor: wallpaper.color }} />
                    <span>{wallpaper.name}</span>
                    {(chatWallpapers[activeThread.id] ?? 'default') === wallpaper.id && <Check size={15} />}
                  </button>
                ))}
              </div>
            </section>
          </div>
        )}
        {fullscreenMedia && (
          <div className="media-lightbox" onClick={() => setFullscreenMedia(null)}>
            <section className="media-lightbox-content" role="dialog" aria-modal="true" aria-label={fullscreenMedia.kind === 'image' ? 'Full-screen image' : 'Full-screen video'} onClick={(event) => event.stopPropagation()}>
              <button type="button" className="media-lightbox-close" aria-label="Close full-screen media" onClick={() => setFullscreenMedia(null)}><X size={21} /></button>
              {fullscreenMedia.kind === 'image'
                ? <img src={fullscreenMedia.src} alt="Full-screen shared image" />
                : <video src={fullscreenMedia.src} controls autoPlay playsInline />}
            </section>
          </div>
        )}
        {call && <audio ref={remoteAudio} className="call-remote-audio" autoPlay playsInline aria-label="Call audio" />}
        {call && !callMinimized && (
          <div className={`call-backdrop messenger-call ${call.media === 'video' ? 'messenger-video-call' : 'messenger-audio-call'}`}>
            {call.media === 'video' && (
              <>
                {remoteStream
                  ? <video ref={remoteVideo} className="messenger-remote-video" autoPlay playsInline muted aria-label="Remote video" />
                  : <div className="messenger-video-placeholder"><Avatar profile={call.thread.peer} size="large" /></div>}
                <div className="messenger-call-top">
                  <div><h2 id="active-call-title">{visibleName(call.thread.peer)}</h2><span>@{call.thread.peer.ghost_id} · {call.status === 'connected' ? formatDuration(callElapsed) : call.status === 'ringing' ? 'Incoming video call' : 'Connecting…'}</span></div>
                </div>
                {localStream && <video ref={localVideo} className="messenger-local-video" style={{ transform: facingMode === 'user' ? 'scaleX(-1)' : 'none' }} muted autoPlay playsInline aria-label="Your camera preview" />}
              </>
            )}
            {call.media === 'audio' && (
              <div className="messenger-audio-stage">
                <div className="messenger-avatar-ring">
                  <div className="messenger-pulse-ring" />
                  <Avatar profile={call.thread.peer} size="large" />
                </div>
                <h2 id="active-call-title">{call.thread.peer.full_name || visibleName(call.thread.peer)}</h2>
                <p className="messenger-username">@{call.thread.peer.ghost_id}</p>
                <p className="messenger-call-status">{call.status === 'connected' ? formatDuration(callElapsed) : call.status === 'ringing' ? 'Incoming voice call…' : call.status === 'calling' ? 'Calling…' : 'Connecting…'}</p>
              </div>
            )}
            {audioNeedsTap && <button className="enable-call-audio" onClick={() => void enableRemoteAudio()}>Tap to enable call audio</button>}
            {call.connectionIssue && <div className="call-connection-warning" role="alert"><span>Connection failed — try switching network or retrying</span><button type="button" onClick={() => void retryCall()}>Retry</button></div>}
            {call.direction === 'incoming' && call.status === 'ringing' ? (
              <div className="messenger-call-actions incoming-call-actions">
                <button className="messenger-call-action decline" aria-label="Decline call" onClick={() => void declineCall()}><PhoneOff size={22} /><span>Decline</span></button>
                <button className="messenger-call-action answer" aria-label="Accept call" onClick={() => void answerCall()}><PhoneCall size={22} /><span>Accept</span></button>
              </div>
            ) : (
              <div className="messenger-call-actions">
                {call.media === 'video' && (
                  <>
                    <button className={`messenger-call-action ${call.videoMuted ? 'muted' : ''}`} aria-label={call.videoMuted ? 'Turn camera on' : 'Turn camera off'} onClick={toggleVideo}>{call.videoMuted ? <VideoOff size={21} /> : <Video size={21} />}<span>Camera</span></button>
                    <button className="messenger-call-action" aria-label="Flip camera" onClick={() => void flipCamera()}><Repeat2 size={21} /><span>Flip</span></button>
                  </>
                )}
                {call.media === 'audio' && (
                  <button className={`messenger-call-action ${speakerOn ? '' : 'muted'}`} aria-label={speakerOn ? 'Use normal speaker' : 'Use speaker'} onClick={() => setSpeakerOn((value) => !value)}><Volume2 size={21} /><span>Speaker</span></button>
                )}
                <button className={`messenger-call-action ${call.muted ? 'muted' : ''}`} aria-label={call.muted ? 'Unmute microphone' : 'Mute microphone'} onClick={toggleMute}>{call.muted ? <MicOff size={21} /> : <Mic size={21} />}<span>Mute</span></button>
                <button className="messenger-call-action minimize" aria-label="Minimize call" onClick={() => setCallMinimized(true)}><ChevronDown size={23} /><span>Minimize</span></button>
                <button className="messenger-call-action decline" aria-label="End call" onClick={() => void hangUp()}><PhoneOff size={22} /><span>End</span></button>
              </div>
            )}
          </div>
        )}
        {call && callMinimized && (
          <button type="button" className={`floating-call-pill ${call.media === 'video' ? 'floating-video-call' : 'floating-audio-call'}`} aria-label="Restore call" onClick={() => setCallMinimized(false)}>
            {call.media === 'video' ? (
              <>
                {remoteStream
                  ? <video ref={miniRemoteVideo} className="floating-call-preview" autoPlay playsInline muted aria-label="Minimized remote video" />
                  : <span className="floating-call-avatar"><Avatar profile={call.thread.peer} size="small" /></span>}
                {localStream && <video ref={miniLocalVideo} className="floating-self-preview" style={{ transform: facingMode === 'user' ? 'scaleX(-1)' : 'none' }} muted autoPlay playsInline aria-label="Minimized self preview" />}
              </>
            ) : (
              <span className="floating-call-avatar"><Avatar profile={call.thread.peer} size="small" /><i /></span>
            )}
            <span className="floating-call-copy">
              <strong>{call.thread.peer.full_name || visibleName(call.thread.peer)}</strong>
              <small>{call.status === 'connected' ? formatDuration(callElapsed) : call.status === 'ringing' ? 'Incoming call' : 'Connecting…'}</small>
            </span>
            <span className="floating-call-controls" onClick={(event) => event.stopPropagation()}>
              <span role="button" tabIndex={0} className={`floating-mini-action ${call.muted ? 'muted' : ''}`} aria-label={call.muted ? 'Unmute microphone' : 'Mute microphone'} onClick={toggleMute} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') toggleMute() }}>{call.muted ? <MicOff size={16} /> : <Mic size={16} />}</span>
              <span role="button" tabIndex={0} className="floating-mini-action end" aria-label="End call" onClick={() => void hangUp()} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') void hangUp() }}><PhoneOff size={16} /></span>
            </span>
          </button>
        )}
        {call && callMinimized && call.connectionIssue && <div className="floating-call-warning" role="alert"><span>Connection failed — try switching network or retrying</span><button type="button" onClick={() => void retryCall()}>Retry</button></div>}
        {call && callMinimized && audioNeedsTap && <button type="button" className="floating-audio-enable" onClick={() => void enableRemoteAudio()}>Tap to enable call audio</button>}
      </section>
      <span className="desktop-caption"><ShieldCheck size={13} /> A quieter kind of connection.</span>
    </main>
  )
}
