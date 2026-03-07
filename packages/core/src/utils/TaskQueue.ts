type Task<T> = () => Promise<T>

export class TaskQueue {
  private queue: Array<() => Promise<void>> = []
  private running = false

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

  private runNext(): void {
    if (this.running) return

    const next = this.queue.shift()
    if (!next) return

    this.running = true
    void next().finally(() => {
      this.running = false
      this.runNext()
    })
  }
}
