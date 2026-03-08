import { BaseAdapter, type BleCharacteristic, type BleDevice, OmniIoError, type UserFacingError } from '@omni-io/core'
import { describe, expect, it, vi } from 'vitest'
import { UniappPrinterDemoFlow } from './flow'

class FakeAdapter extends BaseAdapter {
  connectError: unknown = null
  disconnectCount = 0
  mtuNegotiationResult: { attempts: number[]; mtu: number; payloadSize: number } | null = null
  mtuNegotiationRequests: Array<{ maxMtu?: number; minMtu?: number }> = []
  readonly writes: Uint8Array[] = []
  characteristicsByService: Record<string, BleCharacteristic[]> = {
    service: [
      {
        uuid: 'char',
        properties: {
          indicate: false,
          notify: false,
          read: false,
          write: true,
          writeNoResponse: true,
        },
      },
    ],
  }
  services: string[] = ['service']
  private readonly scanDevices: BleDevice[]

  constructor(scanDevices: BleDevice[]) {
    super()
    this.scanDevices = scanDevices
  }

  async init(): Promise<void> {}

  async startScan(onDeviceFound: (device: BleDevice) => void): Promise<void> {
    for (const device of this.scanDevices) {
      onDeviceFound(device)
    }
  }

  async stopScan(): Promise<void> {}

  async connect(_deviceId: string): Promise<void> {
    if (this.connectError) {
      throw this.connectError
    }
  }

  async disconnect(_deviceId: string): Promise<void> {
    this.disconnectCount += 1
  }

  async discoverServices(_deviceId: string): Promise<string[]> {
    return this.services
  }

  async discoverCharacteristics(_deviceId: string, serviceId: string): Promise<BleCharacteristic[]> {
    return this.characteristicsByService[serviceId] ?? []
  }

  async write(_deviceId: string, _serviceId: string, _characteristicId: string, data: ArrayBuffer): Promise<void> {
    this.writes.push(new Uint8Array(data))
  }

