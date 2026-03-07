# Omni-IO MVP 实施清单（BLE + ESC/POS）

更新时间：2026-03-08
适用仓库：`/Users/vanisper/Documents/Projects/omni-io`

## 1. MVP 边界（先做什么，不做什么）

### 做
- 仅支持 BLE（不做 Bluetooth Classic）。
- 优先支持 UniApp 运行时。
- 支持文本打印、基础样式（对齐/字体倍率/走纸/切纸）。
- 支持图片打印（阈值二值化 + Floyd-Steinberg 抖动）。
- 支持连接状态监听与自动重连（可配置）。

### 暂不做
- USB / TCP / WebSerial。
- 多协议打印语言（先只做 ESC/POS）。
- 云端任务、远程日志平台、复杂插件系统。

## 2. 技术决策（冻结）

- 包管理：`pnpm workspace`
- 任务编排：`turborepo`（使用 `tasks` 字段，不再使用旧 `pipeline` 字段）
- 构建工具：`tsdown`（统一，不混用 tsup）
- 语言：TypeScript
- 事件机制：自研类型安全 `EventEmitter`（不依赖 Node `events`）

## 3. 目标目录（MVP 结束时）

```text
omni-io/
  packages/
    config/
      tsconfig/
        base.json
    core/
      src/
        index.ts
        adapter.ts
        transport.ts
        types.ts
        utils/
          EventEmitter.ts
          TaskQueue.ts
          Reconnector.ts
    adapter-uniapp/
      src/
        index.ts
    transport-ble/
      src/
        index.ts
    printer-escpos/
      src/
        index.ts
        PrintJob.ts
        image/
          dithering.ts
          encodeBitmap.ts
    demo-uniapp/
      src/
        flow.ts
        regression.ts
  docs/
    MVP-实施清单-蓝牙设备与打印机.md
```

## 4. 里程碑与验收

## M0 基建可运行（Workspace + Turbo + tsdown）

### 任务
- 根 `package.json` 增加脚本：
  - `build`: `turbo run build`
  - `dev`: `turbo run dev`
  - `typecheck`: `turbo run typecheck`
  - `lint`: `turbo run lint`
- 根 `turbo.json` 改为 `tasks` 结构。
- 所有包都具备最小脚本：`build/dev/typecheck`。
- 每个包使用 `tsdown.config.ts`，统一输出 `esm + cjs + dts`。

### 验收标准
- 执行 `pnpm build` 不报错。
- 任一包源码改动后，`pnpm dev` 可触发对应包重建。
- 产物目录统一为 `dist/`，含 `.mjs`、`.cjs`、`.d.ts`。

## M1 `@omni-io/core`（抽象与通用能力）

### 任务
- 定义 `ConnectionStatus`、`BleDevice`、`BleCharacteristic` 等核心类型。
- 定义 `BaseAdapter` 抽象类。
- 定义 `ITransport` 接口。
- 实现 `EventEmitter<Events>`（支持 `on/off/once/emit`）。
- 实现 `TaskQueue`（串行、失败可恢复、不会锁死）。
- 实现 `Reconnector`（最大重试、退避、可取消）。

### 验收标准
- `TaskQueue` 任务失败后，后续任务仍可继续执行。
- `Reconnector` 可区分“主动断开”和“异常断开”。
- `core` 无平台 API 依赖（可在 Node/Vitest 下运行单测）。

## M2 `@omni-io/adapter-uniapp`（平台适配）

### 任务
- 封装 `uni.openBluetoothAdapter` 生命周期。
- 实现扫描、连接、断开、服务发现、特征值发现、读写、notify 订阅。
- 将 UniApp 回调风格统一 Promise 化。
- 将底层事件映射为 core 状态事件。

### 验收标准
- 可扫描到目标打印机设备。
- 可完成一次 connect -> discover -> write -> disconnect 闭环。
- 断开事件可稳定触发到上层管理器。

## M3 `@omni-io/transport-ble`（传输层稳定性）

### 任务
- 实现 `BleTransport`，桥接 `BaseAdapter` 到 `ITransport`。
- 实现 MTU 分包（默认 20，可配置）。
- 发送链路接入 `TaskQueue`，防止并发写导致丢包。
- 写包间隔支持 `writeIntervalMs` 配置（默认 5ms）。
- 严格处理 `Uint8Array` 切片 offset，禁止直接误用 `chunk.buffer`。

### 验收标准
- 连续发送 5KB+ 数据不丢包、不乱序。
- 人为注入单包失败时，不会导致发送队列永久卡死。
- 可在日志中观察每个 chunk 的发送序号和耗时。

## M4 `@omni-io/printer-escpos`（指令层）

### 任务
- 实现 `PrintJob` 链式 API：
  - `init()`
  - `text()`
  - `setAlign()`
  - `setSize()`
  - `feed()`
  - `cut()`
  - `image()`
  - `imageWithDithering()`
