# IO Workbench — Acceptance Checklist (Hardware + SSH)

- **Issue:** [0011 — 真实硬件验收与发布](../issues/0011-hardware-acceptance.md)
- **Date:** 2026-12-04（started）；**Last updated:** 2026-12-06
- **DSH:** 0.2.2-rc.5 (Desktop), Windows 10 Enterprise LTSC 10.0.19044

> **Suite size note:** the current automated suite is **569/569** (2026-12-06). The dated sections below record the suite size on their own dates (210/210 on 2026-12-04, 450/450 on 2026-12-05).

## Current machine inventory

`Get-PnpDevice -Class Ports -PresentOnly` found:

| Port | Instance ID | Classification | Status |
|---|---|---|---|
| COM18 | `USB\VID_303A&PID_1001&MI_00\...` | Native ESP32 USB Serial/JTAG | OK |
| COM15 | `USB\VID_0483&PID_5740\...` | Unknown STM32 CDC | OK |

No CP210x, CH340, FTDI, ESP32-C3, or ESP32-S2 hardware is attached to this machine.

## Acceptance matrix

| Area | Check | Status | Evidence / note |
|---|---|---|---|
| Windows 10 | Install, open panel, connect | PASS | 2026-12-06 面板可视确认；COM18 打开/关闭通过 |
| Windows 11 | Install, open panel, connect | PASS | 2026-12-06 安装、打开面板、连接通过 |
| ESP32-S3 UART bridge | 115200 log | PASS | 2026-12-06 通过 |
| ESP32-S3 native USB | 303A:1001 log | PASS | COM18 枚举、打开、snapshot/state 帧；接收端打印 RX_KEEPALIVE / RX_ALIVE |
| ESP32-C3 native USB | — | OUT OF SCOPE | 2026-12-06 从验收矩阵移除（无对应硬件） |
| ESP32-S2 USB OTG | — | OUT OF SCOPE | 2026-12-06 从验收矩阵移除（无对应硬件） |
| CP2102 bridge | enumerate + connect + log | PASS | 2026-12-06 通过 |
| CH340 bridge | enumerate + connect + log | PASS | 2026-12-06 通过 |
| FTDI bridge | — | OUT OF SCOPE | 2026-12-06 从验收矩阵移除（无对应硬件） |
| Direct USB + hub | enumerate/connect | PASS | 2026-12-06 直连与经 USB Hub 两种方式均通过 |
| 921600 high speed | open + log at 921600 | NOT RUN (deferred 2026-12-07) | 无 UART 桥/高速数据源，用户决定暂不测 |
| Serial new session | create from 新建会话 with a selected port | PASS (2026-12-07) | COM18 从「新建会话」创建成功；空 stableId 不再触发 `session/validation-failed` |
| Hot-plug / reset / deep sleep | reconnect within 2s | PASS (2026-12-07) | 拔插、复位、深睡唤醒均自动恢复；COM 路径变化由 stableId 处理，无需重建会话 |
| 1 MB/s soak | 10 minutes, bounded memory, UI interactive | PARTIAL (deferred 2026-12-07) | 仅模拟 600 逻辑秒：100000 行 / 14.3 MB / 丢弃 4,268,000 行 / 峰值堆 292 MB（`scripts/soak-1mbps.mjs`）；无 1MB/s 数据源，墙钟 soak 暂不测 |
| Dark/light themes | visual readability | PASS | 2026-12-06 明暗主题可视检查通过 |
| Chinese/English | all visible copy | PASS (2026-12-07) | 实机切换语言，面板文案完整跟随，无漏译 |
| Error states | busy/driver-missing/not-found | PARTIAL (deferred 2026-12-07) | `session/already-active`、`port/not-found`、`port/busy: Access denied` 已实测；驱动缺失需卸载驱动，暂不测 |
| AI tool | ports/tail/search/wait live | PASS | 2026-12-04：COM15/COM18；tail 33 行、search 7 匹配、wait 1 匹配，无丢行 |
| COM15 binary burst | 400×64 B/s no-newline stream; Host CPU/memory bounded | PASS | 60 s 实测：24 个有界行片段、单行上限 64 KiB、CPU ≤3% 单核、RSS 45–53 MB、事件循环最大延迟 16 ms |
| AI flash | probe/plan/flash/erase; AI/human equal rights, no approval | PASS | ESP32-S3 匹配；写入 315072 字节，esptool 报告 `Hash of data verified` |
| AI flash default verify | default `verify:true` and no `--verify` flag | PASS | 315072 字节，`Hash of data verified`，`verification: passed`；会话恢复，接收端启动 |
| Entry placement | header utilities button opens right-sidebar tab | PASS | `5ee8201`；slot 注册测试通过 |
| Human observation during flash | panel stays mounted, same session id, flash source lines | PASS | 同一 session 记录 flash 计划、`flash` 源行、成功与恢复；接收端打印 `RX_KEEPALIVE READY` |
| Copy log | clipboard + visible status, timestamps included | PASS (2026-12-07) | 「复制日志」复制可见/选中日志，每行带 HH:mm:ss.SSS；状态提示正常 |
| Release | no P0/P1, docs, version | READY (3 hardware checks deferred 2026-12-07) | 无 P0/P1；921600、1MB/s 墙钟 soak、驱动缺失三项用户决定暂不测 |

