# 0003 — USB-UART 桥连接与原始日志流

- **Parent:** [PRD](../PRD.md)
- **Type:** AFK
- **Triage:** ready-for-agent

> **基线已扩展（v0.3）**：当前支持多个并发串口会话；本 slice 的单活动会话实现是历史基线。

## What to build

打通第一条完整串口链路：Host 半通过串口传输抽象打开 CP210x/CH340 等 UART 桥端口，默认不拉 DTR/RTS；读取字节流，组装成行并批量推送到 Client。Client 半提供端口选择、波特率、连接/断开按钮和实时日志视口，显示主机时间戳、ANSI 颜色，并正确处理 CR/LF 和跨读取块 UTF-8。

这是 MVP 的核心可演示切片：真实开发板插上后，在 DSH 内看到实时日志。

## User stories

Covers 9, 10, 14, 15, 16, 17, 18, 19.

## Acceptance criteria

- [ ] CP2102 和 CH340 开发板在 115200 下连接后能看到实时日志。
- [ ] 打开端口时 DTR、RTS 默认关闭，不触发 ESP32 复位或下载模式。
- [ ] 波特率选择器提供常见值，并能按端口记住上次成功使用的波特率。
- [ ] 日志按行出现，每行带主机接收时间戳；ANSI 颜色正常显示。
- [ ] `\r\n`、`\n`、单独 `\r`、空行和超长行不会导致粘行或错行。
- [ ] 中文等多字节 UTF-8 字符跨读取块时不会被截断。
- [ ] 点击断开后端口立即释放，读取循环停止，其他程序可以重新打开该 COM 口。
- [ ] 假串口传输单元测试覆盖打开参数、读取循环、行组装和断开释放。

## Blocked by

- [0002](0002-port-catalog.md)

## Implementation status

Implemented. The Host owns one active serial session with streaming UTF-8 line assembly, DTR/RTS low, and an authenticated `/serialLog/stream` WebSocket. The Client connects only the selected port, shows live timestamped raw logs with ANSI color, and supports connect/disconnect. `npm test` passes 92/92; COM18 was opened and closed successfully with the bounded `serialport` close fallback. See [verification](../docs/VERIFICATION-0003.md). Visual panel/stream confirmation and CP210x/CH340 hardware remain for user/manual acceptance.

