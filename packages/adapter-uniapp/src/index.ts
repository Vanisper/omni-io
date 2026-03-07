import { BaseAdapter, OmniIoError, type BleCharacteristic, type BleDevice, type OmniIoErrorCode } from '@omni-io/core'

interface UniBleError {
  errCode?: number
  errMsg?: string
}

interface UniRequestHandlers<TResult> {
  success: (res: TResult) => void
  fail: (error: UniBleError) => void
}

interface UniRequestErrorConfig {
  code: OmniIoErrorCode
  operation: string
}

interface UniOpenBluetoothAdapterOptions {
  success?: (res: Record<string, unknown>) => void
  fail?: (error: UniBleError) => void
}

interface UniCloseBluetoothAdapterOptions {
  success?: (res: Record<string, unknown>) => void
  fail?: (error: UniBleError) => void
}

interface UniStartBluetoothDevicesDiscoveryOptions {
  allowDuplicatesKey?: boolean
  services?: string[]
  success?: (res: Record<string, unknown>) => void
  fail?: (error: UniBleError) => void
}

interface UniStopBluetoothDevicesDiscoveryOptions {
  success?: (res: Record<string, unknown>) => void
  fail?: (error: UniBleError) => void
}

interface UniCreateBleConnectionOptions {
  deviceId: string
  timeout?: number
  success?: (res: Record<string, unknown>) => void
  fail?: (error: UniBleError) => void
}

interface UniCloseBleConnectionOptions {
  deviceId: string
  success?: (res: Record<string, unknown>) => void
  fail?: (error: UniBleError) => void
}

interface UniGetBleDeviceServicesOptions {
  deviceId: string
  success?: (res: { services?: UniBleService[] }) => void
  fail?: (error: UniBleError) => void
}

interface UniGetBleDeviceCharacteristicsOptions {
  deviceId: string
  serviceId: string
  success?: (res: { characteristics?: UniBleCharacteristic[] }) => void
  fail?: (error: UniBleError) => void
}

interface UniWriteBleCharacteristicValueOptions {
  deviceId: string
  serviceId: string
  characteristicId: string
  value: ArrayBuffer
  success?: (res: Record<string, unknown>) => void
  fail?: (error: UniBleError) => void
}

interface UniReadBleCharacteristicValueOptions {
  deviceId: string
  serviceId: string
  characteristicId: string
  success?: (res: { value?: unknown }) => void
  fail?: (error: UniBleError) => void
}

interface UniNotifyBleCharacteristicValueChangeOptions {
  deviceId: string
  serviceId: string
  characteristicId: string
  state: boolean
  success?: (res: Record<string, unknown>) => void
  fail?: (error: UniBleError) => void
}

interface UniBleService {
  uuid: string
}

interface UniBleCharacteristicProperties {
  read?: boolean
  write?: boolean
  writeNoResponse?: boolean
  notify?: boolean
  indicate?: boolean
}

interface UniBleCharacteristic {
  uuid: string
  properties?: UniBleCharacteristicProperties
}

interface UniBluetoothDevice {
  deviceId?: string
  name?: string
  localName?: string
  RSSI?: number
  rssi?: number
}

interface UniBluetoothDeviceFoundResult {
  devices?: UniBluetoothDevice[]
}

interface UniCharacteristicValueChangeResult {
  deviceId: string
  serviceId: string
  characteristicId: string
  value: unknown
}

