import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSyncStore } from '../store/syncStore'
import { openSyncEvents } from './live'
import { useAutoSync } from './useAutoSync'

vi.mock('./live', () => ({ openSyncEvents: vi.fn() }))

const syncNow = vi.fn(async () => true)
const close = vi.fn()

function setVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
  act(() => { document.dispatchEvent(new Event('visibilitychange')) })
}

describe('useAutoSync', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.mocked(openSyncEvents).mockReset().mockReturnValue(close)
    syncNow.mockClear()
    close.mockClear()
    useSyncStore.setState({ syncNow })
    setVisibility('visible')
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('syncs once when hidden, then stops polling and closes the stream', () => {
    renderHook(() => useAutoSync(true, 0))
    setVisibility('hidden')
    act(() => { vi.advanceTimersByTime(0) })
    expect(syncNow).toHaveBeenCalledTimes(1)
    expect(close).toHaveBeenCalledTimes(1)
    act(() => { vi.advanceTimersByTime(60 * 60 * 1000) })
    expect(syncNow).toHaveBeenCalledTimes(1)
  })

  it('retries a failed hidden sync a few times and on reconnect', async () => {
    syncNow.mockResolvedValue(false)
    renderHook(() => useAutoSync(true, 0))
    setVisibility('hidden')
    await act(() => vi.advanceTimersByTimeAsync(60 * 60 * 1000))
    expect(syncNow).toHaveBeenCalledTimes(3)
    syncNow.mockResolvedValue(true)
    await act(async () => { window.dispatchEvent(new Event('online')) })
    await act(async () => { window.dispatchEvent(new Event('online')) })
    expect(syncNow).toHaveBeenCalledTimes(4)
  })

  it('syncs and reopens the stream on return', () => {
    renderHook(() => useAutoSync(true, 0))
    setVisibility('hidden')
    act(() => { vi.advanceTimersByTime(0) })
    syncNow.mockClear()
    setVisibility('visible')
    expect(openSyncEvents).toHaveBeenCalledTimes(2)
    act(() => { vi.advanceTimersByTime(4000) })
    expect(syncNow).toHaveBeenCalledTimes(1)
    act(() => { vi.advanceTimersByTime(60000) })
    expect(syncNow).toHaveBeenCalledTimes(2)
  })

  it('does nothing when sync is not set up', () => {
    renderHook(() => useAutoSync(false, 0))
    setVisibility('hidden')
    act(() => { vi.advanceTimersByTime(60000) })
    expect(syncNow).not.toHaveBeenCalled()
    expect(openSyncEvents).not.toHaveBeenCalled()
  })
})
