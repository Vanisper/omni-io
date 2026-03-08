<script setup lang="ts">
import { onUnload } from '@dcloudio/uni-app'
import { UniAppBleAdapter } from '@omni-io/adapter-uniapp'
import { UniappPrinterDemoFlow } from '@omni-io/demo-uniapp'
import { computed, nextTick, ref } from 'vue'

definePage({
  style: {
    navigationBarTitleText: 'Omni BLE Print',
  },
})

interface DeviceItem {
  id: string
  name: string
  rssi?: number
}

interface DemoRasterImageData {
  data: Uint8ClampedArray
  height: number
  width: number
}

// Optional: leave empty to auto-discover writable endpoint.
const SERVICE_UUID = ''
const CHARACTERISTIC_UUID = ''
const UPLOAD_CANVAS_ID = 'upload-image-canvas'
const PRINT_IMAGE_MAX_WIDTH = 384
const PRINT_IMAGE_MAX_HEIGHT = 1024
const PRINT_IMAGE_MAX_PIXELS = 384 * 1024

const status = ref('idle')
const scanning = ref(false)
const connecting = ref(false)
const printing = ref(false)
const connected = ref(false)
const devices = ref<DeviceItem[]>([])
const selectedDeviceId = ref('')
const logs = ref<string[]>([])
const uploadCanvasWidth = ref(1)
const uploadCanvasHeight = ref(1)

const adapter = new UniAppBleAdapter(uni)
const flow = new UniappPrinterDemoFlow(adapter, {
  characteristicId: CHARACTERISTIC_UUID || undefined,
  maxWriteRetries: 3,
  mtuNegotiation: {
    enabled: true,
    maxMtu: 512,
    minMtu: 23,
  },
  serviceId: SERVICE_UUID || undefined,
  writeIntervalMs: 20,
}, {
  onChunkLog: (event) => {
    const base = `chunk #${event.chunkIndex + 1}/${event.totalChunks} ${event.status} ${event.bytes}B attempt=${event.attempt}`
    if (event.status === 'error' || event.status === 'retry') {
      const reason = event.error instanceof Error ? event.error.message : String(event.error)
      pushLog(`${base} reason=${reason}`)
      return
    }
    pushLog(base)
  },
  onDeviceFound: (device) => {
    pushLog(`found: ${device.name} (${device.id})`)
  },
  onEndpointResolved: (endpoint) => {
    pushLog(`resolved endpoint: service=${endpoint.serviceId} characteristic=${endpoint.characteristicId} source=${endpoint.source}`)
  },
  onError: (view, error) => {
    const uniErrCode = error.details?.uniErrCode
    const reason = typeof uniErrCode === 'number' || typeof uniErrCode === 'string'
      ? ` uniErrCode=${uniErrCode}`
      : ''
    pushLog(`[${error.code}] ${view.title} - ${error.message}${reason}`)
    if (error.details) {
      pushLog(`details: ${serializeDetails(error.details)}`)
    }
    pushLog(`suggestion: ${view.action}`)
  },
  onMtuResolved: (resolved) => {
    if (resolved.source === 'configured') {
      pushLog(`mtu fixed payload=${resolved.chunkSize}`)
      return
    }
    const attempts = resolved.attempts?.join(' > ') ?? '-'
    pushLog(`mtu negotiated mtu=${resolved.negotiatedMtu} payload=${resolved.chunkSize} attempts=${attempts}`)
  },
})

const canConnect = computed(() => {
  return selectedDeviceId.value.length > 0 && !connecting.value && !connected.value
})

async function scanDevices(): Promise<void> {
  scanning.value = true
  status.value = 'scanning'
  pushLog('start scan...')

  try {
    const found = await flow.scan({ durationMs: 3000 })
    devices.value = found
    if (!selectedDeviceId.value && found.length > 0) {
      selectedDeviceId.value = found[0]?.id ?? ''
    }
    pushLog(`scan done, found ${found.length} device(s)`)
    status.value = 'scan-done'
  }
  catch {
    status.value = 'scan-failed'
  }
  finally {
    scanning.value = false
  }
}

