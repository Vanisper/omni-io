export interface RasterImageData {
  data: Uint8Array | Uint8ClampedArray
  height: number
  width: number
}

export interface ImagePrintOptions {
  invert?: boolean
  maxWidth?: number
  mode?: 0 | 1 | 2 | 3
  threshold?: number
}

export interface PreparedImage {
  bitmap: Uint8Array
  bytesPerRow: number
  height: number
  width: number
}
