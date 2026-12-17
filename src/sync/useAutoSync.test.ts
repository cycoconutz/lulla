import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSyncStore } from '../store/syncStore'
import { openSyncEvents } from './live'
import { useAutoSync } from './useAutoSync'

vi.mock('./live', () => ({ openSyncEvents: vi.fn() }))

const syncNow = vi.fn(async () => true)
const close = vi.fn()
let emitEvent: ((rev: number) => void) | undefined

function setVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
  act(() => { document.dispatchEvent(new Event('visibilitychange')) })
}

describe('useAutoSync', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    emitEvent = undefined
    vi.mocked(openSyncEvents).mockReset().mockImplementation((onEvent) => {
      emitEvent = onEvent
      return close
    })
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

  it('closes the live stream after idle time and resumes on interaction', () => {
    renderHook(() => useAutoSync(true, 0))
    expect(openSyncEvents).toHaveBeenCalledTimes(1)
    act(() => { vi.advanceTimersByTime(5 * 60 * 1000) })
    expect(close).toHaveBeenCalledTimes(1)
    syncNow.mockClear()
    act(() => { vi.advanceTimersByTime(60 * 60 * 1000) })
    expect(syncNow).not.toHaveBeenCalled()
    expect(close).toHaveBeenCalledTimes(1)
    act(() => { window.dispatchEvent(new Event('pointerdown')) })
    expect(openSyncEvents).toHaveBeenCalledTimes(2)
    act(() => { vi.advanceTimersByTime(4000) })
    expect(syncNow).toHaveBeenCalledTimes(1)
    act(() => { vi.advanceTimersByTime(60000) })
    expect(syncNow).toHaveBeenCalledTimes(2)
  })

  it('keeps live when the other device pushes changes', () => {
    renderHook(() => useAutoSync(true, 0))
    act(() => { vi.advanceTimersByTime(4 * 60 * 1000) })
    act(() => { emitEvent?.(1) })
    expect(syncNow).toHaveBeenCalled()
    act(() => { vi.advanceTimersByTime(4 * 60 * 1000) })
    expect(close).not.toHaveBeenCalled()
    act(() => { vi.advanceTimersByTime(60 * 1000) })
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('wakes from idle on a local data revision', () => {
    const { rerender } = renderHook(({ rev }) => useAutoSync(true, rev), { initialProps: { rev: 0 } })
    act(() => { vi.advanceTimersByTime(5 * 60 * 1000) })
    expect(close).toHaveBeenCalledTimes(1)
    rerender({ rev: 1 })
    expect(openSyncEvents).toHaveBeenCalledTimes(2)
  })

  it('wakes from idle on window focus', () => {
    renderHook(() => useAutoSync(true, 0))
    act(() => { vi.advanceTimersByTime(5 * 60 * 1000) })
    syncNow.mockClear()
    act(() => { window.dispatchEvent(new Event('focus')) })
    expect(openSyncEvents).toHaveBeenCalledTimes(2)
    act(() => { vi.advanceTimersByTime(4000) })
    expect(syncNow).toHaveBeenCalledTimes(1)
  })

  it('sends a final sync when hidden from idle and resumes on visible', () => {
    renderHook(() => useAutoSync(true, 0))
    act(() => { vi.advanceTimersByTime(5 * 60 * 1000) })
    expect(close).toHaveBeenCalledTimes(1)
    syncNow.mockClear()
    setVisibility('hidden')
    act(() => { vi.advanceTimersByTime(0) })
    expect(syncNow).toHaveBeenCalledTimes(1)
    syncNow.mockClear()
    setVisibility('visible')
    expect(openSyncEvents).toHaveBeenCalledTimes(2)
    act(() => { vi.advanceTimersByTime(4000) })
    expect(syncNow).toHaveBeenCalledTimes(1)
  })

  it('stays live while there is interaction or a data revision', () => {
    const { rerender } = renderHook(({ rev }) => useAutoSync(true, rev), { initialProps: { rev: 0 } })
    act(() => { vi.advanceTimersByTime(4 * 60 * 1000) })
    rerender({ rev: 1 })
    act(() => { vi.advanceTimersByTime(4 * 60 * 1000) })
    expect(close).not.toHaveBeenCalled()
    act(() => { window.dispatchEvent(new Event('keydown')) })
    act(() => { vi.advanceTimersByTime(4 * 60 * 1000) })
    expect(close).not.toHaveBeenCalled()
    act(() => { vi.advanceTimersByTime(60 * 1000) })
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('does nothing when sync is not set up', () => {
    renderHook(() => useAutoSync(false, 0))
    setVisibility('hidden')
    act(() => { vi.advanceTimersByTime(60000) })
    expect(syncNow).not.toHaveBeenCalled()
    expect(openSyncEvents).not.toHaveBeenCalled()
  })
})
