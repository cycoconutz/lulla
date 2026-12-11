import { useEffect, useState } from 'react'
import { useSyncStore } from '../store/syncStore'
import { openSyncEvents } from './live'

const KICKOFF_MS = 4000
const POLL_MS = 60000
const HIDDEN_RETRY_MS = [5000, 30000]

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
 * Keeps a household device in sync while the app is on screen: shortly after any
 * local data revision, on focus, on a fixed interval and through the live stream.
 * A hidden app sends one last sync and then goes quiet, so a forgotten tab does
 * not keep the database awake.
 */
export function useAutoSync(enabled: boolean, rev: number): void {
  const visible = usePageVisible()

  useEffect(() => {
    if (!enabled) return
    const syncNow = useSyncStore.getState().syncNow
    let t: number | undefined
    const schedule = (delay: number) => {
      if (t !== undefined) window.clearTimeout(t)
      t = window.setTimeout(() => { void syncNow() }, delay)
    }
    if (!visible) {
      // Send right away, before the browser throttles or freezes the page. A
      // failed send retries a few times and on reconnect, then stays quiet.
      let failed = false
      let stopped = false
      let attempt = 0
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

    schedule(KICKOFF_MS)

    const onFocus = () => schedule(KICKOFF_MS)
    const poll = window.setInterval(() => { void syncNow() }, POLL_MS)
    window.addEventListener('focus', onFocus)
    return () => {
      window.clearTimeout(t)
      window.clearInterval(poll)
      window.removeEventListener('focus', onFocus)
    }
  }, [enabled, visible, rev])

  // The live stream has its own effect so local revisions do not reopen it.
  useEffect(() => {
    if (!enabled || !visible) return
    return openSyncEvents(() => { void useSyncStore.getState().syncNow() })
  }, [enabled, visible])
}