- 文本编码统一（优先 gbk，按平台能力降级）。
- 实现 `encodeBitmapToGSv0`。
- 实现 Floyd-Steinberg 抖动。

### 验收标准
- 打印中文不乱码（需在目标机型实测）。
- 文本小票打印格式正确，切纸可执行。
- 图片打印无明显错位，宽度超限时可自动缩放。

## M5 Demo 与回归（可交付）

### 任务
- `packages/demo-uniapp` 完成示例流程：
  - 扫描设备
  - 连接设备
  - 打印测试页（文本 + 图片）
  - 手动断开
- 增加最小自动化测试（至少 core + printer 的单测）。
- 增加错误码与用户提示文案。

### 验收标准
- 真机连续打印 20 次小票，无崩溃、无明显丢单。
- 蓝牙关闭/超距场景可进入重连流程，并给出可读提示。
- Demo 可作为后续开发模板复用。

## 5. 按包拆分任务清单（可打勾）

## `packages/core`
- [ ] 定义 `ConnectionStatus` 与连接状态流转图。
- [ ] 完成 `BaseAdapter` 抽象接口定义。
- [ ] 完成 `ITransport` 接口定义。
- [ ] 完成 `EventEmitter` 泛型实现与单测。
- [ ] 完成 `TaskQueue` 实现与失败恢复单测。
- [ ] 完成 `Reconnector` 实现与重试策略单测。

## `packages/adapter-uniapp`
- [ ] API Promise 化封装。
- [ ] 设备扫描去重策略。
- [ ] 连接与断开事件上抛。
- [ ] 服务/特征值发现封装。
- [ ] notify/read/write 基础能力打通。

## `packages/transport-ble`
- [ ] MTU 分包策略与参数化。
- [ ] 发送队列接入 + backpressure 处理。
- [ ] chunk offset 安全处理。
- [ ] 断链错误上抛与重试对接。

## `packages/printer-escpos`
- [ ] `PrintJob` 链式 API。
- [ ] 文本编码（gbk）封装与降级策略。
- [ ] `GS v 0` 图片编码。
- [ ] Floyd-Steinberg 抖动封装。
- [ ] 示例模板（小票、标签）沉淀。

## `packages/demo-uniapp`
- [ ] 设备列表页。
- [ ] 连接状态展示页。
- [ ] 打印测试页。
- [ ] 错误提示与重试入口。

## 6. 风险与防坑（高优先级）

- 队列锁死风险：
  - 必须在任务执行路径用 `try/finally` 复位运行标记。
- `Uint8Array` 偏移风险：
  - 切片写入时使用 `subarray` 或复制新 `ArrayBuffer`，避免写错数据区间。
- 无差别自动重连风险：
  - 主动断开时禁用重连，避免 UI 与状态抖动。
- 中文乱码风险：
  - 机型编码页不一致，必须在目标机型实测并提供编码配置项。
- 图片性能风险：
  - 先缩放再抖动，避免大图在移动端内存峰值过高。

## 7. 最小测试矩阵（MVP）

### 功能
- [ ] 扫描并显示设备。
- [ ] 成功连接并发现服务。
- [ ] 文本打印成功。
- [ ] 图片打印成功。
- [ ] 手动断开成功。

### 异常
- [ ] 打印中断电/关蓝牙。
- [ ] 设备超距导致断连。
- [ ] 发送中插入高并发写请求。
- [ ] 编码不支持字符打印。

### 性能
- [ ] 5KB 文本发送耗时统计。
- [ ] 20 次连续打印稳定性。

## 8. 建议执行顺序（7 天）

### Day 1
- 完成 M0（基建统一、脚本可跑）。

### Day 2
- 完成 M1（core 抽象 + 单测）。

### Day 3-4
- 完成 M2（uniapp 适配器打通扫描到写入）。

### Day 5
- 完成 M3（分包队列稳定性）。

### Day 6
- 完成 M4（PrintJob + 图片）。

### Day 7
- 完成 M5（Demo + 回归测试 + 文档补齐）。

## 9. 完成定义（DoD）

- `pnpm build`、`pnpm typecheck`、`pnpm lint` 全绿。
- Demo 真机完成完整打印链路。
- 至少覆盖 core 与 printer 的关键单测。
- 文档包含：
  - 包职责说明
  - 快速开始
  - 已知限制
  - 常见故障排查

## 10. 当前实现状态（代码层）

- M0：已完成（Workspace + Turbo + tsdown 可运行）。
- M1：已完成（core 抽象与工具类、单测通过）。
- M2：已完成（UniApp 适配器扫描/连接/发现/读写/notify 实现）。
- M3：已完成（分包、队列、重试、chunk 日志实现与单测覆盖）。
- M4：已完成（PrintJob 链式 API + 图片阈值/抖动打印）。
- M5：已完成代码交付（`packages/demo-uniapp` 流程代码、错误码与用户提示文案、文档补齐）；真机连续打印与超距重连回归待实机验证。
