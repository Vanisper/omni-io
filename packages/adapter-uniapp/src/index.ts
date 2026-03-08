import { BaseAdapter, OmniIoError, type BleCharacteristic, type BleDevice, type OmniIoErrorCode } from '@omni-io/core'

type UniBleError = UniNamespace.GeneralCallbackResult & {
  errCode?: number | string
}

const REQUIRED_RUNTIME_METHODS = [
  'openBluetoothAdapter',
  'startBluetoothDevicesDiscovery',
  'stopBluetoothDevicesDiscovery',
  'onBluetoothDeviceFound',
  'createBLEConnection',
  'closeBLEConnection',
  'getBLEDeviceServices',
  'getBLEDeviceCharacteristics',
  'writeBLECharacteristicValue',
  'readBLECharacteristicValue',
  'notifyBLECharacteristicValueChange',
  'onBLECharacteristicValueChange',
] as const

type UniAppBleRequiredApi = Pick<
  UniNamespace.Uni,
  | typeof REQUIRED_RUNTIME_METHODS[number]
>

type UniAppBleOptionalApi = Pick<
  UniNamespace.Uni,
  'closeBluetoothAdapter' | 'offBluetoothDeviceFound' | 'offBLECharacteristicValueChange' | 'setBLEMTU' | 'getBLEMTU'
>

export type UniAppBleApi = UniAppBleRequiredApi & Partial<UniAppBleOptionalApi>

interface UniRequestHandlers<TResult> {
  success: (res: TResult) => void
  fail: (error: UniBleError) => void
}

interface UniRequestErrorConfig {
  code: OmniIoErrorCode
  operation: string
  successErrCodes?: number[]
}

interface UniBleCharacteristicProperties {
  read?: boolean
  write?: boolean
  writeNoResponse?: boolean
  notify?: boolean
  indicate?: boolean
}

type UniBleWriteType = Exclude<UniNamespace.WriteBLECharacteristicValueOptions['writeType'], undefined>
type UniBleErrorCategory =
  | 'success_or_idempotent'
  | 'runtime_or_adapter_state'
  | 'target_not_found_or_invalid'
  | 'connection_state'
  | 'capability_not_supported'
  | 'system_error'
  | 'unknown'

interface UniBleErrorMeta {
  category: UniBleErrorCategory
  description: string
  name: string
}

export interface UniAppBleAdapterOptions {
  enableWriteTypeFallback?: boolean
  readTimeoutMs?: number
  writeType?: UniBleWriteType
}

export interface UniBleMtuNegotiationOptions {
  maxMtu?: number
  minMtu?: number
}

export interface UniBleMtuNegotiationResult {
  attempts: number[]
  mtu: number
  payloadSize: number
}

type UniApiMethod<TKey extends keyof UniAppBleApi> = Extract<UniAppBleApi[TKey], (...args: any[]) => any>

const DEFAULT_READ_TIMEOUT_MS = 3000
const BLE_MIN_MTU = 23
const BLE_MAX_MTU = 512
const BLE_ATT_WRITE_OVERHEAD_BYTES = 3
const UNI_BLE_ERROR_CODE_PATTERN = /(?:errCode|code)\s*[:=]\s*(-?\d+)/i
const UNI_BLE_ERROR_META_BY_CODE: Record<number, UniBleErrorMeta> = {
  0: {
    category: 'success_or_idempotent',
    description: '正常',
    name: 'ok',
  },
  [-1]: {
    category: 'success_or_idempotent',
    description: '已连接',
    name: 'already connect',
  },
  10000: {
    category: 'runtime_or_adapter_state',
    description: '未初始化蓝牙适配器',
    name: 'not init',
  },
  10001: {
    category: 'runtime_or_adapter_state',
    description: '当前蓝牙适配器不可用',
    name: 'not available',
  },
  10002: {
    category: 'target_not_found_or_invalid',
    description: '没有找到指定设备',
    name: 'no device',
  },
  10003: {
    category: 'connection_state',
    description: '连接失败',
    name: 'connection fail',
  },
  10004: {
    category: 'target_not_found_or_invalid',
    description: '没有找到指定服务',
    name: 'no service',
  },
  10005: {
    category: 'target_not_found_or_invalid',
    description: '没有找到指定特征',
    name: 'no characteristic',
  },
  10006: {
    category: 'connection_state',
    description: '当前连接已断开',
    name: 'no connection',
  },
  10007: {
    category: 'capability_not_supported',
    description: '当前特征不支持此操作',
    name: 'property not support',
  },
  10008: {
    category: 'system_error',
    description: '系统异常',
    name: 'system error',
  },
  10009: {
    category: 'runtime_or_adapter_state',
    description: '系统版本不支持 BLE',
    name: 'system not support',
  },
  10012: {
    category: 'connection_state',
    description: '连接超时',
    name: 'operate time out',
  },
  10013: {
    category: 'target_not_found_or_invalid',
    description: 'deviceId 为空或格式不正确',
    name: 'invalid_data',
  },
}

