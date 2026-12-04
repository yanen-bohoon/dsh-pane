# 0011 — 真实硬件验收与发布

- **Parent:** [PRD](../PRD.md)
- **Type:** HITL
- **Triage:** ready-for-agent

## What to build

在真实 Windows + DSH 环境中完成 v0.1 验收：安装插件，使用 ESP32-S3 双 USB 口、ESP32-C3、CP2102、CH340 和 FTDI 设备验证 UART 桥与原生 USB 两条链路；覆盖拔插、复位、深睡、Hub、Windows 10/11 和高日志速率。修复验收中发现的 P0/P1 问题，更新插件详情文档和发布说明。

这是唯一需要人工参与的 slice，因为需要真实开发板和物理拔插操作。

## User stories

Covers 9–13, 29–34, 43.

## Acceptance criteria

- [ ] 在 Windows 10 和 Windows 11 上都能安装并打开 Serial Log 面板。
- [ ] ESP32-S3 的 UART 桥口和原生 USB 口都能在 DSH 内看到实时日志。
- [ ] ESP32-C3 原生 USB Serial/JTAG 能连接并显示日志。
- [ ] CP2102、CH340、FTDI 转接板都能连接并显示日志。
- [ ] 原生 USB 拔插、复位、深睡后 2 秒内自动恢复；手动断开不重连。
- [ ] 直连 USB 和经过 USB Hub 两种方式都通过。
- [ ] 1 MB/s 持续日志 10 分钟不崩溃、不无限增长内存，UI 可交互。
- [ ] 明暗主题、中英文、空状态、错误状态和键盘操作全部人工复核。
- [ ] 插件详情文档写明串口访问范围、驱动依赖和已知限制。
- [ ] 入口位于会话标题栏右侧栏控件旁（`conversation.session.header.utilities`），点击打开右侧栏「串口日志」tab；左侧栏「更多」不再出现 Serial Log 入口。
- [ ] AI `serial_session` 从干净状态可连续 open/close/open 三轮，close 后无残留 `serial-worker` 进程，面板显示同一 session。
- [ ] `serial_flash` 使用默认 `verify:true`（不传已废弃的 `--verify`）完成真实 probe/flash 复测，并记录 esptool 验证输出。
- [ ] 发布前没有未解决的 P0/P1 缺陷，验收记录归档在仓库中。

## Blocked by

- [0001](0001-plugin-shell.md)
- [0002](0002-port-catalog.md)
- [0003](0003-uart-bridge-log-stream.md)
- [0004](0004-native-usb.md)
- [0005](0005-auto-reconnect.md)
- [0006](0006-error-diagnostics.md)
- [0007](0007-bounded-buffer-and-controls.md)
- [0008](0008-esp-idf-parser-and-filters.md)
- [0009](0009-settings-persistence.md)
- [0010](0010-theme-locale-shortcuts.md)
- [0012](0012-ai-serial-log-tools.md)
- [0013](0013-ai-flash-tool.md)

## Implementation status

Code for all prior issues is complete and installed. Current-machine partial acceptance: Windows 10, COM18 native ESP32-S3 open/close, three-cycle AI session lifecycle, real probe and receiver firmware flash (verify:false), right-sidebar entry implementation, and 210 automated tests pass. Windows 11, CP210x/CH340/FTDI, C3/S2, hub, hot-plug/deep-sleep, default `verify:true` flash re-test, and 10-minute wall-clock soak remain **pending human hardware acceptance**. See [HARDWARE-ACCEPTANCE.md](../docs/HARDWARE-ACCEPTANCE.md). Do not release until the matrix is complete.

