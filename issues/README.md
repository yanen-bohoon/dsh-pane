# IO Workbench — Issue Index

Parent plan: [PRD](../PRD.md)

Issues 0001–0013 are implemented; **0011** (HITL hardware acceptance) is complete as of 2026-12-07: Windows 10/11, ESP32-S3 UART bridge and native USB, CP2102, CH340, USB Hub, themes, locale, copy-log and hot-plug/reset/deep-sleep all pass; 921600, the 10-minute wall-clock soak and driver-missing error state are deferred by the user. ESP32-C3, ESP32-S2 and FTDI were removed from the acceptance matrix. **0011 now also carries SSH acceptance**: the agent `ssh_terminal` scope (T0–T13) passed on 2026-12-05 against a Mac production host and a VPS; all 10 human-UI checks pass (2026-12-07); copy/paste now uses selection-copy and right-click paste instead of Ctrl+Shift+C/V. **0014** is the SSH terminal-interaction PRD with slices **0015–0024**, all implemented. **0025** is the SSH profile/managed-key lifecycle PRD and supersedes 0021's host-key-change policy; its implementation **0026** (key/profile store) and **0027** (bootstrap/integration) is complete. **0028** deepens the flash path: `SerialLogService.withFlashSuspended` now owns the suspend/resume protocol, removing two hand-written copies from `flash-tool.js`. **0029** makes `host/esp-log.js` the single ESP-IDF parser, generated into `client.js` with a drift test. **0030** splits the Client state layer into `client-src/` sources generated into `client.js`: all six state classes (viewport, stores, `SerialLogModel`, `SshTerminalModel`) now live in real modules with direct-import tests. **0031** makes `host/terminal-keys.js` the single key table, generated into `client.js`. **0032** turns the plugin into a **serial operation proxy**: COM18/COM19 and every session stay inside the Host, `host/serial-cli-bridge.js` exposes a token-guarded localhost JSON-RPC endpoint, and `scripts/serial-cli.mjs` gives Agent-written background scripts `status/open/close/read/write/tail/flash` without ever opening a COM port. `serial_watch` and the agents/followup notification path were removed; DSH jobs own task notification. `serial_session.open` allows multiple active sessions and per-session writes are serialised. `npm test` passes 587/587. **0033** adds `serial_session write` so the Agent can send text/hex through an existing serial session (never opening a port) and fixes the worker write acknowledgement that hung on ESP32 USB CDC. **0034** makes the generated-region seam one-way: five symbols that generated regions used to read from the hand-written half (`normalizeSource`, `splitFilterTerms`, `approvalExpiryMs`, `SESSION_STATE_SET`, `LAYOUTS`) now live in `client-src/`, theme detection is a single `client-src/lib/theme.js`, and `scripts/build-client.mjs` fails the build on a duplicate factory-scope declaration or a generated region reading the hand-written half. `model-constants-early.js` is gone; `npm test` passes 601/601. **0036** deletes the panel approval machinery end to end: the Host-side `requestApproval`/`resolveApproval` and its pending-token map, the `approval` and `approval-resolved` frames, the `flash/approval` RPC route, and the Client banner with its allow/reject buttons. It had never been used by a product path. `npm test` passes 626/626.

