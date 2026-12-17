import { useCallback, useEffect, useRef, useState } from 'react'
import { useSyncStore } from '../store/syncStore'
import { openSyncEvents } from './live'

const KICKOFF_MS = 4000
const POLL_MS = 60000
const HIDDEN_RETRY_MS = [5000, 30000]
// Stop polling and close the live stream after this much quiet time, so a
// visible but unattended tab lets Neon scale Postgres back to zero.
const IDLE_MS = 5 * 60 * 1000
const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'touchstart', 'wheel', 'scroll'] as const

function usePageVisible(): boolean {
  const [visible, setVisible] = useState(() => document.visibilityState !== 'hidden')
  useEffect(() => {
    const update = () => setVisible(document.visibilityState !== 'hidden')
    document.addEventListener('visibilitychange', update)
    update()
    return () => document.removeEventListener('visibilitychange', update)
  }, [])
  return visible
}

/**
 * Keeps a household device in sync while the app is on screen and in use:
 * shortly after any local data revision, on focus, on a fixed interval and
 * through the live stream. A hidden app sends one last sync and then goes
 * quiet, so a forgotten tab does not keep the database awake. A visible app
 * also goes quiet after IDLE_MS without interaction or data changes, and wakes
 * on the next interaction, focus or visibility change.
 */
export function useAutoSync(enabled: boolean, rev: number): void {
  const visible = usePageVisible()
  const [idle, setIdle] = useState(false)
  const idleTimer = useRef<number | undefined>(undefined)

  const bump = useCallback(() => {
    setIdle(false)
    if (idleTimer.current !== undefined) window.clearTimeout(idleTimer.current)
    idleTimer.current = window.setTimeout(() => setIdle(true), IDLE_MS)
  }, [])

  // Any interaction or local data change counts as use.
  useEffect(() => {
    if (!enabled || !visible) return
    bump()
    for (const name of ACTIVITY_EVENTS) window.addEventListener(name, bump, { passive: true })
    window.addEventListener('focus', bump)
    return () => {
      for (const name of ACTIVITY_EVENTS) window.removeEventListener(name, bump)
      window.removeEventListener('focus', bump)
      if (idleTimer.current !== undefined) {
        window.clearTimeout(idleTimer.current)
        idleTimer.current = undefined
      }
    }
  }, [enabled, visible, bump])

  // A local revision while the timer runs counts as use too.
  useEffect(() => {
    if (enabled && visible) bump()
  }, [enabled, visible, rev, bump])

  useEffect(() => {
    if (!enabled) return
    const syncNow = useSyncStore.getState().syncNow
    if (!visible) {
      // Send right away, before the browser throttles or freezes the page. A
      // failed send retries a few times and on reconnect, then stays quiet.
      let failed = false
      let stopped = false
      let attempt = 0
      let t: number | undefined
      const send = async () => {
        failed = !(await syncNow())
        if (stopped || !failed || attempt >= HIDDEN_RETRY_MS.length) return
        t = window.setTimeout(() => { void send() }, HIDDEN_RETRY_MS[attempt++])
      }
      const onOnline = () => {
        if (!failed) return
        window.clearTimeout(t)
        void send()
      }
      t = window.setTimeout(() => { void send() }, 0)
      window.addEventListener('online', onOnline)
      return () => {
        stopped = true
        window.clearTimeout(t)
        window.removeEventListener('online', onOnline)
      }
    }
    if (idle) return

    let t: number | undefined
    const schedule = (delay: number) => {
      if (t !== undefined) window.clearTimeout(t)
      t = window.setTimeout(() => { void syncNow() }, delay)
    }
    schedule(KICKOFF_MS)

    const onFocus = () => schedule(KICKOFF_MS)
    const poll = window.setInterval(() => { void syncNow() }, POLL_MS)
    window.addEventListener('focus', onFocus)
    return () => {
      window.clearTimeout(t)
      window.clearInterval(poll)
      window.removeEventListener('focus', onFocus)
    }
  }, [enabled, visible, idle, rev])

  // The live stream has its own effect so local revisions do not reopen it.
  // A remote change also counts as use, keeping both sides live while either
  // device is active.
  useEffect(() => {
    if (!enabled || !visible || idle) return
    return openSyncEvents(() => {
      bump()
      void useSyncStore.getState().syncNow()
    })
  }, [enabled, visible, idle, bump])
}
