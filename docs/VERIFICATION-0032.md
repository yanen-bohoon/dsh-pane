# Verification — Issue 0032

- **Issue:** [0032 — 串口操作代理：本地 CLI/JSON-RPC](../issues/0032-serial-watch.md)
- **Date:** 2026-12-07
- **Environment:** DSH Desktop, Windows 10/11 x64, Node.js v24.15.0

## Automated checks

`npm test` passed **580/580**：

- `test/serial-cli-bridge.test.mjs`（4 条）：
  - 无 token 的 `/rpc` 返回 401。
  - `open` / `read` / `write` / `close` 全部经 bridge 转发到 `SerialLogService`。
  - 同一 session 的两个 `/stream` 读者都收到同一行匹配。
  - `status` 列出所有已打开会话（COM18 + COM19）。
- `test/serial-service.test.mjs`：新增 `SerialLogService.write` 并发写串行化用例
  （`start:A → end:A → start:B → end:B`）。
- `test/session-tool.test.mjs`：`serial_session.open` 可同时打开 COM18/COM19，`close(sessionId)` 只关指定会话。
- `test/manifest.test.mjs` / `test/host-rpc.test.mjs`：Host 插件只注入 `connection` / `webServer` / `credentials`，
  不再注入 `agents`；`serial_watch` 工具已移除。

## Architecture

```text
Agent 脚本 (pwsh / node)
  → scripts/serial-cli.mjs
    → 读取 %TEMP%/dsh-serial-log-cli.json { url, token }
      → POST /rpc  { action: open|close|read|write|status|flash }
      → GET  /stream?sessionId&pattern&timeoutMs  (NDJSON: ready / match / done / timeout)
        → host/serial-cli-bridge.js
          → SerialLogService（独占 COM18/COM19 与全部 session）
```

- 插件不注入 `agents`，不调用 `followup`，不产生聊天通知。
- `tail` 只订阅行流，任务退出不会关闭 session。
- 每个 session 的 `write` 由 `SerialLogService` 内部队列串行化。

## Real environment

**尚未执行真机验收**：本地桥需要插件重载后才会监听端口并写发现文件；本次会话中
`plugin_manager install_bundle` 返回 `already-installed`，Host 代码不会热更新，无法在当前进程内启动桥。

验收步骤（重载插件后）：

1. 重载插件；确认 `%TEMP%/dsh-serial-log-cli.json` 存在。
2. 后台任务：
   ```powershell
   node scripts/serial-cli.mjs tail --session serial-log-1 --pattern RX_PKT --timeout 600000
   ```
   以 DSH `pwsh` 后台 job 启动。
3. 等待 `RX_PKT`（约每 300 秒一条），CLI 命中后输出该行并退出（exit 0）。
4. 确认收到 DSH job settled 通知，且插件面板/会话没有出现任何聊天通知。
5. 另开 COM19（`--presence-policy intermittent --stable-id ...`），两个 `tail` 并行。
6. 同一 session 同时起两个 `tail`，确认都收到同一行。
7. 并发两次 `write`，确认串行（可用脚本打印时间戳/字节顺序）。

## DSH activation

纯 Host 半新增模块；无 manifest、路由或权限变化。CLI 桥监听 `127.0.0.1` 随机端口，token 只写入当前用户的
临时目录。

## Human observation guarantee

不适用：CLI 只读行流与写串口，人类面板仍读同一 `SerialLogService` 缓冲区。

## Behaviour preserved

- `serial_log` / `serial_session` / `serial_flash` / `ssh_terminal` 行为不变。
- `serial_session.open` 支持多 active；`close` 可按 `sessionId` 定向关闭。
- `serial_watch` 及其通知链路已完全删除。

## Caveats

- 真机后台任务验收未执行（需先重载插件）。
- CLI 发现文件在插件卸载时删除；若进程异常退出，残留文件会被下一次启动覆盖。
- `flash` 动作复用 `createSerialFlashTool` 的默认依赖；CLI 只做透传，参数形状与 `serial_flash` 一致。
