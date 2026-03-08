import {
  OmniIoError,
  type OmniIoErrorCode,
  type BaseAdapter,
  type BleCharacteristic,
  type BleDevice,
  toOmniIoError,
  toUserFacingError,
  type UserFacingError,
} from '@omni-io/core'
import { EscPosPrinter, PrintJob, type PrintEncoding, type RasterImageData } from '@omni-io/printer-escpos'
import { BleTransport, type BleChunkLog, type BleTransportOptions } from '@omni-io/transport-ble'

export interface DemoBleConfig {
  characteristicId?: string
  maxWriteRetries?: number
  mtuNegotiation?: DemoMtuNegotiationOptions
  mtu?: number
  retryDelayMs?: number
  serviceId?: string
  writeIntervalMs?: number
}

export interface DemoMtuNegotiationOptions {
  enabled?: boolean
  maxMtu?: number
  minMtu?: number
}

export interface DemoScanOptions {
  durationMs?: number
}

export interface DemoPrintOptions {
  businessName?: string
  /**
   * Text encoding for receipt content.
   *
   * - Default: "gbk"
   * - Optional: "gb18030" for broader character coverage on compatible printers
   */
  encoding?: PrintEncoding
  image?: RasterImageData
  imageMaxWidth?: number
  orderId?: string
  useDithering?: boolean
}

export interface DemoHooks {
  onChunkLog?: (event: BleChunkLog) => void
  onDeviceFound?: (device: BleDevice) => void
  onEndpointResolved?: (endpoint: DemoResolvedBleEndpoint) => void
  onError?: (view: UserFacingError, error: OmniIoError) => void
  onMtuResolved?: (resolved: DemoResolvedMtu) => void
}

export interface DemoResolvedBleEndpoint {
  characteristicId: string
  serviceId: string
  source: 'auto' | 'configured'
}

export interface DemoResolvedMtu {
  attempts?: number[]
  chunkSize: number
  negotiatedMtu?: number
  source: 'configured' | 'negotiated'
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
    let resolvedEndpoint: DemoResolvedBleEndpoint
    try {
      resolvedEndpoint = await this.resolveEndpointWithProbeConnection(deviceId)
    } catch (error) {
      throw this.raise(error, 'ERR_BLE_CONNECT_FAILED', 'Failed to connect BLE device')
    }
    this.hooks.onEndpointResolved?.(resolvedEndpoint)

