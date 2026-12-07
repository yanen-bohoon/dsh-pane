# 0012 — AI 串口日志工具与人类可复核摘要

- **Parent:** [PRD](../PRD.md)
- **Type:** AFK
- **Triage:** ready-for-agent

## What to build

在 Host 半注册一个只读 Agent 工具 `serial_log`，让 AI 和人类共用同一个插件环形缓冲区和解析语义：

- `ports`：列出本机端口、VID/PID、原生 USB/UART 桥分类。
- `tail`：读取当前活动会话的最近 N 行，可按级别、TAG、包含关键字过滤。
- `search`：在缓冲区内搜索错误/模式，返回有限匹配和上下文。
- `wait`：等待指定模式/级别出现，带明确超时和有限结果。

工具输出必须有界、可复核：默认 100 行、最大 500 行，包含 `session`、端口、时间范围、`totalMatches`、`truncated`、`droppedLines`。没有活动会话时返回“请先在 IO 工作台面板连接设备”，不自动打开端口。

v0.1 的 AI 工具只读，不提供打开/关闭/重连/写入串口的 action；硬件控制仍由人类完成。完整日志不写入 DSH Session log，工具只返回必要片段。

> 2026-12-07 扩展：按用户要求新增 `serial_session write`（复用已有会话、`source: 'agent'`、无审批），`serial_log` 本身仍保持只读；见 `issues/0032-serial-agent-write.md`。

## User stories

Covers 51–56.

## Acceptance criteria

- [ ] Agent 能列出端口及 VID/PID/类型，结果与面板端口列表一致。
- [ ] `tail` 默认最多返回 100 行，可按级别/TAG/关键字过滤，并明确标注截断。
- [ ] `search` 返回有限匹配、总数、时间范围和上下文，不返回整份日志。
- [ ] `wait` 支持模式/级别和 1–60 秒超时；超时返回明确状态，不无限挂起。
- [ ] 没有活动会话时返回连接指引，不自动打开端口。
- [ ] 工具结果包含 `droppedLines`，不把已被环形缓冲丢弃的日志伪装成完整。
- [ ] AI 工具不写入 Session log；只返回有界工具结果。
- [ ] 面板提供“复制 AI 摘要”入口，内容与 `serial_log tail` 的摘要语义一致。
- [ ] 工具在 DSH 工具列表中可见，描述明确说明只读边界。
- [ ] 单元测试覆盖四个 action、无会话、超时、过滤、截断和清理。

## Blocked by

- [0003](0003-uart-bridge-log-stream.md)
- [0007](0007-bounded-buffer-and-controls.md)
- [0008](0008-esp-idf-parser-and-filters.md)

## Implementation status

Implemented. Host registers the read-only `serial_log` tool with ports/tail/search/wait, bounded output, ESP-IDF parsing, wait timeout/abort cleanup, and no-session guidance; the Client adds `getAiSummary` and Copy AI summary. `npm test` passes 162/162. See [verification](../docs/VERIFICATION-0012.md). Live Agent tool execution and visual summary copy remain for user acceptance.