  async negotiateMtu(
    _deviceId: string,
    options?: { maxMtu?: number; minMtu?: number },
  ): Promise<{ attempts: number[]; mtu: number; payloadSize: number } | null> {
    this.mtuNegotiationRequests.push(options ?? {})
    return this.mtuNegotiationResult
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

describe('UniappPrinterDemoFlow', () => {
  it('runs scan -> connect -> print -> disconnect', async () => {
    const onDeviceFound = vi.fn()
    const onChunkLog = vi.fn()

    const adapter = new FakeAdapter([
      { id: 'device-1', name: 'Thermal Printer' },
      { id: 'device-2', name: 'Scanner' },
    ])

    const flow = new UniappPrinterDemoFlow(
      adapter,
      {
        characteristicId: 'char',
        mtu: 512,
        serviceId: 'service',
        writeIntervalMs: 0,
      },
      {
        onChunkLog,
        onDeviceFound,
      },
    )

    const devices = await flow.scan({ durationMs: 0 })
    expect(devices.map((item) => item.id)).toEqual(['device-1', 'device-2'])
    expect(onDeviceFound).toHaveBeenCalledTimes(2)

    await flow.connect('device-1')
    expect(flow.isConnected).toBe(true)
    expect(flow.currentDeviceId).toBe('device-1')

    await flow.printTestPage({
      businessName: 'Omni Store',
      image: createDemoImage(),
      orderId: 'ORDER-1001',
      useDithering: false,
    })

    expect(adapter.writes.length).toBeGreaterThan(0)
    expect(onChunkLog).toHaveBeenCalled()

    const merged = concat(adapter.writes)
    expect(containsSequence(merged, Uint8Array.from([0x1b, 0x61, 0x01, 0x1d, 0x76, 0x30]))).toBe(true)
    expect(containsSequence(merged, Uint8Array.from([0x1d, 0x56, 0x42, 0x00]))).toBe(true)

    await flow.disconnect()
    expect(flow.isConnected).toBe(false)
    expect(flow.currentDeviceId).toBeNull()
    expect(adapter.disconnectCount).toBe(2)
  })

  it('auto-discovers writable endpoint when uuid config is missing', async () => {
    const adapter = new FakeAdapter([{ id: 'device-1', name: 'Thermal Printer' }])
    adapter.services = ['svc-a']
    adapter.characteristicsByService = {
      'svc-a': [
        {
          uuid: 'char-a',
          properties: {
            indicate: false,
            notify: false,
            read: false,
            write: true,
            writeNoResponse: false,
          },
        },
      ],
    }

    const flow = new UniappPrinterDemoFlow(adapter, {
      writeIntervalMs: 0,
    })

    await flow.connect('device-1')
    await flow.printTestPage({ orderId: 'AUTO-1' })

    expect(adapter.writes.length).toBeGreaterThan(0)
  })

  it('applies negotiated mtu when fixed mtu is not configured', async () => {
    const adapter = new FakeAdapter([{ id: 'device-1', name: 'Thermal Printer' }])
    adapter.mtuNegotiationResult = {
      attempts: [267, 145, 206, 236, 251, 243, 247, 249, 250],
      mtu: 247,
      payloadSize: 244,
    }
    const onMtuResolved = vi.fn()
    const onChunkLog = vi.fn()
    const flow = new UniappPrinterDemoFlow(adapter, {
      mtuNegotiation: {
        maxMtu: 512,
        minMtu: 23,
      },
      serviceId: 'service',
      writeIntervalMs: 0,
    }, {
      onChunkLog,
      onMtuResolved,
    })

    await flow.connect('device-1')
    await flow.printTestPage({ orderId: 'NEGOTIATED-MTU' })

    expect(adapter.mtuNegotiationRequests).toEqual([{ maxMtu: 512, minMtu: 23 }])
    expect(adapter.writes.length).toBeGreaterThan(0)
    expect(adapter.writes.every((chunk) => chunk.length <= 244)).toBe(true)
    expect(onMtuResolved).toHaveBeenCalledWith({
      attempts: [267, 145, 206, 236, 251, 243, 247, 249, 250],
      chunkSize: 244,
      negotiatedMtu: 247,
      source: 'negotiated',
    })
    expect(onChunkLog).toHaveBeenCalledTimes(adapter.writes.length)
  })

  it('prints default amount lines with gbk yuan sign bytes', async () => {
    const adapter = new FakeAdapter([{ id: 'device-1', name: 'Thermal Printer' }])
    const flow = new UniappPrinterDemoFlow(adapter, {
      characteristicId: 'char',
      serviceId: 'service',
      writeIntervalMs: 0,
    })

    await flow.connect('device-1')
    await flow.printTestPage({ orderId: 'CURRENCY-1' })

    const merged = concat(adapter.writes)
    expect(containsSequence(merged, Uint8Array.from([0xa3, 0xa4, 0x32, 0x34, 0x2e, 0x30, 0x30]))).toBe(true)
    expect(containsSequence(merged, Uint8Array.from([0xa3, 0xa4, 0x31, 0x38, 0x2e, 0x30, 0x30]))).toBe(true)
    expect(containsSequence(merged, Uint8Array.from([0xa3, 0xa4, 0x34, 0x32, 0x2e, 0x30, 0x30]))).toBe(true)
  })

  it('supports gb18030 encoding option for half-width yen sign', async () => {
    const adapter = new FakeAdapter([{ id: 'device-1', name: 'Thermal Printer' }])
    const flow = new UniappPrinterDemoFlow(adapter, {
      characteristicId: 'char',
      serviceId: 'service',
      writeIntervalMs: 0,
    })

    await flow.connect('device-1')
    await flow.printTestPage({
      businessName: 'A¥B',
      encoding: 'gb18030',
      orderId: 'GB18030-1',
    })

    const merged = concat(adapter.writes)
    expect(containsSequence(merged, Uint8Array.from([0x41, 0x81, 0x30, 0x84, 0x36, 0x42]))).toBe(true)
  })

  it('emits user-facing error when connect fails', async () => {
    const adapter = new FakeAdapter([])
    adapter.connectError = new Error('permission denied')

    const views: UserFacingError[] = []
    const errors: OmniIoError[] = []

    const flow = new UniappPrinterDemoFlow(
      adapter,
      {
        characteristicId: 'char',
        serviceId: 'service',
        writeIntervalMs: 0,
      },
      {
        onError: (view, error) => {
          views.push(view)
          errors.push(error)
        },
      },
    )

    await expect(flow.connect('device-1')).rejects.toMatchObject({
      code: 'ERR_BLE_CONNECT_FAILED',
    })

    expect(errors[0]?.code).toBe('ERR_BLE_CONNECT_FAILED')
    expect(views[0]?.title).toBe('连接失败')
    expect(views[0]?.recoverable).toBe(true)
  })
})

function createDemoImage(): { data: Uint8ClampedArray; height: number; width: number } {
  return {
    data: new Uint8ClampedArray([
      0, 0, 0, 255,
      255, 255, 255, 255,
      255, 255, 255, 255,
      0, 0, 0, 255,
    ]),
    height: 2,
    width: 2,
  }
}

function concat(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, item) => sum + item.length, 0)
  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.length
  }
  return out
}

function containsSequence(source: Uint8Array, sequence: Uint8Array): boolean {
  if (sequence.length === 0) return true
  for (let i = 0; i <= source.length - sequence.length; i += 1) {
    let matched = true
    for (let j = 0; j < sequence.length; j += 1) {
      if ((source[i + j] ?? -1) !== (sequence[j] ?? -2)) {
        matched = false
        break
      }
    }
    if (matched) return true
  }
  return false
}