    const transportOptions: BleTransportOptions = {
      characteristicId: resolvedEndpoint.characteristicId,
      deviceId,
      serviceId: resolvedEndpoint.serviceId,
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
      // https://blog.csdn.net/peijiajing/article/details/145826728
      await sleep(2000)
      const resolvedMtu = await this.resolveMtu(deviceId, nextTransport)
      if (resolvedMtu) {
        this.hooks.onMtuResolved?.(resolvedMtu)
      }
      this.transport = nextTransport
      this.connectedDeviceId = deviceId
    } catch (error) {
      throw this.raise(error, 'ERR_BLE_CONNECT_FAILED', 'Failed to connect BLE device')
    }
  }

  private async resolveMtu(deviceId: string, transport: BleTransport): Promise<DemoResolvedMtu | null> {
    if (typeof this.bleConfig.mtu === 'number') {
      const chunkSize = transport.setMtu(this.bleConfig.mtu)
      return {
        chunkSize,
        source: 'configured',
      }
    }

    const negotiationConfig = this.bleConfig.mtuNegotiation
    if (negotiationConfig?.enabled === false) {
      return null
    }

    if (!isMtuNegotiationCapable(this.adapter)) {
      return null
    }

    const negotiationRequest: { maxMtu?: number; minMtu?: number } = {}
    if (typeof negotiationConfig?.maxMtu === 'number') {
      negotiationRequest.maxMtu = negotiationConfig.maxMtu
    }
    if (typeof negotiationConfig?.minMtu === 'number') {
      negotiationRequest.minMtu = negotiationConfig.minMtu
    }

    const result = await this.adapter.negotiateMtu(deviceId, negotiationRequest)
    if (!result) {
      return null
    }

    const chunkSize = transport.setMtu(result.payloadSize)
    return {
      attempts: result.attempts,
      chunkSize,
      negotiatedMtu: result.mtu,
      source: 'negotiated',
    }
  }

  private async resolveEndpointWithProbeConnection(deviceId: string): Promise<DemoResolvedBleEndpoint> {
    let probeConnected = false
    try {
      await this.adapter.connect(deviceId)
      probeConnected = true
      return await this.resolveEndpoint(deviceId)
    } finally {
      if (probeConnected) {
        try {
          await this.adapter.disconnect(deviceId)
        } catch {
          // Ignore probe disconnect errors; real transport connect will handle state next.
        }
      }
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
    const encoding = options.encoding ?? 'gbk'
    const orderId = options.orderId ?? buildOrderId(now)
    const timeText = formatDateTime(now)

    const job = new PrintJob({ encoding })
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
      .setAlign('center')
      .text('------------------------------\n')
      .table({
        columns: [
          { width: 16 },
          { align: 'right', width: 4 },
          { align: 'right', width: 10 },
        ],
        rows: [
          ['Latte', 'x1', '￥24.00'],
          ['Brownie', 'x1', '￥18.00'],
          ['Total', '', '￥42.00'],
        ],
      })
      .setAlign('left')

    if (options.image) {
      job.feed(1)
      job.setAlign('center')
      if (options.useDithering ?? true) {
        job.imageWithDithering(options.image, {
          maxWidth: options.imageMaxWidth ?? DEFAULT_IMAGE_MAX_WIDTH,
        })
      } else {
        job.image(options.image, {
          maxWidth: options.imageMaxWidth ?? DEFAULT_IMAGE_MAX_WIDTH,
        })
      }
      job.setAlign('left')
    }

    return job.feed(2).cut()
  }

  private raise(error: unknown, fallbackCode: OmniIoErrorCode, fallbackMessage: string): OmniIoError {
    const normalized = toOmniIoError(error, fallbackCode, fallbackMessage)
    const view = toUserFacingError(normalized)
    this.hooks.onError?.(view, normalized)
    return normalized
  }

  private async resolveEndpoint(deviceId: string): Promise<DemoResolvedBleEndpoint> {
    const configuredServiceId = normalizeUuid(this.bleConfig.serviceId)
    const configuredCharacteristicId = normalizeUuid(this.bleConfig.characteristicId)
    const hasConfiguredEndpoint = Boolean(configuredServiceId && configuredCharacteristicId)

    const services = await this.adapter.discoverServices(deviceId)
    if (services.length === 0) {
      throw new OmniIoError('ERR_BLE_DISCOVER_SERVICES_FAILED', 'No BLE services discovered from target device', {
        details: {
          configuredCharacteristicId,
          configuredServiceId,
          deviceId,
        },
      })
    }

    const targetServiceIds = configuredServiceId
      ? services.filter((serviceId) => this.sameUuid(serviceId, configuredServiceId))
      : services

    if (configuredServiceId && targetServiceIds.length === 0) {
      throw new OmniIoError('ERR_BLE_DISCOVER_SERVICES_FAILED', `Target service not found: ${configuredServiceId}`, {
        details: {
          configuredCharacteristicId,
          configuredServiceId,
          deviceId,
          discoveredServices: services,
        },
      })
    }

    const candidates: DemoResolvedBleEndpoint[] = []
    const discoveredByService: Record<string, Array<{ uuid: string; writable: boolean; writeNoResponse: boolean }>> = {}

    for (const serviceId of targetServiceIds) {
      const characteristics = await this.adapter.discoverCharacteristics(deviceId, serviceId)
      discoveredByService[serviceId] = characteristics.map((item) => ({
        uuid: item.uuid,
        writable: Boolean(item.properties.write),
        writeNoResponse: Boolean(item.properties.writeNoResponse),
      }))

      for (const characteristic of characteristics) {
        if (configuredCharacteristicId && !this.sameUuid(characteristic.uuid, configuredCharacteristicId)) {
          continue
        }
        if (!this.isWritable(characteristic)) {
          continue
        }

        candidates.push({
          characteristicId: characteristic.uuid,
          serviceId,
          source: hasConfiguredEndpoint ? 'configured' : 'auto',
        })
      }
    }

    if (configuredCharacteristicId && candidates.length === 0) {
      throw new OmniIoError('ERR_BLE_DISCOVER_CHARACTERISTICS_FAILED', `Target characteristic not found: ${configuredCharacteristicId}`, {
        details: {
          configuredCharacteristicId,
          configuredServiceId,
          deviceId,
          discoveredByService,
        },
      })
    }

    if (candidates.length === 0) {
      throw new OmniIoError('ERR_BLE_WRITE_FAILED', 'No writable characteristic discovered from target device', {
        details: {
          configuredCharacteristicId,
          configuredServiceId,
          deviceId,
          discoveredByService,
        },
      })
    }

    const preferred = candidates.find((item) => {
      const list = discoveredByService[item.serviceId] ?? []
      const matched = list.find((row) => this.sameUuid(row.uuid, item.characteristicId))
      return Boolean(matched?.writable)
    })

    const first = candidates[0]
    if (!first) {
      throw new OmniIoError('ERR_BLE_WRITE_FAILED', 'No writable characteristic discovered from target device', {
        details: {
          configuredCharacteristicId,
          configuredServiceId,
          deviceId,
          discoveredByService,
        },
      })
    }

    return preferred ?? first
  }

  private isWritable(characteristic: BleCharacteristic): boolean {
    return Boolean(characteristic.properties.write || characteristic.properties.writeNoResponse)
  }

  private sameUuid(left: string, right: string): boolean {
    return normalizeUuid(left) === normalizeUuid(right)
  }
}

interface MtuNegotiationResult {
  attempts: number[]
  mtu: number
  payloadSize: number
}

interface MtuNegotiationCapableAdapter extends BaseAdapter {
  negotiateMtu: (
    deviceId: string,
    options?: {
      maxMtu?: number
      minMtu?: number
    },
  ) => Promise<MtuNegotiationResult | null>
}

function isMtuNegotiationCapable(adapter: BaseAdapter): adapter is MtuNegotiationCapableAdapter {
  const candidate = adapter as Partial<MtuNegotiationCapableAdapter>
  return typeof candidate.negotiateMtu === 'function'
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

function normalizeUuid(value: string | undefined): string | null {
  if (!value) return null
  const trimmed = value.trim()
  if (!trimmed) return null
  return trimmed.toUpperCase()
}