export interface UniAppBleApi {
  openBluetoothAdapter(options: UniOpenBluetoothAdapterOptions): void
  closeBluetoothAdapter?(options: UniCloseBluetoothAdapterOptions): void
  startBluetoothDevicesDiscovery(options: UniStartBluetoothDevicesDiscoveryOptions): void
  stopBluetoothDevicesDiscovery(options: UniStopBluetoothDevicesDiscoveryOptions): void
  onBluetoothDeviceFound(listener: (res: UniBluetoothDeviceFoundResult) => void): void
  offBluetoothDeviceFound?(listener?: (res: UniBluetoothDeviceFoundResult) => void): void
  createBLEConnection(options: UniCreateBleConnectionOptions): void
  closeBLEConnection(options: UniCloseBleConnectionOptions): void
  getBLEDeviceServices(options: UniGetBleDeviceServicesOptions): void
  getBLEDeviceCharacteristics(options: UniGetBleDeviceCharacteristicsOptions): void
  writeBLECharacteristicValue(options: UniWriteBleCharacteristicValueOptions): void
  readBLECharacteristicValue(options: UniReadBleCharacteristicValueOptions): void
  notifyBLECharacteristicValueChange(options: UniNotifyBleCharacteristicValueChangeOptions): void
  onBLECharacteristicValueChange(listener: (res: UniCharacteristicValueChangeResult) => void): void
  offBLECharacteristicValueChange?(listener?: (res: UniCharacteristicValueChangeResult) => void): void
}

export interface UniAppBleAdapterOptions {
  readTimeoutMs?: number
}

const DEFAULT_READ_TIMEOUT_MS = 3000

export class UniAppBleAdapter extends BaseAdapter {
  private readonly uni: UniAppBleApi
  private readonly readTimeoutMs: number

  private initialized = false
  private scanning = false
  private isScanListenerAttached = false
  private isValueListenerAttached = false

  private onDeviceFound: ((device: BleDevice) => void) | undefined
  private readonly discoveredDeviceIds = new Set<string>()
  private readonly notifyCallbacks = new Map<string, Set<(data: ArrayBuffer) => void>>()

  constructor(options: UniAppBleAdapterOptions = {}, uniApi?: UniAppBleApi) {
    super()
    this.uni = this.resolveUniApi(uniApi)
    this.readTimeoutMs = options.readTimeoutMs ?? DEFAULT_READ_TIMEOUT_MS
  }

  async init(): Promise<void> {
    if (this.initialized) return

    const openBluetoothAdapter = this.requireMethod('openBluetoothAdapter')
    await this.request<Record<string, unknown>>(({ success, fail }) => {
      openBluetoothAdapter.call(this.uni, { success, fail })
    }, {
      code: 'ERR_BLE_ADAPTER_INIT_FAILED',
      operation: 'openBluetoothAdapter failed',
    })

    this.initialized = true
  }

  async startScan(onDeviceFound: (device: BleDevice) => void): Promise<void> {
    await this.ensureInitialized()

    if (this.scanning) {
      await this.stopScan()
    }

    this.onDeviceFound = onDeviceFound
    this.discoveredDeviceIds.clear()

    if (!this.isScanListenerAttached) {
      const onBluetoothDeviceFound = this.requireMethod('onBluetoothDeviceFound')
      onBluetoothDeviceFound.call(this.uni, this.handleScanResult)
      this.isScanListenerAttached = true
    }

    const startBluetoothDevicesDiscovery = this.requireMethod('startBluetoothDevicesDiscovery')
    await this.request<Record<string, unknown>>(({ success, fail }) => {
      startBluetoothDevicesDiscovery.call(this.uni, {
        allowDuplicatesKey: false,
        success,
        fail,
      })
    }, {
      code: 'ERR_BLE_SCAN_FAILED',
      operation: 'startBluetoothDevicesDiscovery failed',
    })

    this.scanning = true
  }

  async stopScan(): Promise<void> {
    await this.ensureInitialized()

    if (this.scanning) {
      const stopBluetoothDevicesDiscovery = this.requireMethod('stopBluetoothDevicesDiscovery')
      await this.request<Record<string, unknown>>(({ success, fail }) => {
        stopBluetoothDevicesDiscovery.call(this.uni, { success, fail })
      }, {
        code: 'ERR_BLE_SCAN_FAILED',
        operation: 'stopBluetoothDevicesDiscovery failed',
      })
      this.scanning = false
    }

    if (this.isScanListenerAttached && this.uni.offBluetoothDeviceFound) {
      this.uni.offBluetoothDeviceFound(this.handleScanResult)
      this.isScanListenerAttached = false
    }

    this.onDeviceFound = undefined
    this.discoveredDeviceIds.clear()
  }

