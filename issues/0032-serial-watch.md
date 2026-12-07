# 0032 — serial_watch：可持续的串口模式监视（阶段 A）

- **Parent:** [PRD](../PRD.md)
- **Type:** AFK
- **Triage:** ready-for-agent

## What to build

Agent 目前只能用 `serial_log wait` **阻塞式**等待一个模式；等待期间它无法做别的事，于是实际使用中会退化成自己写后台脚本轮询串口。本切片补一个**非阻塞**的 watch 能力：

- `SerialLogService.onLine` / `onSessionEnd`：行级事件。只转发 `frame.type === 'data'`，**忽略 `snapshot`**，避免重放历史；会话关闭或插件卸载时触发 session-end。
- `SerialWatchService`：`create` / `cancel` / `list` / `wait`。
  - `pattern` + `matchMode: substring | regex`
  - `timeoutMs`（0 = 不超时）、`maxMatches`、`cooldownMs`
  - 超时只发一次 timeout，不伪装成匹配
  - 串口会话关闭时自动 cancel
  - `notify` 是注入缝，阶段 B 用于接 DSH followup
- `serial_watch` 工具：`action: create | cancel | list | wait`。
  - `create` 立即返回 `watchId` 与 `state: "watching"`
  - `wait` 作为同步兜底：等到匹配、watch 超时或自身等待超时

## 明确不在本切片

- **阶段 B**：接入 `Agent.followup` 主动唤醒 DSH 会话。需要先核实 `ctx.agents.get(dshSessionId)`、`exec.dshSessionId` 与 `createUserMessage` 的真实 API。
- **SSH 终端 watch**：同一套服务后续可复用于 `ssh_terminal`。
- 真正的操作系统虚拟 COM 驱动（com0com 类方案）不在范围内。

## Acceptance criteria

- [ ] `onLine` 只转发 `data` 帧，`snapshot` 的历史行不重复通知。
- [ ] `create` 立即返回，不阻塞调用方。
- [ ] substring 与 regex 都能匹配；非法 regex 返回 `watch/invalid-pattern`。
- [ ] `timeoutMs` 到点产生一次 `timeout` 状态。
- [ ] `cooldownMs` 抑制窗口内的重复匹配。
- [ ] `maxMatches` 达成后 watch 进入 `matched` 并停止匹配。
- [ ] 会话关闭时该会话的 watch 自动 cancel，其他会话不受影响。
- [ ] `wait` 能在匹配、超时或自身等待超时时返回。
- [ ] `npm test` 全绿。

## Blocked by

- [0012](0012-ai-serial-log-tools.md)

## Implementation status

已实现阶段 A。新增 `host/serial-watch-service.js`、`host/serial-watch-tool.js`，`SerialLogService` 增加
`onLine` / `onSessionEnd`；`serial_watch` 工具已注册。9 条测试覆盖行事件（忽略 snapshot）、匹配、
非法 regex、超时、cooldown、maxMatches、会话关闭取消、未知 watchId。`npm test` 582/582 通过。
阶段 B（followup 通知）未做。见 [verification](../docs/VERIFICATION-0032.md)。
