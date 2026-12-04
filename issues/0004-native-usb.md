# 0004 — ESP32 原生 USB 连接

- **Parent:** [PRD](../PRD.md)
- **Type:** AFK
- **Triage:** ready-for-agent

## What to build

在已有串口链路上支持 ESP32 原生 USB：PortCatalog 识别 `303A:1001` 的 USB Serial/JTAG 和 `303A:0002` 的 USB OTG CDC；连接时选择带 COM 口的 CDC 接口，不碰 JTAG/WinUSB 节点。Client 对原生 USB 端口禁用波特率选择，显示“USB CDC，波特率忽略”，连接后与 UART 桥共用同一套日志视口和流协议。

## User stories

Covers 11, 12, 13.

## Acceptance criteria

- [ ] ESP32-S3 的 USB Serial/JTAG 端口能被识别并连接，实时显示应用日志。
- [ ] ESP32-C3 的 USB Serial/JTAG 端口能被识别并连接。
- [ ] ESP32-S2 的 USB OTG CDC 端口能被识别并连接。
- [ ] 原生 USB 端口显示“原生 USB”徽标，波特率选择器禁用并给出明确说明。
- [ ] 原生 USB 打开时仍传兼容波特率，但不会因为用户改波特率而改变日志行为。
- [ ] 复合设备夹具证明只选择带 COM 的 CDC 接口，JTAG 节点不会被误选。
- [ ] 原生 USB 和 UART 桥使用同一个日志流契约，不出现两套读取逻辑。

## Blocked by

- [0002](0002-port-catalog.md)
- [0003](0003-uart-bridge-log-stream.md)

## Implementation status

Covered by the native path in issues 0002/0003: `303A:1001` and `303A:0002` classify as native, the composite fixture selects the COM CDC interface, the Client disables baud selection, and the Host opens the selected native COM through the same session. COM18 (`303A:1001`) opened and closed successfully in live smoke tests. See [verification](../docs/VERIFICATION-0004.md). C3/S2/P4 hardware and visual panel confirmation remain for issue 0011/user acceptance.

