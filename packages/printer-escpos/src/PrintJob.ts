import { createDitheredImage, createThresholdImage, encodeBitmapToGSv0 } from './image/bitmap'
import type { ImagePrintOptions, RasterImageData } from './image/types'
import iconv from 'iconv-lite'

export type PrintEncoding = 'ascii' | 'gb18030' | 'gbk' | 'utf-8'
export type PrintTableAlign = 'center' | 'left' | 'right'
export type PrintTableBorder = 'ascii' | 'none' | 'raster'
export type PrintTableOverflow = 'clip' | 'ellipsis' | 'wrap'

export interface PrintJobOptions {
  encodeText?: (content: string, encoding: PrintEncoding) => Uint8Array
  encoding?: PrintEncoding
  /**
   * 编码降级告警回调
   */
  onEncodingFallback?: (from: PrintEncoding, to: 'byte-low') => void
}

export interface PrintTableColumn {
  align?: PrintTableAlign
  overflow?: PrintTableOverflow
  width: number | 'auto'
}

export interface PrintTableCell {
  align?: PrintTableAlign
  overflow?: PrintTableOverflow
  value: boolean | null | number | string | undefined
}

export type PrintTableValue = boolean | null | number | PrintTableCell | string | undefined
export type PrintTableRow = PrintTableValue[]

export interface PrintTableOptions {
  border?: PrintTableBorder
  columnSeparator?: string
  columns: PrintTableColumn[]
  drawHeaderSeparator?: boolean
  drawRowSeparator?: boolean
  header?: PrintTableRow
  lineBreak?: string
  paperWidth?: number
  padding?: number
  rows: PrintTableRow[]
  tableAlign?: PrintTableAlign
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

  table(options: PrintTableOptions): this {
    if (options.border === 'raster') {
      return this.appendRasterBorderTable(options)
    }

    const rendered = renderTable(options)
    if (!rendered) return this
    return this.text(rendered)
  }

