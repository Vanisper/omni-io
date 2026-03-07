export interface BleDevice {
  id: string
  name: string
  rssi?: number
}

export interface BleCharacteristic {
  uuid: string
  properties: {
    /**
    * 回包
    */
    indicate: boolean;
    /**
     * 订阅
     */
    notify: boolean;
    /**
     * 读
     */
    read: boolean;
    /**
     * 写
     */
    write: boolean;
    /**
     * 无回复写
     */
    writeNoResponse: boolean;
  }
}

export enum ConnectionStatus {
  DISCONNECTED = 'disconnected',
  CONNECTING = 'connecting',
  CONNECTED = 'connected',
  RECONNECTING = 'reconnecting',
}

export type DisconnectReason = 'manual' | 'unexpected'
