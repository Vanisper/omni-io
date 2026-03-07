import type { BleCharacteristic, BleDevice } from './types'

export abstract class BaseAdapter {
  abstract init(): Promise<void>
  abstract startScan(onDeviceFound: (device: BleDevice) => void): Promise<void>
  abstract stopScan(): Promise<void>
  abstract connect(deviceId: string): Promise<void>
  abstract disconnect(deviceId: string): Promise<void>
  abstract discoverServices(deviceId: string): Promise<string[]>
  abstract discoverCharacteristics(deviceId: string, serviceId: string): Promise<BleCharacteristic[]>
  abstract write(deviceId: string, serviceId: string, characteristicId: string, data: ArrayBuffer): Promise<void>
  abstract read(deviceId: string, serviceId: string, characteristicId: string): Promise<ArrayBuffer>
  abstract onNotify(
    deviceId: string,
    serviceId: string,
    characteristicId: string,
    callback: (data: ArrayBuffer) => void,
  ): Promise<void> | void
}
