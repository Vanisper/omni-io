# @omni-io/demo-uniapp

最小可复用示例流程，面向 UniApp BLE 打印场景：

- 扫描设备
- 连接设备
- 打印测试页（文本 + 图片）
- 手动断开

## 使用示例

```ts
import { UniAppBleAdapter } from '@omni-io/adapter-uniapp'
import { UniappPrinterDemoFlow } from '@omni-io/demo-uniapp'

const adapter = new UniAppBleAdapter(uni)
const demo = new UniappPrinterDemoFlow(adapter, {
  // 可选：不传 serviceId/characteristicId 时，连接阶段会自动发现可写通道
  // serviceId: '0000FF00-0000-1000-8000-00805F9B34FB',
  // characteristicId: '0000FF01-0000-1000-8000-00805F9B34FB',
  // 可选：自动协商最大 MTU（默认开启，二分法逼近可用上限）
  // mtuNegotiation: { minMtu: 23, maxMtu: 512 },
  // 可选：固定分包 payload（设置后将跳过协商）
  // mtu: 180,
})

const devices = await demo.scan({ durationMs: 3000 })
await demo.connect(devices[0].id)
await demo.printTestPage({
  // 默认 encoding: 'gbk'
  // 可选 encoding: 'gb18030'（需目标打印机确认支持）
  // encoding: 'gb18030',
})
await demo.disconnect()
```

`PrintJob` 已支持 `table` 排版，可用于商品明细等复杂票据：

```ts
import { PrintJob } from '@omni-io/printer-escpos'

const job = new PrintJob({ encoding: 'gbk' })
  .init()
  .table({
    columns: [
      { width: 16 },
      { align: 'right', width: 4 },
      { align: 'right', width: 10 },
    ],
    rows: [
      ['Latte', 'x1', '￥24.00'],
      ['Brownie', 'x1', '￥18.00'],
      ['Total', '', '￥42.00'],
    ],
    // 可选：按纸宽居中（58mm 常用约 32 列，80mm 常用约 48 列）
    // paperWidth: 32,
    // tableAlign: 'center',
    // 可选：自动列宽（由内容推断，可与 paperWidth 组合）
    // columns: [{ width: 'auto' }, { align: 'right', width: 'auto' }],
    // 可选：raster 横线边框（顶部/分隔/底部是位图真线）
    // border: 'raster',
    // 可选：兼容部分设备换行符要求
    // lineBreak: '\r\n',
  })
  .feed(2)
  .cut()
```

## 打印图片示例

```ts
function createImageSample(width = 192, height = 96) {
  const data = new Uint8ClampedArray(width * height * 4)
  const centerX = Math.floor(width / 2)
  const centerY = Math.floor(height / 2)

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4
      const inBorder = x < 2 || y < 2 || x >= width - 2 || y >= height - 2
      const inCross = Math.abs(x - centerX) < 2 || Math.abs(y - centerY) < 2
      const black = inBorder || inCross
      const value = black ? 0 : 255

      data[offset] = value
      data[offset + 1] = value
      data[offset + 2] = value
      data[offset + 3] = 255
    }
  }

  return { data, width, height }
}

await demo.printTestPage({
  businessName: 'Omni-IO Image Demo',
  encoding: 'gb18030',
  image: createImageSample(),
  imageMaxWidth: 384,
  orderId: `IMG-${Date.now()}`,
  useDithering: true,
})
```

## 稳定性回归（20 次）

```ts
import { runPrintStabilityRegression } from '@omni-io/demo-uniapp'

const report = await runPrintStabilityRegression(demo, {
  deviceId: devices[0].id,
  rounds: 20,
  delayMs: 100,
  stopOnError: true,
})

console.log(report)
```
