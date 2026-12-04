# 0013 — AI 固件探测、烧录计划与受控烧录

- **Parent:** [PRD](../PRD.md)
- **Type:** AFK
- **Triage:** ready-for-agent

## What to build

为 AI 增加受人类审批控制的 `serial_flash` 工具，使用 ESP32 串口下载能力，把“看日志”和“改设备”分开：

- `probe`：调用 `esptool` 探测芯片型号、MAC、Flash 信息。
- `plan`：读取用户明确给出的固件文件，计算 SHA-256/大小，生成端口、芯片、波特率、偏移和完整参数组成的烧录计划，不执行写操作。
- `flash`：先调用 `SerialSession.suspendForFlash()` 暂停物理串口读取但保留同一 session id/缓冲/WebSocket 订阅，再通过 DSH `ctx.approval` 请求一次性人类审批；只有 allowed-once 才执行 `esptool write_flash`。esptool stdout/stderr 逐行写回同一 `LogRingBuffer`，行带 `source:'flash'`；结束后 `resumeAfterFlash()` 重新打开原端口并继续日志。
- `erase`：独立 action，单独请求人类审批后执行 `esptool erase_flash`，绝不是 `flash` 的默认副作用。
- 烧录后报告有限输出、退出码、耗时和校验结果；人类面板和 AI `serial_log` 工具始终读取同一个逻辑会话和缓冲区。
- 没有活动 Serial Log 会话时返回“请先在面板连接设备”，不自动打开新会话；不能出现 AI/esptool 单独占用 COM 口导致人类失去观察权。

工具参数和边界：

- 参数包括 `action`、`firmwarePath`、`portStableId/path`、`expectedChip`、`baudRate`、`offset`（或明确的写 flash 参数列表）、`eraseAfter`/`verify` 等。
- `firmwarePath` 必须是用户明确提供或构建产物路径；未知路径/目录/空文件拒绝。
- 不猜测 Flash 偏移；缺失或非法偏移返回 `flash/invalid-plan`。
- 期望芯片与实际探测不一致时中止，返回 `flash/chip-mismatch`。
- esptool 缺失返回 `flash/esptool-missing`，并给出安装/配置提示。
- 所有命令以参数数组传给子进程，不经过 shell 拼接；超时和取消必须终止子进程。
- 审批被拒绝/取消/不可用时绝不写 Flash，不留下打开的串口。
- 工具结果有界，不把完整 esptool 输出塞入模型上下文；保留关键错误和尾部。

## User stories

Covers 57–70.

## Acceptance criteria

- [ ] `probe` 返回芯片、MAC、Flash 信息；无 esptool 时返回明确错误。
- [ ] `plan` 返回固件哈希、大小、端口、芯片、偏移和完整命令预览，且不访问串口。
- [ ] `flash` 无审批时不执行；审批拒绝/取消/不可用时不写 Flash。
- [ ] 审批通过后 Host 在同一个逻辑会话内 `suspendForFlash()`，esptool 输出实时写回同一缓冲区（`source:'flash'`），人类面板和 AI `serial_log` 都能读到。
- [ ] `resumeAfterFlash()` 重新打开原端口并继续串口日志；人类全程保持面板观察，不出现 COM 被 AI 独占的空窗。
- [ ] AI 的 plan/start/success/failure/resume 事件以 `source:'agent'` 时间线写入同一缓冲区，人类面板和 `serial_log` 都可读。
- [ ] `SerialSession` 的 id、缓冲和 WebSocket 订阅在 suspend/resume 前后保持不变；AI 工具不能绕过 Host 另开串口/esptool 进程。
- [ ] AI 工具超时、异常或会话断开时仍执行 `resumeAfterFlash()`（finally 路径），人类看到恢复或明确错误。
- [ ] 面板在 `flashing`/`resuming` 状态保持日志视口和会话，不自动卸载、不清空已有日志。
- [ ] `erase` 必须单独审批，不能由 `flash` 隐式触发。
- [ ] 芯片不匹配、偏移非法、固件不存在、esptool 缺失、端口占用都有独立错误码。
- [ ] 烧录后自动恢复串口并抓取启动日志，失败时保留可诊断信息。
- [ ] 工具描述明确“AI 只能准备计划；每次烧录/擦除都需要人类批准；烧录输出对人类和 AI 可读”。
- [ ] 单元测试覆盖四个 action、审批拒绝/取消/不可用、suspend/resume、flash 输出写回、命令参数、错误码、超时清理。
- [ ] 不把固件内容或完整烧录日志写入 Session log；只返回有界摘要。

## Blocked by

- [0003](0003-uart-bridge-log-stream.md)
- [0012](0012-ai-serial-log-tools.md)

## Implementation status

Implemented with the revised host-owned observation model: `serial_flash` plan/probe/flash/erase, DSH one-shot approval gates, suspend/resume of the same SerialSession, esptool output and AI timeline events written to the shared buffer with `source` markers, and `finally` resume. `npm test` passes 184/184. See [verification](../docs/VERIFICATION-0013.md). esptool is not installed on this machine; real flash and live approval UI remain for issue 0011.

