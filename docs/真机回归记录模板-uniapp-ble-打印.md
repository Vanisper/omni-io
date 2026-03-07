# 真机回归记录模板（UniApp BLE 打印）

更新时间：2026-03-08  
适用：`@omni-io/demo-uniapp`

## 1. 测试环境

- 设备型号：
- 操作系统版本：
- UniApp 运行容器版本：
- 打印机型号：
- 打印机固件版本：
- 蓝牙协议支持（BLE）：
- 服务 UUID：
- 写特征 UUID：

## 2. 参数配置

- `mtu`：
- `writeIntervalMs`：
- `maxWriteRetries`：
- `retryDelayMs`：
- 文本编码：

## 3. 功能回归

- [ ] 扫描并展示目标设备
- [ ] 连接设备成功
- [ ] 文本测试页打印成功
- [ ] 图片测试页打印成功
- [ ] 手动断开成功

## 4. 稳定性回归（20 次）

建议使用 `runPrintStabilityRegression` 执行。

```ts
const report = await runPrintStabilityRegression(demo, {
  deviceId: '目标设备ID',
  rounds: 20,
  delayMs: 100,
  stopOnError: true,
})
```

记录表：

| 轮次 | 状态 | 耗时(ms) | 错误码 | 标题 | 用户提示 | 备注 |
| --- | --- | ---: | --- | --- | --- | --- |
| 1 | success/failed |  |  |  |  |  |
| 2 | success/failed |  |  |  |  |  |
| ... | ... | ... | ... | ... | ... | ... |
| 20 | success/failed |  |  |  |  |  |

## 5. 异常场景回归

- [ ] 蓝牙关闭后重连流程可触发
- [ ] 超距断连后提示可读、可恢复
- [ ] 打印中插入高并发请求，队列不锁死
- [ ] 编码降级时提示 `ERR_PRINT_ENCODING_FALLBACK`

## 6. 结论

- 是否通过：
- 失败轮次：
- 主要失败错误码：
- 风险与建议：

