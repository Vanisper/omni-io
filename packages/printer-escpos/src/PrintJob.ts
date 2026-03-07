import { createDitheredImage, createThresholdImage, encodeBitmapToGSv0 } from './image/bitmap'
import type { ImagePrintOptions, RasterImageData } from './image/types'
import iconv from 'iconv-lite'

export type PrintEncoding = 'ascii' | 'gb18030' | 'gbk' | 'utf-8'

export interface PrintJobOptions {
  encodeText?: (content: string, encoding: PrintEncoding) => Uint8Array
  encoding?: PrintEncoding
  /**
   * 编码降级告警回调
   */
  onEncodingFallback?: (from: PrintEncoding, to: 'byte-low') => void
}

export class PrintJob {
  private readonly chunks: Uint8Array[] = []
  private readonly encoding: PrintEncoding
  private readonly encodeTextCustom: ((content: string, encoding: PrintEncoding) => Uint8Array) | undefined
  private readonly onEncodingFallback: ((from: PrintEncoding, to: 'byte-low') => void) | undefined

  constructor(options: PrintJobOptions = {}) {
    this.encoding = options.encoding ?? 'gbk'
    this.encodeTextCustom = options.encodeText
    this.onEncodingFallback = options.onEncodingFallback
  }

  private append(bytes: number[] | Uint8Array): this {
    this.chunks.push(bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes))
    return this
  }

  init(): this {
    return this.append([0x1b, 0x40])
  }

  text(content: string): this {
    return this.append(this.encodeText(content))
  }

  setAlign(align: 'center' | 'left' | 'right'): this {
    const value = align === 'left' ? 0 : align === 'center' ? 1 : 2
    return this.append([0x1b, 0x61, value])
  }

  setSize(width: number, height: number): this {
    const w = clampMultiplier(width)
    const h = clampMultiplier(height)
    const n = ((w - 1) << 4) | (h - 1)
    return this.append([0x1d, 0x21, n])
  }

  feed(lines = 1): this {
    const safeLines = clampByte(lines)
    return this.append([0x1b, 0x64, safeLines])
  }

  cut(): this {
    return this.append([0x1d, 0x56, 0x42, 0x00])
  }

  image(image: RasterImageData, options: ImagePrintOptions = {}): this {
    const prepared = createThresholdImage(image, options)
    const command = encodeBitmapToGSv0(prepared, options.mode ?? 0)
    return this.append(command)
  }

  imageWithDithering(image: RasterImageData, options: ImagePrintOptions = {}): this {
    const prepared = createDitheredImage(image, options)
    const command = encodeBitmapToGSv0(prepared, options.mode ?? 0)
    return this.append(command)
  }

  clear(): this {
    this.chunks.length = 0
    return this
  }

  toBytes(): Uint8Array {
    const length = this.chunks.reduce((sum, chunk) => sum + chunk.length, 0)
    const out = new Uint8Array(length)
    let offset = 0
    for (const chunk of this.chunks) {
      out.set(chunk, offset)
      offset += chunk.length
    }
    return out
  }

  private encodeText(content: string): Uint8Array {
    if (this.encodeTextCustom) return this.encodeTextCustom(content, this.encoding)

    if (this.encoding === 'utf-8') {
      return utf8(content)
    }

    if (this.encoding === 'ascii') {
      return ascii(content)
    }

    const encoded = encodeByIconv(content, this.encoding)
    if (encoded) return encoded

    // 在极端运行时异常下兜底到低位字节，保证任务不中断。
    this.onEncodingFallback?.(this.encoding, 'byte-low')
    return lowByte(content)
  }
}

function utf8(content: string): Uint8Array {
  if (typeof TextEncoder === 'undefined') {
    return lowByte(content)
  }

  return new TextEncoder().encode(content)
}

function ascii(content: string): Uint8Array {
  const out = new Uint8Array(content.length)
  for (let i = 0; i < content.length; i += 1) {
    const code = content.charCodeAt(i)
    out[i] = code < 0x80 ? code : 0x3f
  }
  return out
}

function encodeByIconv(content: string, encoding: 'gb18030' | 'gbk'): Uint8Array | null {
  try {
    const encoded = iconv.encode(content, encoding)
    return Uint8Array.from(encoded)
  } catch {
    return null
  }
}

function lowByte(content: string): Uint8Array {
  return Uint8Array.from([...content].map((char) => char.charCodeAt(0) & 0xff))
}

function clampMultiplier(value: number): number {
  if (!Number.isFinite(value)) return 1
  if (value < 1) return 1
  if (value > 8) return 8
  return Math.floor(value)
}

function clampByte(value: number): number {
  if (!Number.isFinite(value)) return 1
  if (value < 0) return 0
  if (value > 255) return 255
  return Math.floor(value)
}
