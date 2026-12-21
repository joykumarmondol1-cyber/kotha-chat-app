import { MessageCircle } from 'lucide-react'
import type { Profile } from '../lib/types'

export function Avatar({ profile, size = 'normal', className = '' }: { profile: Pick<Profile, 'full_name' | 'avatar_url' | 'mood'>; size?: 'tiny' | 'small' | 'normal' | 'large'; className?: string }) {
  const initials = profile.full_name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? '').join('') || 'K'
  return (
    <span className={`avatar avatar-${size} ${className}`}>
      {profile.avatar_url ? <img src={profile.avatar_url} alt="" /> : initials}
    </span>
  )
}

export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`brand-lockup ${compact ? 'brand-compact' : ''}`}>
      <span className="brand-icon"><MessageCircle size={compact ? 20 : 25} strokeWidth={2.2} /><i /></span>
      <span className="brand-word">Kotha<span>.</span></span>
    </div>
  )
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: () => void; label: string }) {
  return <button type="button" className={`toggle ${checked ? 'is-on' : ''}`} role="switch" aria-checked={checked} aria-label={label} onClick={onChange}><span /></button>
}
