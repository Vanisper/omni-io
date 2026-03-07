export type OmniIoErrorCode =
  | 'ERR_RUNTIME_UNAVAILABLE'
  | 'ERR_BLE_ADAPTER_INIT_FAILED'
  | 'ERR_BLE_SCAN_FAILED'
  | 'ERR_BLE_CONNECT_FAILED'
  | 'ERR_BLE_DISCONNECT_FAILED'
  | 'ERR_BLE_DISCOVER_SERVICES_FAILED'
  | 'ERR_BLE_DISCOVER_CHARACTERISTICS_FAILED'
  | 'ERR_BLE_WRITE_FAILED'
  | 'ERR_BLE_READ_FAILED'
  | 'ERR_BLE_NOTIFY_FAILED'
  | 'ERR_BLE_TRANSPORT_NOT_CONNECTED'
  | 'ERR_PRINT_ENCODING_FALLBACK'
  | 'ERR_UNKNOWN'

export interface OmniIoErrorOptions {
  details?: Record<string, unknown>
  originalError?: unknown
}

export class OmniIoError extends Error {
  public readonly code: OmniIoErrorCode
  public readonly details: Record<string, unknown> | undefined
  public readonly originalError: unknown

  constructor(code: OmniIoErrorCode, message: string, options: OmniIoErrorOptions = {}) {
    super(message)
    this.name = 'OmniIoError'
    this.code = code
    this.details = options.details
    this.originalError = options.originalError
  }
}

export interface UserFacingError {
  action: string
  code: OmniIoErrorCode
  message: string
  recoverable: boolean
  title: string
}

const USER_FACING_ERRORS: Record<OmniIoErrorCode, Omit<UserFacingError, 'code'>> = {
  ERR_RUNTIME_UNAVAILABLE: {
    action: '确认运行环境支持 uni / 蓝牙 API 后重试。',
    message: '当前运行环境未提供所需能力，请在目标平台（如 UniApp 真机）运行。',
    recoverable: false,
    title: '运行环境不可用',
  },
  ERR_BLE_ADAPTER_INIT_FAILED: {
    action: '请打开系统蓝牙权限，确认蓝牙开关已开启后重试。',
    message: '蓝牙适配器初始化失败。',
    recoverable: true,
    title: '蓝牙初始化失败',
  },
  ERR_BLE_SCAN_FAILED: {
    action: '检查设备权限与蓝牙状态，重新开始扫描。',
    message: '扫描蓝牙设备失败。',
    recoverable: true,
    title: '扫描失败',
  },
  ERR_BLE_CONNECT_FAILED: {
    action: '确认目标设备可连接且在可用距离内，然后重试连接。',
    message: '连接设备失败。',
    recoverable: true,
    title: '连接失败',
  },
  ERR_BLE_DISCONNECT_FAILED: {
    action: '请稍后再次断开，或重启设备蓝牙后再试。',
    message: '断开连接失败。',
    recoverable: true,
    title: '断开失败',
  },
  ERR_BLE_DISCOVER_SERVICES_FAILED: {
    action: '确认设备已连接并支持 BLE GATT 服务发现。',
    message: '查询设备服务列表失败。',
    recoverable: true,
    title: '服务发现失败',
  },
  ERR_BLE_DISCOVER_CHARACTERISTICS_FAILED: {
    action: '确认服务 UUID 正确，并检查设备是否支持该服务。',
    message: '查询服务特征值失败。',
    recoverable: true,
    title: '特征值发现失败',
  },
  ERR_BLE_WRITE_FAILED: {
    action: '检查连接状态后重试发送，必要时降低并发或分包速率。',
    message: '发送数据到设备失败。',
    recoverable: true,
    title: '发送失败',
  },
  ERR_BLE_READ_FAILED: {
    action: '确认目标特征值支持读取，并重试。',
    message: '读取设备数据失败。',
    recoverable: true,
    title: '读取失败',
  },
  ERR_BLE_NOTIFY_FAILED: {
    action: '确认特征值支持 notify/indicate，并重新订阅。',
    message: '订阅设备通知失败。',
    recoverable: true,
    title: '订阅失败',
  },
  ERR_BLE_TRANSPORT_NOT_CONNECTED: {
    action: '先建立设备连接，再发起打印或写入。',
    message: '当前传输通道未连接。',
    recoverable: true,
    title: '设备未连接',
  },
  ERR_PRINT_ENCODING_FALLBACK: {
    action: '为目标机型注入 GBK 编码器，避免中文字符降级。',
    message: '已发生打印编码降级，部分字符可能不准确。',
    recoverable: true,
    title: '编码降级',
  },
  ERR_UNKNOWN: {
    action: '记录错误日志后重试；若持续失败请联系开发者排查。',
    message: '出现未知错误。',
    recoverable: true,
    title: '未知错误',
  },
}

export function isOmniIoError(error: unknown): error is OmniIoError {
  return error instanceof OmniIoError
}

export function toOmniIoError(
  error: unknown,
  fallbackCode: OmniIoErrorCode = 'ERR_UNKNOWN',
  fallbackMessage = 'Unknown omni-io error',
): OmniIoError {
  if (isOmniIoError(error)) return error

  if (error instanceof Error) {
    return new OmniIoError(fallbackCode, error.message || fallbackMessage, {
      originalError: error,
    })
  }

  return new OmniIoError(fallbackCode, fallbackMessage, {
    details: { value: String(error) },
    originalError: error,
  })
}

export function toUserFacingError(error: unknown): UserFacingError {
  const normalized = toOmniIoError(error)
  const template = USER_FACING_ERRORS[normalized.code] ?? USER_FACING_ERRORS.ERR_UNKNOWN

  return {
    action: template.action,
    code: normalized.code,
    message: template.message,
    recoverable: template.recoverable,
    title: template.title,
  }
}

