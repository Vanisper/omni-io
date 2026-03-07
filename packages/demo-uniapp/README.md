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
