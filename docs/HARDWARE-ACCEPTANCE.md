# Serial Log — Hardware Acceptance Checklist

- **Issue:** [0011 — 真实硬件验收与发布](../issues/0011-hardware-acceptance.md)
- **Date:** 2026-12-04
- **DSH:** 0.2.2-rc.5 (Desktop), Windows 10 Enterprise LTSC 10.0.19044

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
| 1 MB/s soak | 10 minutes, bounded memory, UI interactive | PARTIAL | Simulated 600 logical seconds at 1 MB/s: 100000 retained lines, 14.3 MB retained bytes, 4,268,000 dropped lines, max heap 317 MB (`scripts/soak-1mbps.mjs`); no wall-clock 10-minute UI run |
| Dark/light themes | visual readability | PARTIAL | CSS token tests pass; no screenshot |
| Chinese/English | all visible copy | PASS (unit) | Runtime dictionaries checked; no live locale switch |
| Error states | busy/driver-missing/not-found | PASS (unit) | Code-specific tests; no physical driver removal |
| AI tool | ports/tail/search/wait live | PASS | `serial_log ports` returned COM15/COM18; live `serial-log-1` on COM18 returned `tail` 33 lines, `search` 7 matches, `wait` 1 match; no dropped lines |
| AI flash | probe/plan/flash/erase with human approval; flash output visible to human | PARTIAL | `esptool 5.7.0` installed; probe actually connected to ESP32-S3 MAC `cc:68:c7:8d:b3:e8`, but tool reported `flash/timeout`; flash plan was generated, then `flash/approval-rejected`; no real flash |
| Human observation during flash | panel stays mounted, same session id, flash source lines | PARTIAL | Shared buffer recorded `Probe started` / `flash` source lines / `Serial session resumed` under `serial-log-1`; no actual firmware write |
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

- `npm test`: **184/184 passed**.
- `node scripts/soak-1mbps.mjs 600`: **PASS** simulated; max heap **317 MB**, retained 100000 lines / 14.3 MB, dropped 4,268,000 lines.
- `serial_log ports` live: **PASS**; returned COM15 (`0483:5740`, unknown STM32 CDC) and COM18 (`303A:1001`, native ESP32 USB Serial/JTAG).
- Live Host session `serial-log-1` on COM18: **API PASS, DATA EMPTY**; `tail` returned 0 lines, `search` 0 matches, `wait` finished with `timeout=true`. The receiver was silent; a reset/power cycle is needed to generate boot/output data.
- `serial_flash probe` on COM18: **PARTIAL/BUG**; `esptool 5.7.0` was installed into the plugin Python, probe connected to ESP32-S3 (MAC `cc:68:c7:8d:b3:e8`) but the tool returned `flash/timeout` after the successful probe output.
- `serial_flash flash`: **BLOCKED**; plan generated for `TEVAE_RX_KEEPALIVE_full.bin`, then the tool returned `flash/approval-rejected`. No bytes were written.
- Hardware blockers: no CP210x/CH340/FTDI, ESP32-C3/S2, Windows 11, or hub.

## P0 finding: AI connection parity

**Finding (2026-12-04):** the Host serial session had to be created manually by the human clicking Connect in the panel. Before that, `serial_log tail/search/wait` returned `session/not-found`. This is not acceptable for autonomous AI acceptance.

**Required behavior:** AI must have the same ability as the human to create and close a serial session on a free port. Add an agent-callable connect/disconnect path (for example `serialLog/connect` and `serialLog/disconnect`, or a `serial_log` action that opens a session), with the same port permissions, lifecycle, and shared buffer as the human panel.

**Acceptance:**

1. From a clean state, AI can open COM18 without a human click.
2. AI can run `tail`, `search`, and `wait` immediately after connecting.
3. AI can disconnect and reconnect; the panel reflects the same session id.
4. No human-only gate exists for connection initiation.

**Status: FIXED IN CODE — LIVE RE-TEST PENDING.** `serial_session` and `session/current` implemented; panel auto-attach covered by tests.

## P0 finding: approval prompt not visible

**Finding (2026-12-04):** `serial_flash flash` returned `flash/approval-rejected` immediately. No DSH approval dialog appeared in the UI, so the human could not approve even after explicitly authorizing the flash in chat.

**Cause:** the Host `approval.request()` path is wired to the DSH approval service; this session's approval prompts are disabled, so the request is rejected before a dialog can render. This is not a device or firmware failure and no bytes were written.

**Required behavior:** either enable the DSH approval prompt for the session, or provide a panel-local approval dialog that uses the same one-time approval token and is visible to the human. The rejection must not be silent.

**Status: FIXED IN CODE — LIVE RE-TEST PENDING.** Panel-local approval banner and `/api/serialLog/flash/approval` implemented; DSH approval is not required.

## P0 fix status (code)

- **AI connection parity:** `serial_session` (`open`/`close`/`status`) and `/api/serialLog/session/current` implemented. AI can open COM18 without a human click; the panel auto-attaches to the same session. Automated: 202/202 tests pass. Live re-test pending.
- **Panel approval:** `serial_flash` uses `service.requestApproval` and a panel-local one-time banner; DSH approval is no longer required. Approve/Reject call `/api/serialLog/flash/approval`; rejection/timeout/close cleans up without writing. Automated: 202/202 tests pass. Live re-test pending.
- **Probe timeout:** a timed-out esptool process that already emitted `Chip is ...` is accepted as a partial successful probe; no output still reports `flash/timeout`. Automated coverage passes. Live re-test pending.

## Final status

- Release remains **NOT READY**.
- Issue 0011 remains open.
