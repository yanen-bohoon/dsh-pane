# Verification — Issue 0032

- **Issue:** [0032 — 串口操作代理：本地 CLI/JSON-RPC](../issues/0032-serial-watch.md)
- **Date:** 2026-12-07
- **Environment:** DSH Desktop, Windows 10/11 x64, Node.js v24.15.0

## Automated checks

`npm test` passed **584/584**：

- `test/serial-cli-args.test.mjs`（2 条）：`tail` 不传 `--timeout` 默认 6 小时；`0`/负数/非数字/超过 7 天全部抛错。
- `test/serial-cli-bridge.test.mjs`（6 条）：
  - 无 token 的 `/rpc` 返回 401。
  - `open` / `read` / `write` / `close` 全部经 bridge 转发到 `SerialLogService`。
  - 同一 session 的两个 `/stream` 读者都收到同一行匹配。
  - `status` 列出所有已打开会话（COM18 + COM19）。
  - `/stream` 拒绝 `timeoutMs=0`、负数与超过 7 天（`cli/invalid-timeout`）。
  - `stripAnsi` 去掉终端颜色码。
- `test/serial-service.test.mjs`：`SerialLogService.write` 并发写串行化用例
  （`start:A → end:A → start:B → end:B`）。
- `test/session-tool.test.mjs`：`serial_session.open` 可同时打开 COM18/COM19，`close(sessionId)` 只关指定会话。
- `test/manifest.test.mjs` / `test/host-rpc.test.mjs`：Host 插件只注入 `connection` / `webServer` / `credentials`，
  不再注入 `agents`；`serial_watch` 工具已移除。

测试隔离：`serial-cli-bridge.test.mjs` 的 `boot()` 使用每例独立的 `dsh-serial-log-cli-test-<uuid>.json`；
`host-rpc.test.mjs` / `ssh-tool.test.mjs` 调用 `apply()` 前把 `DSH_SERIAL_CLI_DISCOVERY_FILE` 指向
`dsh-serial-log-cli-test-<pid>-*.json`，退出时删除。实测 `npm test` 前后运行中插件的
`%TEMP%/dsh-serial-log-cli.json` SHA256 不变。

CLI 的 `tail` 强制有界：不传 `--timeout` 默认 **6 小时**，上限 **7 天**，`0`/负数/超限直接报错退出。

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

**已通过（用户实测，2026-12-07）**：

- `npm test` 580/580（本轮修复前）→ 本轮修复后 582/582。
- `serial_watch` 已删除，调用返回 `unknown tool "serial_watch"`；`index.js` 不再注入 `agents`。
- 插件重载后 `%TEMP%\dsh-serial-log-cli.json` 正常生成，`serial-cli status` 能读到插件 session。
- `serial-cli open --port COM18 --baud 115200` → `serial-log-1`；`read` 返回 `RX_ALIVE`。
- `serial-cli tail --session serial-log-1 --pattern RX_ALIVE --timeout 15000 --max 1` 命中后打印一行并 `exit 0`。
- 用 DSH `pwsh` 后台 job 执行上述 CLI：任务正常结束，收到
  `background job ... finished [status: completed, exit code: 0]`，输出 `RX_ALIVE n=1029 ...`；
  插件本身没有产生聊天通知。
- COM19 已通过 CLI 打开为 `waiting-device`，`RX_PKT` 后台 watch 仍在等发送端下一次唤醒。

**仍待确认**：

- COM19 掉线重连后 `tail` 是否继续（发送端下一次唤醒后确认）。
- `write` 与 `flash` 只有单元测试覆盖，未做真机验收。
- 同一端口两个 `tail` 并行、并发 `write` 串行在真机上未复测（单测已覆盖）。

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

- CLI `tail`/`read` 输出已去 ANSI；`write`/`flash` 的真机验收仍待补。
- CLI 发现文件在插件卸载时删除；若进程异常退出，残留文件会被下一次启动覆盖。
- `flash` 动作复用 `createSerialFlashTool` 的默认依赖；CLI 只做透传，参数形状与 `serial_flash` 一致。
