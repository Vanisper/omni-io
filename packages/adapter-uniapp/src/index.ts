import { BaseAdapter, type BleCharacteristic, type BleDevice } from '@omni-io/core'

export class UniappBleAdapter extends BaseAdapter {
  async init(): Promise<void> {
    throw new Error('Not implemented: init')
  }

  async startScan(_onDeviceFound: (device: BleDevice) => void): Promise<void> {
    throw new Error('Not implemented: startScan')
  }

  async stopScan(): Promise<void> {
    throw new Error('Not implemented: stopScan')
  }

  async connect(_deviceId: string): Promise<void> {
    throw new Error('Not implemented: connect')
  }

  async disconnect(_deviceId: string): Promise<void> {
    throw new Error('Not implemented: disconnect')
  }

  async discoverServices(_deviceId: string): Promise<string[]> {
    throw new Error('Not implemented: discoverServices')
  }

  async discoverCharacteristics(_deviceId: string, _serviceId: string): Promise<BleCharacteristic[]> {
    throw new Error('Not implemented: discoverCharacteristics')
  }

  async write(
    _deviceId: string,
    _serviceId: string,
    _characteristicId: string,
    _data: ArrayBuffer,
  ): Promise<void> {
    throw new Error('Not implemented: write')
  }

  async read(_deviceId: string, _serviceId: string, _characteristicId: string): Promise<ArrayBuffer> {
    throw new Error('Not implemented: read')
  }

  onNotify(
    _deviceId: string,
    _serviceId: string,
    _characteristicId: string,
    _callback: (data: ArrayBuffer) => void,
  ): void {
    throw new Error('Not implemented: onNotify')
  }
}
