import type { League, Team } from '../core/types.ts'

export function ago(time: number | string | null, now = Date.now()): string {
  if (time === null) return 'time unknown'
  const minutes = Math.round((now - new Date(time).getTime()) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 36) return `${hours} hr ago`
  return `${Math.round(hours / 24)} days ago`
}

export const record = (t: Team) => `${t.wins}-${t.losses}${t.ties ? `-${t.ties}` : ''}`
export const pts = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
export const ordinal = (n: number) => {
  const tens = n % 100
  return `${n}${tens >= 11 && tens <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`
}
export const teamLabel = (t: Team) => t.teamName ?? t.manager
export const teamOf = (l: League, rosterId: number) => l.teams.find((t) => t.rosterId === rosterId)
export const compact = (n: number) => new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n)

export const FORMAT_LABEL = { redraft: 'Redraft', keeper: 'Keeper', dynasty: 'Dynasty' } as const
export const STANCE_LABEL = { 'win-now': 'Win now', contending: 'Contending', rebuilding: 'Rebuilding' } as const

/** The app's view of a player's trade value, in words. */
export const OPINION = { more: 'Worth more', less: 'Worth less', same: 'About right', backup: 'Backup level' } as const
