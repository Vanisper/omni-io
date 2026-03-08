import { type BaseAdapter, type ITransport, OmniIoError, TaskQueue } from '@omni-io/core'

export interface BleChunkLog {
  attempt: number
  bytes: number
  chunkIndex: number
  durationMs: number
  error?: unknown
  status: 'error' | 'retry' | 'success'
  totalChunks: number
}

export interface BleTransportOptions {
  deviceId: string
  serviceId: string
  characteristicId: string
  mtu?: number
  maxWriteRetries?: number
  onChunkLog?: (event: BleChunkLog) => void
  retryDelayMs?: number
  writeIntervalMs?: number
}

const DEFAULT_MTU = 20
const DEFAULT_WRITE_INTERVAL_MS = 5
const DEFAULT_MAX_WRITE_RETRIES = 0
const DEFAULT_RETRY_DELAY_MS = 20

export class BleTransport implements ITransport {
  private readonly queue = new TaskQueue()
  private connected = false
  private chunkSize: number
  private readonly maxWriteRetries: number
  private readonly onChunkLog: ((event: BleChunkLog) => void) | undefined
  private readonly retryDelayMs: number
  private readonly writeIntervalMs: number

  constructor(
    private readonly adapter: BaseAdapter,
    private readonly options: BleTransportOptions,
  ) {
    this.chunkSize = this.toPositiveInteger(options.mtu, DEFAULT_MTU)
    this.maxWriteRetries = this.toNonNegativeInteger(options.maxWriteRetries, DEFAULT_MAX_WRITE_RETRIES)
    this.retryDelayMs = this.toNonNegativeInteger(options.retryDelayMs, DEFAULT_RETRY_DELAY_MS)
    this.writeIntervalMs = this.toNonNegativeInteger(options.writeIntervalMs, DEFAULT_WRITE_INTERVAL_MS)
    this.onChunkLog = options.onChunkLog
  }

  get isConnected(): boolean {
    return this.connected
  }

  get mtu(): number {
    return this.chunkSize
  }

  setMtu(value: number): number {
    this.chunkSize = this.toPositiveInteger(value, this.chunkSize)
    return this.chunkSize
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
    if (!this.connected) {
      throw new OmniIoError('ERR_BLE_TRANSPORT_NOT_CONNECTED', 'BLE transport is not connected')
    }

    if (data.length === 0) return

    const chunks = this.split(data)
    for (let index = 0; index < chunks.length; index += 1) {
      const chunk = chunks[index]
      if (!chunk) continue
      await this.queue.add(async () => {
        await this.writeChunk(chunk, index, chunks.length)
      })
    }
  }

  private split(data: Uint8Array): Uint8Array[] {
    const chunks: Uint8Array[] = []
    for (let offset = 0; offset < data.length; offset += this.chunkSize) {
      const view = data.subarray(offset, offset + this.chunkSize)
      chunks.push(Uint8Array.from(view))
    }

    return chunks
  }

  private async writeChunk(chunk: Uint8Array, chunkIndex: number, totalChunks: number): Promise<void> {
    for (let attempt = 1; attempt <= this.maxWriteRetries + 1; attempt += 1) {
      const startedAt = Date.now()
      try {
        const payload = new Uint8Array(chunk.byteLength)
        payload.set(chunk)

        await this.adapter.write(
          this.options.deviceId,
          this.options.serviceId,
          this.options.characteristicId,
          payload.buffer,
        )

        const durationMs = Date.now() - startedAt
        this.onChunkLog?.({
          attempt,
          bytes: chunk.byteLength,
          chunkIndex,
          durationMs,
          status: 'success',
          totalChunks,
        })

        if (this.writeIntervalMs > 0) {
          await this.sleep(this.writeIntervalMs)
        }

        return
      } catch (error) {
        const durationMs = Date.now() - startedAt
        const hasNextAttempt = attempt <= this.maxWriteRetries

        this.onChunkLog?.({
          attempt,
          bytes: chunk.byteLength,
          chunkIndex,
          durationMs,
          error,
          status: hasNextAttempt ? 'retry' : 'error',
          totalChunks,
        })

        if (!hasNextAttempt) {
          throw new BleTransportWriteError('BLE chunk write failed after retries', error, {
            attempt,
            chunkIndex,
            totalChunks,
          })
        }

        if (this.retryDelayMs > 0) {
          await this.sleep(this.retryDelayMs)
        }
      }
    }
  }

  private async sleep(ms: number): Promise<void> {
    await new Promise<void>((resolve) => setTimeout(resolve, ms))
  }

  private toPositiveInteger(value: number | undefined, fallback: number): number {
    if (typeof value !== 'number') return fallback
    if (!Number.isFinite(value) || value < 1) return fallback
    return Math.floor(value)
  }

  private toNonNegativeInteger(value: number | undefined, fallback: number): number {
    if (typeof value !== 'number') return fallback
    if (!Number.isFinite(value) || value < 0) return fallback
    return Math.floor(value)
  }
}

export interface BleTransportWriteErrorDetails extends Record<string, unknown> {
  attempt: number
  chunkIndex: number
  totalChunks: number
}

export class BleTransportWriteError extends OmniIoError {
  constructor(
    message: string,
    cause: unknown,
    details: BleTransportWriteErrorDetails,
  ) {
    super('ERR_BLE_WRITE_FAILED', message, {
      details,
      originalError: cause,
    })
    this.name = 'BleTransportWriteError'
  }
}
