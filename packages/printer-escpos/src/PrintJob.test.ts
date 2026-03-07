import { describe, expect, it, vi } from 'vitest'
import { EscPosPrinter } from './index'
import { PrintJob } from './PrintJob'
import type { RasterImageData } from './image/types'

describe('PrintJob', () => {
  it('builds text commands with align and size', () => {
    const bytes = new PrintJob({ encoding: 'ascii' })
      .init()
      .setAlign('center')
      .setSize(2, 3)
      .text('A')
      .feed(1)
      .cut()
      .toBytes()

    expect(Array.from(bytes)).toEqual([
      0x1b,
      0x40,
      0x1b,
      0x61,
      0x01,
      0x1d,
      0x21,
      0x12,
      0x41,
      0x1b,
      0x64,
      0x01,
      0x1d,
      0x56,
      0x42,
      0x00,
    ])
  })

  it('uses fallback when gbk encoder is unavailable', () => {
    const onFallback = vi.fn<(from: 'gbk' | 'utf-8' | 'ascii', to: 'byte-low') => void>()
    const bytes = new PrintJob({ onEncodingFallback: onFallback }).text('中').toBytes()

    expect(onFallback).toHaveBeenCalledTimes(1)
    expect(onFallback).toHaveBeenCalledWith('gbk', 'byte-low')
    expect(bytes.length).toBe(1)
  })

  it('renders threshold image command', () => {
    const image = createStripedImage()
    const bytes = new PrintJob().image(image).toBytes()

    expect(Array.from(bytes.slice(0, 8))).toEqual([0x1d, 0x76, 0x30, 0x00, 0x01, 0x00, 0x01, 0x00])
    expect(bytes[8]).toBe(0xaa)
  })

  it('renders dither image command', () => {
    const image = createGradientImage(4, 2)
    const bytes = new PrintJob().imageWithDithering(image).toBytes()

    expect(Array.from(bytes.slice(0, 8))).toEqual([0x1d, 0x76, 0x30, 0x00, 0x01, 0x00, 0x02, 0x00])
    expect(bytes.length).toBe(10)
  })

  it('supports maxWidth resize for image', () => {
    const image = createGradientImage(16, 4)
    const bytes = new PrintJob().image(image, { maxWidth: 8 }).toBytes()

    // header + (8/8 * 2 rows)
    expect(Array.from(bytes.slice(0, 8))).toEqual([0x1d, 0x76, 0x30, 0x00, 0x01, 0x00, 0x02, 0x00])
    expect(bytes.length).toBe(10)
  })
})

describe('EscPosPrinter', () => {
  it('connects transport lazily before sending', async () => {
    const transport = {
      connect: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
      disconnect: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
      isConnected: false,
      send: vi.fn<(data: Uint8Array) => Promise<void>>().mockResolvedValue(undefined),
    }

    const printer = new EscPosPrinter(transport)
    const job = new PrintJob({ encoding: 'ascii' }).text('ok')

    await printer.print(job)

    expect(transport.connect).toHaveBeenCalledTimes(1)
    expect(transport.send).toHaveBeenCalledTimes(1)
    expect(transport.send.mock.calls[0]?.[0]).toEqual(Uint8Array.from([0x6f, 0x6b]))
  })
})

function createStripedImage(): RasterImageData {
  // 8x1, black-white alternating -> 10101010 (0xaa)
  const data = new Uint8Array(8 * 1 * 4)
  for (let x = 0; x < 8; x += 1) {
    const offset = x * 4
    const black = x % 2 === 0
    const value = black ? 0 : 255
    data[offset] = value
    data[offset + 1] = value
    data[offset + 2] = value
    data[offset + 3] = 255
  }

  return { data, height: 1, width: 8 }
}

function createGradientImage(width: number, height: number): RasterImageData {
  const data = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4
      const value = Math.floor((x / Math.max(1, width - 1)) * 255)
      data[offset] = value
      data[offset + 1] = value
      data[offset + 2] = value
      data[offset + 3] = 255
    }
  }

  return { data, height, width }
}
