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

  it('encodes gbk text and keeps half-width yen substitution behavior', () => {
    const bytes = new PrintJob().text('中¥24.00').toBytes()
    expect(Array.from(bytes)).toEqual([0xd6, 0xd0, 0x3f, 0x32, 0x34, 0x2e, 0x30, 0x30])
  })

  it('encodes gb18030 text with half-width yen sign', () => {
    const bytes = new PrintJob({ encoding: 'gb18030' }).text('中¥24.00').toBytes()
    expect(Array.from(bytes)).toEqual([0xd6, 0xd0, 0x81, 0x30, 0x84, 0x36, 0x32, 0x34, 0x2e, 0x30, 0x30])
  })

  it('renders table rows with per-column alignment', () => {
    const bytes = new PrintJob({ encoding: 'ascii' }).table({
      columns: [
        { width: 12 },
        { align: 'right', width: 4 },
        { align: 'right', width: 8 },
      ],
      rows: [
        ['Latte', 'x1', '24.00'],
        ['Brownie', 'x1', '18.00'],
        ['Total', '', '42.00'],
      ],
    }).toBytes()

    expect(asAscii(bytes)).toBe([
      'Latte          x1    24.00',
      'Brownie        x1    18.00',
      'Total                42.00',
      '',
    ].join('\n'))
  })

  it('renders ascii-border table and wraps long cells', () => {
    const bytes = new PrintJob({ encoding: 'ascii' }).table({
      border: 'ascii',
      columns: [
        { width: 10 },
        { align: 'right', width: 6 },
      ],
      header: ['Item', 'Amount'],
      rows: [['Super Latte with milk', '24.00']],
    }).toBytes()

    expect(asAscii(bytes)).toBe([
      '+------------+--------+',
      '| Item       | Amount |',
      '+------------+--------+',
      '| Super Latt |  24.00 |',
      '| e with mil |        |',
      '| k          |        |',
      '+------------+--------+',
      '',
    ].join('\n'))
  })

  it('supports auto column widths from content', () => {
    const bytes = new PrintJob({ encoding: 'ascii' }).table({
      border: 'ascii',
      columns: [
        { width: 'auto' },
        { align: 'right', width: 'auto' },
      ],
      rows: [
        ['Latte', '24.00'],
        ['Tea', '8.00'],
      ],
    }).toBytes()

    expect(asAscii(bytes)).toBe([
      '+-------+-------+',
      '| Latte | 24.00 |',
      '| Tea   |  8.00 |',
      '+-------+-------+',
      '',
    ].join('\n'))
  })

  it('aligns table within paper width', () => {
    const bytes = new PrintJob({ encoding: 'ascii' }).table({
      columns: [
        { width: 4 },
        { align: 'right', width: 4 },
      ],
      paperWidth: 20,
      rows: [['A', '2']],
      tableAlign: 'center',
    }).toBytes()

    expect(asAscii(bytes)).toBe([
      '     A       2',
      '',
    ].join('\n'))
  })

  it('expands auto columns to fit paper width', () => {
    const bytes = new PrintJob({ encoding: 'ascii' }).table({
      columns: [
        { width: 'auto' },
        { align: 'right', width: 4 },
      ],
      paperWidth: 20,
      rows: [['A', '2.00']],
    }).toBytes()

    expect(asAscii(bytes)).toBe([
      'A               2.00',
      '',
    ].join('\n'))
  })

  it('renders raster table border using image commands', () => {
    const bytes = new PrintJob({ encoding: 'ascii' }).table({
      border: 'raster',
      columns: [
        { width: 4 },
        { align: 'right', width: 4 },
      ],
      rows: [['Latte', '2']],
    }).toBytes()

    expect(countSequence(bytes, Uint8Array.from([0x1d, 0x76, 0x30, 0x00]))).toBe(2)
    expect(containsSequence(bytes, Uint8Array.from(asciiCodes('| Latt |    2 |')))).toBe(true)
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

function asAscii(bytes: Uint8Array): string {
  return String.fromCharCode(...bytes)
}

function asciiCodes(content: string): number[] {
  return Array.from(content).map((char) => char.charCodeAt(0))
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

function countSequence(source: Uint8Array, sequence: Uint8Array): number {
  if (sequence.length === 0) return 0

  let count = 0
  for (let i = 0; i <= source.length - sequence.length; i += 1) {
    let matched = true
    for (let j = 0; j < sequence.length; j += 1) {
      if ((source[i + j] ?? -1) !== (sequence[j] ?? -2)) {
        matched = false
        break
      }
    }
    if (matched) {
      count += 1
      i += sequence.length - 1
    }
  }

  return count
}
