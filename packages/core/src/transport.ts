export interface ITransport {
  readonly isConnected: boolean
  connect(): Promise<void>
  disconnect(): Promise<void>
  send(data: Uint8Array): Promise<void>
}
