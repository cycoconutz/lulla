import type { EventRecord } from './types'
import { toOunces } from './units'

export interface TodaySummary {
  feedingCount: number
  diaperCount: number
  milkOunces: number
  sleepMinutes: number
  breastMinutes: number
  solidsCount: number
  wetDiapers: number
  dirtyDiapers: number
}

export function summarizeToday(events: EventRecord[]): TodaySummary {
  const s: TodaySummary = {
    feedingCount: 0,
    diaperCount: 0,
    milkOunces: 0,
    sleepMinutes: 0,
    breastMinutes: 0,
    solidsCount: 0,
    wetDiapers: 0,
    dirtyDiapers: 0,
  }
  for (const e of events) {
    if (['feeding', 'sleep', 'diaper', 'routine'].includes(e.type) === false) continue
    if (e.type === 'sleep') {
      s.sleepMinutes += durationMinutes(e)
    } else if (e.type === 'diaper') {
      s.diaperCount += 1
      const p = e.payload as { status: string }
      if (p.status === 'wet') s.wetDiapers += 1
      if (p.status === 'dirty' || p.status === 'mixed') s.dirtyDiapers += 1
    } else if (e.type === 'feeding') {
      s.feedingCount += 1
      const p = e.payload as { kind: string; amount?: number; unit?: 'oz' | 'ml'; durationSeconds?: number; foods?: string[] }
      // `amount` is optional on a nursing session, so a session logged without
      // one adds minutes but no volume.
      if ((p.kind === 'bottle' || p.kind === 'pump' || p.kind === 'breast') && p.amount && p.unit) {
        s.milkOunces += toOunces(p.amount, p.unit)
      }
      if (p.kind === 'breast' && p.durationSeconds) s.breastMinutes += p.durationSeconds / 60
      if (p.kind === 'solids' && p.foods) s.solidsCount += 1
    }
  }
  return s
}

export function durationMinutes(e: EventRecord): number {
  if (!e.endedAt) return 0
  return Math.round((new Date(e.endedAt).getTime() - new Date(e.startedAt).getTime()) / 60000)
}

export interface StatusCards {
  feedText: string
  feedDetail: string
  sleepText: string
  diaperText: string
  lastSleep: EventRecord | null
}

export function selectStatusCards(events: EventRecord[], now = new Date()): StatusCards {
  const byType = (t: string) => events.filter((e) => e.type === t)
  const last = (arr: EventRecord[]) => arr.sort((a, b) => a.startedAt.localeCompare(b.startedAt)).at(-1)
  const feed = [...byType('feeding')].sort((a, b) => a.startedAt.localeCompare(b.startedAt)).at(-1)
  const sleep = last(byType('sleep'))
  const diaper = last(byType('diaper'))
  return {
    feedText: feed ? elapsedSince(feed.startedAt, now) : '—',
    feedDetail: feed ? summarizeFeed(feed) : '',
    sleepText: sleep
      ? sleep.endedAt
        ? `${durationMinutes(sleep)}m`
        : 'asleep now'
      : '—',
    diaperText: diaper ? summarizeDiaper(diaper) : '—',
    lastSleep: sleep ?? null,
  }
}

/** Time since a feed began, to the minute: "2h 15m ago". */
function elapsedSince(iso: string, now: Date): string {
  const mins = Math.floor((now.getTime() - new Date(iso).getTime()) / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h ${mins % 60}m ago`
  return `${Math.floor(hours / 24)}d ago`
}

function summarizeFeed(e: EventRecord): string {
  const p = e.payload as { kind: string; side?: string; amount?: number; unit?: string }
  const side = p.side === 'left' ? 'Left' : p.side === 'right' ? 'Right' : 'Both'
  const amount = p.amount && p.unit ? ` · ${p.amount} ${p.unit}` : ''
  switch (p.kind) {
    case 'breast':
      return `${side} breast${amount}`
    case 'bottle':
      return `Bottle${amount}`
    case 'pump':
      return `Pump ${side.toLowerCase()}${amount}`
    case 'solids':
      return 'Solids'
    default:
      return ''
  }
}

function summarizeDiaper(e: EventRecord): string {
  const p = e.payload as { status: string }
  const at = new Date(e.startedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  const main = p.status === 'mixed' ? 'wet + dirty' : p.status
  return `${at} · ${main}`
}