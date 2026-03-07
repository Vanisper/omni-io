import {
  OmniIoError,
  type OmniIoErrorCode,
  type BaseAdapter,
  type BleDevice,
  toOmniIoError,
  toUserFacingError,
  type UserFacingError,
} from '@omni-io/core'
import { EscPosPrinter, PrintJob, type RasterImageData } from '@omni-io/printer-escpos'
import { BleTransport, type BleChunkLog, type BleTransportOptions } from '@omni-io/transport-ble'

export interface DemoBleConfig {
  characteristicId: string
  maxWriteRetries?: number
  mtu?: number
  retryDelayMs?: number
  serviceId: string
  writeIntervalMs?: number
}

export interface DemoScanOptions {
  durationMs?: number
}

export interface DemoPrintOptions {
  businessName?: string
  image?: RasterImageData
  imageMaxWidth?: number
  orderId?: string
  useDithering?: boolean
}

export interface DemoHooks {
  onChunkLog?: (event: BleChunkLog) => void
  onDeviceFound?: (device: BleDevice) => void
  onError?: (view: UserFacingError, error: OmniIoError) => void
}

const DEFAULT_SCAN_DURATION_MS = 3_000
const DEFAULT_IMAGE_MAX_WIDTH = 384

export class UniappPrinterDemoFlow {
  private connectedDeviceId: string | null = null
  private readonly devices = new Map<string, BleDevice>()
  private transport: BleTransport | null = null

  constructor(
    private readonly adapter: BaseAdapter,
    private readonly bleConfig: DemoBleConfig,
    private readonly hooks: DemoHooks = {},
  ) {}

  get isConnected(): boolean {
    return Boolean(this.transport?.isConnected)
  }

  get currentDeviceId(): string | null {
    return this.connectedDeviceId
  }

  async scan(options: DemoScanOptions = {}): Promise<BleDevice[]> {
    const durationMs = normalizeDuration(options.durationMs, DEFAULT_SCAN_DURATION_MS)
    this.devices.clear()

    try {
      await this.adapter.startScan((device) => {
        if (!this.devices.has(device.id)) {
          this.devices.set(device.id, device)
        }
        this.hooks.onDeviceFound?.(device)
      })
    } catch (error) {
      throw this.raise(error, 'ERR_BLE_SCAN_FAILED', 'Failed to start BLE scan')
    }

    try {
      await sleep(durationMs)
      return Array.from(this.devices.values())
    } finally {
      try {
        await this.adapter.stopScan()
      } catch (error) {
        throw this.raise(error, 'ERR_BLE_SCAN_FAILED', 'Failed to stop BLE scan')
      }
    }
  }

  async connect(deviceId: string): Promise<void> {
    const transportOptions: BleTransportOptions = {
      characteristicId: this.bleConfig.characteristicId,
      deviceId,
      serviceId: this.bleConfig.serviceId,
    }

    if (typeof this.bleConfig.mtu === 'number') {
      transportOptions.mtu = this.bleConfig.mtu
    }
    if (typeof this.bleConfig.maxWriteRetries === 'number') {
      transportOptions.maxWriteRetries = this.bleConfig.maxWriteRetries
    }
    if (typeof this.bleConfig.retryDelayMs === 'number') {
      transportOptions.retryDelayMs = this.bleConfig.retryDelayMs
    }
    if (typeof this.bleConfig.writeIntervalMs === 'number') {
      transportOptions.writeIntervalMs = this.bleConfig.writeIntervalMs
    }
    if (this.hooks.onChunkLog) {
      transportOptions.onChunkLog = this.hooks.onChunkLog
    }

    const nextTransport = new BleTransport(this.adapter, transportOptions)

    try {
      await nextTransport.connect()
      this.transport = nextTransport
      this.connectedDeviceId = deviceId
    } catch (error) {
      throw this.raise(error, 'ERR_BLE_CONNECT_FAILED', 'Failed to connect BLE device')
    }
  }

  async printTestPage(options: DemoPrintOptions = {}): Promise<void> {
    if (!this.transport) {
      throw this.raise(
        new OmniIoError('ERR_BLE_TRANSPORT_NOT_CONNECTED', 'Device is not connected'),
        'ERR_BLE_TRANSPORT_NOT_CONNECTED',
        'Device is not connected',
      )
    }

    try {
      const printer = new EscPosPrinter(this.transport)
      const job = this.createTestPageJob(options)
      await printer.print(job)
    } catch (error) {
      throw this.raise(error, 'ERR_BLE_WRITE_FAILED', 'Failed to print test page')
    }
  }

  async disconnect(): Promise<void> {
    const current = this.transport
    if (!current) return

    try {
      await current.disconnect()
      this.transport = null
      this.connectedDeviceId = null
    } catch (error) {
      throw this.raise(error, 'ERR_BLE_DISCONNECT_FAILED', 'Failed to disconnect BLE device')
    }
  }

  private createTestPageJob(options: DemoPrintOptions): PrintJob {
    const now = new Date()
    const businessName = options.businessName ?? 'Omni-IO Demo Store'
    const orderId = options.orderId ?? buildOrderId(now)
    const timeText = formatDateTime(now)

    const job = new PrintJob()
      .init()
      .setAlign('center')
      .setSize(2, 2)
      .text(`${businessName}\n`)
      .setSize(1, 1)
      .text('BLE Printer Test\n')
      .feed(1)
      .setAlign('left')
      .text(`Order: ${orderId}\n`)
      .text(`Time: ${timeText}\n`)
      .text('------------------------------\n')
      .text('Latte x1              ¥24.00\n')
      .text('Brownie x1            ¥18.00\n')
      .text('Total                 ¥42.00\n')

    if (options.image) {
      job.feed(1)
      if (options.useDithering ?? true) {
        job.imageWithDithering(options.image, {
          maxWidth: options.imageMaxWidth ?? DEFAULT_IMAGE_MAX_WIDTH,
        })
      } else {
        job.image(options.image, {
          maxWidth: options.imageMaxWidth ?? DEFAULT_IMAGE_MAX_WIDTH,
        })
      }
    }

    return job.feed(2).cut()
  }

  private raise(error: unknown, fallbackCode: OmniIoErrorCode, fallbackMessage: string): OmniIoError {
    const normalized = toOmniIoError(error, fallbackCode, fallbackMessage)
    const view = toUserFacingError(normalized)
    this.hooks.onError?.(view, normalized)
    return normalized
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise<void>((resolve) => setTimeout(resolve, ms))
}

function normalizeDuration(input: number | undefined, fallback: number): number {
  if (typeof input !== 'number') return fallback
  if (!Number.isFinite(input) || input < 0) return fallback
  return Math.floor(input)
}

function buildOrderId(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  const h = String(date.getHours()).padStart(2, '0')
  const min = String(date.getMinutes()).padStart(2, '0')
  const sec = String(date.getSeconds()).padStart(2, '0')
  return `${y}${m}${d}${h}${min}${sec}`
}

function formatDateTime(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  const h = String(date.getHours()).padStart(2, '0')
  const min = String(date.getMinutes()).padStart(2, '0')
  const sec = String(date.getSeconds()).padStart(2, '0')
  return `${y}-${m}-${d} ${h}:${min}:${sec}`
}
