# 0007 — 有界日志缓冲、会话控制与性能护栏

- **Parent:** [PRD](../PRD.md)
- **Type:** AFK
- **Triage:** ready-for-agent

## What to build

为日志流增加有界环形缓冲和完整会话控制：Host 保存最近日志，连接/重连时发送 snapshot；缓冲满时丢最旧行并累计 dropped 计数。Client 支持暂停界面刷新但继续接收、清空视图、保存日志、自动滚动开关，并显示字节/秒、行/秒和丢弃行数。用假传输建立 1 MB/s 持续 10 分钟的性能基线，确保内存不无限增长、UI 保持可交互。

## User stories

Covers 20, 21, 22, 23, 28, 36, 44, 46, 48.

## Acceptance criteria

- [ ] 环形缓冲同时受行数上限和字节上限约束，达到上限时丢最旧行而不是阻塞读取。
- [ ] 连接或重连时 Client 先收到 snapshot，再收到后续 data 帧。
- [ ] 暂停只停止 UI 追加，Host 继续读取；恢复后暂停期间日志仍然存在。
- [ ] 清空视图不释放或重启串口会话。
- [ ] 保存把当前日志写为 UTF-8 文本，保留换行和 ANSI 转义序列。
- [ ] 丢弃发生时显示“已丢弃 N 行”，不会假装日志完整。
- [ ] 状态栏显示当前字节/秒和行/秒。
- [ ] 假传输 1 MB/s 持续 10 分钟测试通过，内存稳定在配置上限内。
- [ ] 环形缓冲、snapshot 和 dropped 计数有独立单元测试。

## Blocked by

- [0003](0003-uart-bridge-log-stream.md)
- [0004](0004-native-usb.md)

## Implementation status

Implemented. Host uses a 100000-line/32 MiB ring buffer with `dropped` and `stats` frames; the Client supports pause/resume (hidden backlog), clear without closing, UTF-8 save, auto-scroll, dropped count, and bytes/lines per second. `npm test` passes 122/122. See [verification](../docs/VERIFICATION-0007.md). A real 10-minute 1 MB/s soak and visual controls remain for issue 0011/user acceptance.

