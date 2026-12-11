import { describe, expect, it } from 'vitest'
import { ApiError } from '../api/client'
import { offlineRetry } from './offline'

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
