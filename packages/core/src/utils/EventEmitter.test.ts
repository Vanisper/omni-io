import { describe, expect, it, vi } from 'vitest'
import { EventEmitter } from './EventEmitter'

interface TestEvents {
  message: string
  count: number
}

describe('EventEmitter', () => {
  it('emits payload to listeners', () => {
    const emitter = new EventEmitter<TestEvents>()
    const spy = vi.fn<(payload: string) => void>()

    emitter.on('message', spy)
    emitter.emit('message', 'hello')

    expect(spy).toHaveBeenCalledTimes(1)
    expect(spy).toHaveBeenCalledWith('hello')
  })

  it('supports once listeners', () => {
    const emitter = new EventEmitter<TestEvents>()
    const spy = vi.fn<(payload: number) => void>()

    emitter.once('count', spy)
    emitter.emit('count', 1)
    emitter.emit('count', 2)

    expect(spy).toHaveBeenCalledTimes(1)
    expect(spy).toHaveBeenCalledWith(1)
  })

  it('supports off and unsubscribe', () => {
    const emitter = new EventEmitter<TestEvents>()
    const spy = vi.fn<(payload: string) => void>()

    const unsubscribe = emitter.on('message', spy)
    emitter.emit('message', 'first')
    unsubscribe()
    emitter.emit('message', 'second')

    expect(spy).toHaveBeenCalledTimes(1)
    expect(spy).toHaveBeenCalledWith('first')
  })

  it('keeps current emit stable while handlers mutate registration', () => {
    const emitter = new EventEmitter<TestEvents>()
    const seen: string[] = []

    const second = () => {
      seen.push('second')
    }

    const first = () => {
      seen.push('first')
      emitter.off('message', second)
    }

    emitter.on('message', first)
    emitter.on('message', second)

    emitter.emit('message', 'payload')
    emitter.emit('message', 'payload')

    expect(seen).toEqual(['first', 'second', 'first'])
  })

  it('clears all listeners', () => {
    const emitter = new EventEmitter<TestEvents>()
    const spy = vi.fn<(payload: string) => void>()

    emitter.on('message', spy)
    emitter.clear()
    emitter.emit('message', 'ignored')

    expect(spy).not.toHaveBeenCalled()
  })
})
