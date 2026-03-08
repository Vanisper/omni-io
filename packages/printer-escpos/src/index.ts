import type { ITransport } from '@omni-io/core'
import { PrintJob } from './PrintJob'
export type { ImagePrintOptions, RasterImageData } from './image/types'
export type {
  PrintEncoding,
  PrintJobOptions,
  PrintTableAlign,
  PrintTableBorder,
  PrintTableCell,
  PrintTableColumn,
  PrintTableOptions,
  PrintTableOverflow,
  PrintTableRow,
  PrintTableValue,
} from './PrintJob'

export class EscPosPrinter {
  constructor(private readonly transport: ITransport) {}

  async print(job: PrintJob): Promise<void> {
    if (!this.transport.isConnected) {
      await this.transport.connect()
    }

    await this.transport.send(job.toBytes())
  }
}

export { PrintJob }
