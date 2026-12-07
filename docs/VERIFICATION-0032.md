# Verification — Issue 0032

- **Issue:** [0032 — serial_watch：可持续的串口模式监视（阶段 A）](../issues/0032-serial-watch.md)
- **Date:** 2026-12-07
- **Environment:** DSH Desktop, Windows 10/11 x64, Node.js v24.15.0

## Automated checks

`npm test` passed 582/582（此前 574），新增 9 条：

- `test/serial-watch-service.test.mjs`（8 条）：
  - `create` 立即返回 `watchId` / `watching`；匹配后 `wait` 结算并返回原文。
  - regex 匹配；非法 regex 返回 `watch/invalid-pattern`。
  - `timeoutMs` 到点进入 `timeout`。
  - `cooldownMs` 抑制窗口内重复匹配（两行只计一次，冷却后可再计）。
  - `maxMatches` 达成后进入 `matched`。
  - 会话关闭只取消该会话的 watch，其他会话保留。
  - 未知 `watchId` 返回 `watch/not-found`。
- `test/serial-service.test.mjs`（1 条）：`onLine` 只转发 `data` 帧（`snapshot` 中的历史行不重放），
  `onSessionEnd` 在 `close()` 时触发。

`serial_watch` 工具层：`create/cancel/list/wait` 的入参校验与错误码映射由 `serial-watch-tool.js` 完成，
工具注册复用现有 `ctx.inject(['tools'])` 模式。

## Real environment

未接真实串口做人工验证；行事件来自 `SerialSession.subscribe` 的 `data` 帧，已在单测中用假会话覆盖。

## DSH activation

纯 Host 半新增模块；无 manifest、路由或权限变化。工具在插件重载后出现在工具列表。

## Human observation guarantee

不适用：watch 只读行流，不打开、不关闭、不写入串口；人类面板与 `serial_log` 仍读同一缓冲区。

## Behaviour preserved

- `serial_log` / `serial_session` / `serial_flash` / `ssh_terminal` 的行为与错误码不变。
- 行事件是新加的旁路订阅，不影响既有 `stream.js` 的 WebSocket 扇出。

## Caveats

- **阶段 B 未做**：`notify: 'followup'` 目前只把事件交给注入的 `notify` 回调；插件还未接入
  `Agent.followup`。在阶段 B 完成前，agent 应使用 `serial_watch action=wait` 长轮询。
- `watch` 记录在取消/完成后仍保留在 `list` 中（便于查询结果），插件卸载时统一清理。
