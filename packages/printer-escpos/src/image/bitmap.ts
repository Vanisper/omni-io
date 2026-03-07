import type { ImagePrintOptions, PreparedImage, RasterImageData } from './types'

const DEFAULT_THRESHOLD = 128

export function createThresholdImage(input: RasterImageData, options: ImagePrintOptions = {}): PreparedImage {
  const resized = resizeRgbaNearest(input, options.maxWidth)
  const grayscale = toGrayscale(resized)
  const threshold = clampByte(options.threshold ?? DEFAULT_THRESHOLD)
  const invert = Boolean(options.invert)
  const bitmap = applyThreshold(grayscale, threshold, invert)

  return {
    bitmap,
    bytesPerRow: Math.ceil(resized.width / 8),
    height: resized.height,
    width: resized.width,
  }
}

export function createDitheredImage(input: RasterImageData, options: ImagePrintOptions = {}): PreparedImage {
  const resized = resizeRgbaNearest(input, options.maxWidth)
  const grayscale = toGrayscale(resized)
  const threshold = clampByte(options.threshold ?? DEFAULT_THRESHOLD)
  const invert = Boolean(options.invert)
  const bitmap = applyFloydSteinberg(grayscale, resized.width, resized.height, threshold, invert)

  return {
    bitmap,
    bytesPerRow: Math.ceil(resized.width / 8),
    height: resized.height,
    width: resized.width,
  }
}

export function encodeBitmapToGSv0(image: PreparedImage, mode: 0 | 1 | 2 | 3 = 0): Uint8Array {
  const payload = packBits(image.bitmap, image.width, image.height)
  const xL = image.bytesPerRow & 0xff
  const xH = (image.bytesPerRow >> 8) & 0xff
  const yL = image.height & 0xff
  const yH = (image.height >> 8) & 0xff

  const header = Uint8Array.from([0x1d, 0x76, 0x30, mode, xL, xH, yL, yH])
  const out = new Uint8Array(header.length + payload.length)
  out.set(header, 0)
  out.set(payload, header.length)
  return out
}

function resizeRgbaNearest(input: RasterImageData, maxWidth?: number): RasterImageData {
  validateImageShape(input)

  if (!maxWidth || !Number.isFinite(maxWidth) || maxWidth < 1 || input.width <= maxWidth) {
    return {
      data: input.data,
      height: input.height,
      width: input.width,
    }
  }

  const targetWidth = Math.max(1, Math.floor(maxWidth))
  const targetHeight = Math.max(1, Math.round((input.height * targetWidth) / input.width))
  const out = new Uint8ClampedArray(targetWidth * targetHeight * 4)

  for (let y = 0; y < targetHeight; y += 1) {
    const sourceY = Math.min(input.height - 1, Math.floor((y * input.height) / targetHeight))
    for (let x = 0; x < targetWidth; x += 1) {
      const sourceX = Math.min(input.width - 1, Math.floor((x * input.width) / targetWidth))
      const sourceOffset = (sourceY * input.width + sourceX) * 4
      const targetOffset = (y * targetWidth + x) * 4

      out[targetOffset] = input.data[sourceOffset] ?? 0
      out[targetOffset + 1] = input.data[sourceOffset + 1] ?? 0
      out[targetOffset + 2] = input.data[sourceOffset + 2] ?? 0
      out[targetOffset + 3] = input.data[sourceOffset + 3] ?? 255
    }
  }

  return {
    data: out,
    height: targetHeight,
    width: targetWidth,
  }
}

function validateImageShape(input: RasterImageData): void {
  if (!Number.isInteger(input.width) || !Number.isInteger(input.height) || input.width < 1 || input.height < 1) {
    throw new Error('Image width and height must be positive integers')
  }

  const expectedLength = input.width * input.height * 4
  if (input.data.length !== expectedLength) {
    throw new Error(`Invalid RGBA length. Expected ${expectedLength}, got ${input.data.length}`)
  }
}

function toGrayscale(input: RasterImageData): Float32Array {
  const grayscale = new Float32Array(input.width * input.height)
  for (let i = 0, p = 0; i < input.data.length; i += 4, p += 1) {
    const r = input.data[i] ?? 0
    const g = input.data[i + 1] ?? 0
    const b = input.data[i + 2] ?? 0
    grayscale[p] = 0.299 * r + 0.587 * g + 0.114 * b
  }

  return grayscale
}

function applyThreshold(grayscale: Float32Array, threshold: number, invert: boolean): Uint8Array {
  const bitmap = new Uint8Array(grayscale.length)
  for (let i = 0; i < grayscale.length; i += 1) {
    const isBlack = (grayscale[i] ?? 0) < threshold
    bitmap[i] = invert ? (isBlack ? 0 : 1) : isBlack ? 1 : 0
  }

  return bitmap
}

function applyFloydSteinberg(
  grayscale: Float32Array,
  width: number,
  height: number,
  threshold: number,
  invert: boolean,
): Uint8Array {
  const work = Float32Array.from(grayscale)
  const bitmap = new Uint8Array(work.length)

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = y * width + x
      const oldValue = work[idx] ?? 0
      const isBlack = oldValue < threshold
      const newValue = isBlack ? 0 : 255

      bitmap[idx] = invert ? (isBlack ? 0 : 1) : isBlack ? 1 : 0

      const error = oldValue - newValue
      spreadError(work, x + 1, y, width, height, error * (7 / 16))
      spreadError(work, x - 1, y + 1, width, height, error * (3 / 16))
      spreadError(work, x, y + 1, width, height, error * (5 / 16))
      spreadError(work, x + 1, y + 1, width, height, error * (1 / 16))
    }
  }

  return bitmap
}

function spreadError(
  data: Float32Array,
  x: number,
  y: number,
  width: number,
  height: number,
  delta: number,
): void {
  if (x < 0 || y < 0 || x >= width || y >= height) return
  const idx = y * width + x
  data[idx] = (data[idx] ?? 0) + delta
}

function packBits(bitmap: Uint8Array, width: number, height: number): Uint8Array {
  const bytesPerRow = Math.ceil(width / 8)
  const out = new Uint8Array(bytesPerRow * height)

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (bitmap[y * width + x] !== 1) continue

      const byteIndex = y * bytesPerRow + Math.floor(x / 8)
      const bitIndex = 7 - (x % 8)
      out[byteIndex] = (out[byteIndex] ?? 0) | (1 << bitIndex)
    }
  }

  return out
}

function clampByte(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_THRESHOLD
  if (value < 0) return 0
  if (value > 255) return 255
  return Math.floor(value)
}
