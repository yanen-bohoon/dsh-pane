# 0032 — 串口操作代理：本地 CLI/JSON-RPC

- **Parent:** [PRD](../PRD.md)
- **Type:** AFK
- **Triage:** ready-for-agent

## What to build

插件不再做「通知器」，而是**串口操作代理**：COM18/COM19 和全部 session 由插件独占，Agent 写的后台脚本
通过本地 CLI/JSON-RPC 调用插件，不再自己打开 COM。

- **本地桥**：插件在 `127.0.0.1` 随机端口起 HTTP JSON-RPC，token 写入
  `%TEMP%/dsh-serial-log-cli.json`（`{ url, token }`），只允许能读到该文件的本地调用者。
- **CLI**：`scripts/serial-cli.mjs`，命令 `status / open / close / read / write / tail / flash`。
  - `open` / `close` / `read` / `write` / `status` / `flash` 全部经插件执行
  - `tail --session <id> --pattern <p> --timeout <ms>` 订阅该 session 的实时行流，命中或超时后输出并退出
- **多读者**：同一 session 可同时有多个 `tail` 订阅，行流按订阅者分发。
- **写操作串行化**：同一 session 的 `write` 由 `SerialLogService` 排队，一次只有一个写进入 transport。
- **按 `sessionId` 定向关闭**：`close` 只关闭指定会话；其他会话与其订阅不受影响。
- **间歇设备**：COM19 等 `presencePolicy=intermittent` 会话掉线重连时，session 与其订阅保留。
- **生命周期独立**：session 不归任何后台任务所有；任务退出不会关闭串口，除非显式 `close` 或所属 DSH 会话结束。
- **删除通知体系**：移除 `serial_watch`、`ctx.agents` 注入、`dshSessionId`、`notify`、`followup` 与
  `serial-watch-notify.js`；插件不产生任何聊天通知。

DSH `jobs` 负责后台任务的通知：空闲时 `followup`，忙碌时 `inject`。插件只提供 CLI 与数据流。

## 明确不在本切片

- 真正的操作系统虚拟 COM 驱动（com0com 类方案）不在范围内。
- 复杂二进制解析、CRC、多条件状态机和统计由脚本或专用工具负责。

## Acceptance criteria

- [ ] 后台 `pwsh` 任务通过 `serial-cli.mjs tail` 订阅 COM18 的 `RX_PKT`，命中后退出并收到 DSH job settled 通知。
- [ ] 整个过程中插件不产生任何聊天通知。
- [ ] COM18 与 COM19 可并行打开，两个 `tail` 各自工作。
- [ ] 同一端口可同时有多个读者，均收到同一行。
- [ ] 同一 session 的并发 `write` 串行执行。
- [ ] `tail` 不传 `--timeout` 时默认 6 小时；`0`/负数/超过 7 天直接报错，不存在无限流。
- [ ] CLI 输出统一去除 ANSI 色码。
- [ ] 无 token 的请求返回 401。
- [ ] `serial_watch` 工具与 `ctx.agents` 注入已删除，`npm test` 全绿。

## Blocked by

- [0012](0012-ai-serial-log-tools.md)

## Implementation status

已实现：`host/serial-cli-bridge.js`（本地 HTTP 桥 + token 发现文件）、`scripts/serial-cli.mjs`
（status/open/close/read/write/tail/flash）、`SerialLogService.write` 每会话写队列。已删除
`serial-watch-service.js`、`serial-watch-tool.js`、`serial-watch-notify.js` 及其测试；`index.js`
不再注入 `agents`。`tail` 默认 6 小时、上限 7 天并拒绝 0；CLI 输出统一去 ANSI；测试使用独立发现文件。
`npm test` 582/582 通过。真机链路已由用户实测通过（COM18 open/read/tail + DSH job settled），
剩余 COM19 重连与 write/flash 真机验收见 [verification](../docs/VERIFICATION-0032.md)。
