import { describe, expect, it } from 'vitest'
import { OmniIoError, toOmniIoError, toUserFacingError } from './errors'

describe('errors', () => {
  it('keeps OmniIoError instance unchanged when normalized', () => {
    const source = new OmniIoError('ERR_BLE_CONNECT_FAILED', 'connect failed')
    const normalized = toOmniIoError(source)
    expect(normalized).toBe(source)
  })

  it('converts generic Error to OmniIoError with fallback code', () => {
    const normalized = toOmniIoError(new Error('boom'), 'ERR_BLE_WRITE_FAILED')
    expect(normalized).toBeInstanceOf(OmniIoError)
    expect(normalized.code).toBe('ERR_BLE_WRITE_FAILED')
    expect(normalized.message).toBe('boom')
  })

  it('returns user facing text by code', () => {
    const view = toUserFacingError(new OmniIoError('ERR_BLE_TRANSPORT_NOT_CONNECTED', 'not connected'))
    expect(view.code).toBe('ERR_BLE_TRANSPORT_NOT_CONNECTED')
    expect(view.title).toBe('设备未连接')
    expect(view.recoverable).toBe(true)
  })

  it('falls back to unknown user message for non-error inputs', () => {
    const view = toUserFacingError(123)
    expect(view.code).toBe('ERR_UNKNOWN')
    expect(view.title).toBe('未知错误')
  })
})

