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
| AI tool | ports/tail/search/wait live | PARTIAL | Tool unit tests pass; live `serial_log ports` passed on COM15/COM18, but no Host session was connected so tail/search/wait could not be exercised live |
| AI flash | probe/plan/flash/erase with human approval; flash output visible to human | PARTIAL | Unit tests cover suspend/resume, approval gates, and shared buffer; esptool is not installed on this machine |
| Human observation during flash | panel stays mounted, same session id, flash source lines | PARTIAL | Client tests cover flashing/resuming and source markers; no real esptool flash |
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
- `serial_flash probe` on COM18: **BLOCKED**; plugin uses `C:\Users\Administrator\AppData\Local\Programs\Python\Python311\python.exe`, which has no `esptool` module.
- Hardware blockers unchanged: no CP210x/CH340/FTDI, ESP32-C3/S2, Windows 11, hub, or real esptool installation.
- Release remains **NOT READY**.
