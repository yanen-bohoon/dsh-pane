# Verification — Issue 0032

- **Issue:** [0032 — serial_watch：串口输出流上的长期后台订阅](../issues/0032-serial-watch.md)
- **Date:** 2026-12-07
- **Environment:** DSH Desktop, Windows 10/11 x64, Node.js v24.15.0

## Automated checks

`npm test` passed **592/592**：

- `test/serial-watch-service.test.mjs`（14 条）：
  - `create` 立即返回 `watchId` / `watching`；匹配后内部 `wait` 结算并返回原文。
  - regex 匹配；非法 regex 返回 `watch/invalid-pattern`。
  - `timeoutMs` 到点进入 `timeout`；默认 6 小时；0 与超过 7 天返回 `watch/invalid-timeout`。
  - `cooldownMs` 抑制窗口内重复匹配；`maxMatches` 达成后进入 `matched`。
  - 每 serial session 只能有一个 active watch（`watch/session-busy`）。
  - 每 DSH 会话最多 4 个 active watch（`watch/dsh-session-limit`）。
  - 会话关闭只取消该会话的 watch，其他会话保留。
  - 内部 `wait` 上限 60 秒；未知 `watchId` 返回 `watch/not-found`。
  - 工具 schema 不包含 `wait`，调用 `action=wait` 返回 `watch/invalid-action`。
- `test/serial-watch-notify.test.mjs`（3 条）：followup 消息形状（`role:'user'`、`content:[{type:'text'}]`、
  `source:{kind:'user'}`、`id`）、timeout 文案、缺 session/agent 时 no-op。
- `test/session-tool.test.mjs`：`open` 可同时打开 COM18 与 COM19；`close(sessionId)` 只关指定会话。
- `test/serial-service.test.mjs`：`onLine` 只转发 `data` 帧（`snapshot` 不重放），`onSessionEnd` 在 `close()` 触发。

## Phase B — DSH follow-up

- 插件 `inject` 增加 `agents`；`AgentRegistry` 的服务名确认为 `agents`，`get(id)` 返回 live Agent。
- `notify` 通过 `ctx.agents.get(dshSessionId).followup(message)` 通知；消息形状与 `createUserMessage`
  一致（`role:'user'`、`content:[{type:'text'}]`、`source:{kind:'user'}`、`id`）。
- `dshSessionId` 来源：`exec.dshSessionId` → `exec.sessionId` → 工具参数 `dshSessionId`。

## Real environment

**已实测（用户执行，2026-12-07）**：显式传 `dshSessionId` 时，timeout followup 成功——
会话收到 `[IO Workbench serial-log-3] watch timeout after 3000ms; last: (none)`。
这证明 notifier 与 `Agent.followup` 链路可用。

**发现的缺陷（已修复）**：DSH 0.2.2 的 `ToolRunContext` 没有 `dshSessionId` / `sessionId` 字段，
原先只从这两个字段取值，导致普通 `create` 返回 `dshSessionId: null`，`notify:"followup"` 不会自动通知。
现改为优先取 `exec.agent.id`（其次 `exec.agent.session.header.id`、`exec.agent.session.id`），
再回退到 `exec.dshSessionId` / `exec.sessionId` / `args.dshSessionId`；并让 `notify` 在有 `dshSessionId`
时默认 `followup`。

**待复测**：重载插件后在新会话里执行不传 `dshSessionId` 的 `create`，确认返回的 `dshSessionId`
等于当前 DSH 会话 ID，并在 `RX_PKT` 到达时收到自动 followup。

COM18 的实时流中确认存在 `RX_PKT`：`serial_log search` 找到 3 条，例如

```text
I (827619) RX_KEEPALIVE: RX_PKT type=0x30 base=0x0001 msg=0 idx=0/1 len=138 crc=OK
data="{\"d\":\"TEV-A1\",\"c\":3,\"ok\":1,...}"
```

约每 300 秒一条，`crc=OK`。

**live followup 尚未验证**：COM18 已被运行中的插件会话 `serial-log-1` 占用，独立进程无法二次打开；
且本次 `plugin_manager` 安装/升级被拒绝（danger-full-access 未获批），运行中的插件仍是旧版本，
没有 `serial_watch` 工具可调用。需要在更新插件后复测。

复测步骤：

1. 安装/更新本目录的 bundle 并重载插件。
2. `serial_session action=open portPath=COM18 baudRate=115200`
3. `serial_watch action=create sessionId=<id> pattern="RX_PKT" timeoutMs=600000 notify="followup"`
4. 结束本轮，等待约 5 分钟（`RX_PKT` 约每 300 秒一条）。
5. 确认当前 DSH 会话收到 `[IO Workbench <sessionId>] RX_PKT ...` 用户消息。

## DSH activation

纯 Host 半新增模块；无 manifest、路由或权限变化。工具在插件重载后出现在工具列表。

## Human observation guarantee

不适用：watch 只读行流，不打开、不关闭、不写入串口；人类面板与 `serial_log` 仍读同一缓冲区。

## Behaviour preserved

- `serial_log` / `serial_flash` / `ssh_terminal` 的行为与错误码不变。
- `serial_session.open` 由「单 active」改为「多 active」；`close` 不传 `sessionId` 时仍关闭最近的会话，
  传 `sessionId` 时定向关闭。
- 行事件是旁路订阅，不影响 `stream.js` 的 WebSocket 扇出。

## Caveats

- `followup` 未在真实 DSH 会话验证（见「Real environment」的复测步骤）。
- `watch` 记录在取消/完成后仍保留在 `list` 中（便于查询结果），插件卸载时统一清理。
- 同串口多条件请用 `pattern: "RX_PKT|ERROR|TEV"` 合并，不要为同一串口创建多个 watch。
