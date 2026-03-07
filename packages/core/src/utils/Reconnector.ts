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

export class Reconnector {
  private retries = 0
  private timer: ReturnType<typeof setTimeout> | null = null

  constructor(private readonly config: ReconnectConfig = defaultReconnectConfig) {}

  reset(): void {
    this.retries = 0
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
  }

  async run(task: () => Promise<void>): Promise<boolean> {
    if (!this.config.enabled) return false

    while (this.retries < this.config.maxRetries) {
      const waitMs = this.delayForAttempt(this.retries)
      await this.wait(waitMs)

      try {
        await task()
        this.reset()
        return true
      } catch {
        this.retries += 1
      }
    }

    return false
  }

  private delayForAttempt(attempt: number): number {
    const delay = this.config.initialDelayMs * this.config.factor ** attempt
    return Math.min(delay, this.config.maxDelayMs)
  }

  private async wait(ms: number): Promise<void> {
    await new Promise<void>((resolve) => {
      this.timer = setTimeout(() => {
        this.timer = null
        resolve()
      }, ms)
    })
  }
}