  async connect(deviceId: string): Promise<void> {
    await this.ensureInitialized()

    const createBleConnection = this.requireMethod('createBLEConnection')
    await this.request<Record<string, unknown>>(({ success, fail }) => {
      createBleConnection.call(this.uni, {
        deviceId,
        success,
        fail,
      })
    }, {
      code: 'ERR_BLE_CONNECT_FAILED',
      operation: 'createBLEConnection failed',
    })
  }

  async disconnect(deviceId: string): Promise<void> {
    await this.ensureInitialized()

    const closeBleConnection = this.requireMethod('closeBLEConnection')
    await this.request<Record<string, unknown>>(({ success, fail }) => {
      closeBleConnection.call(this.uni, {
        deviceId,
        success,
        fail,
      })
    }, {
      code: 'ERR_BLE_DISCONNECT_FAILED',
      operation: 'closeBLEConnection failed',
    })

    this.removeNotifyCallbacksForDevice(deviceId)
  }

  async discoverServices(deviceId: string): Promise<string[]> {
    await this.ensureInitialized()

    const getBleDeviceServices = this.requireMethod('getBLEDeviceServices')
    const response = await this.request<{ services?: UniBleService[] }>(({ success, fail }) => {
      getBleDeviceServices.call(this.uni, {
        deviceId,
        success,
        fail,
      })
    }, {
      code: 'ERR_BLE_DISCOVER_SERVICES_FAILED',
      operation: 'getBLEDeviceServices failed',
    })

    const services = response.services ?? []
    return services.map((service) => service.uuid)
  }

  async discoverCharacteristics(deviceId: string, serviceId: string): Promise<BleCharacteristic[]> {
    await this.ensureInitialized()

    const getBleDeviceCharacteristics = this.requireMethod('getBLEDeviceCharacteristics')
    const response = await this.request<{ characteristics?: UniBleCharacteristic[] }>(({ success, fail }) => {
      getBleDeviceCharacteristics.call(this.uni, {
        deviceId,
        serviceId,
        success,
        fail,
      })
    }, {
      code: 'ERR_BLE_DISCOVER_CHARACTERISTICS_FAILED',
      operation: 'getBLEDeviceCharacteristics failed',
    })

    const characteristics = response.characteristics ?? []
    return characteristics.map((characteristic) => {
      const properties = characteristic.properties ?? {}
      return {
        uuid: characteristic.uuid,
        properties: {
          read: Boolean(properties.read),
          write: Boolean(properties.write || properties.writeNoResponse),
          notify: Boolean(properties.notify),
          indicate: Boolean(properties.indicate),
        },
      }
    })
  }

  async write(deviceId: string, serviceId: string, characteristicId: string, data: ArrayBuffer): Promise<void> {
    await this.ensureInitialized()

    const writeBleCharacteristicValue = this.requireMethod('writeBLECharacteristicValue')
    await this.request<Record<string, unknown>>(({ success, fail }) => {
      writeBleCharacteristicValue.call(this.uni, {
        deviceId,
        serviceId,
        characteristicId,
        value: data,
        success,
        fail,
      })
    }, {
      code: 'ERR_BLE_WRITE_FAILED',
      operation: 'writeBLECharacteristicValue failed',
    })
  }

  async read(deviceId: string, serviceId: string, characteristicId: string): Promise<ArrayBuffer> {
    await this.ensureInitialized()
    this.ensureCharacteristicValueListener()

    const key = this.notifyKey(deviceId, serviceId, characteristicId)
    let settled = false
    let timer: ReturnType<typeof setTimeout> | null = null
    let onValue: ((data: ArrayBuffer) => void) | null = null

    const cleanup = (): void => {
      if (timer) {
        clearTimeout(timer)
        timer = null
      }
      if (onValue) {
        this.removeNotifyCallback(key, onValue)
        onValue = null
      }
    }

    const readResult = new Promise<ArrayBuffer>((resolve, reject) => {
      onValue = (value) => {
        if (settled) return
        settled = true
        cleanup()
        resolve(value)
      }

      this.addNotifyCallback(key, onValue)
      timer = setTimeout(() => {
        if (settled) return
        settled = true
        cleanup()
        reject(
          new OmniIoError('ERR_BLE_READ_FAILED', `Read characteristic timeout after ${this.readTimeoutMs}ms`, {
            details: {
              characteristicId,
              deviceId,
              readTimeoutMs: this.readTimeoutMs,
              serviceId,
            },
          }),
        )
      }, this.readTimeoutMs)
    })

    const readBleCharacteristicValue = this.requireMethod('readBLECharacteristicValue')

    try {
      const response = await this.request<{ value?: unknown }>(({ success, fail }) => {
        readBleCharacteristicValue.call(this.uni, {
          deviceId,
          serviceId,
          characteristicId,
          success,
          fail,
        })
      }, {
        code: 'ERR_BLE_READ_FAILED',
        operation: 'readBLECharacteristicValue failed',
      })

      if (this.isArrayBuffer(response.value)) {
        settled = true
        cleanup()
        return response.value
      }

      return await readResult
    } catch (error) {
      settled = true
      cleanup()
      throw error
    }
  }

