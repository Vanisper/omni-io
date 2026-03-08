import { BaseAdapter, type BleCharacteristic, type BleDevice } from '@omni-io/core'
import { describe, expect, it, vi } from 'vitest'
import { BleTransport, type BleChunkLog } from './index'

class FakeAdapter extends BaseAdapter {
  connectCount = 0
  disconnectCount = 0
  writeCalls = 0
  writes: Uint8Array[] = []

  private readonly failOnCalls = new Set<number>()

  setFailOnCalls(calls: number[]): void {
    this.failOnCalls.clear()
    for (const call of calls) this.failOnCalls.add(call)
  }

  async init(): Promise<void> {}

  async startScan(_onDeviceFound: (device: BleDevice) => void): Promise<void> {}

  async stopScan(): Promise<void> {}

  async connect(_deviceId: string): Promise<void> {
    this.connectCount += 1
  }

  async disconnect(_deviceId: string): Promise<void> {
    this.disconnectCount += 1
  }

  async discoverServices(_deviceId: string): Promise<string[]> {
    return []
  }

  async discoverCharacteristics(_deviceId: string, _serviceId: string): Promise<BleCharacteristic[]> {
    return []
  }

  async write(_deviceId: string, _serviceId: string, _characteristicId: string, data: ArrayBuffer): Promise<void> {
    this.writeCalls += 1

    if (this.failOnCalls.has(this.writeCalls)) {
      this.failOnCalls.delete(this.writeCalls)
      throw new Error(`write-fail-${this.writeCalls}`)
    }

    this.writes.push(new Uint8Array(data))
  }

  async read(_deviceId: string, _serviceId: string, _characteristicId: string): Promise<ArrayBuffer> {
    return new ArrayBuffer(0)
  }

  onNotify(
    _deviceId: string,
    _serviceId: string,
    _characteristicId: string,
    _callback: (data: ArrayBuffer) => void,
  ): void {}
}

describe('BleTransport', () => {
  it('throws when send is called before connect', async () => {
    const adapter = new FakeAdapter()
    const transport = new BleTransport(adapter, {
      characteristicId: 'char',
      deviceId: 'device',
      serviceId: 'service',
      writeIntervalMs: 0,
    })

    await expect(transport.send(Uint8Array.from([1, 2, 3]))).rejects.toMatchObject({
      code: 'ERR_BLE_TRANSPORT_NOT_CONNECTED',
    })
  })

  it('splits payload by mtu and preserves bytes for offset views', async () => {
    const adapter = new FakeAdapter()
    const transport = new BleTransport(adapter, {
      characteristicId: 'char',
      deviceId: 'device',
      mtu: 7,
      serviceId: 'service',
      writeIntervalMs: 0,
    })

    await transport.connect()

    const source = Uint8Array.from({ length: 32 }, (_, index) => index)
    const view = source.subarray(5, 25)

    await transport.send(view)

    expect(adapter.writes).toEqual([
      Uint8Array.from([5, 6, 7, 8, 9, 10, 11]),
      Uint8Array.from([12, 13, 14, 15, 16, 17, 18]),
      Uint8Array.from([19, 20, 21, 22, 23, 24]),
    ])
  })

  it('retries failed chunks and emits retry logs', async () => {
    const adapter = new FakeAdapter()
    adapter.setFailOnCalls([1])

    const logs: BleChunkLog[] = []
    const transport = new BleTransport(adapter, {
      characteristicId: 'char',
      deviceId: 'device',
      maxWriteRetries: 1,
      onChunkLog: (event) => logs.push(event),
      retryDelayMs: 0,
      serviceId: 'service',
      writeIntervalMs: 0,
    })

    await transport.connect()
    await transport.send(Uint8Array.from([1, 2, 3]))

    expect(adapter.writeCalls).toBe(2)
    expect(adapter.writes).toEqual([Uint8Array.from([1, 2, 3])])
    expect(logs.map((log) => log.status)).toEqual(['retry', 'success'])
    expect(logs[0]?.chunkIndex).toBe(0)
    expect(logs[0]?.totalChunks).toBe(1)
  })

  it('does not deadlock queue after a failed send', async () => {
    const adapter = new FakeAdapter()
    adapter.setFailOnCalls([1])

    const transport = new BleTransport(adapter, {
      characteristicId: 'char',
      deviceId: 'device',
      maxWriteRetries: 0,
      retryDelayMs: 0,
      serviceId: 'service',
      writeIntervalMs: 0,
    })

    await transport.connect()

    await expect(transport.send(Uint8Array.from([9, 9]))).rejects.toMatchObject({
      code: 'ERR_BLE_WRITE_FAILED',
    })
    await expect(transport.send(Uint8Array.from([7, 7]))).resolves.toBeUndefined()

    expect(adapter.writeCalls).toBe(2)
    expect(adapter.writes).toEqual([Uint8Array.from([7, 7])])
  })

  it('disconnect toggles connection state', async () => {
    const adapter = new FakeAdapter()
    const transport = new BleTransport(adapter, {
      characteristicId: 'char',
      deviceId: 'device',
      serviceId: 'service',
      writeIntervalMs: 0,
    })

    expect(transport.isConnected).toBe(false)
    await transport.connect()
    expect(transport.isConnected).toBe(true)
    await transport.disconnect()
    expect(transport.isConnected).toBe(false)
    expect(adapter.connectCount).toBe(1)
    expect(adapter.disconnectCount).toBe(1)
  })

  it('applies write interval delay between chunks', async () => {
    vi.useFakeTimers()

    const adapter = new FakeAdapter()
    const transport = new BleTransport(adapter, {
      characteristicId: 'char',
      deviceId: 'device',
      mtu: 2,
      serviceId: 'service',
      writeIntervalMs: 10,
    })

    await transport.connect()

    const sending = transport.send(Uint8Array.from([1, 2, 3, 4]))
    await vi.advanceTimersByTimeAsync(30)
    await expect(sending).resolves.toBeUndefined()
    expect(adapter.writes).toEqual([Uint8Array.from([1, 2]), Uint8Array.from([3, 4])])

    vi.useRealTimers()
  })

  it('supports runtime mtu update after connect', async () => {
    const adapter = new FakeAdapter()
    const transport = new BleTransport(adapter, {
      characteristicId: 'char',
      deviceId: 'device',
      mtu: 20,
      serviceId: 'service',
      writeIntervalMs: 0,
    })

    await transport.connect()
    expect(transport.mtu).toBe(20)

    transport.setMtu(64)
    expect(transport.mtu).toBe(64)

    await transport.send(Uint8Array.from({ length: 100 }, (_, i) => i))
    expect(adapter.writes.length).toBe(2)
    expect(adapter.writes[0]?.length).toBe(64)
    expect(adapter.writes[1]?.length).toBe(36)
  })
})