function selectDevice(deviceId: string): void {
  selectedDeviceId.value = deviceId
  pushLog(`selected: ${deviceId}`)
}

async function connectDevice(): Promise<void> {
  if (!selectedDeviceId.value)
    return

  connecting.value = true
  status.value = 'connecting'
  pushLog(`connect ${selectedDeviceId.value}...`)

  try {
    await flow.connect(selectedDeviceId.value)
    connected.value = true
    status.value = 'connected'
    pushLog('connected')
  }
  catch {
    status.value = 'connect-failed'
  }
  finally {
    connecting.value = false
  }
}

async function printTest(): Promise<void> {
  if (!connected.value)
    return

  printing.value = true
  status.value = 'printing'
  pushLog('print test page...')

  try {
    await flow.printTestPage({
      businessName: 'Omni-IO UniApp',
      orderId: `UNI-${Date.now()}`,
      useDithering: true,
      encoding: 'gb18030',
    })
    status.value = 'print-success'
    pushLog('print success')
    uni.showToast({ icon: 'success', title: '打印成功' })
  }
  catch {
    status.value = 'print-failed'
  }
  finally {
    printing.value = false
  }
}

async function printImageSample(): Promise<void> {
  if (!connected.value)
    return

  printing.value = true
  status.value = 'printing'
  pushLog('print image sample...')

  try {
    const image = createImageSample()
    pushLog(`image prepared: ${image.width}x${image.height}`)

    await flow.printTestPage({
      businessName: 'Omni-IO Image Demo',
      encoding: 'gb18030',
      image,
      imageMaxWidth: 384,
      orderId: `IMG-${Date.now()}`,
      useDithering: true,
    })

    status.value = 'print-success'
    pushLog('print image success')
    uni.showToast({ icon: 'success', title: '图片打印成功' })
  }
  catch {
    status.value = 'print-failed'
  }
  finally {
    printing.value = false
  }
}

async function printCustomImage(): Promise<void> {
  if (!connected.value)
    return

  printing.value = true
  status.value = 'printing'
  pushLog('choose image for printing...')

  try {
    const imagePath = await chooseSingleImage()
    const imageInfo = await getImageInfo(imagePath)
    const targetSize = resolvePrintImageSize(imageInfo.width, imageInfo.height)
    pushLog(`image selected: ${imageInfo.width}x${imageInfo.height} -> ${targetSize.width}x${targetSize.height}`)

    const rasterImage = await rasterizeImage(imagePath, targetSize.width, targetSize.height)
    await flow.printTestPage({
      businessName: 'Omni-IO Upload Demo',
      encoding: 'gb18030',
      image: rasterImage,
      imageMaxWidth: PRINT_IMAGE_MAX_WIDTH,
      orderId: `UPL-${Date.now()}`,
      useDithering: true,
    })

    status.value = 'print-success'
    pushLog('print uploaded image success')
    uni.showToast({ icon: 'success', title: '上传图片打印成功' })
  }
  catch (error) {
    if (isUserCancelError(error)) {
      status.value = 'idle'
      pushLog('image selection canceled')
      return
    }

    status.value = 'print-failed'
  }
  finally {
    printing.value = false
  }
}

async function disconnectDevice(): Promise<void> {
  if (!connected.value)
    return
  pushLog('disconnect...')
  try {
    await flow.disconnect()
    connected.value = false
    status.value = 'disconnected'
    pushLog('disconnected')
  }
  catch {
    status.value = 'disconnect-failed'
  }
}

function clearLogs(): void {
  logs.value = []
}

function pushLog(message: string): void {
  const time = new Date().toISOString().slice(11, 19)
  logs.value = [`[${time}] ${message}`, ...logs.value].slice(0, 120)
}

