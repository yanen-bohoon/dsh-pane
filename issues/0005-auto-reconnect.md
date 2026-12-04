# 0005 — 自动重连与连接状态机

- **Parent:** [PRD](../PRD.md)
- **Type:** AFK
- **Triage:** ready-for-agent

## What to build

为串口会话增加完整状态机：未连接、连接中、已连接、重连中、已断开、错误。原生 USB 设备拔掉、复位、深睡或固件异常导致端口消失时，Host 自动按稳定身份重试；设备以新 COM 号重新出现后自动恢复。Client 显示状态变化和重连进度，用户手动断开后停止自动重连。

## User stories

Covers 29, 30, 31, 34, 35.

## Acceptance criteria

- [ ] 原生 USB 设备拔掉后，UI 显示“设备已断开/重连中”，不显示插件崩溃。
- [ ] 设备重新插入后 2 秒内自动恢复；即使 COM 号变化也能按序列号或 PNPDeviceID 匹配。
- [ ] 重试从 500ms 开始，逐步退避到 2 秒，面板打开期间持续重试。
- [ ] 用户点击“断开”后不再自动重连，端口保持释放状态。
- [ ] 切换端口时先关闭旧会话，未保存日志会提示用户。
- [ ] 状态机有假传输测试，覆盖拔线、重插、COM 号变化、手动断开和重试超时。
- [ ] UI 状态与实际串口状态一致，不出现“显示已连接但端口已消失”。

## Blocked by

- [0003](0003-uart-bridge-log-stream.md)
- [0004](0004-native-usb.md)

## Implementation status

Implemented. Native sessions request `autoReconnect` with a stable ID; the Host retries at 500ms/1s/2s (then 2s) and re-resolves the port path through the catalog, so a new COM number recovers. Manual close cancels retries. The Client shows `reconnecting`, keeps the session, locks port/baud changes, and allows Disconnect. `npm test` passes 99/99. See [verification](../docs/VERIFICATION-0005.md). Physical unplug/replug remains for issue 0011.

