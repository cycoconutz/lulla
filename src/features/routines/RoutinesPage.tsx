import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useSelectedChild } from '../../hooks/useChildren'
import { useExitTransition } from '../../hooks/useExitTransition'
import { eventsOnDay, recordEvent, deleteEvent } from '../../domain/repositories'
import type { EntityId } from '../../domain/types'
import { nowIso, formatTime, formatDuration } from '../../domain/time'
import { useUIStore } from '../../store/ui'
import { useNow } from '../../hooks/useNow'
import { db } from '../../db/schema'
import { Sheet } from '../../components/ui/Sheet'
import { EditEntrySheet } from '../shared/EditEntrySheet'
import { Check, Pencil, Trash2 } from 'lucide-react'
import type { EventRecord } from '../../domain/types'

const TIMED_ROUTINE = 'Tummy time'
const ROUTINE_PRESETS = ['Tummy time', 'Bath', 'Story time', 'Walk', 'Playtime', 'Massage', 'High chair time']

export function RoutinesPage() {
  const { selected } = useSelectedChild()

  if (!selected) return null
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-extrabold">Routines</h1>
      <Routines childId={selected.id!} />
    </div>
  )
}

function Routines({ childId }: { childId: EntityId }) {
  const [custom, setCustom] = useState('')
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<EventRecord | null>(null)
  const { isExiting, requestDelete } = useExitTransition<EntityId>((id) => void deleteEvent(id))
  const eventsToday = useLiveQuery(() => eventsOnDay(childId), [childId], [])
  const routines = useLiveQuery(() => db.events.where('type').equals('routine').and(() => true).toArray(), [])

  const activeTimers = useUIStore((s) => s.activeTimers)
  const stopTimer = useUIStore((s) => s.stopTimer)
  const now = useNow(1000)
  const tummyTimer = activeTimers.find(
    (t) => t.type === 'routine' && (t.payload as { name?: string }).name === TIMED_ROUTINE,
  )

  const log = (name: string) => {
    if (name === TIMED_ROUTINE) {
      if (!tummyTimer) {
        void useUIStore.getState().startTimer({
          childId,
          type: 'routine',
          startedAt: nowIso(),
          payload: { name, timed: true },
          createdAt: nowIso(),
        })
      }
      return
    }
    void recordEvent({
      childId,
      type: 'routine',
      startedAt: nowIso(),
      payload: { name },
      createdAt: nowIso(),
    })
    setCustom('')
    setOpen(false)
  }

  const todayRoutines = (eventsToday ?? []).filter((e) => e.type === 'routine')
  const doneNames = new Set(todayRoutines.flatMap((r) => [(r.payload as { name: string }).name]))

  const addCustom = () => {
    if (!custom.trim()) return
    log(custom.trim())
  }

  const allNames = useMemo(() => {
    const fromHistory = (routines ?? []).map((r) => (r.payload as { name: string }).name)
    return [...new Set([...ROUTINE_PRESETS, ...fromHistory])]
  }, [routines])

  return (
    <div className="space-y-4">
      {tummyTimer && (
        <div className="card flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-bold">Tummy time</p>
            <p className="text-xs text-muted">Started {formatTime(tummyTimer.startedAt)}</p>
          </div>
          <p className="font-mono text-xl font-extrabold tabular-nums text-gold-deep">
            {formatDuration(now.getTime() - new Date(tummyTimer.startedAt).getTime(), true)}
          </p>
          <button onClick={() => void stopTimer(tummyTimer)} className="btn-gold !px-4 !py-2 text-sm">
            Stop
          </button>
        </div>
      )}
      <div className="flex flex-wrap gap-1.5">
        {allNames.map((name) => (
          <button
            key={name}
            onClick={() => log(name)}
            className={`chip ${doneNames.has(name) ? 'chip-on' : ''}`}
          >
            {name} {doneNames.has(name) && <Check className="inline h-3.5 w-3.5 text-sage-deep" aria-hidden />}
          </button>
        ))}
      </div>
      <button onClick={() => setOpen(true)} className="btn-outline w-full">
        + Custom routine
      </button>

      <Sheet open={open} onClose={() => setOpen(false)} title="New routine">
        <div className="space-y-4">
          <input
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
            placeholder="e.g. Evening walk"
            className="w-full rounded-2xl border border-ink/10 bg-paper px-4 py-3 text-sm font-bold outline-none focus:border-gold"
          />
          <button onClick={addCustom} className="btn-gold w-full !py-4">
            Add & log now
          </button>
        </div>
      </Sheet>

      {todayRoutines.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-extrabold uppercase tracking-wider text-muted">Today</h2>
          <ul className="space-y-1.5">
            {[...todayRoutines]
              .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
              .map((e) => (
                <li
                  key={e.id}
                  className={`flex items-center justify-between rounded-xl bg-sand px-3 py-2 text-sm font-bold ${e.id && isExiting(e.id) ? 'list-item-exit' : ''}`}
                >
                  <span>{(e.payload as { name: string }).name}</span>
                  <span className="flex items-center gap-1.5">
                    <span className="text-muted">
                      {formatTime(e.startedAt)}
                      {e.endedAt
                        ? ` · ${formatDuration(new Date(e.endedAt).getTime() - new Date(e.startedAt).getTime(), true)}`
                        : (e.payload as { timed?: boolean }).timed
                          ? ' · running'
                          : ''}
                    </span>
                    <button
                      onClick={() => setEditing(e)}
                      className="rounded-lg p-1 text-muted hover:bg-ink/10"
                      aria-label={`Edit ${(e.payload as { name: string }).name} at ${formatTime(e.startedAt)}`}
                    >
                      <Pencil className="h-4 w-4" aria-hidden />
                    </button>
                    <button
                      onClick={() => e.id && requestDelete(e.id)}
                      className="rounded-lg p-1 text-muted hover:bg-rose/10 hover:text-rose-deep"
                      aria-label={`Delete ${(e.payload as { name: string }).name} at ${formatTime(e.startedAt)}`}
                    >
                      <Trash2 className="h-4 w-4" aria-hidden />
                    </button>
                  </span>
                </li>
              ))}
          </ul>
        </section>
      )}

      <EditEntrySheet event={editing} onClose={() => setEditing(null)} />
    </div>
  )
}