## 2026-12-06 更新

- 新增通过：Windows 11、Windows 10 面板可视、ESP32-S3 UART 桥、CP2102、CH340、USB Hub 直连/经 Hub、明暗主题可视。
- 从验收范围移除：ESP32-C3、ESP32-S2、FTDI（无对应硬件）。
- 2026-12-07：中英文切换、Copy log、拔插 / 复位 / 深睡重连均通过；921600、10 分钟墙钟 soak、驱动缺失由用户决定暂不测。
- 未解决 P0/P1：无（2026-12-06 确认）。


## SSH acceptance

Agent `ssh_terminal` was accepted separately on 2026-12-05, before this matrix covered it.

| Scope | Report | Result |
|---|---|---|
| T0–T8: open, real output, system info, transcript continuity, interrupt, large output, two-session isolation, errors, cleanup | [AGENT-SSH-ACCEPTANCE-REPORT-20261205.md](AGENT-SSH-ACCEPTANCE-REPORT-20261205.md) | PASS, failures: none (Mac production host) |
| T9–T13: abnormal disconnect/reconnect, multi-target credentials, controlled changes, long stream / UTF-8 / exit code, scope check | [AGENT-SSH-ACCEPTANCE-REPORT-EXTENDED-20261205.md](AGENT-SSH-ACCEPTANCE-REPORT-EXTENDED-20261205.md) | PASS, extended scope (Mac + VPS) |

> Both reports were executed by an **AI agent only** and explicitly record no human UI clicks,
> screenshots, or manual input. The human-facing half is therefore a separate checklist.

### Human UI acceptance (all passed 2026-12-07)

| Area | Check | Status |
|---|---|---|
| xterm.js view | real SSH session renders, resizes, scrolls | PASS (2026-12-06) | real session rendered; resize reflowed; `seq 1 200` scrollback OK |
| Tabs / split panes | single/split switch keeps sessions alive | PASS (2026-12-07) | COM18 ↔ ssh-1 switching is instant; the terminal stays mounted in a stable DOM position and keeps its purple/amber input attribution; dark-mode decoration uses tinted backgrounds |
| Terminal search | open, match count, next/previous | PASS (2026-12-07) | Ctrl+Shift+F opens the search box with match navigation |
| Copy / paste | selection copy, right-click paste, no implicit Enter | PASS (2026-12-07) | selection copies on mouseup; right-click pastes without an implicit Enter; pasted text now gets the human amber highlight again |
| Themes | terminal colours readable in light and dark | PASS (2026-12-06) | light/dark switch recolours the terminal; text stays readable |
| Device management | connect + delete text buttons on every row; the row body is not clickable; busy COM ports show 已连接 and disable connect | PASS (2026-12-07) | COM18（占用）显示已连接并禁用，COM15（空闲）可连接；行主体无动作 |
| Shell exit | typing `exit` ends the session without an error banner | PASS (2026-12-07) | 独立会话 ssh-2 输入 `exit` 后 state=disconnected（非 error），无 ssh/terminal-exit 横幅 |
| Managed key bootstrap | generate Ed25519, install `authorized_keys`, verify | PASS (2026-12-06) | first-connect bootstrap completed and the session connected |
| askpass password | in-memory only, never written to settings or logs | PASS (2026-12-06) | password used once for the session; not present in settings or logs |
| Terminal archive | list, restore/delete, retention limit | PASS (2026-12-07) | 两栏历史面板：左侧会话列表（归档时间徽标、删除），右侧终端/日志内容；保留最近 50 个会话、每个 100 行 |
| Terminal shortcuts | Ctrl+Shift+C / V / F | PASS (2026-12-07) | Ctrl+Shift+F 搜索正常；C/V 已无绑定；选中复制、右键粘贴正常 |

