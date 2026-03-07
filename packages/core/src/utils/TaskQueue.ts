type Task<T> = () => Promise<T>

export class TaskQueue {
  private queue: Array<() => Promise<void>> = []
  private running = false
  private idleResolvers: Array<() => void> = []

  add<T>(task: Task<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.queue.push(async () => {
        try {
          resolve(await task())
        } catch (error) {
          reject(error)
        }
      })

      this.runNext()
    })
  }

  get size(): number {
    return this.queue.length + (this.running ? 1 : 0)
  }

  onIdle(): Promise<void> {
    if (this.size === 0) return Promise.resolve()
    return new Promise((resolve) => this.idleResolvers.push(resolve))
  }

  private runNext(): void {
    if (this.running) return

    const next = this.queue.shift()
    if (!next) {
      this.resolveIdle()
      return
    }

    this.running = true
    void next().finally(() => {
      this.running = false
      this.runNext()
    })
  }

  private resolveIdle(): void {
    const resolvers = this.idleResolvers.splice(0, this.idleResolvers.length)
    for (const resolve of resolvers) resolve()
  }
}