function serializeDetails(details: Record<string, unknown>): string {
  try {
    return JSON.stringify(details)
  }
  catch {
    return '[unserializable details]'
  }
}

function createImageSample(width = 192, height = 96): DemoRasterImageData {
  const data = new Uint8ClampedArray(width * height * 4)
  const centerX = Math.floor(width / 2)
  const centerY = Math.floor(height / 2)

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4
      const inBorder = x < 2 || y < 2 || x >= width - 2 || y >= height - 2
      const inCross = Math.abs(x - centerX) < 2 || Math.abs(y - centerY) < 2
      const inDiagonal = Math.abs(x - y) < 1 || Math.abs((width - 1 - x) - y) < 1
      const inChecker = ((Math.floor(x / 8) + Math.floor(y / 8)) % 2) === 0
      const black = inBorder || inCross || inDiagonal || inChecker
      const value = black ? 0 : 255

      data[offset] = value
      data[offset + 1] = value
      data[offset + 2] = value
      data[offset + 3] = 255
    }
  }

  return { data, height, width }
}

function chooseSingleImage(): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    uni.chooseImage({
      count: 1,
      sizeType: ['compressed'],
      sourceType: ['album', 'camera'],
      success: (res) => {
        const filePath = res.tempFilePaths?.[0]
        if (!filePath) {
          reject(new Error('No image selected'))
          return
        }
        resolve(filePath)
      },
      fail: reject,
    })
  })
}

function getImageInfo(src: string): Promise<{ height: number, width: number }> {
  return new Promise((resolve, reject) => {
    uni.getImageInfo({
      src,
      success: res => resolve({ height: res.height, width: res.width }),
      fail: reject,
    })
  })
}

function resolvePrintImageSize(sourceWidth: number, sourceHeight: number): { height: number, width: number } {
  if (!Number.isFinite(sourceWidth) || !Number.isFinite(sourceHeight) || sourceWidth <= 0 || sourceHeight <= 0) {
    return { height: 96, width: 192 }
  }

  const widthRatio = Math.min(1, PRINT_IMAGE_MAX_WIDTH / sourceWidth)
  const heightRatio = Math.min(1, PRINT_IMAGE_MAX_HEIGHT / sourceHeight)
  let ratio = Math.min(widthRatio, heightRatio)
  if (ratio <= 0 || !Number.isFinite(ratio))
    ratio = 1

  let width = Math.max(1, Math.floor(sourceWidth * ratio))
  let height = Math.max(1, Math.floor(sourceHeight * ratio))

  const pixels = width * height
  if (pixels > PRINT_IMAGE_MAX_PIXELS) {
    const pixelRatio = Math.sqrt(PRINT_IMAGE_MAX_PIXELS / pixels)
    width = Math.max(1, Math.floor(width * pixelRatio))
    height = Math.max(1, Math.floor(height * pixelRatio))
  }

  return { height, width }
}

async function rasterizeImage(src: string, width: number, height: number): Promise<DemoRasterImageData> {
  uploadCanvasWidth.value = width
  uploadCanvasHeight.value = height
  await nextTick()

  return await new Promise<DemoRasterImageData>((resolve, reject) => {
    const canvasContext = uni.createCanvasContext(UPLOAD_CANVAS_ID)
    canvasContext.setFillStyle('#ffffff')
    canvasContext.fillRect(0, 0, width, height)
    canvasContext.drawImage(src, 0, 0, width, height)
    canvasContext.draw(false, () => {
      uni.canvasGetImageData({
        canvasId: UPLOAD_CANVAS_ID,
        x: 0,
        y: 0,
        width,
        height,
        success: (res) => {
          resolve({
            data: new Uint8ClampedArray(res.data),
            height,
            width,
          })
        },
        fail: reject,
      })
    })
  })
}

function isUserCancelError(error: unknown): boolean {
  const message = error instanceof Error
    ? error.message
    : String(error)

  return /cancel/i.test(message)
}

