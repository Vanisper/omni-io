type Handler<T> = (payload: T) => void

export class EventEmitter<Events extends Record<string, unknown>> {
  private events = new Map<keyof Events, Set<Handler<Events[keyof Events]>>>()

  on<K extends keyof Events>(type: K, handler: Handler<Events[K]>): () => void {
    const handlers = this.events.get(type) ?? new Set()
    handlers.add(handler as Handler<Events[keyof Events]>)
    this.events.set(type, handlers)
    return () => this.off(type, handler)
  }

  once<K extends keyof Events>(type: K, handler: Handler<Events[K]>): () => void {
    const off = this.on(type, (payload) => {
      off()
      handler(payload)
    })
    return off
  }

  off<K extends keyof Events>(type: K, handler: Handler<Events[K]>): void {
    const handlers = this.events.get(type)
    if (!handlers) return

    handlers.delete(handler as Handler<Events[keyof Events]>)
    if (handlers.size === 0) this.events.delete(type)
  }

  emit<K extends keyof Events>(type: K, payload: Events[K]): void {
    const handlers = this.events.get(type)
    if (!handlers) return

    for (const handler of handlers) {
      ;(handler as Handler<Events[K]>)(payload)
    }
  }

  clear(): void {
    this.events.clear()
  }
}
