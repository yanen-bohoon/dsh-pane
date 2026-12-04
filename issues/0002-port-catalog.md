# 0002 — 端口发现与分类列表

- **Parent:** [PRD](../PRD.md)
- **Type:** AFK
- **Triage:** ready-for-agent

## What to build

打通从 Windows 端口枚举到 DSH 面板列表的完整读取路径：Host 半枚举 COM 口，读取 VID、PID、序列号、PNPDeviceID 和设备名称；按已知规则分类为原生 USB、UART 桥或未知设备。Client 半显示端口表格，支持手动刷新，未知设备也允许进入后续连接流程。

本切片只读，不打开端口。

## User stories

Covers 4, 5, 6, 7, 8, 45.

## Acceptance criteria

- [ ] 插入 CP210x、CH340、FTDI、ESP32 原生 USB 设备后，列表显示对应 COM 口、设备名、VID、PID 和序列号。
- [ ] `303A:1001` 和 `303A:0002` 显示“原生 USB”徽标。
- [ ] `10C4:EA60`、`1A86:7523`、`0403:6001`、`0403:6010` 显示具体 UART 桥芯片或“UART 桥”徽标。
- [ ] 未知 VID/PID 显示“未知串口”，并且仍然可以被选择。
- [ ] ESP32 USB Serial/JTAG 复合设备只列出带 COM 口的 CDC 接口，不把 JTAG/WinUSB 节点当成串口。
- [ ] 刷新按钮可以在不重启 DSH 的情况下发现新插入或已移除的设备。
- [ ] 端口身份使用序列号或 PNPDeviceID 生成稳定键，显示用 COM 号变化不会影响身份匹配。
- [ ] 分类逻辑有表驱动单元测试，覆盖已知设备、未知设备和复合设备夹具。

## Blocked by

- [0001](0001-plugin-shell.md)

## Implementation status

Implemented. Port enumeration uses `serialport@13`, classification is pure and table-tested, and the exact `/api/serialLog/ports/list` Fetch route is active in the installed bundle. `npm test` passes 44/44; live enumeration found COM15 (unknown STM32 CDC) and COM18 (native ESP32 USB Serial/JTAG). See [verification](../docs/VERIFICATION-0002.md). Visual table refresh remains for user confirmation because this session has no authenticated DSH browser control.