  private appendRasterBorderTable(options: PrintTableOptions): this {
    if (options.columns.length === 0) return this
    if (!options.header && options.rows.length === 0) return this

    const columns = resolveTableColumns(options, 'ascii')
    const lineBreak = options.lineBreak ?? '\n'
    const drawHeaderSeparator = options.drawHeaderSeparator ?? Boolean(options.header)
    const drawRowSeparator = options.drawRowSeparator ?? false
    const padding = clampNonNegativeInteger(options.padding ?? 1)
    const paperWidth = normalizePaperWidth(options.paperWidth)
    const tableAlign = options.tableAlign ?? 'left'
    const divider = createAsciiDivider(columns, padding)
    const ruleWidthChars = Math.max(1, paperWidth ?? displayWidth(divider))

    const appendRule = () => {
      this.append(createHorizontalRuleCommand(ruleWidthChars))
    }
    const appendTextRows = (rows: string[]) => {
      for (const row of rows) {
        const line = paperWidth
          ? alignTableLine(row, paperWidth, tableAlign)
          : row
        this.text(`${line}${lineBreak}`)
      }
    }

    appendRule()

    if (options.header) {
      appendTextRows(renderTableRow(options.header, columns, 'ascii', ' ', padding))
      if (drawHeaderSeparator) {
        appendRule()
      }
    }

    for (let index = 0; index < options.rows.length; index += 1) {
      const row = options.rows[index] ?? []
      appendTextRows(renderTableRow(row, columns, 'ascii', ' ', padding))
      if (drawRowSeparator && index < options.rows.length - 1) {
        appendRule()
      }
    }

    appendRule()
    return this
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

interface NormalizedTableColumn {
  align: PrintTableAlign
  overflow: PrintTableOverflow
  width: number
}

interface NormalizedTableCell {
  align: PrintTableAlign
  overflow: PrintTableOverflow
  value: string
}

function renderTable(options: PrintTableOptions): string {
  if (options.columns.length === 0) return ''
  if (!options.header && options.rows.length === 0) return ''

  const border = options.border ?? 'none'
  const columns = resolveTableColumns(options, border)
  const lineBreak = options.lineBreak ?? '\n'
  const columnSeparator = options.columnSeparator ?? ' '
  const drawHeaderSeparator = options.drawHeaderSeparator ?? Boolean(options.header)
  const drawRowSeparator = options.drawRowSeparator ?? false
  const paperWidth = normalizePaperWidth(options.paperWidth)
  const tableAlign = options.tableAlign ?? 'left'
  const padding = border === 'ascii'
    ? clampNonNegativeInteger(options.padding ?? 1)
    : 0
  const divider = border === 'ascii'
    ? createAsciiDivider(columns, padding)
    : createPlainDivider(columns, columnSeparator)

  const lines: string[] = []

  if (border === 'ascii') {
    lines.push(divider)
  }

  if (options.header) {
    lines.push(...renderTableRow(options.header, columns, border, columnSeparator, padding))
    if (drawHeaderSeparator) {
      lines.push(divider)
    }
  }

  for (let index = 0; index < options.rows.length; index += 1) {
    const row = options.rows[index] ?? []
    lines.push(...renderTableRow(row, columns, border, columnSeparator, padding))
    if (drawRowSeparator && index < options.rows.length - 1) {
      lines.push(divider)
    }
  }

  if (border === 'ascii') {
    lines.push(divider)
  }

  const alignedLines = paperWidth
    ? lines.map((line) => alignTableLine(line, paperWidth, tableAlign))
    : lines

  return `${alignedLines.join(lineBreak)}${lineBreak}`
}

function normalizeTableColumn(column: PrintTableColumn): NormalizedTableColumn {
  return {
    align: column.align ?? 'left',
    overflow: column.overflow ?? 'wrap',
    width: typeof column.width === 'number' ? clampColumnWidth(column.width) : 1,
  }
}

function renderTableRow(
  row: PrintTableRow,
  columns: NormalizedTableColumn[],
  border: PrintTableBorder,
  columnSeparator: string,
  padding: number,
): string[] {
  const renderedCells = columns.map((column, columnIndex) => {
    const rawCell = row[columnIndex]
    const cell = normalizeTableCell(rawCell, column)
    const lines = renderCellLines(cell, column.width)
    return lines.map((line) => alignCellLine(line, column.width, cell.align))
  })

  const rowHeight = renderedCells.reduce((max, cellLines) => Math.max(max, cellLines.length), 1)
  const rows: string[] = []
  const emptyCells = columns.map((column) => repeatChar(' ', column.width))
  const pad = repeatChar(' ', padding)

  for (let lineIndex = 0; lineIndex < rowHeight; lineIndex += 1) {
    const rowCells = columns.map((_, columnIndex) => renderedCells[columnIndex]?.[lineIndex] ?? emptyCells[columnIndex] ?? '')
    if (border === 'ascii') {
      rows.push(`|${rowCells.map((cell) => `${pad}${cell}${pad}`).join('|')}|`)
    } else {
      rows.push(rowCells.join(columnSeparator))
    }
  }

  return rows
}

function normalizeTableCell(value: PrintTableValue, column: NormalizedTableColumn): NormalizedTableCell {
  if (isTableCellObject(value)) {
    return {
      align: value.align ?? column.align,
      overflow: value.overflow ?? column.overflow,
      value: toCellText(value.value),
    }
  }

  return {
    align: column.align,
    overflow: column.overflow,
    value: toCellText(value),
  }
}

function isTableCellObject(value: PrintTableValue): value is PrintTableCell {
  return typeof value === 'object' && value !== null && 'value' in value
}

function toCellText(value: boolean | null | number | string | undefined): string {
  if (value === null || value === undefined) return ''
  return String(value).replace(/\r\n/g, '\n').replace(/\r/g, '\n')
}

function renderCellLines(cell: NormalizedTableCell, width: number): string[] {
  const inputLines = cell.value.split('\n')
  const output: string[] = []

  for (const inputLine of inputLines) {
    if (cell.overflow === 'clip') {
      output.push(sliceByDisplayWidth(inputLine, width).text)
      continue
    }

    if (cell.overflow === 'ellipsis') {
      output.push(ellipsisByDisplayWidth(inputLine, width))
      continue
    }

    if (!inputLine) {
      output.push('')
      continue
    }

    let rest = inputLine
    while (rest.length > 0) {
      const sliced = sliceByDisplayWidth(rest, width)
      output.push(sliced.text)
      rest = sliced.rest
    }
  }

  return output.length > 0 ? output : ['']
}

function ellipsisByDisplayWidth(content: string, width: number): string {
  if (displayWidth(content) <= width) return content
  if (width <= 3) return repeatChar('.', width)
  const sliced = sliceByDisplayWidth(content, width - 3)
  return `${sliced.text}...`
}

function alignCellLine(content: string, width: number, align: PrintTableAlign): string {
  const contentWidth = displayWidth(content)
  const pad = Math.max(0, width - contentWidth)
  if (align === 'right') {
    return `${repeatChar(' ', pad)}${content}`
  }
  if (align === 'center') {
    const left = Math.floor(pad / 2)
    const right = pad - left
    return `${repeatChar(' ', left)}${content}${repeatChar(' ', right)}`
  }
  return `${content}${repeatChar(' ', pad)}`
}

function createAsciiDivider(columns: NormalizedTableColumn[], padding: number): string {
  const section = columns.map((column) => repeatChar('-', column.width + (padding * 2))).join('+')
  return `+${section}+`
}

function createPlainDivider(columns: NormalizedTableColumn[], columnSeparator: string): string {
  const contentWidth = columns.reduce((sum, column) => sum + column.width, 0)
  const separatorWidth = Math.max(0, columns.length - 1) * displayWidth(columnSeparator)
  return repeatChar('-', contentWidth + separatorWidth)
}

function repeatChar(char: string, count: number): string {
  if (count <= 0) return ''
  return char.repeat(count)
}

interface DisplaySlice {
  rest: string
  text: string
}

function sliceByDisplayWidth(content: string, width: number): DisplaySlice {
  if (!content) return { rest: '', text: '' }

  const symbols = Array.from(content)
  let consumed = 0
  let consumedWidth = 0
  let text = ''

  while (consumed < symbols.length) {
    const symbol = symbols[consumed]
    if (!symbol) break
    const symbolWidth = charDisplayWidth(symbol)
    if (consumedWidth + symbolWidth > width) {
      if (consumed === 0) {
        text = '?'
        consumed = 1
      }
      break
    }
    text += symbol
    consumed += 1
    consumedWidth += symbolWidth
  }

  return {
    rest: symbols.slice(consumed).join(''),
    text,
  }
}

function displayWidth(content: string): number {
  let width = 0
  for (const symbol of Array.from(content)) {
    width += charDisplayWidth(symbol)
  }
  return width
}

function charDisplayWidth(symbol: string): number {
  const code = symbol.codePointAt(0)
  if (code === undefined) return 0
  if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) return 0
  if (isCombiningCodePoint(code)) return 0
  if (isFullWidthCodePoint(code)) return 2
  return 1
}

function isCombiningCodePoint(code: number): boolean {
  return (
    (code >= 0x0300 && code <= 0x036f)
    || (code >= 0x1ab0 && code <= 0x1aff)
    || (code >= 0x1dc0 && code <= 0x1dff)
    || (code >= 0x20d0 && code <= 0x20ff)
    || (code >= 0xfe20 && code <= 0xfe2f)
  )
}

function isFullWidthCodePoint(code: number): boolean {
  if (code >= 0x1100 && (
    code <= 0x115f
    || code === 0x2329
    || code === 0x232a
    || (
      code >= 0x2e80
      && code <= 0x3247
      && code !== 0x303f
    )
    || (code >= 0x3250 && code <= 0x4dbf)
    || (code >= 0x4e00 && code <= 0xa4c6)
    || (code >= 0xa960 && code <= 0xa97c)
    || (code >= 0xac00 && code <= 0xd7a3)
    || (code >= 0xf900 && code <= 0xfaff)
    || (code >= 0xfe10 && code <= 0xfe19)
    || (code >= 0xfe30 && code <= 0xfe6b)
    || (code >= 0xff01 && code <= 0xff60)
    || (code >= 0xffe0 && code <= 0xffe6)
    || (code >= 0x1b000 && code <= 0x1b001)
    || (code >= 0x1f200 && code <= 0x1f251)
    || (code >= 0x20000 && code <= 0x3fffd)
  )) {
    return true
  }

  return false
}

function clampColumnWidth(value: number): number {
  if (!Number.isFinite(value)) return 1
  if (value < 1) return 1
  if (value > 1024) return 1024
  return Math.floor(value)
}

function clampNonNegativeInteger(value: number): number {
  if (!Number.isFinite(value)) return 0
  if (value < 0) return 0
  return Math.floor(value)
}

function resolveTableColumns(options: PrintTableOptions, border: PrintTableBorder): NormalizedTableColumn[] {
  const columns = options.columns.map(normalizeTableColumn)
  const preferredWidths = options.columns.map((column, columnIndex) => {
    if (typeof column.width === 'number') {
      return clampColumnWidth(column.width)
    }
    return measureAutoColumnWidth(options, columnIndex)
  })
  const autoIndexes = options.columns.reduce<number[]>((indexes, column, index) => {
    if (column.width === 'auto') {
      indexes.push(index)
    }
    return indexes
  }, [])

  let widths = [...preferredWidths]
  const paperWidth = normalizePaperWidth(options.paperWidth)
  if (!paperWidth) {
    return columns.map((column, index) => ({
      ...column,
      width: widths[index] ?? 1,
    }))
  }

  const contentBudget = computeContentBudget(options, border, paperWidth)
  if (contentBudget < 1) {
    return columns.map((column) => ({
      ...column,
      width: 1,
    }))
  }

  const currentTotal = widths.reduce((sum, width) => sum + width, 0)
  if (currentTotal < contentBudget && autoIndexes.length > 0) {
    widths = distributeExtraWidth(widths, autoIndexes, contentBudget - currentTotal)
  } else if (currentTotal > contentBudget) {
    widths = shrinkWidths(widths, contentBudget, autoIndexes.length > 0 ? autoIndexes : widths.map((_, index) => index))
    const reducedTotal = widths.reduce((sum, width) => sum + width, 0)
    if (reducedTotal > contentBudget && autoIndexes.length > 0) {
      widths = shrinkWidths(widths, contentBudget, widths.map((_, index) => index))
    }
  }

  return columns.map((column, index) => ({
    ...column,
    width: widths[index] ?? 1,
  }))
}

function measureAutoColumnWidth(options: PrintTableOptions, columnIndex: number): number {
  let maxWidth = 1
  const values = collectColumnValues(options, columnIndex)

  for (const value of values) {
    const text = extractCellText(value)
    for (const line of text.split('\n')) {
      maxWidth = Math.max(maxWidth, displayWidth(line))
    }
  }

  return clampColumnWidth(maxWidth)
}

function collectColumnValues(options: PrintTableOptions, columnIndex: number): PrintTableValue[] {
  const values: PrintTableValue[] = []

  if (options.header) {
    values.push(options.header[columnIndex])
  }

  for (const row of options.rows) {
    values.push(row[columnIndex])
  }

  return values
}

function extractCellText(value: PrintTableValue): string {
  if (isTableCellObject(value)) {
    return toCellText(value.value)
  }
  return toCellText(value)
}

function computeContentBudget(options: PrintTableOptions, border: PrintTableBorder, paperWidth: number): number {
  const columnsCount = options.columns.length
  if (columnsCount === 0) return 0

  if (border === 'ascii') {
    const padding = clampNonNegativeInteger(options.padding ?? 1)
    const overhead = (columnsCount + 1) + (columnsCount * padding * 2)
    return Math.max(0, paperWidth - overhead)
  }

  const separator = options.columnSeparator ?? ' '
  const separatorWidth = Math.max(0, columnsCount - 1) * displayWidth(separator)
  return Math.max(0, paperWidth - separatorWidth)
}

function distributeExtraWidth(widths: number[], autoIndexes: number[], extra: number): number[] {
  if (extra <= 0 || autoIndexes.length === 0) return widths
  const next = [...widths]

  for (let i = 0; i < extra; i += 1) {
    const index = autoIndexes[i % autoIndexes.length]
    if (index === undefined) continue
    next[index] = (next[index] ?? 1) + 1
  }

  return next
}

function shrinkWidths(widths: number[], budget: number, targetIndexes: number[]): number[] {
  const next = [...widths]
  let total = next.reduce((sum, width) => sum + width, 0)
  if (total <= budget) return next

  while (total > budget) {
    let candidateIndex = -1
    let candidateWidth = -1

    for (const index of targetIndexes) {
      const width = next[index] ?? 1
      if (width > 1 && width > candidateWidth) {
        candidateWidth = width
        candidateIndex = index
      }
    }

    if (candidateIndex < 0) {
      break
    }

    next[candidateIndex] = (next[candidateIndex] ?? 1) - 1
    total -= 1
  }

  return next
}

function normalizePaperWidth(value: number | undefined): number | null {
  if (typeof value !== 'number') return null
  if (!Number.isFinite(value)) return null
  if (value < 1) return null
  return Math.floor(value)
}

function alignTableLine(line: string, paperWidth: number, align: PrintTableAlign): string {
  const width = displayWidth(line)
  if (width >= paperWidth) return line

  const leftPad = align === 'right'
    ? paperWidth - width
    : align === 'center'
      ? Math.floor((paperWidth - width) / 2)
      : 0

  return `${repeatChar(' ', leftPad)}${line}`
}

function createHorizontalRuleCommand(widthChars: number): Uint8Array {
  const width = Math.max(8, widthChars * 8)
  const height = 8
  const thickness = 1
  const center = Math.floor(height / 2)
  const startY = Math.max(0, center - Math.floor(thickness / 2))
  const endY = Math.min(height - 1, startY + thickness - 1)
  const data = new Uint8ClampedArray(width * height * 4)

  for (let offset = 0; offset < data.length; offset += 4) {
    data[offset] = 255
    data[offset + 1] = 255
    data[offset + 2] = 255
    data[offset + 3] = 255
  }

  for (let y = startY; y <= endY; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4
      data[offset] = 0
      data[offset + 1] = 0
      data[offset + 2] = 0
      data[offset + 3] = 255
    }
  }

  const prepared = createThresholdImage({ data, height, width })
  return encodeBitmapToGSv0(prepared, 0)
}