onUnload(() => {
  if (!connected.value)
    return
  void flow.disconnect()
})
</script>

<template>
  <view class="page">
    <view class="card">
      <view class="title">
        Omni BLE Printer Demo
      </view>
      <view class="hint">
        默认自动发现可写特征并协商 MTU；如需固定通道，可在页面顶部填写 UUID 常量。上传图片会自动缩放到打印可控尺寸。
      </view>

      <button :disabled="scanning" @click="scanDevices">
        {{ scanning ? '扫描中...' : '扫描设备（3秒）' }}
      </button>

      <view class="device-list">
        <view
          v-for="device in devices"
          :key="device.id"
          class="device-item"
          :class="{ selected: selectedDeviceId === device.id }"
          @click="selectDevice(device.id)"
        >
          <view class="name">
            {{ device.name || 'Unnamed Device' }}
          </view>
          <view class="id">
            {{ device.id }}
          </view>
          <view v-if="typeof device.rssi === 'number'" class="rssi">
            RSSI: {{ device.rssi }}
          </view>
        </view>
      </view>

      <button :disabled="!canConnect" @click="connectDevice">
        连接已选设备
      </button>
      <button :disabled="!connected || printing" @click="printTest">
        {{ printing ? '打印中...' : '打印测试页' }}
      </button>
      <button :disabled="!connected || printing" @click="printImageSample">
        {{ printing ? '打印中...' : '打印图片示例' }}
      </button>
      <button :disabled="!connected || printing" @click="printCustomImage">
        {{ printing ? '打印中...' : '上传并打印图片' }}
      </button>
      <button :disabled="!connected" @click="disconnectDevice">
        断开连接
      </button>
      <button @click="clearLogs">
        清空日志
      </button>

      <view class="status">
        状态：{{ status }}
      </view>
    </view>

    <view class="card logs">
      <view class="title">
        运行日志
      </view>
      <scroll-view scroll-y class="log-scroll">
        <view v-for="(log, index) in logs" :key="index" class="log-item">
          {{ log }}
        </view>
      </scroll-view>
    </view>
    <canvas
      canvas-id="upload-image-canvas"
      class="hidden-canvas"
      :style="{ width: `${uploadCanvasWidth}px`, height: `${uploadCanvasHeight}px` }"
    />
  </view>
</template>

<style scoped lang="scss">
.page {
  min-height: 100vh;
  padding: 24rpx;
  background: #f5f7fb;
}

.card {
  margin-bottom: 24rpx;
  padding: 20rpx;
  background: #fff;
  border-radius: 16rpx;
  box-shadow: 0 8rpx 20rpx rgb(0 0 0 / 6%);
}

.title {
  margin-bottom: 12rpx;
  font-size: 34rpx;
  font-weight: 600;
}

.hint {
  margin-bottom: 16rpx;
  font-size: 24rpx;
  color: #667085;
}

.device-list {
  margin: 16rpx 0;
}

.device-item {
  margin-bottom: 12rpx;
  padding: 14rpx;
  border: 2rpx solid #e5e7eb;
  border-radius: 12rpx;
}

.device-item.selected {
  border-color: #2563eb;
  background: #eff6ff;
}

.name {
  font-size: 28rpx;
  font-weight: 600;
}

.id,
.rssi,
.status {
  margin-top: 6rpx;
  font-size: 22rpx;
  color: #475467;
}

.logs {
  margin-bottom: 0;
}

.log-scroll {
  max-height: 360rpx;
}

.log-item {
  margin-bottom: 8rpx;
  padding-bottom: 8rpx;
  font-size: 22rpx;
  color: #334155;
  border-bottom: 1rpx dashed #e2e8f0;
}

.hidden-canvas {
  position: fixed;
  top: -10000px;
  left: -10000px;
  opacity: 0;
  pointer-events: none;
}
</style>