| # | Issue | Type | Blocked by |
|---|---|---|---|
| 0001 | [DSH 插件壳（入口已迁移到右侧栏）](0001-plugin-shell.md) | AFK | — |
| 0002 | [端口发现与分类列表](0002-port-catalog.md) | AFK | 0001 |
| 0003 | [USB-UART 桥连接与原始日志流](0003-uart-bridge-log-stream.md) | AFK | 0002 |
| 0004 | [ESP32 原生 USB 连接](0004-native-usb.md) | AFK | 0002, 0003 |
| 0005 | [自动重连与连接状态机](0005-auto-reconnect.md) | AFK | 0003, 0004 |
| 0006 | [错误诊断与恢复](0006-error-diagnostics.md) | AFK | 0003, 0004, 0005 |
| 0007 | [有界日志缓冲、会话控制与性能护栏](0007-bounded-buffer-and-controls.md) | AFK | 0003, 0004 |
| 0008 | [ESP-IDF 解析、过滤、搜索与复制](0008-esp-idf-parser-and-filters.md) | AFK | 0003, 0007 |
| 0009 | [设置持久化](0009-settings-persistence.md) | AFK | 0001, 0003, 0007 |
| 0010 | [主题、本地化与键盘操作](0010-theme-locale-shortcuts.md) | AFK | 0001, 0003, 0007 |
| 0011 | [真实硬件验收与发布](0011-hardware-acceptance.md) | HITL | 0001–0010, 0012, 0013 |
| 0012 | [AI 串口日志工具与人类可复核摘要](0012-ai-serial-log-tools.md) | AFK | 0003, 0007, 0008 |
| 0013 | [AI 固件探测、烧录计划与受控烧录](0013-ai-flash-tool.md) | AFK | 0003, 0012 |
| 0014 | [SSH 终端交互升级（真实 PTY + xterm.js + AI 屏幕操作）](0014-ssh-terminal-interaction.md) | AFK | 0012 |
| 0015 | [SSH 终端核心：真实 PTY + xterm.js 回显](0015-ssh-terminal-core.md) | AFK | — |
| 0016 | [终端视口：resize、滚动、搜索、复制粘贴](0016-terminal-viewport.md) | AFK | 0015 |
| 0017 | [AI 屏幕快照：headless 屏幕镜像与 snapshot/read](0017-ai-terminal-screen.md) | AFK | 0015 |
| 0018 | [AI 文本与按键：type/keys（含 Tab 补全）](0018-ai-terminal-keys.md) | AFK | 0017 |
| 0019 | [AI 等待与命令执行：wait/exec](0019-ai-terminal-wait-exec.md) | AFK | 0018 |
| 0020 | [人类与 AI 共享输入：所有权、队列与可见性](0020-terminal-input-arbiter.md) | AFK | 0015, 0018 |
| 0021 | [SSH 认证交互（host key 策略见 0025）](0021-ssh-host-key-auth.md) | AFK | 0015 |
| 0022 | [终端断线重连与屏幕恢复](0022-terminal-reconnect.md) | AFK | 0017 |
| 0023 | [兼容与发布：旧 ssh_terminal + feature flag](0023-terminal-compat-rollout.md) | AFK | 0015, 0017, 0020 |
| 0024 | [终端性能与背压：raw ring buffer、慢客户端、多会话](0024-terminal-performance.md) | AFK | 0015 |
| 0025 | [SSH 配置档案与托管密钥生命周期（PRD）](0025-ssh-key-lifecycle.md) | AFK | 0015, 0021 |
| 0026 | [SSH 密钥与配置档案存储（深模块）](0026-ssh-key-store.md) | AFK | — |
| 0027 | [SSH 首次连接引导与托管密钥集成](0027-ssh-key-lifecycle-integration.md) | AFK | 0015, 0021, 0026 |
| 0028 | [烧录窗口：把 suspend/resume 协议收进门面](0028-flash-window-module.md) | AFK | 0013 |
| 0029 | [ESP-IDF 解析单一源：Host 与 Client 共用一份实现](0029-esp-log-single-source.md) | AFK | 0008 |
| 0030 | [Client 状态层拆分（S1：管线 + SshTerminalViewport）](0030-client-state-module-seam.md) | AFK | — |
| 0031 | [按键编码单一源：Host 与 Client 共用一张键表](0031-terminal-keys-single-source.md) | AFK | — |
| 0032 | [串口操作代理：本地 CLI/JSON-RPC](0032-serial-watch.md) | AFK | 0012 |
| 0033 | [串口 Agent 写入：serial_session write](0033-serial-agent-write.md) | AFK | 0012 |
| 0034 | [生成区接缝：单向依赖与可执行的守卫](0034-generated-region-seam.md) | AFK | — |
| 0036 | [删除面板审批机制](0036-remove-approval.md) | AFK | — |