  async onNotify(
    deviceId: string,
    serviceId: string,
    characteristicId: string,
    callback: (data: ArrayBuffer) => void,
  ): Promise<void> {
    await this.ensureInitialized()
    this.ensureCharacteristicValueListener()

    const key = this.notifyKey(deviceId, serviceId, characteristicId)
    this.addNotifyCallback(key, callback)

    const notifyBleCharacteristicValueChange = this.requireMethod('notifyBLECharacteristicValueChange')
    await this.request<Record<string, unknown>>(({ success, fail }) => {
      notifyBleCharacteristicValueChange.call(this.uni, {
        deviceId,
        serviceId,
        characteristicId,
        state: true,
        success,
        fail,
      })
    }, {
      code: 'ERR_BLE_NOTIFY_FAILED',
      operation: 'notifyBLECharacteristicValueChange failed',
    })
  }

  async dispose(): Promise<void> {
    this.notifyCallbacks.clear()

    if (this.isValueListenerAttached && this.uni.offBLECharacteristicValueChange) {
      this.uni.offBLECharacteristicValueChange(this.handleCharacteristicValueChange)
      this.isValueListenerAttached = false
    }

    if (this.isScanListenerAttached && this.uni.offBluetoothDeviceFound) {
      this.uni.offBluetoothDeviceFound(this.handleScanResult)
      this.isScanListenerAttached = false
    }

    if (this.initialized && this.uni.closeBluetoothAdapter) {
      await this.request<Record<string, unknown>>(({ success, fail }) => {
        this.uni.closeBluetoothAdapter?.({ success, fail })
      }, {
        code: 'ERR_BLE_DISCONNECT_FAILED',
        operation: 'closeBluetoothAdapter failed',
      })
      this.initialized = false
      this.scanning = false
      this.onDeviceFound = undefined
      this.discoveredDeviceIds.clear()
    }
  }

  private ensureCharacteristicValueListener(): void {
    if (this.isValueListenerAttached) return

    const onBleCharacteristicValueChange = this.requireMethod('onBLECharacteristicValueChange')
    onBleCharacteristicValueChange.call(this.uni, this.handleCharacteristicValueChange)
    this.isValueListenerAttached = true
  }

  private readonly handleScanResult = (result: UniBluetoothDeviceFoundResult): void => {
    if (!this.onDeviceFound) return

    const devices = Array.isArray(result.devices) ? result.devices : []
    for (const raw of devices) {
      const device = this.toBleDevice(raw)
      if (!device) continue
      if (this.discoveredDeviceIds.has(device.id)) continue

      this.discoveredDeviceIds.add(device.id)
      this.onDeviceFound(device)
    }
  }

  private readonly handleCharacteristicValueChange = (result: UniCharacteristicValueChangeResult): void => {
    const value = this.toArrayBuffer(result.value)
    if (!value) return

    const key = this.notifyKey(result.deviceId, result.serviceId, result.characteristicId)
    const callbacks = this.notifyCallbacks.get(key)
    if (!callbacks) return

    for (const callback of Array.from(callbacks)) {
      callback(value)
    }
  }

