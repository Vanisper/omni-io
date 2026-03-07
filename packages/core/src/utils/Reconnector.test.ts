import { afterEach, describe, expect, it, vi } from 'vitest'
import { ReconnectCancelledError, Reconnector } from './Reconnector'

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('Reconnector', () => {
  it('retries with backoff and succeeds eventually', async () => {
    vi.useFakeTimers()
    const reconnector = new Reconnector({
      enabled: true,
      maxRetries: 3,
      initialDelayMs: 100,
      maxDelayMs: 1000,
      factor: 2,
    })

    const task = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new Error('fail-1'))
      .mockRejectedValueOnce(new Error('fail-2'))
      .mockResolvedValueOnce(undefined)

    const runPromise = reconnector.run(task)
    expect(task).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(100)
    expect(task).toHaveBeenCalledTimes(2)

    await vi.advanceTimersByTimeAsync(200)
    await expect(runPromise).resolves.toBe(true)
    expect(task).toHaveBeenCalledTimes(3)
    expect(reconnector.retryCount).toBe(0)
  })

  it('returns false after reaching max retries', async () => {
    vi.useFakeTimers()
    const reconnector = new Reconnector({
      enabled: true,
      maxRetries: 2,
      initialDelayMs: 50,
      maxDelayMs: 200,
      factor: 2,
    })

    const task = vi.fn<() => Promise<void>>().mockRejectedValue(new Error('always-fail'))

    const runPromise = reconnector.run(task)
    expect(task).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(50)
    expect(task).toHaveBeenCalledTimes(2)

    await vi.advanceTimersByTimeAsync(100)
    await expect(runPromise).resolves.toBe(false)
    expect(task).toHaveBeenCalledTimes(3)
    expect(reconnector.retryCount).toBe(2)
  })

  it('can cancel while waiting', async () => {
    vi.useFakeTimers()
    const reconnector = new Reconnector({
      enabled: true,
      maxRetries: 5,
      initialDelayMs: 1000,
      maxDelayMs: 1000,
      factor: 2,
    })

    const task = vi.fn<() => Promise<void>>().mockRejectedValue(new Error('fail'))

    const runPromise = reconnector.run(task)
    expect(task).toHaveBeenCalledTimes(1)
    expect(reconnector.isRunning).toBe(true)

    reconnector.cancel()

    await expect(runPromise).resolves.toBe(false)
    expect(reconnector.isRunning).toBe(false)
  })

  it('rejects re-entrant run calls', async () => {
    vi.useFakeTimers()
    const reconnector = new Reconnector({
      enabled: true,
      maxRetries: 5,
      initialDelayMs: 1000,
      maxDelayMs: 1000,
      factor: 2,
    })

    const task = vi.fn<() => Promise<void>>().mockRejectedValue(new Error('fail'))

    const first = reconnector.run(task)
    await expect(reconnector.run(task)).rejects.toThrow('already running')

    reconnector.cancel()
    await expect(first).resolves.toBe(false)
  })

  it('exposes cancellation error type', () => {
    const error = new ReconnectCancelledError()
    expect(error.name).toBe('ReconnectCancelledError')
  })
})