## Dependency order

```text
0001
  └─ 0002
       └─ 0003
            ├─ 0004
            │    └─ 0005
            │         └─ 0006
            └─ 0007
                 ├─ 0008
                 ├─ 0009
                 └─ 0010
                       └─ 0012
                            ├─ 0013
                            │    └─ 0028
                            └─ 0014
                                 ├─ 0015
                                 │    ├─ 0016
                                 │    ├─ 0017
                                 │    │    ├─ 0018
                                 │    │    │    └─ 0019
                                 │    │    ├─ 0022
                                 │    │    └─ 0023
                                 │    ├─ 0020
                                 │    ├─ 0021
                                 │    │    └─ 0025
                                 │    └─ 0024

0011 (HITL; also needs 0004–0010)

0025 (PRD)
  ├─ 0026 (can start before 0015)
  └─ 0027 (needs 0015, 0021, 0026)

0029 (needs 0008)

0030 (Client state layer; independent)

0031 (terminal key table; independent)

0032 (serial CLI proxy; needs 0012)

0034 (generated-region seam; independent)
```

## Parallelization

- **0015** is the hard gate for every SSH terminal slice; do not start 0025 integration before it.
- After 0015: **0016, 0017, 0024** can run in parallel with 0025's `SshKeyStore` / `SshProfileStore` work.
- **0018 → 0019** and **0018 → 0020** are serial within their own chain.
- **0021** is authentication-only after 0025's policy split; do not run 0021 and 0025 in parallel on host-key code. Finish 0021's auth path first, or merge that scope into 0025.
- **0023** should run after 0025's `ssh_terminal` schema change; both touch the legacy compatibility surface.
- **0011** hardware acceptance is independent of 0025 and can run in parallel.
- **0028** rewrites the flash path in `flash-tool.js` and `serial-service.js`. Land it before any other slice that touches the flash or active-session surface, so two suspend/resume protocols are never in flight.
- **0029** touches `host/esp-log.js`, the generated block in `client.js`, and `scripts/sync-esp-log.mjs`. Any change to ESP-IDF parsing goes through it first; rerun `node scripts/sync-esp-log.mjs` after editing the Host parser.
- **0030** moves Client state classes into `client-src/`. Edit the source modules, never the generated regions in `client.js`, and rerun `node scripts/build-client.mjs`. S2 (the three stores and `SerialLogModel`) continues on the same pipeline and must land before any other work touches those classes.
- **0031** makes `host/terminal-keys.js` the only key table. Edit it there, rerun `node scripts/build-client.mjs`, and keep `keysToBytes` (Buffer-specific) in `ssh-tool.js`.
- **0032** adds `host/serial-cli-bridge.js` and `scripts/serial-cli.mjs`. The bridge owns the localhost endpoint and token file; scripts must go through it instead of opening a COM port. `serial_watch` no longer exists — background scripts tail the stream themselves and DSH jobs handle notification.
- **0034** makes the `client-src/` → `client.js` seam one-way. A generated region may not read a symbol that only the hand-written half declares, and no factory-scope name may be declared twice; `node scripts/build-client.mjs` and `test/client-src-drift.test.mjs` both enforce it. Put shared helpers in `client-src/lib/`, not in `client.js`. Any slice that touches `client-src/` or the bundle's generated regions should land after this one.

## Notes

- Each issue is a vertical slice: it must include the Host/Remote path, Client UI, and tests needed to demonstrate its behavior.
- No external issue tracker is configured; this directory is the local tracker of record.
- Do not write serial logs into the DSH Session log. The plugin keeps its own bounded buffer and optional local files.
