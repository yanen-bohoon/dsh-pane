# 0032 — serial_watch：串口输出流上的长期后台订阅

- **Parent:** [PRD](../PRD.md)
- **Type:** AFK
- **Triage:** ready-for-agent

## What to build

`serial_watch` 是**串口输出流上的长期后台订阅**，不是让 Agent 阻塞读取串口的接口。Agent 的用法是：

```text
serial_session.action=open port=COM18
serial_watch.action=create sessionId=serial-log-5 pattern="RX_PKT" timeoutMs=21600000
→ 立即返回 watchId，本轮结束
→ 匹配或超时后，插件通过 ctx.agents.get(dshSessionId).followup() 唤醒创建 watch 的 DSH 会话
```

实现要点：

- `SerialLogService.onLine` / `onSessionEnd`：行级事件只转发 `frame.type === 'data'`，**忽略 `snapshot`**，
  避免重放历史；会话关闭或插件卸载时触发 session-end。
- `SerialWatchService`：`create` / `cancel` / `list`。
  - `pattern` + `matchMode: substring | regex`
  - `timeoutMs` 是 **watch 生命周期**：默认约 6 小时（21600000），最大 7 天（604800000），
    **拒绝 0、负数与永久 watch**
  - `maxMatches` / `cooldownMs` 控制重复匹配与通知节流
  - 超时只发一次 `timeout`，不伪装成匹配
  - 串口关闭、会话结束或插件卸载时自动取消
  - **每个串口会话只允许一个 active watch**，重复创建返回 `watch/session-busy`
  - `notify: 'followup'` 通过 `ctx.agents.get(dshSessionId).followup(message)` 发送可回放通知
  - `dshSessionId` 解析顺序：`exec.agent.id` → `exec.agent.session.header.id` →
    `exec.agent.session.id` → `exec.dshSessionId` → `exec.sessionId` → 工具参数 `dshSessionId`
  - `notify` 默认：**有 `dshSessionId` 时默认 `followup`**，只有显式传 `none` 才关闭
- `serial_watch` 工具：`action: create | cancel | list`。
  - `create` 必须立即返回 `watchId` 与 `state: "watching"`
  - **不向 Agent 暴露 `wait`**；内部 `wait` 仅供测试，强制有界（`waitTimeoutMs` 最大 60 秒）
- **多串口会话**：`serial_session.open` 不再限制单 active，允许同时打开多个串口（如 COM18 + COM19）。
  `close` 支持按 `sessionId` 关闭指定会话；watch 全部按 `sessionId` 绑定，关闭某个串口只取消该串口的
  watch，其余不受影响。间歇设备（COM19）掉线重连时 watch 保留。
- **配额**：每个 serial session 最多一个 active watch；每个 DSH 会话最多 4 个 active watch
  （同一 DSH 会话可同时 watch COM18 与 COM19）。同一串口需要多个条件时，用
  `pattern: "RX_PKT|ERROR|TEV"` 合并。

复杂二进制解析、CRC、多条件状态机和统计不放进本切片，仍由脚本或专用工具负责。

## 明确不在本切片

- **SSH 终端 watch**：同一套服务后续可复用于 `ssh_terminal`。
- 真正的操作系统虚拟 COM 驱动（com0com 类方案）不在范围内。

## Acceptance criteria

- [ ] `onLine` 只转发 `data` 帧，`snapshot` 的历史行不重复通知。
- [ ] `create` 立即返回，不阻塞调用方。
- [ ] substring 与 regex 都能匹配；非法 regex 返回 `watch/invalid-pattern`。
- [ ] `timeoutMs` 默认 6 小时、上限 7 天；0 与超限返回 `watch/invalid-timeout`。
- [ ] 同一串口会话已有 active watch 时，再创建返回 `watch/session-busy`。
- [ ] 同一 DSH 会话最多 4 个 active watch；第 5 个返回 `watch/dsh-session-limit`。
- [ ] `serial_session.open` 允许同时打开多个串口；`close` 可按 `sessionId` 关闭指定会话。
- [ ] 关闭 COM18 只取消 COM18 的 watch，COM19 的 watch 继续有效。
- [ ] `cooldownMs` 抑制窗口内的重复匹配。
- [ ] `maxMatches` 达成后 watch 进入 `matched` 并停止匹配。
- [ ] 会话关闭时该会话的 watch 自动 cancel，其他会话不受影响。
- [ ] 工具只暴露 `create` / `cancel` / `list`；`wait` 不在工具 schema 内。
- [ ] 内部 `wait` 有界，`waitTimeoutMs` 最大 60 秒。
- [ ] `notify: 'followup'` 通过 `ctx.agents.get(dshSessionId).followup()` 通知创建 watch 的会话。
- [ ] 不传 `dshSessionId` 的 `create` 从 `exec.agent.id` 取到当前 DSH 会话；返回值中的 `dshSessionId` 等于当前会话 ID。
- [ ] `notify` 未指定时，有 `dshSessionId` 默认 `followup`。
- [ ] 用 COM18 的 `RX_PKT` 做一次真实会话验证，确认 followup 能唤醒创建 watch 的会话。
- [ ] `npm test` 全绿。

## Blocked by

- [0012](0012-ai-serial-log-tools.md)

## Implementation status

已实现。新增 `host/serial-watch-service.js`、`host/serial-watch-tool.js`；`SerialLogService` 增加
`onLine` / `onSessionEnd`；插件 `inject` 增加 `agents`，`notify` 通过
`ctx.agents.get(dshSessionId).followup()` 发送消息（message 形状与 `createUserMessage` 一致）。
工具只有 `create` / `cancel` / `list`；内部 `wait` 上限 60 秒；`timeoutMs` 默认 6 小时、最大 7 天；
每 serial session 一个 active watch、每 DSH 会话最多 4 个；`serial_session.open` 支持多 active，
`close` 可按 `sessionId` 定向关闭。`npm test` 589/589 通过。COM18 真实会话验证见
[verification](../docs/VERIFICATION-0032.md)。