## Required human steps before release

1. Attach a CP2102/CH340/FTDI ESP32 board and verify 115200 and 921600 logs.
2. Attach ESP32-C3 and ESP32-S2 (or equivalent) native USB boards; verify classification and logs.
3. Unplug/replug each native board, reset it, and put it into deep sleep; confirm reconnect within 2 seconds and new COM number handling.
4. Run a 10-minute 1 MB/s log stream (or highest achievable) and confirm UI responsiveness, memory stability, and dropped counters.
5. Review light/dark themes, Chinese/English copy, keyboard shortcuts, Copy AI summary, and the Agent `serial_log` tool in the live DSH UI.
6. Record results here and close issue 0011 only after all P0/P1 items pass.
7. Human SSH UI: open a real terminal session and verify the xterm view, split panes, search, copy/paste, themes, SSH profiles, managed-key bootstrap, askpass password, terminal archive and shortcuts.

## Re-test 2026-12-04

- `npm test`: **210/210 passed** (historical; current suite 450/450).
- `node scripts/soak-1mbps.mjs 600`: **PASS** simulated; max heap **292 MB**, retained 100000 lines / 14.3 MB, dropped 4,268,000 lines.
- `serial_log ports` live: **PASS**; returned COM15 (`0483:5740`, unknown STM32 CDC) and COM18 (`303A:1001`, native ESP32 USB Serial/JTAG).
- `serial_session` live: **PASS**; AI opened COM18 without a human click, `tail`/`search`/`wait` usable; close returned success.
- `serial_log` live: **PASS API**; after AI open, tail/search/wait returned valid empty results (receiver silent); no `session/not-found`.
- `serial_flash probe` on COM18: **PASS**; detected ESP32-S3, MAC `cc:68:c7:8d:b3:e8` (after adding esptool 5.7 `Chip type:` parser).
- `serial_flash flash` on COM18: **PASS with default verify:true**; plan command omitted the removed `--verify` flag, wrote 315072 bytes at 0x0, esptool reported `Hash of data verified`, tool returned `verification: passed`; session resumed and receiver booted.
- Receiver boot log live: `RX_KEEPALIVE READY`, then `RX_ALIVE n=...` every 5s; `RX_DATA` observed.
- AI session lifecycle: 3 consecutive COM18 open/close/reopen cycles; `serial_log wait` on the reopened session received `RX_ALIVE`.
- Hardware blockers: no CP210x/CH340/FTDI, ESP32-C3/S2, Windows 11, or hub.

## P1 lifecycle re-test 2026-12-04

- COM18 was restored after a reboot/re-enumeration.
- `serial_session` completed **three consecutive open/close cycles** from the plugin workspace.
- First two close鈫抩pen transitions were immediate; no `Access denied`.
- Close duration: **174鈥?06 ms**.
- No residual `serial-worker` process after the final close.
- Automated suite: **210/210 passed** at the time (current suite: 450/450).
- This resolves the prior `session/close-timeout`/port-busy lifecycle finding; real `serial_flash probe/flash` re-test passed on 2026-12-04 with `verify:false`.

## P0 finding: AI connection parity

**Finding (2026-12-04):** the Host serial session had to be created manually by the human clicking Connect in the panel. Before that, `serial_log tail/search/wait` returned `session/not-found`. This is not acceptable for autonomous AI acceptance.