  private toBleDevice(raw: UniBluetoothDevice): BleDevice | null {
    const id = raw.deviceId?.trim()
    if (!id) return null

    const device: BleDevice = {
      id,
      name: raw.name || raw.localName || id,
    }
    const rssi = typeof raw.RSSI === 'number' ? raw.RSSI : raw.rssi
    if (typeof rssi === 'number') device.rssi = rssi

    return device
  }

  private addNotifyCallback(key: string, callback: (data: ArrayBuffer) => void): void {
    const callbacks = this.notifyCallbacks.get(key) ?? new Set()
    callbacks.add(callback)
    this.notifyCallbacks.set(key, callbacks)
  }

  private removeNotifyCallback(key: string, callback: (data: ArrayBuffer) => void): void {
    const callbacks = this.notifyCallbacks.get(key)
    if (!callbacks) return

    callbacks.delete(callback)
    if (callbacks.size === 0) {
      this.notifyCallbacks.delete(key)
    }
  }

  private removeNotifyCallbacksForDevice(deviceId: string): void {
    const prefix = `${deviceId}|`
    for (const key of Array.from(this.notifyCallbacks.keys())) {
      if (key.startsWith(prefix)) {
        this.notifyCallbacks.delete(key)
      }
    }
  }

  private notifyKey(deviceId: string, serviceId: string, characteristicId: string): string {
    return `${deviceId}|${serviceId}|${characteristicId}`
  }

  private async ensureInitialized(): Promise<void> {
    if (!this.initialized) {
      await this.init()
    }
  }

  private request<TResult>(
    invoke: (handlers: UniRequestHandlers<TResult>) => void,
    errorConfig?: UniRequestErrorConfig,
  ): Promise<TResult> {
    return new Promise<TResult>((resolve, reject) => {
      try {
        invoke({
          success: resolve,
          fail: (error) => reject(this.toError(error, errorConfig)),
        })
      } catch (error) {
        if (error instanceof OmniIoError) {
          reject(error)
          return
        }

        const options: {
          details?: Record<string, unknown>
          originalError: unknown
        } = {
          originalError: error,
        }

        if (errorConfig) {
          options.details = { operation: errorConfig.operation }
        }

        reject(
          new OmniIoError(
            errorConfig?.code ?? 'ERR_UNKNOWN',
            error instanceof Error ? error.message : errorConfig?.operation ?? 'BLE request failed',
            options,
          ),
        )
      }
    })
  }

  private toError(error: UniBleError, errorConfig?: UniRequestErrorConfig): OmniIoError {
    const message = error.errMsg || errorConfig?.operation || 'Unknown uni-app BLE error'
    return new OmniIoError(errorConfig?.code ?? 'ERR_UNKNOWN', message, {
      details: {
        operation: errorConfig?.operation,
        uniErrCode: error.errCode,
      },
      originalError: error,
    })
  }

  private toArrayBuffer(value: unknown): ArrayBuffer | null {
    if (this.isArrayBuffer(value)) return value
    if (!ArrayBuffer.isView(value)) return null

    const view = value as ArrayBufferView
    const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength)
    return Uint8Array.from(bytes).buffer
  }

  private isArrayBuffer(value: unknown): value is ArrayBuffer {
    return value instanceof ArrayBuffer
  }

  private resolveUniApi(uniApi?: UniAppBleApi): UniAppBleApi {
    if (uniApi) return uniApi

    const candidate = (globalThis as { uni?: unknown }).uni
    if (!candidate || typeof candidate !== 'object') {
      throw new OmniIoError('ERR_RUNTIME_UNAVAILABLE', 'uni-app runtime not found: globalThis.uni is unavailable')
    }

    return candidate as UniAppBleApi
  }

  private requireMethod<TKey extends keyof UniAppBleApi>(key: TKey): NonNullable<UniAppBleApi[TKey]> {
    const method = this.uni[key]
    if (typeof method !== 'function') {
      throw new OmniIoError('ERR_RUNTIME_UNAVAILABLE', `uni.${String(key)} is not available in the current runtime`, {
        details: {
          method: String(key),
        },
      })
    }

    return method as NonNullable<UniAppBleApi[TKey]>
  }
}

export { UniAppBleAdapter as UniappBleAdapter }
