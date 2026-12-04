# 0006 — 错误诊断与恢复

- **Parent:** [PRD](../PRD.md)
- **Type:** AFK
- **Triage:** ready-for-agent

## What to build

把串口打开和运行中的失败归一化为可区分的错误码和用户可读提示。覆盖端口被占用、驱动缺失、设备已消失、打开失败和不是可用 CDC/串口设备等场景；UI 针对不同错误提供重试、刷新端口或驱动帮助，而不是统一显示“连接失败”。

## User stories

Covers 32, 33, 50.

## Acceptance criteria

- [ ] 端口被其他程序占用时显示 `port/busy` 及“关闭占用程序后重试”的提示。
- [ ] CP210x/CH340 驱动缺失时显示 `port/driver-missing` 和驱动帮助入口。
- [ ] 设备已拔出或端口消失时显示 `port/not-found` 及刷新/重试动作。
- [ ] 未知打开失败显示 `port/open-failed`，保留原始错误详情供诊断。
- [ ] 非 CDC/串口设备显示 `port/unsupported`，不被误当成可打开端口。
- [ ] 每种错误都有独立 UI 状态和自动化测试，不出现统一“连接失败”。
- [ ] 错误发生后不会崩溃、不会卡住读取线程、不会残留端口占用。

## Blocked by

- [0003](0003-uart-bridge-log-stream.md)
- [0004](0004-native-usb.md)
- [0005](0005-auto-reconnect.md)

## Implementation status

Implemented. Host open errors map to `port/busy`, `port/not-found`, `port/driver-missing`, `port/unsupported`, or `port/open-failed` with the original message preserved; the Client shows code-specific localized title/body/action and retains logs/selection. `npm test` passes 108/108. See [verification](../docs/VERIFICATION-0006.md). Real busy/driver-loss hardware remains for issue 0011.

