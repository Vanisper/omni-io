import { describe, expect, it } from 'vitest'
import { TaskQueue } from './TaskQueue'

const sleep = async (ms: number): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, ms))
}

describe('TaskQueue', () => {
  it('runs tasks sequentially in insertion order', async () => {
    const queue = new TaskQueue()
    const order: number[] = []

    const first = queue.add(async () => {
      await sleep(10)
      order.push(1)
      return 1
    })

    const second = queue.add(async () => {
      order.push(2)
      return 2
    })

    const third = queue.add(async () => {
      order.push(3)
      return 3
    })

    await expect(Promise.all([first, second, third])).resolves.toEqual([1, 2, 3])
    expect(order).toEqual([1, 2, 3])
    expect(queue.size).toBe(0)
  })

  it('continues processing after a task fails', async () => {
    const queue = new TaskQueue()

    const failed = queue.add(async () => {
      throw new Error('boom')
    })

    const succeeded = queue.add(async () => 42)

    await expect(failed).rejects.toThrow('boom')
    await expect(succeeded).resolves.toBe(42)
    await expect(queue.onIdle()).resolves.toBeUndefined()
    expect(queue.size).toBe(0)
  })

  it('waits for idle when there are pending tasks', async () => {
    const queue = new TaskQueue()

    void queue.add(async () => {
      await sleep(10)
      return undefined
    })

    await expect(queue.onIdle()).resolves.toBeUndefined()
    expect(queue.size).toBe(0)
  })
})
