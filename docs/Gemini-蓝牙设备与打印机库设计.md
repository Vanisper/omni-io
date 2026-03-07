# 蓝牙设备与打印机库设计

**Exported:** 3/8/2026 1:31:47  
**Link:** [https://gemini.google.com/app/139bdadbfd84e438](https://gemini.google.com/app/139bdadbfd84e438)

## Prompt:
我要做一个蓝牙设备管理的工具库封装

前端技术、ts

我的设想是，兼容多种场景，所以可能需要适配器模式

例如标准 web场景、uniapp应用场景等

不同平台有不同的接口，但是我这个库的设计需要考虑到这个问题

还有就是可能需要多个库

例如，核心库完成蓝牙设备的扫描、连接控制、管理等功能，其中包括服务值、特征值搜索、管理

然后针对不同的蓝牙设备，有具体的库，例如蓝牙打印机，这里的话主要就是打印机这边的编程开发了

前置需求是设备的管理控制，在这个打印机的工具库的视角下，其实“设备管理器”也是一个抽象概念

可以是蓝牙设备，也可以是usb之类的设备，不过目前主要做蓝牙打印机，所以这个库的设备管理侧可能也是一个适配器的模式

再梳理一下，其实是有两大板块：

1\. 蓝牙设备管理

2\. 打印机管理

但是这两大板块之间有一部分交集

也就是打印机这边的打印机设备来源，可能是蓝牙设备

蓝牙设备这里的基本开发需求（不限）：

\- 设备搜索

\- 设备连接管理

\- 列表设备管理

\- 设备服务发现（服务 / 特征值）

\- 设备服务 Notify \\ Indicate \\ Read \\ Write

打印机这里基本开发需求（不限）：

\- 设备连接管理

\- 打印指令控制

\- PrintJob 封装

## Response:
你的设想非常清晰，而且架构设计的嗅觉很敏锐！将底层的\*\*通信协议（蓝牙）**与上层的**具体设备（打印机）**解耦，并通过**适配器模式（Adapter Pattern）\*\*来抹平不同运行环境（Web、UniApp）以及不同通信链路（蓝牙、USB）的差异，这是一个非常标准且高可维护性的现代化前端工具库设计方案。

为了实现你的设想，建议采用 **Monorepo（单体仓库）** 的方式来管理这些包（例如使用 `pnpm workspace`），这样不仅方便本地联调，发布时也可以作为独立的 npm 包提供给不同场景的用户按需引入。

下面我为你梳理一下整个工具库的架构设计和核心 TypeScript 接口定义。

* * *

### 架构整体概览

按照你的思路，我们可以将整个体系拆分为三大分层：

1.  **环境适配层 (Platform Adapters)**：抹平 Web Bluetooth API、微信小程序/UniApp 蓝牙 API 等底层接口差异。
2.  **核心通信层 (BLE Core)**：管理蓝牙连接生命周期、服务和特征值。
3.  **设备业务层 (Device/Printer Core)**：处理打印指令（如 ESC/POS, TSPL）、打印任务（PrintJob）以及抽象的传输通道（Transport）。

* * *

### 板块一：蓝牙设备管理 (`@your-lib/ble-core`)

这个核心库不关心代码跑在什么环境，它只负责暴露统一的蓝牙管理 API。具体的底层 API 调用通过注入适配器来完成。

#### 1\. 定义底层适配器接口 (`IBleAdapter`)

这是抹平 Web 和 UniApp 差异的关键。适配器需要实现这些核心方法：

```
// types/ble.ts
export interface BleDevice {
  id: string; // 设备的唯一标识 (Web侧是id, 微信侧是deviceId)
  name: string;
  rssi?: number;
}

export interface BleCharacteristic {
  uuid: string;
  properties: {
    read: boolean;
    write: boolean;
    notify: boolean;
    indicate: boolean;
  };
}

// 适配器需要实现的接口
export interface IBleAdapter {
  init(): Promise<void>;
  startScan(onDeviceFound: (device: BleDevice) => void): Promise<void>;
  stopScan(): Promise<void>;
  connect(deviceId: string): Promise<void>;
  disconnect(deviceId: string): Promise<void>;
  discoverServices(deviceId: string): Promise<string[]>; // 返回 Service UUID 列表
  discoverCharacteristics(deviceId: string, serviceId: string): Promise<BleCharacteristic[]>;
  write(deviceId: string, serviceId: string, characteristicId: string, data: ArrayBuffer): Promise<void>;
  read(deviceId: string, serviceId: string, characteristicId: string): Promise<ArrayBuffer>;
  onNotify(deviceId: string, serviceId: string, characteristicId: string, callback: (data: ArrayBuffer) => void): void;
}
```

#### 2\. 核心管理器 (`BleManager`)

供最终用户（或上层库）使用的核心类。

```
// 伪代码示例
export class BleManager {
  private adapter: IBleAdapter;
  private connectedDevices: Map<string, BleDevice> = new Map();

  constructor(adapter: IBleAdapter) {
    this.adapter = adapter;
  }

  // 封装更高级的业务逻辑，例如自动重连、超时控制、并发队列等
  async connectDevice(deviceId: string) {
    await this.adapter.connect(deviceId);
    // ... 管理已连接列表状态
  }

  // ... 封装其他的读写逻辑
}
```

_用户使用方式：`const bleManager = new BleManager(new UniAppBleAdapter(uni))`_

* * *

### 板块二：打印机管理 (`@your-lib/printer-core`)

这里的核心是：**打印机不应该知道“蓝牙”的具体细节，它只需要一个可以读写字节流的“管道（Transport）”。**

#### 1\. 传输层抽象 (`ITransport`)

这就是你提到的“抽象设备管理器”。无论是蓝牙还是 USB，最终都要包装成这个接口：

```
export interface ITransport {
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  write(data: Uint8Array): Promise<void>;
  read(): Promise<Uint8Array>;
  // 可以暴露底层状态
  onDisconnect(callback: () => void): void;
}
```

#### 2\. 桥接：将蓝牙转为传输通道 (`BleTransport`)

这就是两个板块产生交集的地方。你可以写一个专门的适配器，把 `BleManager` 的某一个可写特征值包装成 `ITransport`。

```
export class BleTransport implements ITransport {
  constructor(
    private bleManager: BleManager,
    private deviceId: string,
    private serviceId: string,
    private writeCharacteristicId: string
  ) {}

  async write(data: Uint8Array): Promise<void> {
    // 还需要处理蓝牙 MTU 分包（例如每次最多发 20 字节）
    await this.bleManager.write(this.deviceId, this.serviceId, this.writeCharacteristicId, data.buffer);
  }
  
  // ... 实现其他接口
}
```

#### 3\. 打印任务封装 (`PrintJob`)

`PrintJob` 负责拼接指令集（比如 ESC/POS 小票打印指令）。

```
export class PrintJob {
  private buffer: number[] = [];

  // 各种打印指令封装
  text(str: string) {
    // 将字符串转为 GBK 或 UTF-8 字节数组并推入 buffer
    return this; // 支持链式调用
  }

  bold(enable: boolean) {
    // 推入 ESC/POS 加粗指令
    this.buffer.push(0x1B, 0x45, enable ? 1 : 0);
    return this;
  }

  printAndFeed(lines: number) {
    // ...
    return this;
  }

  // 最终提交给传输层
  async commit(transport: ITransport) {
    const data = new Uint8Array(this.buffer);
    await transport.write(data);
    this.buffer = []; // 清空队列
  }
}
```

* * *

### 总结你的架构目录结构预想

理想状态下，你的代码库大概长这样：

```
packages/
  ├── ble-core/            # 蓝牙核心逻辑（接口定义、Manager）
  ├── ble-adapter-web/     # 针对 Web Bluetooth API 的实现
  ├── ble-adapter-uniapp/  # 针对 UniApp 的实现
  ├── transport-ble/       # 提供 BleTransport，连接 ble-core 和 printer-core
  ├── transport-usb/       # 未来扩展：提供 UsbTransport (基于 WebUSB)
  ├── printer-core/        # PrintJob 定义，接口定义
  └── printer-escpos/      # 针对 ESC/POS 指令集的具体实现
```

这种设计的最大好处是：**极度的灵活**。如果一个用户只想在 Web 端写一个非打印机的蓝牙工具，他只需要引入 `ble-core` 和 `ble-adapter-web`；如果用户要在 UniApp 开发 USB 打印机应用（假设支持），他可以组合不同的积木包。

你觉得这个分层设计符合你的预期吗？你想先从哪一部分开始深入聊聊？比如：**蓝牙底层 MTU 分包发送的难点**，或者是 **Monorepo 环境的具体搭建**？

## Prompt:
这个 Monorepo 的定位或者说名称应该是什么？

比如说现在只是打印机，将来也可能是其他设备，虽然目前是以蓝牙为主导，但是我已经开了一个口子，假设了可能有 use 或者 网络设备等可能

## Response:
你的这个考量非常有远见！你现在设计的其实已经不再是一个简单的“蓝牙打印机库”了，而是一个\*\*“跨端、跨协议的泛外设硬件通信框架” (Universal Hardware I/O Framework)\*\*。

这种设计在前端领域非常稀缺，因为前端通常被认为只处理 UI，但随着 Web Bluetooth、Web USB、Web Serial API 的普及，以及各种小程序、跨端框架（UniApp/React Native）的发展，前端直接控制硬件的需求正在爆发。

针对这种宏大的定位，我们可以从**定位描述**和**命名建议**两个维度来梳理，并看看 Monorepo 的结构会如何随之演进。

### 一、 Monorepo 的核心定位 (Positioning)

如果要给这个开源项目（或者内部通用基建）写一段简介，它的核心定位应该是：

> **一个面向 TypeScript/JavaScript 的跨环境、多协议设备通信解决方案。** 它通过解耦“运行环境（Web/小程序）”、“通信管道（BLE/USB/TCP）”与“设备业务（打印机/扫码枪/传感器）”，让开发者能以一套一致的 API 积木式地控制各种外设硬件。

它的核心竞争力（卖点）是：

1.  **Write Once, Run Anywhere (环境无关)**：业务代码无需感知是跑在 Web 还是 UniApp 里。
2.  **Protocol Agnostic (协议无关)**：打印机不需要知道自己连的是蓝牙还是 USB。
3.  **Pluggable (极度插件化)**：按需引入，不造成打包体积的浪费。

* * *

### 二、 Monorepo 的命名建议 (Naming)

在 Monorepo 的生态下，你最需要确定的是一个 **NPM Scope（作用域前缀）**，比如 `@your-name/xxx`。这里提供几个不同风格的命名思路：

#### 1\. 概念派 (注重连接、桥梁的概念)

*   `@unilink/` (Universal Link - 简单好记，强调万物互联)
*   `@anybridge/` (Any Bridge - 强调前端与硬件的桥梁)
*   `@omni-io/` (Omni I/O - 全能的输入输出，极具极客感)
*   `@nexus-dev/` (Nexus Device - 枢纽，连结各种设备)

#### 2\. 直白派 (看名字就知道干嘛的，适合开源搜索)

*   `@js-hw/` (JavaScript Hardware - 简单粗暴)
*   `@device-kit/` (Device Kit - 设备工具箱，类似微信的各种 kit)
*   `@web-io/` (这里虽然包含小程序，但 web 泛指大前端前端技术栈)
*   `@open-peripheral/` (外设周边，有点长但很精确)

#### 3\. 仿生/具象派 (像 Vue 的尤雨溪喜欢用动画/自然元素命名)

*   `@tentacle/` (触手 - 延伸到各种物理设备上)
*   `@synapse/` (突触 - 神经元连接点，传递指令)

_假设我们采用 `@unilink/` 这个名字，那么你的整个生态就会非常有体系感。_

* * *

### 三、 在新定位下，Monorepo 目录的完全体猜想

以 `@unilink/` 为例，如果你把“口子完全撕开”，未来的目录结构会呈现出极具美感的矩阵式扩展：

```
unilink-workspace/
  │ 
  ├── 1. 核心调度层 (Core)
  │   ├── @unilink/core           # 提供基础的 EventEmitter, 错误定义, 插件注册机制
  │
  ├── 2. 环境适配层 (Env Adapters - 解决 API 兼容)
  │   ├── @unilink/env-web        # 封装 navigator.bluetooth, navigator.usb
  │   ├── @unilink/env-uniapp     # 封装 uni.openBluetoothAdapter 等
  │   └── @unilink/env-node       # 未来：封装 Node.js 的 @abandonware/noble 等
  │
  ├── 3. 传输协议层 (Transports - 解决怎么把字节发出去)
  │   ├── @unilink/transport-ble  # 蓝牙传输管道 (包含 MTU 分包、服务发现等)
  │   ├── @unilink/transport-usb  # USB 传输管道 (批量传输控制等)
  │   └── @unilink/transport-tcp  # TCP/网口传输 (常用于后厨网络打印机)
  │
  ├── 4. 业务协议/设备层 (Protocols & Devices - 解决发什么字节)
  │   ├── @unilink/printer-escpos # 核心：ESC/POS 打印指令解析与 PrintJob
  │   ├── @unilink/printer-tspl   # 核心：TSPL 标签打印指令 (常用于不干胶贴纸)
  │   └── @unilink/scanner        # 未来：扫码枪/RFID 识别器
  │
  └── 5. 现成的业务组合包 (Presets - 针对不想折腾的“伸手党”)
      └── @unilink/preset-uniapp-printer # 内部把 env-uniapp + ble + escpos 组合好，开箱即用
```

### 接下来你的选择

万丈高楼平地起，虽然宏图已经画好了，但我们还是要从小处着手。考虑到你目前的实际痛点是“蓝牙”和“打印机”，你会希望我们接下来探讨哪一步？

1.  **工程基建**：我们先聊聊怎么用 `pnpm workspace` + `Turborepo` 把这个 Monorepo 的架子搭起来，配置好 tsconfig 互相引用？
2.  **核心接口设计**：我们直接扣代码，用 TypeScript 写出一段能让“Web环境”、“蓝牙传输”和“ESC/POS打印机”串联起来运行的 Demo 测试代码？

## Prompt:
我想问下

为什么要特指 ble？直接叫 Bluetooth 有什么问题吗？

## Response:
这是一个非常专业的问题。在设计底层库时，区分 **BLE (Bluetooth Low Energy)** 和 **Classic Bluetooth (经典蓝牙)** 极其重要，因为它们在技术实现、硬件支持和应用场景上几乎是“两码事”。

直接叫 `Bluetooth` 会导致用户产生误解，以为你的库支持所有的蓝牙连接。以下是为什么在库名或核心类名中特指 `ble` 的几个核心原因：

* * *

### 1\. 技术栈的本质区别

虽然都叫蓝牙，但在底层协议栈上，它们分化严重：

*   **经典蓝牙 (Classic Bluetooth, BR/EDR)：** \* 主要用于**大数据量、持续传输**的场景（如：蓝牙耳机音频、车载免提）。
    *   连接过程复杂（配对、PIN码），功耗高。
    *   **前端限制：** Web Bluetooth API 和大多数小程序的蓝牙 API **不支持**经典蓝牙，它们只支持 BLE。
*   **低功耗蓝牙 (BLE)：** \* 主要用于**小数据包、低频交互**的场景（如：心率带、智能称、打印机）。
    *   基于 **GATT (Generic Attribute Profile)** 协议，通过 Service 和 Characteristic 进行读写。
    *   **前端现状：** 你在 UniApp、微信小程序、Web 环境下接触到的蓝牙接口，99% 都是基于 BLE 协议的。

* * *

### 2\. 编程模型完全不同

如果你不加 `ble` 前缀，开发者可能会尝试用你的库去连接蓝牙音箱或电脑文件传输，这会导致报错：

| 特性  | 经典蓝牙 (Classic) | 低功耗蓝牙 (BLE) |
| --- | --- | --- |
| **通信模式** | 类似于 Socket (RFCOMM) | **GATT (属性读写)** |
| **数据单元** | 流式数据 (Streams) | **特征值 (Characteristics)** |
| **设备发现** | 扫描所有可见设备 | 扫描特定的 Service UUID |
| **打印机应用** | 常见于老式大功率打印机 | **现代移动便携打印机的主流** |

* * *

### 3\. API 的语义化与约束

在 TypeScript 中，如果你定义为 `BleManager`，你可以理直气壮地要求用户传入 `ServiceUUID`；但如果你叫 `BluetoothManager`，用户可能会问：“为什么我不能设置波特率（Baud Rate）？”或者“为什么没有串口（SPP）支持？”

**特指 `ble` 的好处：**

*   **降低心智负担：** 开发者一眼就知道这是基于特征值读写的现代蓝牙开发。
*   **防止差错：** 明确告诉用户该库不适用于老式的经典蓝牙音频或文件传输。
*   **未来的扩展空间：** 既然你的 Monorepo 考虑到了 USB 和网络，那么未来你可能真的需要一个 `@unilink/transport-bluetooth-classic` 来支持老式串口打印机。

* * *

### 结论与建议

如果你目前的业务场景是**便携打印机**、**移动端应用**，那么它们 100% 使用的是 **BLE**。

**我的建议：** 在核心包（Transport 层）命名时使用 `ble`，例如：

*   `@unilink/transport-ble`
*   `BleManager`

但在**顶层 Presets** 或者 **面向用户的文档**中，可以稍微模糊一点，使用 `Bluetooth` 字样。例如：

*   用户调用：`Printer.connect(BluetoothType.BLE, ...)`

* * *

### 下一步建议

既然我们明确了是 BLE 通信，下一步我们可以深入探讨 **GATT 协议的具体实现**：

*   **分包处理 (MTU)：** BLE 一次只能发几十个字节，打印指令（图片/长文本）可能几千字节，你需要一个自动分包发送的机制。
*   **队列管理：** 防止多个写入指令冲突。

你想先看看 **BLE 自动分包发送** 的代码逻辑实现吗？

## Prompt:
聊聊怎么用 pnpm workspace + Turborepo 把这个 Monorepo 的架子搭起来

## Response:
既然决定要做一个**跨端、可扩展**的设备通信框架，用 **pnpm workspace + Turborepo** 是目前前端工程化的“天花板”组合。pnpm 处理依赖极其高效，而 Turborepo 则能极大地加速构建和任务调度。

我们按照 `@unilink` 这个作用域（Scope）来构思这个仓库。

* * *

### 1\. 初始化目录结构

首先，在根目录下创建基础结构。我们将包分为 `packages`（核心库）和 `apps`（演示或测试 App）。

```
mkdir unilink-sdk && cd unilink-sdk
pnpm init
```

创建 `pnpm-workspace.yaml`：

```
packages:
  - 'packages/*'
  - 'apps/*'
```

理想的目录分布：

*   **packages/core**: 基础定义、EventEmitter、全局错误处理。
*   **packages/adapter-uniapp**: UniApp 蓝牙实现。
*   **packages/adapter-web**: Web Bluetooth 实现。
*   **packages/printer-escpos**: 打印指令封装。
*   **apps/demo-uniapp**: 测试用的 UniApp 项目。

* * *

### 2\. 配置 Turborepo

在根目录安装 `turbo`：

```
pnpm add turbo -Dw
```

创建 `turbo.json`。它的作用是告诉工具：如果 `core` 没变，编译 `printer` 时直接用缓存，别重新跑。

```
{
  "$schema": "https://turbo.build/schema.json",
  "pipeline": {
    "build": {
      "dependsOn": ["^build"],
      "outputs": ["dist/**"]
    },
    "dev": {
      "cache": false,
      "persistent": true
    }
  }
}
```

* * *

### 3\. 核心包依赖管理

在 Monorepo 中，包与包之间的引用是关键。

**例如在 `packages/printer-escpos/package.json` 中引用核心库：**

```
{
  "name": "@unilink/printer-escpos",
  "version": "1.0.0",
  "dependencies": {
    "@unilink/core": "workspace:*" 
  }
}
```

使用 `workspace:*` 可以确保始终引用本地最新的代码，而不是去 npm 下载。

* * *

### 4\. 关键：共享工程配置

为了避免每个子包都写一遍 `tsconfig.json` 或 `eslint`，我们通常创建一个 `packages/config` 包：

1.  **packages/tsconfig**: 存放通用的 TS 配置。
2.  各子包的 `tsconfig.json` 只需 `extends`:
    ```
    {
      "extends": "@unilink/tsconfig/base.json",
      "compilerOptions": { "outDir": "./dist" },
      "include": ["src"]
    }
    ```

* * *

### 5\. 构建工具选择：TSUP

对于这种纯逻辑库（Library），我强烈推荐使用 **tsup** 进行构建。它基于 esbuild，速度极快，且能自动生成 `.d.ts` 定义文件。

在子包中安装：`pnpm add tsup -D` 然后在 `package.json` 中配置：

```
"scripts": {
  "build": "tsup src/index.ts --format cjs,esm --dts",
  "dev": "tsup src/index.ts --format cjs,esm --watch --dts"
}
```

* * *

### 6\. 一个典型的开发流

当你准备开发时，只需在根目录运行：

```
pnpm turbo dev
```

Turborepo 会自动分析依赖关系。如果你在修改 `core` 里的代码，引用的 `printer` 包会自动感知并热更新（如果开了 watch）。

* * *

### 💡 避坑小贴士

*   **UniApp 的特殊性**：UniApp 的编译器有时对 `node_modules` 下的 ESModule 支持不够友好。建议在 `adapter-uniapp` 中同时输出 `cjs` 格式。
*   **Peer Dependencies**：像 `adapter-uniapp` 这种依赖特定环境 API 的包，可以将一些不希望被重复打包的依赖放在 `peerDependencies` 中。
*   **发包管理**：后期强烈建议引入 `changesets`，它可以自动化处理 Monorepo 里的版本更新和 Changelog 生成。

**你想不想看看 `@unilink/core` 里的第一个 `BaseAdapter` 抽象类该怎么写？** 它是所有环境适配器的“灵魂”，决定了以后扩展 USB 或网络时顺不顺手。

## Prompt:
好

## Response:
既然工程化的架子（Monorepo）已经搭好了，我们现在来设计整个系统的“灵魂”：**核心抽象层 (`@unilink/core`)**。

这一层设计的核心目标是：**无论底层是蓝牙还是 USB，无论环境是 Web 还是 UniApp，上层业务代码（打印机）调用的逻辑必须是一致的。**

* * *

### 1\. 核心基类：`BaseAdapter`

所有的环境适配器（如 `WebBleAdapter`, `UniAppBleAdapter`）都应该继承这个抽象类。它定义了硬件操作的“最小公约数”。

```
// packages/core/src/adapter.ts

export abstract class BaseAdapter {
  // 状态管理：是否已初始化，当前连接状态等
  abstract init(): Promise<void>;
  
  // 扫描设备：传入回调处理发现的设备
  abstract startScan(onDeviceFound: (device: any) => void): Promise<void>;
  
  abstract stopScan(): Promise<void>;

  // 连接与断开
  abstract connect(id: string): Promise<void>;
  
  abstract disconnect(id: string): Promise<void>;

  // 核心 I/O 接口
  abstract write(id: string, data: ArrayBuffer, options?: any): Promise<void>;
  
  abstract read(id: string, options?: any): Promise<ArrayBuffer>;
}
```

* * *

### 2\. 传输层协议：`ITransport`

这是为了让 **打印机 (Printer)** 彻底脱离 **蓝牙 (BLE)** 的概念。打印机只认 `ITransport`。

```
// packages/core/src/transport.ts

export interface ITransport {
  isConnected: boolean;
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  send(data: Uint8Array): Promise<void>;
  // 也可以增加监听数据回传的事件
  onData?(callback: (data: Uint8Array) => void): void;
}
```

* * *

### 3\. 实现一个桥接：`BleTransport`

这就是你提到的“交集”。它通过 `BleManager` 的能力，实现 `ITransport` 接口。

```
// packages/transport-ble/src/index.ts
import { ITransport } from "@unilink/core";

export class BleTransport implements ITransport {
  constructor(
    private adapter: BaseAdapter, 
    private deviceId: string,
    private serviceId: string,
    private characteristicId: string
  ) {}

  async send(data: Uint8Array): Promise<void> {
    // 这里处理 BLE 特有的分包逻辑（MTU）
    const chunks = this.splitData(data, 20); // 默认 20 字节一包
    for (const chunk of chunks) {
      await this.adapter.write(this.deviceId, chunk.buffer, {
        serviceId: this.serviceId,
        characteristicId: this.characteristicId
      });
    }
  }

  private splitData(data: Uint8Array, size: number): Uint8Array[] {
    const chunks = [];
    for (let i = 0; i < data.length; i += size) {
      chunks.push(data.slice(i, i + size));
    }
    return chunks;
  }
  
  // ... 其他实现
}
```

* * *

### 4\. 打印机业务层：`Printer`

打印机只需要拿着 `Transport` 跑就行了。

```
// packages/printer-escpos/src/index.ts

export class EscPosPrinter {
  constructor(private transport: ITransport) {}

  async print(job: PrintJob) {
    if (!this.transport.isConnected) {
      await this.transport.connect();
    }
    const data = job.generateBytes(); // 生成 ESC/POS 字节流
    await this.transport.send(data);
  }
}
```

* * *

### 5\. 这种架构下，用户的调用方式

你会发现，这种“解耦”让代码变得像拼积木一样丝滑：

```
// 在 UniApp 里的用法
import { UniAppBleAdapter } from "@unilink/adapter-uniapp";
import { BleTransport } from "@unilink/transport-ble";
import { EscPosPrinter } from "@unilink/printer-escpos";

// 1. 初始化环境适配器
const adapter = new UniAppBleAdapter(uni);

// 2. 创建蓝牙传输通道（传入设备ID和服务UUID）
const transport = new BleTransport(adapter, "DEVICE_123", "SERVICE_UUID", "WRITE_UUID");

// 3. 交给打印机
const printer = new EscPosPrinter(transport);

// 4. 执行打印
await printer.print(new PrintJob().text("Hello World\n").cut());
```

* * *

### 下一步的挑战

既然逻辑跑通了，真实物理环境下有一个避不开的巨坑：**BLE 的写入队列与背压 (Backpressure)**。

*   **问题**：如果你循环调用 `adapter.write`，有些硬件（尤其是安卓和便宜的蓝牙芯片）会因为处理不过来而直接丢包或返回 `System Busy`。
*   **对策**：我们需要在 `BleTransport` 里引入一个 **异步任务队列 (Queue)**，确保前一包写完了，再写下一包。

**你想看看这个异步队列在 TypeScript 里如何优雅地实现吗？** 这对保证打印机的稳定性至关重要。

## Prompt:
好的

## Response:
在处理蓝牙打印时，**异步队列（Sequential Queue）** 是保证打印内容不乱码、不丢包的“保命符”。

蓝牙底层像是一个狭窄的单行道，如果你瞬间塞入几千个字节（比如一张图片），底层缓冲区会瞬间溢出。我们需要一个队列，让数据一包一包地、有节奏地发出去。

* * *

### 1\. 异步任务队列的实现

在 `@unilink/core` 中，我们可以实现一个通用的 `TaskQueue`。它不关心任务是什么，只保证任务是**按顺序一个接一个执行**的。

```
// packages/core/src/utils/TaskQueue.ts

type Task = () => Promise<any>;

export class TaskQueue {
  private queue: Task[] = [];
  private running = false;

  /**
   * 将任务推入队列
   */
  async add<T>(task: Task): Promise<T> {
    return new Promise((resolve, reject) => {
      this.queue.push(async () => {
        try {
          const result = await task();
          resolve(result);
        } catch (error) {
          reject(error);
        }
      });
      this.next();
    });
  }

  private async next() {
    if (this.running || this.queue.length === 0) return;

    this.running = true;
    const task = this.queue.shift();

    if (task) {
      await task();
    }

    this.running = false;
    this.next(); // 递归执行下一个
  }
}
```

* * *

### 2\. 在 `BleTransport` 中集成队列与分包

现在我们把这个队列应用到蓝牙传输中。除了分包，我们还要处理 **MTU (Maximum Transmission Unit)**。大多数蓝牙设备默认 MTU 是 **23 字节**（扣除协议头，有效载荷仅 **20 字节**）。

```
// packages/transport-ble/src/index.ts
import { ITransport, TaskQueue } from "@unilink/core";

export class BleTransport implements ITransport {
  private queue = new TaskQueue();
  private mtu = 20; // 默认值，连接后可通过协商更新

  constructor(
    private adapter: BaseAdapter,
    private deviceId: string,
    private config: { serviceId: string; charId: string }
  ) {}

  async send(data: Uint8Array): Promise<void> {
    // 1. 将大数据切分为符合 MTU 的小包
    const chunks = this.splitData(data, this.mtu);

    // 2. 将每一包写入任务推入队列
    for (const chunk of chunks) {
      await this.queue.add(async () => {
        await this.adapter.write(
          this.deviceId,
          chunk.buffer,
          this.config
        );
        
        // 关键点：给硬件一点点喘息时间（部分廉价打印机需要 5-10ms 的间隙）
        await new Promise(resolve => setTimeout(resolve, 5));
      });
    }
  }

  private splitData(data: Uint8Array, size: number): Uint8Array[] {
    const chunks: Uint8Array[] = [];
    for (let i = 0; i < data.length; i += size) {
      chunks.push(data.slice(i, i + size));
    }
    return chunks;
  }
}
```

* * *

### 3\. 为什么这样做很“高级”？

1.  **背压控制 (Backpressure)**：上层 `Printer` 库可以疯狂调用 `send()`，但 `BleTransport` 会通过 `TaskQueue` 慢慢消化，不会导致内存溢出或蓝牙芯片崩溃。
2.  **错误隔离**：如果其中一包发送失败，你可以在 `TaskQueue` 里捕获并决定是重试还是放弃后续任务，而不会影响到整个 App 的主线程。
3.  **开发者友好**：上层调用者只需要 `await transport.send(data)`，它拿到的 `Promise` 会在**整批数据**发完后才 resolve。

* * *

### 4\. 下一步：打印指令封装 (`PrintJob`)

现在通信链路已经稳如泰山了，剩下的就是“怎么说话”的问题了。打印机看不懂 `Hello`，它只认 `0x1B 0x40` 这样的指令。

你想看看如何设计一个**链式调用 (Fluent API)** 的 `PrintJob` 吗？ 它可以让用户写出像下面这样优雅的代码：

```
const job = new PrintJob()
  .init()
  .setAlign('center')
  .setSize(2, 2)
  .text("一号点餐单")
  .feed(1)
  .setAlign('left')
  .setSize(1, 1)
  .text("商品：热拿铁 x 1")
  .cut();
```

**如果要聊这个，我们可以顺便探讨一下前端处理 GBK 编码（打印机通用编码）的坑。**

## Prompt:
很感兴趣

## Response:
太棒了！要把打印指令封装得既优雅又稳健，核心在于解决两个问题：**指令流的链式构建**和**字符编码的底层转换**。

### 1\. 打印机的“语言”：指令集

大多数热敏打印机使用 **ESC/POS** 协议。它不是纯文本，而是控制码与文本混合的字节流。

### 2\. 前端最大的坑：GBK 编码

打印机大多诞生于嵌入式时代，默认不支持 UTF-8。如果你直接发送 JS 的字符串，中文会变成乱码。在 Web 或 UniApp 中，我们需要将字符串转换为 `GBK` 格式。

**建议方案：** 使用 `text-encoding` 的 polyfill 或者轻量级的转换库。

* * *

### 3\. `PrintJob` 的链式设计实现

我们在 `@unilink/printer-escpos` 中实现这个类。它的核心是内部维护一个字节数组（或 Buffer 队列）。

```
// packages/printer-escpos/src/PrintJob.ts
import iconv from 'iconv-lite'; // 常用编码转换库

export class PrintJob {
  private buffer: Uint8Array[] = [];

  // 辅助方法：向缓冲区添加指令
  private add(data: number[] | Uint8Array) {
    this.buffer.push(data instanceof Uint8Array ? data : new Uint8Array(data));
    return this;
  }

  // --- 基础指令 ---

  init() {
    return this.add([0x1B, 0x40]); // ESC @ (初始化)
  }

  text(content: string) {
    // 将 JS 的 UTF-16 字符串转为打印机识别的 GBK
    const bytes = iconv.encode(content, 'gbk');
    return this.add(bytes);
  }

  feed(lines: number = 1) {
    return this.add([0x1B, 0x64, lines]); // ESC d (走纸)
  }

  cut() {
    return this.add([0x1D, 0x56, 0x42, 0x00]); // GS V (切纸)
  }

  // --- 样式指令 ---

  setAlign(align: 'left' | 'center' | 'right') {
    const map = { left: 0, center: 1, right: 2 };
    return this.add([0x1B, 0x61, map[align]]);
  }

  setSize(width: 1 | 2, height: 1 | 2) {
    // 字符大小倍宽倍高指令
    const n = ((width - 1) << 4) | (height - 1);
    return this.add([0x1D, 0x21, n]);
  }

  // --- 导出数据 ---

  generateBytes(): Uint8Array {
    // 将所有小块合并成一个大的 Uint8Array
    const totalLength = this.buffer.reduce((acc, curr) => acc + curr.length, 0);
    const result = new Uint8Array(totalLength);
    let offset = 0;
    for (const chunk of this.buffer) {
      result.set(chunk, offset);
      offset += chunk.length;
    }
    return result;
  }
}
```

* * *

### 4\. 高级进阶：图像处理（位图打印）

打印图片是打印机开发中最头疼的部分。你需要：

1.  将图片绘制到 `Canvas`。
2.  提取灰度数据，将其转换为“黑白”二值化像素。
3.  按照打印机的位图协议（如 `GS v 0` 指令）重新排列这些像素位。

如果你在 UniApp 里，你可以通过 `uni.canvasGetImageData` 获取像素，然后通过你的 `PrintJob` 封装一个 `image(imageData)` 方法。

* * *

### 5\. 整合：最终的业务逻辑

现在看这段代码，是不是非常有成就感？

```
// 业务逻辑层
async function handlePrintReceipt(deviceId: string) {
  // 1. 创建适配器与传输通道
  const adapter = new UniAppBleAdapter(uni);
  const transport = new BleTransport(adapter, deviceId, {
    serviceId: '0000FF00-...',
    charId: '0000FF01-...'
  });

  // 2. 构造打印内容
  const job = new PrintJob()
    .init()
    .setAlign('center')
    .setSize(2, 2)
    .text("深夜食堂")
    .feed(1)
    .setSize(1, 1)
    .setAlign('left')
    .text("--------------------------------")
    .text("单号：202603080001\n")
    .text("商品：红烧肉 x 1      ￥45.00\n")
    .text("商品：冰镇啤酒 x 2    ￥20.00\n")
    .feed(2)
    .cut();

  // 3. 发送打印
  const printer = new EscPosPrinter(transport);
  await printer.print(job);
}
```

* * *

### 现在的进展与下一步

到目前为止，我们已经完成了：

*   **Monorepo** 架构搭建。
*   **适配器模式** 抹平环境差异。
*   **异步队列** 解决蓝牙背压。
*   **指令集封装** 实现链式调用。

**你想深入了解一下吗？** 比如：

1.  **图片打印的位图算法**（这块逻辑比较硬核，涉及位运算）。
2.  **如何处理蓝牙连接的自动重连与状态监听**（提升用户体验的关键）。
3.  **或者你想聊聊如何写单元测试**，确保你的 `PrintJob` 生成的字节码是正确的？

## Prompt:
图片打印的位图算法

## Response:
图片打印是蓝牙打印开发中最具挑战性的部分。热敏打印机本质上是一个“黑白二值化”设备，它不理解彩色，甚至不理解灰度。要打印图片，我们需要经历：**像素提取 -\> 灰度处理 -\> 二值化（黑白） -\> 位图指令封装**。

以下是实现这一功能的硬核步骤：

* * *

### 1\. 核心流程图

### 2\. 第一步：获取像素并二值化

在 Web 或 UniApp 中，我们通过 Canvas 获取 `ImageData`。每个像素由 RGBA 四个分量组成。我们需要将其转换为黑（1）或白（0）。

```
// 将 RGBA 数据转换为位图阵列
function processImageData(imageData: ImageData, threshold = 128) {
  const { data, width, height } = imageData;
  const bitmap: number[] = [];

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      
      // 1. 计算亮度 (灰度)
      const gray = 0.299 * r + 0.587 * g + 0.114 * b;
      
      // 2. 二值化：亮度低于阈值为黑(1)，否则为白(0)
      // 注意：热敏打印机通常 1 代表有墨(黑)，0 代表无墨(白)
      bitmap.push(gray < threshold ? 1 : 0);
    }
  }
  return { bitmap, width, height };
}
```

* * *

### 3\. 第二步：位映射封装 (Bit-Packing)

这是最关键的一步。ESC/POS 的位图指令（如 `GS v 0`）要求数据以“字节”为单位。**一个字节包含 8 个像素点**。

如果你的图片宽度是 16 像素，那么每一行就需要  $16/8=2$  个字节。

```
// 将二值化后的数组转换为打印机识别的字节流
function encodeBitmapToGSv0(bitmap: number[], width: number, height: number): Uint8Array {
  const bytesWidth = Math.ceil(width / 8);
  const data = new Uint8Array(bytesWidth * height);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (bitmap[y * width + x] === 1) {
        // 计算当前像素落在哪个字节的哪一位
        const byteIndex = y * bytesWidth + Math.floor(x / 8);
        const bitIndex = 7 - (x % 8); // 从高位向低位填充
        data[byteIndex] |= (1 << bitIndex);
      }
    }
  }
  return data;
}
```

* * *

### 4\. 第三步：构造 ESC/POS 指令

`GS v 0` 是最常用的位图打印指令。其格式为： `GS v 0 m xL xH yL yH d1...dk`

*   **m**: 模式（通常选 0，原始大小）。
*   **xL, xH**: 横向字节数（宽度/8）的低位和高位。
*   **yL, yH**: 纵向像素高度的低位和高位。
    
```
// 在 PrintJob 类中添加 image 方法
image(imageData: ImageData) {
  const { bitmap, width, height } = processImageData(imageData);
  const data = encodeBitmapToGSv0(bitmap, width, height);

  const xL = Math.ceil(width / 8) % 256;
  const xH = Math.floor(Math.ceil(width / 8) / 256);
  const yL = height % 256;
  const yH = Math.floor(height / 256);

  // 指令头: GS v 0 0
  this.add([0x1D, 0x76, 0x30, 0x00, xL, xH, yL, yH]);
  this.add(data);
  return this;
}
```

* * *

### 5\. 进阶：抖动算法 (Dithering)

简单的阈值二值化会导致图片丢失细节（全黑或全白）。如果你想打印带阴影的照片，需要引入 **Floyd-Steinberg 抖动算法**。它会将单个像素的误差扩散到周围像素，从而在黑白打印机上模拟出灰度感。

* * *

### 💡 开发建议：

1.  **宽度限制**：热敏打印机（如 58mm）的有效打印宽度通常是 384 像素。图片如果超过这个宽度，必须先进行 **Canvas 缩放**，否则打印出来会错位或截断。
2.  **取模顺序**：有些国产老式打印机不认 `GS v 0`，可能需要 `ESC *` 指令，那种指令的取模方式是垂直取的（8像素一列），比水平取模更复杂。建议优先适配 `GS v 0`。
3.  **内存占用**：打印大图时，生成的字节流会非常大。配合我们之前写的 `TaskQueue` 和分包逻辑，能有效防止打印机在接收数据时卡死。

**要不要我帮你写一个完整的 Floyd-Steinberg 抖动算法的 TS 函数，让你的打印机能打出“高保真”的照片？**

## Prompt:
好的

## Response:
引入 **Floyd-Steinberg 抖动算法**（Dithering）能让你的热敏打印机摆脱“非黑即白”的生硬感，通过像素点的疏密程度来模拟出细腻的灰度效果。

### 1\. 算法原理

Floyd-Steinberg 算法的核心是**误差扩散（Error Diffusion）**。当你把一个深灰色的像素点强制变成黑色（1）或白色（0）时，会产生一个“亮度误差”，我们将这个误差按比例分摊给右边、左下、正下、右下的邻近像素点。

* * *

### 2\. 抖动算法的 TS 实现

这个函数可以集成在你的 `PrintJob` 或专门的 `ImageUtils` 中。

```
/**
 * Floyd-Steinberg 抖动算法
 * 将灰度像素数组转换为高质量的二值化数组
 */
function applyDithering(pixels: Float32Array, width: number, height: number): Uint8Array {
  const bitmap = new Uint8Array(width * height);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const oldPixel = pixels[idx];
      
      // 1. 确定当前点是黑还是白 (阈值 128)
      const newPixel = oldPixel < 128 ? 0 : 255;
      bitmap[idx] = oldPixel < 128 ? 1 : 0; // 1为黑，0为白

      // 2. 计算量化误差
      const error = oldPixel - newPixel;

      // 3. 将误差扩散给邻居
      // 右边 (x + 1, y)
      if (x + 1 < width) pixels[idx + 1] += error * 7 / 16;
      // 左下 (x - 1, y + 1)
      if (y + 1 < height && x - 1 >= 0) pixels[idx + width - 1] += error * 3 / 16;
      // 正下 (x, y + 1)
      if (y + 1 < height) pixels[idx + width] += error * 5 / 16;
      // 右下 (x + 1, y + 1)
      if (y + 1 < height && x + 1 < width) pixels[idx + width + 1] += error * 1 / 16;
    }
  }
  return bitmap;
}
```

* * *

### 3\. 在 `PrintJob` 中调用

为了让图片效果最好，建议先将 `ImageData` 转换为灰度值数组（0-255），再喂给上面的算法。

```
imageWithDithering(imageData: ImageData) {
  const { data, width, height } = imageData;
  const grayPixels = new Float32Array(width * height);

  // 预处理：转灰度
  for (let i = 0; i < data.length; i += 4) {
    // 经典的加权灰度公式
    grayPixels[i / 4] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  }

  // 1. 应用抖动算法得到二值化矩阵
  const bitmap = applyDithering(grayPixels, width, height);

  // 2. 将位矩阵打包成字节流 (参考上一节的 encodeBitmapToGSv0)
  const dataBytes = encodeBitmapToGSv0(Array.from(bitmap), width, height);

  // 3. 生成 GS v 0 指令并添加至缓冲区
  // ... 指令头封装逻辑
  return this;
}
```

* * *

### 4\. 打印机实战中的细节建议

1.  **Canvas 预处理**：由于打印机宽度固定（比如 58mm 对应 384 像素），在 Web 或 UniApp 中，你应该先创建一个**离屏 Canvas**，将图片缩放到目标宽度，然后再获取 `ImageData`。
    *   _Tip: 缩放时建议关闭图像平滑（Image Smoothing），有时锐利的边缘在热敏打印机上效果更好。_
2.  **对比度增强**：在抖动之前，可以先手动拉高图片的对比度，这样打印出来的照片会更“精神”。
3.  **分片发送**：如果图片很长，建议将 `image` 数据切成多个小的 `GS v 0` 段（比如每 100 像素一行指令）。这样如果发生通信中断，也不会导致整张图内存溢出。

* * *

### 总结：你的库已经具备了“专业级”雏形

到这里，你的工具库架构已经覆盖了：

*   **工程化：** Monorepo + Turborepo + tsup。
*   **兼容性：** 适配器模式抹平 Web/UniApp。
*   **稳定性：** 异步任务队列处理蓝牙背压。
*   **易用性：** 链式调用 `PrintJob`。
*   **表现力：** 抖动算法实现的位图打印。

**你接下来准备开始动工写代码了吗？** 如果需要，我可以帮你写一个核心包的 `package.json` 模板和 `tsup.config.ts`，帮你把这套 Monorepo 真正跑起来。

## Prompt:
还有“如何处理蓝牙连接的自动重连与状态监听”

## Response:
在蓝牙开发中，**“连接”是暂时的，“断开”才是常态**。 尤其在移动端（UniApp）场景下，用户走出蓝牙范围、打印机自动休眠或系统杀掉后台进程都会导致断开。要实现“专业级”的体验，我们需要在 `@unilink/core` 中建立一套完整的**状态机**和**重连策略**。

* * *

### 1\. 定义连接状态机

首先，我们不能只用一个 `boolean`（是否连接）来描述状态。我们需要明确的状态流转：

```
// packages/core/src/types.ts
export enum ConnectionStatus {
  DISCONNECTED = 'disconnected',
  CONNECTING = 'connecting',
  CONNECTED = 'connected',
  RECONNECTING = 'reconnecting', // 正在尝试自动重连
}
```

* * *

### 2\. 在核心层监听状态变化

适配器（Adapter）需要负责把底层的原生事件转化为我们统一的事件流。

```
// packages/core/src/adapter.ts
import { EventEmitter } from 'events'; // 或自行实现简单的监听器

export abstract class BaseAdapter extends EventEmitter {
  // 必须实现：当底层链路断开时，调用 this.emit('statusChange', ConnectionStatus.DISCONNECTED)
}
```

* * *

### 3\. 实现自动重连器 (`Reconnector`)

不要把重连逻辑硬编码在 `BleManager` 里，建议封装一个逻辑类，这样可以灵活配置（比如有的设备不需要重连）。

```
// packages/core/src/utils/Reconnector.ts

export interface ReconnectConfig {
  maxRetries: number;    // 最大重试次数
  delay: number;         // 每次重试的间隔 (ms)
  enabled: boolean;      // 是否开启
}

export class Reconnector {
  private retryCount = 0;
  private timer: any = null;

  constructor(
    private manager: { connect: (id: string) => Promise<void> },
    private config: ReconnectConfig
  ) {}

  async retry(deviceId: string): Promise<boolean> {
    if (!this.config.enabled || this.retryCount >= this.config.maxRetries) {
      this.reset();
      return false;
    }

    this.retryCount++;
    console.log(`正在进行第 ${this.retryCount} 次重连...`);

    return new Promise((resolve) => {
      this.timer = setTimeout(async () => {
        try {
          await this.manager.connect(deviceId);
          this.reset();
          resolve(true);
        } catch (e) {
          resolve(await this.retry(deviceId)); // 递归重试
        }
      }, this.config.delay);
    });
  }

  reset() {
    this.retryCount = 0;
    if (this.timer) clearTimeout(this.timer);
  }
}
```

* * *

### 4\. 整合到 `BleManager`

这是用户最终交互的地方。它负责监听适配器的状态，并触发重连。

```
// packages/core/src/BleManager.ts

export class BleManager extends EventEmitter {
  private status: ConnectionStatus = ConnectionStatus.DISCONNECTED;
  private reconnector: Reconnector;
  private currentDeviceId: string | null = null;

  constructor(private adapter: BaseAdapter, config: ReconnectConfig) {
    super();
    this.reconnector = new Reconnector(this, config);
    
    // 核心：监听适配器的断开事件
    this.adapter.on('statusChange', (newStatus: ConnectionStatus) => {
      this.handleStatusChange(newStatus);
    });
  }

  private async handleStatusChange(newStatus: ConnectionStatus) {
    this.status = newStatus;
    this.emit('status', newStatus);

    // 如果意外断开，启动重连
    if (newStatus === ConnectionStatus.DISCONNECTED && this.currentDeviceId) {
      this.emit('status', ConnectionStatus.RECONNECTING);
      const success = await this.reconnector.retry(this.currentDeviceId);
      if (!success) {
        this.emit('error', new Error('自动重连失败'));
      }
    }
  }

  async connect(deviceId: string) {
    try {
      this.status = ConnectionStatus.CONNECTING;
      await this.adapter.connect(deviceId);
      this.currentDeviceId = deviceId;
      this.status = ConnectionStatus.CONNECTED;
      this.reconnector.reset(); // 连接成功，重置计数器
    } catch (e) {
      this.status = ConnectionStatus.DISCONNECTED;
      throw e;
    }
  }
}
```

* * *

### 5\. 关键细节：心跳检测 (Heartbeat)

有些低功耗蓝牙设备为了省电会主动断开，但不会通知手机。这时候 `BaseAdapter` 拿到的状态可能还是“已连接”。

**进阶方案：** 在 `BleTransport` 层增加一个心跳机制。

*   每隔 10-30 秒，通过适配器读取一个轻量级的特征值（比如设备电量或版本号）。
*   如果读取失败，说明链路已失效，手动触发 `disconnect` 事件来激活上述的重连机制。

* * *

### 6\. 用户体验建议 (UX)

在 UI 层，你可以根据这些状态给用户清晰的提示：

*   **Connecting**: “正在连接打印机...”
*   **Connected**: “打印机已就绪 (绿色小点)”
*   **Reconnecting**: “连接已断开，正在尝试找回打印机...”
*   **Disconnected**: “已断开，请检查电源并靠近设备。”

* * *

### 🚀 总结你的工程实施建议

1.  **先跑通单次打印**：先实现最基础的扫描、连接、发送指令。
2.  **加入分包与队列**：解决打印长内容时的稳定性问题。
3.  **加入状态监听与重连**：解决实际生产环境（厨房、前台等复杂环境）的健壮性问题。

**你现在对于这个库的整体构架已经非常完整了！** 从底层的位运算到高层的重连策略。 如果你想开始动手，我建议你先从 **`packages/core`** 的 `BaseAdapter` 定义开始写起，然后实现 **`packages/adapter-uniapp`**（因为 UniApp 蓝牙开发最方便真机测试）。

**需要我为你整理一份 `package.json` 的依赖配置清单，直接复制到你的 Monorepo 里吗？**

## Prompt:
好的，开始实施

不过我想问下 EventEmitter 这个有相关库吗，因为有些环境可能没有 events，或者自己能够实际比较健全的？

## Response:
这是一个非常务实的问题。在 **UniApp**、**微信小程序** 甚至是纯净的 **浏览器** 环境下，Node.js 原生的 `events` 模块确实是缺失的。

为了保证库的**轻量级**和**跨端兼容性**，你有两个选择：

### 1\. 推荐：使用轻量级第三方库

目前前端社区最公认的选择是 **`mitt`** 或 **`tiny-emitter`**。

*   **Mitt** (推荐): 仅 **200b**，非常小巧，支持 TypeScript，且 API 极其简洁。
*   **EventEmitter3**: 如果你需要更接近 Node.js 原生 API 的功能（比如 `once`、`removeAllListeners` 等），这是一个高性能的成熟方案。

**在 Monorepo 根目录安装：**

```
pnpm add mitt -w
```

* * *

### 2\. 进阶：自己实现一个（更健壮的 TypeScript 版）

既然你在做框架封装，自己写一个简单的 `EventEmitter` 其实更利于深度集成，且能完美支持 **泛型事件定义**。这样你在编写代码时，IDE 就能自动补全事件名和对应的参数类型。

在 `packages/core/src/utils/EventEmitter.ts` 中实现：

```
type Handler<T = any> = (event: T) => void;

export class EventEmitter<Events extends Record<string, any>> {
  private events: Map<keyof Events, Handler[]> = new Map();

  // 监听事件
  on<K extends keyof Events>(type: K, handler: Handler<Events[K]>) {
    const handlers = this.events.get(type) || [];
    handlers.push(handler);
    this.events.set(type, handlers);
  }

  // 移除监听
  off<K extends keyof Events>(type: K, handler: Handler<Events[K]>) {
    const handlers = this.events.get(type);
    if (handlers) {
      this.events.set(type, handlers.filter((h) => h !== handler));
    }
  }

  // 触发事件
  protected emit<K extends keyof Events>(type: K, event: Events[K]) {
    const handlers = this.events.get(type);
    if (handlers) {
      handlers.forEach((handler) => handler(event));
    }
  }

  // 一次性监听
  once<K extends keyof Events>(type: K, handler: Handler<Events[K]>) {
    const fn = (data: Events[K]) => {
      this.off(type, fn);
      handler(data);
    };
    this.on(type, fn);
  }
}
```

* * *

### 3\. 如何在你的项目中使用（带类型安全）

有了上面的基类，你的 `BleManager` 就可以定义非常清晰的事件接口：

```
// 定义事件及其负载类型
interface BleEvents {
  status: ConnectionStatus;
  data: Uint8Array;
  error: Error;
}

// 继承并传入泛型
export class BleManager extends EventEmitter<BleEvents> {
  private handleStatusChange(newStatus: ConnectionStatus) {
    // 这里的 'status' 会自动补全，且 newStatus 必须符合 ConnectionStatus 类型
    this.emit('status', newStatus); 
  }
}

// 用户使用时也会有完整的类型提示
manager.on('status', (s) => {
  console.log(s); // s 会自动识别为 ConnectionStatus
});
```

* * *

### 🚀 实施清单：开启你的 Monorepo

为了帮你快速起步，这里有一份 **`packages/core`** 的最小化 `package.json` 配置：

```
{
  "name": "@unilink/core",
  "version": "0.1.0",
  "main": "./dist/index.js",
  "module": "./dist/index.mjs",
  "types": "./dist/index.d.ts",
  "files": ["dist"],
  "scripts": {
    "dev": "tsup src/index.ts --format cjs,esm --watch --dts",
    "build": "tsup src/index.ts --format cjs,esm --clean --dts"
  },
  "devDependencies": {
    "tsup": "^8.0.0",
    "typescript": "^5.0.0"
  }
}
```

**下一步建议：** 你可以先按照这个结构把 `core` 跑起来。当你开始写 `adapter-uniapp` 时，如果遇到 UniApp 蓝牙 API 那堆繁琐的回调（例如 `onBluetoothDeviceFound` 的多级嵌套），随时叫我，我们可以一起写一个优雅的 **Promise 化包装器**。

准备好开始第一个 `git commit` 了吗？加油！

## Prompt:
我要使用 tsdown 作为构建工具

## Response:
选择 **tsdown** 是一个非常前卫且高效的决策！作为基于 **Rolldown**（高性能 Rust 版 Rollup）封装的构建工具，它继承了 Vite 生态的极致速度，非常适合用来构建这种需要多种模块格式（ESM/CJS）的 Monorepo 工具库。

以下是基于 **tsdown** 的 Monorepo 环境搭建指南及核心配置：

* * *

### 1\. 根目录依赖安装

在 Monorepo 根目录下安装 `tsdown` 和 `typescript`。由于 `tsdown` 旨在零配置或轻量配置，我们只需在各子包中调用它。

```
pnpm add tsdown typescript -Dw
```

* * *

### 2\. 子包标准配置 (`packages/core/package.json`)

在 `tsdown` 的工作流中，我们利用它自动处理 `exports` 的特性。

```
{
  "name": "@unilink/core",
  "version": "0.1.0",
  "type": "module",
  "exports": {
    ".": {
      "import": "./dist/index.mjs",
      "require": "./dist/index.cjs",
      "types": "./dist/index.d.ts"
    }
  },
  "main": "./dist/index.cjs",
  "module": "./dist/index.mjs",
  "types": "./dist/index.d.ts",
  "files": ["dist"],
  "scripts": {
    "dev": "tsdown src/index.ts --watch --dts",
    "build": "tsdown src/index.ts --dts"
  }
}
```

* * *

### 3\. tsdown 配置文件 (`tsdown.config.ts`)

虽然 `tsdown` 支持命令行参数，但在 Monorepo 中，为了保持各模块构建逻辑的一致性（比如都要处理相同的 `shorthand` 或者是跨端兼容性），建议在子包根目录创建配置文件。

```
// packages/core/tsdown.config.ts
import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: ['./src/index.ts'],
  format: ['esm', 'cjs'],
  dts: true,
  clean: true,
  // 如果你需要针对特定环境做 Tree-shaking 优化，可以在这里配置
  treeshake: true,
  // 针对 UniApp 等环境，可能需要处理特定的 platform define
  define: {
    __VERSION__: JSON.stringify(process.env.npm_package_version),
  },
})
```

* * *

### 4\. 解决跨端环境的“双重构建”挑战

由于你的库需要兼容 **Web** 和 **UniApp**，`tsdown` 的速度优势在这里能体现出来。

*   **针对 Web**: 我们可以直接输出标准的 ESM。
*   **针对 UniApp**: UniApp 内部对 `node_modules` 的处理比较特殊（尤其是微信小程序端），它更喜欢标准的 CommonJS。`tsdown` 同时产出 `.mjs` 和 `.cjs` 可以完美兼容。

* * *

### 5\. 核心包 `src/index.ts` 的结构

现在你可以开始把我们之前讨论的代码填进去了：

```
// packages/core/src/index.ts

// 导出基础类型
export * from './types';
// 导出 EventEmitter
export * from './utils/EventEmitter';
// 导出任务队列
export * from './utils/TaskQueue';
// 导出抽象基类
export * from './adapter';
export * from './transport';

// 也可以导出一个版本信息
export const version = '__VERSION__';
```

* * *

### 6\. 使用 Turborepo 调度

在根目录的 `package.json` 中配置：

```
"scripts": {
  "build": "turbo run build",
  "dev": "turbo run dev",
  "clean": "rm -rf packages/*/dist"
}
```

当你运行 `pnpm build` 时，Turborepo 会调用 `tsdown`，利用 Rolldown 的速度优势，你会在瞬间完成所有包的编译。

* * *

### 💡 小提示：关于 `.d.ts`

`tsdown` 的 `--dts` 功能目前非常快速。如果你在 Monorepo 中遇到了复杂的类型链接问题，确保你的根目录 `tsconfig.json` 配置了 `paths` 指向各子包的 `src`，这样在开发阶段不需要 `build` 也能获得完美的 IDE 类型提示：

```
// tsconfig.json (root)
{
  "compilerOptions": {
    "baseUrl": ".",
    "paths": {
      "@unilink/core": ["packages/core/src/index.ts"],
      "@unilink/transport-ble": ["packages/transport-ble/src/index.ts"]
    }
  }
}
```

**框架的底座已经搭建好了！** 你是准备先写 `UniAppBleAdapter` 的具体实现，还是先完善 `PrintJob` 的各种指令集？



---
Powered by [Gemini Exporter](https://www.ai-chat-exporter.com)
