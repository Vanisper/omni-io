export interface BleDevice {
  id: string
  name: string
  rssi?: number
}

export interface BleCharacteristic {
  uuid: string
  properties: {
    read: boolean
    write: boolean
    notify: boolean
    indicate: boolean
  }
}

export enum ConnectionStatus {
  DISCONNECTED = 'disconnected',
  CONNECTING = 'connecting',
  CONNECTED = 'connected',
  RECONNECTING = 'reconnecting',
}

export type DisconnectReason = 'manual' | 'unexpected'
