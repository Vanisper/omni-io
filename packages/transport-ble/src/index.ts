import { type BaseAdapter, type ITransport, TaskQueue } from '@omni-io/core'

export interface BleTransportOptions {
  deviceId: string
  serviceId: string
  characteristicId: string
  mtu?: number
  writeIntervalMs?: number
}

export class BleTransport implements ITransport {
  private readonly queue = new TaskQueue()
  private connected = false
  private readonly mtu: number
  private readonly writeIntervalMs: number

  constructor(
    private readonly adapter: BaseAdapter,
    private readonly options: BleTransportOptions,
  ) {
    this.mtu = options.mtu ?? 20
    this.writeIntervalMs = options.writeIntervalMs ?? 5
  }

  get isConnected(): boolean {
    return this.connected
  }

  async connect(): Promise<void> {
    await this.adapter.connect(this.options.deviceId)
    this.connected = true
  }

  async disconnect(): Promise<void> {
    await this.adapter.disconnect(this.options.deviceId)
    this.connected = false
  }

  async send(data: Uint8Array): Promise<void> {
    for (let i = 0; i < data.length; i += this.mtu) {
      const chunk = data.subarray(i, i + this.mtu)
      const payload = Uint8Array.from(chunk).buffer

      await this.queue.add(async () => {
        await this.adapter.write(
          this.options.deviceId,
          this.options.serviceId,
          this.options.characteristicId,
          payload,
        )
        if (this.writeIntervalMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, this.writeIntervalMs))
        }
      })
    }
  }
}
