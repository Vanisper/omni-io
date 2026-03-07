export class PrintJob {
  private readonly chunks: Uint8Array[] = []

  private append(bytes: number[] | Uint8Array): this {
    this.chunks.push(bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes))
    return this
  }

  init(): this {
    return this.append([0x1b, 0x40])
  }

  text(content: string): this {
    const encoded = Uint8Array.from([...content].map((char) => char.charCodeAt(0) & 0xff))
    return this.append(encoded)
  }

  feed(lines = 1): this {
    return this.append([0x1b, 0x64, lines])
  }

  cut(): this {
    return this.append([0x1d, 0x56, 0x42, 0x00])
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
}