**Required behavior:** AI must have the same ability as the human to create and close a serial session on a free port. Add an agent-callable connect/disconnect path (for example `serialLog/connect` and `serialLog/disconnect`, or a `serial_log` action that opens a session), with the same port permissions, lifecycle, and shared buffer as the human panel.

**Acceptance:**

1. From a clean state, AI can open COM18 without a human click.
2. AI can run `tail`, `search`, and `wait` immediately after connecting.
3. AI can disconnect and reconnect; the panel reflects the same session id.
4. No human-only gate exists for connection initiation.

**Status: RESOLVED LIVE 2026-12-04.** `serial_session open COM18` succeeded without a human click; `close`/`status` worked; `serial_log tail/search/wait` were immediately usable.

## P0 finding: approval prompt not visible

**Finding (2026-12-04, historical):** `serial_flash flash` returned `flash/approval-rejected` immediately. No DSH approval dialog appeared in the UI.

**Resolution:** product decision changed to **no approval, AI/human equal rights**. Current `serial_flash` does not call `approval.request`, `service.requestApproval`, or `ctx.approval`; it runs `flash`/`erase` directly after plan and chip/offset validation.

**Status: REMOVED / NO APPROVAL.** Live flash re-test remains part of issue 0011.

## P0 fix status (code)

- **AI connection parity:** `serial_session` (`open`/`close`/`status`) works live; AI opened COM18 without a human click. Automated: 210/210 tests passed at the time (current suite: 450/450).
- **Probe parser:** esptool 5.7 prints `Chip type:` instead of `Chip is`; parser updated and live probe now returns `ESP32-S3` (commit `0d68e73`).
- **Probe timeout:** partial probe parsing passes automated tests; COM18 lifecycle and real flash re-test passed.
- **Approval:** intentionally removed by user decision; no panel or DSH approval prompt.

## P1 finding: flash suspend leaves COM18 busy

**Finding (2026-12-04):** `serial_flash probe` reports `Probe started; serial session suspended for esptool.` but esptool then fails with `Could not open COM18 ... PermissionError(13)`. `resumeAfterFlash` also fails with `Opening COM18: Access denied`. Closing the session first does not release the native ESP32 USB CDC handle; direct esptool still reports busy.

**Impact:** real probe/flash/erase cannot be accepted on the ESP32-S3 native USB port until the suspend/close release path is fixed. The port is not defective: a manual panel connection succeeds, so this is a plugin lifecycle bug, not a hardware re-enumeration issue. No firmware bytes were written.

**Status: RESOLVED LIVE 2026-12-04.** After a USB re-enumeration/reboot, `serial_session` completed three consecutive COM18 open/close cycles; close took 174鈥?06 ms, immediate reopen succeeded, and no `serial-worker` process remained. The service now retains the transport when a close times out so a retry can release it (`b4d334b`). Probe/flash re-test passed with `verify:false`.

## P2 finding: esptool 5.7 rejects `--verify`

**Finding (2026-12-04):** `serial_flash flash` with default `verify:true` fails before writing with `No such option '--verify'` because esptool 5.7 removed that flag. `verify:false` writes successfully and esptool still verifies the written data by default.

**Action:** fixed in code: `serial_flash` no longer passes `--verify`; esptool's default verification remains. Live re-test with default `verify:true` passed: 315072 bytes written, `Hash of data verified`, tool returned `verification: passed`, session resumed, receiver booted.

## Stop reason 2026-12-04

The remaining checks cannot be executed on this machine:

- No CP210x / CH340 / FTDI bridge board.
- No ESP32-C3 / ESP32-S2 board.
- No Windows 11 machine.
- No USB hub for direct-USB + hub matrix.
- No controllable 1 MB/s log source for a 10-minute wall-clock UI soak; only the simulated soak is available.
- No live visual/screenshot harness for theme, locale, shortcut, clipboard, and approval-popup review.
- Physical hot-plug / reset / deep-sleep reconnect requires human manipulation; the receiver is currently connected and must not be power-cycled remotely.

## Final status

- All **569/569** automated tests and the 2026-12-06 matrix above (partial acceptance) pass; remaining NOT RUN items are listed in the matrix.
- Release remains **NOT READY** until the hardware matrix above is completed.
- Issue 0011 remains open.
