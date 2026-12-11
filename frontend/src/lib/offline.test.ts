import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/client'
import { markRestoredWritesPaused, offlineRetry, shouldSaveMutation, SIGNED_IN_EVENT, untilSignedIn } from './offline'

describe('offline retry rule', () => {
  it('retries network failures, not answers from the server', () => {
    expect(offlineRetry.retry(0, new TypeError('Failed to fetch'))).toBe(true)
    expect(offlineRetry.retry(29, new TypeError('Failed to fetch'))).toBe(true)
    expect(offlineRetry.retry(30, new TypeError('Failed to fetch'))).toBe(false)
    expect(offlineRetry.retry(0, new ApiError(422, 'bad'))).toBe(false)
  })

  it('backs off exponentially, capped at 30s', () => {
    expect(offlineRetry.retryDelay(0)).toBe(1000)
    expect(offlineRetry.retryDelay(3)).toBe(8000)
    expect(offlineRetry.retryDelay(10)).toBe(30_000)
  })
})

describe('writes and an expired session', () => {
  it('holds a write that got 401 until sign-in, then sends it', async () => {
    vi.stubGlobal('window', new EventTarget())
    const answers: (Error | string)[] = [new ApiError(401, 'Not signed in'), 'ok']
    const send = vi.fn(async () => {
      const a = answers.shift()!
      if (a instanceof Error) throw a
      return a
    })
    let settled = false
    const p = untilSignedIn(send).then((v) => {
      settled = true
      return v
    })
    await new Promise((r) => setTimeout(r, 10))
    expect(send).toHaveBeenCalledTimes(1)
    expect(settled).toBe(false) // waiting, not dropped
    window.dispatchEvent(new Event(SIGNED_IN_EVENT))
    expect(await p).toBe('ok')
    expect(send).toHaveBeenCalledTimes(2)
    vi.unstubAllGlobals()
  })

  it('passes other errors through', async () => {
    await expect(untilSignedIn(() => Promise.reject(new ApiError(422, 'bad')))).rejects.toThrow('bad')
  })

  it('saves every pending write and restores it paused', () => {
    expect(shouldSaveMutation({ state: { status: 'pending' } })).toBe(true)
    expect(shouldSaveMutation({ state: { status: 'success' } })).toBe(false)
    const m = (status: string, isPaused: boolean) => ({ mutationKey: ['set-count'], state: { status, isPaused } })
    const restored = markRestoredWritesPaused({
      timestamp: 1,
      buster: 'v1',
      clientState: { queries: [], mutations: [m('pending', false), m('error', false)] },
    } as never)!
    expect(restored.clientState.mutations.map((x) => x.state.isPaused)).toEqual([true, false])
    expect(markRestoredWritesPaused(undefined)).toBeUndefined()
  })
})
