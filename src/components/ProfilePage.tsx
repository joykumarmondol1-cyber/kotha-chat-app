import { useState } from 'react'
import { Bell, BellOff, Check, CircleHelp, LockKeyhole, LogOut, Settings2, ShieldCheck, Sparkles } from 'lucide-react'
import { MOODS, type Mood, type Profile } from '../lib/types'
import { moodLabel } from '../lib/demo'
import { Avatar, Toggle } from './ui'

interface ProfilePageProps {
  profile: Profile
  followers: number
  following: number
  updateProfile: (update: Partial<Profile>) => Promise<void>
  signOut: () => Promise<void>
  onEdit: () => void
  notificationPermission: NotificationPermission | 'unsupported'
  requestNotifications: () => Promise<void>
}

export default function ProfilePage({ profile, followers, following, updateProfile, signOut, onEdit, notificationPermission, requestNotifications }: ProfilePageProps) {
  const [saving, setSaving] = useState(false)
  const privacyItems: { key: 'hide_phone' | 'default_vanish' | 'default_silent'; title: string; description: string; icon: typeof LockKeyhole }[] = [
    { key: 'hide_phone', title: 'Hide phone number', description: 'Ghost Mode · Only you see it', icon: LockKeyhole },
    { key: 'default_vanish', title: 'Auto-delete chats', description: 'New chats start in Vanish Mode', icon: Sparkles },
    { key: 'default_silent', title: 'Silent messaging defaults', description: 'Send without a notification sound', icon: BellOff },
  ]

  async function changeMood(mood: Mood) {
    setSaving(true)
    try {
      await updateProfile({ mood })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="profile-view">
      <div className="profile-page-heading"><div><span className="section-kicker">YOUR SPACE, YOUR RULES</span><h2>My profile</h2></div><button className="header-icon" aria-label="Settings"><Settings2 size={19} /></button></div>
      <section className="profile-identity">
        <span className="profile-avatar-frame"><Avatar profile={profile} size="large" /><span className="verified-badge"><Check size={11} /></span></span>
        <div className="identity-copy"><h3>{profile.full_name}</h3><span className="identity-ghost">@{profile.ghost_id}</span><p>{profile.phone ? `${profile.phone.slice(0, 7)}... · ${profile.hide_phone ? 'Hidden' : 'Visible to connections'}` : 'Phone: hidden from everyone'}</p><div className="profile-follow-stats"><span><strong>{followers}</strong> Followers</span><span><strong>{following}</strong> Following</span></div></div>
        <button className="edit-profile" onClick={onEdit}>Edit</button>
      </section>
      <section className="profile-section">
        <div className="section-title-row profile-section-title"><div><span className="section-kicker">LET THEM KNOW</span><h3>Set your mood</h3></div><span className="section-caption">Visible to your people</span></div>
        <div className="mood-grid">{MOODS.map((mood) => <button key={mood} className={`mood-choice ${profile.mood === mood ? 'selected' : ''}`} onClick={() => void changeMood(mood)} disabled={saving}><span>{moodLabel(mood)}</span>{mood}{profile.mood === mood && <Check size={13} />}</button>)}</div>
      </section>
      <section className="profile-section notification-settings">
        <div className="section-title-row profile-section-title"><div><span className="section-kicker">STAY IN THE LOOP</span><h3>Notifications</h3></div><Bell size={17} className="privacy-shield" /></div>
        <div className="privacy-card notification-settings-row">
          <span className="privacy-icon"><Bell size={16} /></span>
          <span className="privacy-copy"><strong>Browser alerts</strong><small>{notificationPermission === 'granted' ? 'Message and call alerts are enabled.' : notificationPermission === 'denied' ? 'Blocked. Change this in your browser settings.' : notificationPermission === 'unsupported' ? 'Not supported by this browser.' : 'Allow alerts for incoming messages and calls.'} Sound unlocks on your first tap in Kotha.</small></span>
          <button type="button" className="notification-enable-button" onClick={() => void requestNotifications()} disabled={notificationPermission !== 'default'}>{notificationPermission === 'granted' ? 'Enabled' : notificationPermission === 'denied' ? 'Blocked' : notificationPermission === 'unsupported' ? 'Unavailable' : 'Enable'}</button>
        </div>
      </section>
      <section className="profile-section privacy-section">
        <div className="section-title-row profile-section-title"><div><span className="section-kicker">JUST FOR YOU</span><h3>Privacy settings</h3></div><ShieldCheck size={17} className="privacy-shield" /></div>
        <div className="privacy-card">
          {privacyItems.map(({ key, title, description, icon: Icon }) => (
            <div className="privacy-row" key={key}><span className="privacy-icon"><Icon size={16} /></span><span className="privacy-copy"><strong>{title}</strong><small>{description}</small></span><Toggle checked={profile[key]} onChange={() => void updateProfile({ [key]: !profile[key] })} label={title} /></div>
          ))}
        </div>
      </section>
      <div className="privacy-reassurance"><ShieldCheck size={16} /><span><strong>Your privacy is always in your hands.</strong><small>Your number is never shared without your permission.</small></span></div>
      <button className="sign-out-button" onClick={() => void signOut()}><LogOut size={16} /> Sign out</button>
      <div className="profile-version"><span>Kotha · Made with care</span><button aria-label="Help"><CircleHelp size={15} /></button></div>
    </div>
  )
}