export class UniAppBleAdapter extends BaseAdapter {
  private readonly uni: UniAppBleApi
  private readonly preferredWriteType: UniBleWriteType | undefined
  private readonly readTimeoutMs: number
  private readonly enableWriteTypeFallback: boolean

  private initialized = false
  private scanning = false
  private isScanListenerAttached = false
  private isValueListenerAttached = false

  private onDeviceFound: ((device: BleDevice) => void) | undefined
  private readonly discoveredDeviceIds = new Set<string>()
  private readonly notifyCallbacks = new Map<string, Set<(data: ArrayBuffer) => void>>()

  constructor(uniApi: UniAppBleApi, options: UniAppBleAdapterOptions = {}) {
    super()
    this.uni = this.resolveUniApi(uniApi)
    this.readTimeoutMs = options.readTimeoutMs ?? DEFAULT_READ_TIMEOUT_MS
    this.preferredWriteType = options.writeType
    this.enableWriteTypeFallback = options.enableWriteTypeFallback ?? true
  }

  async init(): Promise<void> {
    if (this.initialized) return

    const openBluetoothAdapter = this.requireMethod('openBluetoothAdapter')
    await this.request<Record<string, unknown>>(({ success, fail }) => {
      openBluetoothAdapter({ success, fail })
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
      onBluetoothDeviceFound(this.handleScanResult)
      this.isScanListenerAttached = true
    }

    const startBluetoothDevicesDiscovery = this.requireMethod('startBluetoothDevicesDiscovery')
    await this.request<Record<string, unknown>>(({ success, fail }) => {
      startBluetoothDevicesDiscovery({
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
      await this.request<UniNamespace.StopBluetoothDevicesDiscoverySuccess>(({ success, fail }) => {
        stopBluetoothDevicesDiscovery({ success, fail })
      }, {
        code: 'ERR_BLE_SCAN_FAILED',
        operation: 'stopBluetoothDevicesDiscovery failed',
      })
      this.scanning = false
    }

    if (this.isScanListenerAttached && this.uni.offBluetoothDeviceFound) {
      this.uni.offBluetoothDeviceFound()
      this.isScanListenerAttached = false
    }

    this.onDeviceFound = undefined
    this.discoveredDeviceIds.clear()
  }

  async connect(deviceId: string): Promise<void> {
    await this.ensureInitialized()

    const createBleConnection = this.requireMethod('createBLEConnection')
    await this.request<Record<string, unknown>>(({ success, fail }) => {
      createBleConnection({
        deviceId,
        success,
        fail,
      })
    }, {
      code: 'ERR_BLE_CONNECT_FAILED',
      operation: 'createBLEConnection failed',
      successErrCodes: [-1],
    })
  }

  async disconnect(deviceId: string): Promise<void> {
    await this.ensureInitialized()

    const closeBleConnection = this.requireMethod('closeBLEConnection')
    await this.request<Record<string, unknown>>(({ success, fail }) => {
      closeBleConnection({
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

  async negotiateMtu(
    deviceId: string,
    options: UniBleMtuNegotiationOptions = {},
  ): Promise<UniBleMtuNegotiationResult | null> {
    await this.ensureInitialized()

    const setBleMtu = this.uni.setBLEMTU
    if (!setBleMtu) {
      return null
    }

    const min = this.clampMtu(options.minMtu ?? BLE_MIN_MTU)
    const max = this.clampMtu(options.maxMtu ?? BLE_MAX_MTU)
    let low = Math.min(min, max)
    let high = Math.max(min, max)
    let best: number | null = null
    const attempts: number[] = []

    while (low <= high) {
      const mid = Math.floor((low + high + 1) / 2)
      attempts.push(mid)

      try {
        await this.request<Record<string, unknown>>(({ success, fail }) => {
          setBleMtu({
            deviceId,
            /**
             * 最大传输单元
             * @description (22, 512)区间内，单位 `bytes`
             */
            mtu: mid,
            success,
            fail,
          })
        }, {
          code: 'ERR_BLE_CONNECT_FAILED',
          operation: `setBLEMTU failed (mtu=${mid})`,
          successErrCodes: [-1],
        })

        best = mid
        low = mid + 1
      } catch (error) {
        if (this.isMtuNegotiationUnsupported(error)) {
          return best === null
            ? null
            : {
                attempts,
                mtu: best,
                payloadSize: this.mtuToPayloadSize(best),
              }
        }

        if (this.shouldAbortMtuNegotiation(error)) {
          throw error
        }

        high = mid - 1
      }
    }

    const verified = await this.tryGetMtu(deviceId)
    const resolvedMtu = verified ?? best
    if (resolvedMtu === null) {
      return null
    }

    return {
      attempts,
      mtu: resolvedMtu,
      payloadSize: this.mtuToPayloadSize(resolvedMtu),
    }
  }

  async discoverServices(deviceId: string): Promise<string[]> {
    await this.ensureInitialized()

    const getBleDeviceServices = this.requireMethod('getBLEDeviceServices')
    const response = await this.request<UniNamespace.GetBLEDeviceServicesSuccess>(({ success, fail }) => {
      getBleDeviceServices({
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
    const response = await this.request<UniNamespace.GetBLEDeviceCharacteristicsSuccess>(({ success, fail }) => {
      getBleDeviceCharacteristics({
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
      const properties: UniNamespace.CharacteristicProperties = characteristic.properties ?? {}
      return {
        uuid: characteristic.uuid,
        properties: {
          read: Boolean(properties.read),
          write: Boolean(properties.write),
          writeNoResponse: Boolean(properties.writeNoResponse),
          notify: Boolean(properties.notify),
          indicate: Boolean(properties.indicate),
        },
      }
    })
  }

  async write(deviceId: string, serviceId: string, characteristicId: string, data: ArrayBuffer): Promise<void> {
    await this.ensureInitialized()

    if (this.preferredWriteType) {
      await this.writeCharacteristicValue(deviceId, serviceId, characteristicId, data, this.preferredWriteType)
      return
    }

    try {
      await this.writeCharacteristicValue(deviceId, serviceId, characteristicId, data)
      return
    } catch (error) {
      if (!this.enableWriteTypeFallback || !this.isWritePropertyNotSupported(error)) {
        throw error
      }
    }

    const fallbackWriteTypes: UniBleWriteType[] = ['writeNoResponse', 'write']
    let lastError: unknown
    for (const writeType of fallbackWriteTypes) {
      try {
        await this.writeCharacteristicValue(deviceId, serviceId, characteristicId, data, writeType)
        return
      } catch (error) {
        lastError = error
        if (!this.isWritePropertyNotSupported(error)) {
          throw error
        }
      }
    }

    throw lastError
  }

  private async writeCharacteristicValue(
    deviceId: string,
    serviceId: string,
    characteristicId: string,
    data: ArrayBuffer,
    writeType?: UniBleWriteType,
  ): Promise<void> {
    const writeBleCharacteristicValue = this.requireMethod('writeBLECharacteristicValue')

    const operation = writeType
      ? `writeBLECharacteristicValue failed (writeType=${writeType})`
      : 'writeBLECharacteristicValue failed'

    await this.request<UniNamespace.StopBluetoothDevicesDiscoverySuccess>(({ success, fail }) => {
      const options: UniNamespace.WriteBLECharacteristicValueOptions = {
        deviceId,
        serviceId,
        characteristicId,
        value: this.toUniWriteValue(data),
        success,
        fail,
      }
      if (writeType) {
        options.writeType = writeType
      }

      writeBleCharacteristicValue({
        ...options,
      })
    }, {
      code: 'ERR_BLE_WRITE_FAILED',
      operation,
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
      const response = await this.request<UniNamespace.ReadBLECharacteristicValueSuccess>(({ success, fail }) => {
        readBleCharacteristicValue({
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

      const immediateValue = this.getReadResultValue(response)
      if (immediateValue) {
        settled = true
        cleanup()
        return immediateValue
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
    await this.request<UniNamespace.StopBluetoothDevicesDiscoverySuccess>(({ success, fail }) => {
      notifyBleCharacteristicValueChange({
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
      this.uni.offBLECharacteristicValueChange()
      this.isValueListenerAttached = false
    }

    if (this.isScanListenerAttached && this.uni.offBluetoothDeviceFound) {
      this.uni.offBluetoothDeviceFound()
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
    onBleCharacteristicValueChange(this.handleCharacteristicValueChange)
    this.isValueListenerAttached = true
  }

  private readonly handleScanResult = (result: UniNamespace.OnBluetoothDeviceFoundResult): void => {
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

  private readonly handleCharacteristicValueChange = (result: UniNamespace.OnBLECharacteristicValueChangeSuccess): void => {
    const value = this.toArrayBuffer(result.value)
    if (!value) return

    const key = this.notifyKey(result.deviceId, result.serviceId, result.characteristicId)
    const callbacks = this.notifyCallbacks.get(key)
    if (!callbacks) return

    for (const callback of Array.from(callbacks)) {
      callback(value)
    }
  }

  private toBleDevice(raw: UniNamespace.BluetoothDeviceInfo): BleDevice | null {
    const id = raw.deviceId?.trim()
    if (!id) return null

    const device: BleDevice = {
      id,
      name: raw.name || raw.localName || id,
    }
    const rssi = raw.RSSI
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
          fail: (error) => {
            if (this.shouldTreatFailAsSuccess(error, errorConfig)) {
              resolve({} as TResult)
              return
            }
            reject(this.toError(error, errorConfig))
          },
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

  private shouldTreatFailAsSuccess(error: UniBleError, errorConfig?: UniRequestErrorConfig): boolean {
    if (!errorConfig?.successErrCodes?.length) {
      return false
    }

    const code = this.resolveUniErrCode(error)
    if (typeof code !== 'number') {
      return false
    }

    return errorConfig.successErrCodes.includes(code)
  }

  private toError(error: UniBleError, errorConfig?: UniRequestErrorConfig): OmniIoError {
    const uniErrCode = this.resolveUniErrCode(error)
    const meta = typeof uniErrCode === 'number' ? UNI_BLE_ERROR_META_BY_CODE[uniErrCode] : undefined
    const message = error.errMsg || errorConfig?.operation || 'Unknown uni-app BLE error'

    return new OmniIoError(errorConfig?.code ?? 'ERR_UNKNOWN', message, {
      details: {
        operation: errorConfig?.operation,
        uniErrCategory: meta?.category ?? 'unknown',
        uniErrCode,
        uniErrDescription: meta?.description,
        uniErrName: meta?.name,
        uniErrRawCode: error.errCode,
      },
      originalError: error,
    })
  }

  private isWritePropertyNotSupported(error: unknown): boolean {
    if (!(error instanceof OmniIoError)) return false

    const uniErrCode = this.parseUniErrCode(error.details?.uniErrCode)
    if (uniErrCode === 10007) {
      return true
    }

    const message = error.message.toLowerCase()
    return message.includes('property not support')
  }

  private resolveUniErrCode(error: Pick<UniBleError, 'errCode' | 'errMsg'>): number | undefined {
    const direct = this.parseUniErrCode(error.errCode)
    if (typeof direct === 'number') {
      return direct
    }

    if (!error.errMsg) {
      return undefined
    }

    const match = error.errMsg.match(UNI_BLE_ERROR_CODE_PATTERN)
    if (!match?.[1]) {
      return undefined
    }

    return this.parseUniErrCode(match[1])
  }

  private parseUniErrCode(value: unknown): number | undefined {
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) {
        return undefined
      }
      return Math.trunc(value)
    }

    if (typeof value !== 'string') {
      return undefined
    }

    const trimmed = value.trim()
    if (!trimmed) {
      return undefined
    }

    const parsed = Number(trimmed)
    if (!Number.isFinite(parsed)) {
      return undefined
    }

    return Math.trunc(parsed)
  }

  private shouldAbortMtuNegotiation(error: unknown): boolean {
    const code = this.extractUniErrCodeFromOmniError(error)
    if (typeof code !== 'number') return false

    return [
      10000, // not init
      10001, // not available
      10002, // no device
      10003, // connection fail
      10006, // no connection
      10012, // timeout
      10013, // invalid_data
    ].includes(code)
  }

  private isMtuNegotiationUnsupported(error: unknown): boolean {
    const code = this.extractUniErrCodeFromOmniError(error)
    return code === 10009 // system not support
  }

  private extractUniErrCodeFromOmniError(error: unknown): number | undefined {
    if (!(error instanceof OmniIoError)) {
      return undefined
    }

    return this.parseUniErrCode(error.details?.uniErrCode)
  }

  private clampMtu(value: number): number {
    if (!Number.isFinite(value)) return BLE_MIN_MTU
    if (value < BLE_MIN_MTU) return BLE_MIN_MTU
    if (value > BLE_MAX_MTU) return BLE_MAX_MTU
    return Math.floor(value)
  }

  private mtuToPayloadSize(mtu: number): number {
    return Math.max(1, mtu - BLE_ATT_WRITE_OVERHEAD_BYTES)
  }

  private async tryGetMtu(deviceId: string): Promise<number | null> {
    const getBleMtu = this.uni.getBLEMTU
    if (typeof getBleMtu !== 'function') {
      return null
    }

    try {
      const response = await this.request<{ mtu?: number }>(({ success, fail }) => {
        getBleMtu({
          deviceId,
          success,
          fail,
        })
      }, {
        code: 'ERR_BLE_CONNECT_FAILED',
        operation: 'getBLEMTU failed',
      })

      const mtu = this.parseUniErrCode(response.mtu)
      if (typeof mtu !== 'number') {
        return null
      }
      return this.clampMtu(mtu)
    } catch (error) {
      if (this.isMtuNegotiationUnsupported(error) || this.shouldAbortMtuNegotiation(error)) {
        return null
      }
      return null
    }
  }

  private toUniWriteValue(data: ArrayBuffer): UniNamespace.WriteBLECharacteristicValueOptions['value'] {
    // We keep ArrayBuffer at runtime and cast for compatibility with current @dcloudio/types declarations.
    return data as unknown as UniNamespace.WriteBLECharacteristicValueOptions['value']
  }

  private getReadResultValue(result: UniNamespace.ReadBLECharacteristicValueSuccess): ArrayBuffer | null {
    const value = (result as { value?: unknown }).value
    return this.toArrayBuffer(value)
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

  private resolveUniApi(uniApi: UniAppBleApi): UniAppBleApi {
    if (!uniApi || typeof uniApi !== 'object') {
      throw new OmniIoError(
        'ERR_RUNTIME_UNAVAILABLE',
        'uni-app runtime not found: uniApi is required and must be passed explicitly to UniAppBleAdapter',
      )
    }

    const value = uniApi as unknown as Record<string, unknown>
    for (const key of REQUIRED_RUNTIME_METHODS) {
      if (typeof value[key] !== 'function') {
        throw new OmniIoError('ERR_RUNTIME_UNAVAILABLE', `uniApi.${key} is not available in the current runtime`, {
          details: {
            method: key,
          },
        })
      }
    }

    return uniApi
  }

  private requireMethod<TKey extends keyof UniAppBleApi>(key: TKey): UniApiMethod<TKey> {
    const method = this.uni[key]
    if (typeof method !== 'function') {
      throw new OmniIoError('ERR_RUNTIME_UNAVAILABLE', `uni.${String(key)} is not available in the current runtime`, {
        details: {
          method: String(key),
        },
      })
    }

    const bound = (method as (...args: any[]) => any).bind(this.uni)
    return bound as UniApiMethod<TKey>
  }
}

export { UniAppBleAdapter as UniappBleAdapter }
