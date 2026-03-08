# omni-io

面向 TypeScript 的多包硬件通信仓库，当前 MVP 聚焦 BLE + ESC/POS 打印链路。

## 包职责说明

- `@omni-io/core`: 抽象接口、连接状态类型、`EventEmitter`、`TaskQueue`、`Reconnector`、统一错误码与用户提示映射。
- `@omni-io/adapter-uniapp`: UniApp BLE 运行时适配层（扫描、连接、服务/特征值发现、读写、notify）。
- `@omni-io/transport-ble`: 将 `BaseAdapter` 桥接为 `ITransport`，提供 MTU 分包、串行发送队列、重试和 chunk 日志。
- `@omni-io/printer-escpos`: ESC/POS 指令层，提供 `PrintJob` 链式 API、文本编码策略、阈值/抖动图片打印、`table` 排版封装。
- `@omni-io/demo-uniapp` (`packages/demo-uniapp`): 可复用 demo 流程（扫描 -> 连接 -> 打印测试页 -> 断开）。

## 快速开始

```bash
pnpm install
pnpm build
pnpm test
```

最小打印示例：

```ts
import { UniAppBleAdapter } from '@omni-io/adapter-uniapp'
import { BleTransport } from '@omni-io/transport-ble'
import { EscPosPrinter, PrintJob } from '@omni-io/printer-escpos'

const adapter = new UniAppBleAdapter(uni)
const transport = new BleTransport(adapter, {
  deviceId: 'DEVICE_ID',
  serviceId: 'SERVICE_UUID',
  characteristicId: 'CHAR_UUID',
})

await transport.connect()
const printer = new EscPosPrinter(transport)
await printer.print(new PrintJob().init().text('Hello omni-io\n').feed(1).cut())
await transport.disconnect()
```

## 已知限制

- 当前仅支持 BLE（不含 Bluetooth Classic）。
- 当前示例优先针对 UniApp；Web 适配器尚未实现。
- 默认文本编码为 `gbk` 降级策略，中文是否完整需按目标机型实测。
- M5 真机连续 20 次回归结果需在实际设备上补充验证。

## 常见故障排查

- 提示“运行环境不可用”：确认运行在 UniApp 目标端，并将当前运行时 `uni` 显式传给 `new UniAppBleAdapter(uni)`。
- 扫描不到设备：检查蓝牙开关、定位权限、设备广播状态，必要时重启蓝牙。
- 提示“设备未连接”或“发送失败”：先重新连接，再降低 `mtu`、增大 `writeIntervalMs`。
- 中文乱码：为 `PrintJob` 注入真实 GBK 编码器，或切换打印机编码页与代码侧配置一致。
