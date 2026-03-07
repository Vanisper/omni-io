export interface ReconnectConfig {
  enabled: boolean
  maxRetries: number
  initialDelayMs: number
  maxDelayMs: number
  factor: number
}

export const defaultReconnectConfig: ReconnectConfig = {
  enabled: true,
  maxRetries: 5,
  initialDelayMs: 500,
  maxDelayMs: 5000,
  factor: 2,
}

export class ReconnectCancelledError extends Error {
  constructor() {
    super('Reconnect canceled')
    this.name = 'ReconnectCancelledError'
  }
}

export class Reconnector {
  private retries = 0
  private timer: ReturnType<typeof setTimeout> | null = null
  private rejectWait: ((reason: unknown) => void) | null = null
  private running = false
  private canceled = false

  constructor(private readonly config: ReconnectConfig = defaultReconnectConfig) {}

  reset(): void {
    this.retries = 0
    this.canceled = false
    this.clearWaiter()
  }

  cancel(): void {
    this.canceled = true
    this.clearWaiter(new ReconnectCancelledError())
  }

  get retryCount(): number {
    return this.retries
  }

  get isRunning(): boolean {
    return this.running
  }

  async run(task: () => Promise<void>): Promise<boolean> {
    if (!this.config.enabled) return false
    if (this.running) throw new Error('Reconnector is already running')

    this.running = true
    this.canceled = false
    this.retries = 0

    try {
      while (true) {
        if (this.canceled) return false

        try {
          await task()
          this.reset()
          return true
        } catch {
          if (this.retries >= this.config.maxRetries) return false
          if (this.canceled) return false

          const waitMs = this.delayForAttempt(this.retries)
          this.retries += 1

          try {
            await this.wait(waitMs)
          } catch (error) {
            if (error instanceof ReconnectCancelledError) return false
            throw error
          }
        }
      }
    } finally {
      this.running = false
      this.clearWaiter()
    }
  }

  private delayForAttempt(attempt: number): number {
    const delay = this.config.initialDelayMs * this.config.factor ** attempt
    return Math.min(delay, this.config.maxDelayMs)
  }

  private async wait(ms: number): Promise<void> {
    if (ms <= 0) return

    await new Promise<void>((resolve, reject) => {
      this.rejectWait = reject
      this.timer = setTimeout(() => {
        this.rejectWait = null
        this.timer = null
        resolve()
      }, ms)
    })
  }

  private clearWaiter(reason?: unknown): void {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
    if (reason && this.rejectWait) this.rejectWait(reason)
    this.rejectWait = null
  }
}
