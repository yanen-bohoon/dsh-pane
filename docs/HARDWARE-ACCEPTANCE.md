# IO Workbench 鈥?Hardware Acceptance Checklist

- **Issue:** [0011 鈥?鐪熷疄纭欢楠屾敹涓庡彂甯僝(../issues/0011-hardware-acceptance.md)
- **Date:** 2026-12-04锛坰tarted锛夛紱**Last updated:** 2026-12-05
- **DSH:** 0.2.2-rc.5 (Desktop), Windows 10 Enterprise LTSC 10.0.19044

> **Suite size note:** the current automated suite is **340/340** (2026-12-05). The dated 2026-12-04 re-test sections below record 210/210, which was the suite size on that date.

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
| Windows 10 | Install, open panel, connect | PASS (partial) | Bundle `application: applied`; COM18 opened/closed; no visual UI check |
| Windows 11 | Install, open panel, connect | NOT RUN | No Windows 11 machine |
| ESP32-S3 UART bridge | 115200 log | NOT RUN | No CP210x/CH340 board attached |
| ESP32-S3 native USB | 303A:1001 log | PASS (partial) | COM18 enumerated, opened, snapshot/state frames observed; no application data emitted |
| ESP32-C3 native USB | 303A:1001 log | NOT RUN | No C3 board |
| ESP32-S2 USB OTG | 303A:0002 log | NOT RUN | Fixture-only |
| CP2102 bridge | enumerate + connect + log | NOT RUN | Fixture-only |
| CH340 bridge | enumerate + connect + log | NOT RUN | Fixture-only |
| FTDI bridge | enumerate + connect + log | NOT RUN | Fixture-only |
| Direct USB + hub | enumerate/connect | NOT RUN | No hub test |
| Hot-plug / reset / deep sleep | reconnect within 2s | NOT RUN | Fake-transport tests only |
| 1 MB/s soak | 10 minutes, bounded memory, UI interactive | PARTIAL | Simulated 600 logical seconds at 1 MB/s: 100000 retained lines, 14.3 MB retained bytes, 4,268,000 dropped lines, max heap 292 MB (`scripts/soak-1mbps.mjs`); no wall-clock 10-minute UI run |
| Dark/light themes | visual readability | PARTIAL | CSS token tests pass; no screenshot |
| Chinese/English | all visible copy | PASS (unit) | Runtime dictionaries checked; no live locale switch |
| Error states | busy/driver-missing/not-found | PASS (unit) | Code-specific tests; no physical driver removal |
| AI tool | ports/tail/search/wait live | PASS | `serial_log ports` returned COM15/COM18; live `serial-log-1` on COM18 returned `tail` 33 lines, `search` 7 matches, `wait` 1 match; no dropped lines |
| COM15 binary burst | 400脳64 B/s no-newline stream; Host CPU/memory bounded; no DSH freeze | PASS | 60 s live Host path: 24 bounded line fragments, max 64 KiB each, CPU 鈮?% of one core, RSS 45鈥?3 MB, max event-loop lag 16 ms; previously O(n虏) line assembly saturated a core |
| AI flash | probe/plan/flash/erase; AI/human equal rights, no approval; flash output visible to human | **PASS (live, verify:false before fix)** | Probe matched ESP32-S3; flash wrote 315072 bytes and esptool reported `Hash of data verified`; code now omits the obsolete `--verify` flag (esptool verifies by default) |
| AI flash default verify | real flash with default `verify:true` and no `--verify` flag | **PASS (live)** | `serial_flash flash` default path wrote 315072 bytes, esptool reported `Hash of data verified`, tool returned `verification: passed`; session resumed and receiver booted |
| Entry placement | header utilities button opens right-sidebar IO Workbench tab; no left `sidebar.panellist` entry | PASS (code/unit) | `5ee8201`; slot registrations tested, bundle installed; no live visual screenshot |
| Human observation during flash | panel stays mounted, same session id, flash source lines | **PASS** | Shared buffer recorded flash plan, `flash` source lines, `flash succeeded`, and `Serial session resumed` under the same session; receiver booted and printed `RX_KEEPALIVE READY` |
| Copy AI summary | clipboard + visible status | PASS (unit) | Fake clipboard test; no live clipboard check |
| Release | no P0/P1, docs, version | NOT READY | Hardware matrix above incomplete |

## Required human steps before release

1. Attach a CP2102/CH340/FTDI ESP32 board and verify 115200 and 921600 logs.
2. Attach ESP32-C3 and ESP32-S2 (or equivalent) native USB boards; verify classification and logs.
3. Unplug/replug each native board, reset it, and put it into deep sleep; confirm reconnect within 2 seconds and new COM number handling.
4. Run a 10-minute 1 MB/s log stream (or highest achievable) and confirm UI responsiveness, memory stability, and dropped counters.
5. Review light/dark themes, Chinese/English copy, keyboard shortcuts, Copy AI summary, and the Agent `serial_log` tool in the live DSH UI.
6. Record results here and close issue 0011 only after all P0/P1 items pass.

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

- All **450/450** automated tests and available COM18 live tests pass (2026-12-05).
- Release remains **NOT READY** until the hardware matrix above is completed.
- Issue 0011 remains open.
