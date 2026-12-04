# Verification — Issue 0013

- **Issue:** [0013 — AI 固件探测、烧录计划与受控烧录](../issues/0013-ai-flash-tool.md)
- **Date:** 2026-12-04
- **Environment:** DSH Desktop 0.2.2-rc.5, Windows 10, Python 3.11 (esptool not installed)

## Automated checks

`npm test` passes 202/202, including:

- AI connection parity: `serial_session` open/close/status and `/api/serialLog/session/current`; panel auto-attach to an AI-created session.
- Panel-local approval: approve/reject/timeout/cancel, one-time token, RPC `/api/serialLog/flash/approval`, and no DSH approval dependency.
- Probe partial success: a timed-out esptool process that already emitted `Chip is ...` is accepted; no chip output still reports `flash/timeout`.

- `serial_flash` `plan` firmware hash/size/offset/command preview without a process; missing/empty firmware and offset rejection.
- `probe` chip/MAC/flash parsing, esptool missing, no active session rejection, and probe running only while the Host session is suspended.
- `flash` approval rejected/cancelled/unavailable; allowed-once executes `write_flash`; expected-chip probe and write both run while suspended; chip mismatch resumes.
- `erase` requires its own approval and never calls `write_flash`.
- Flash output and AI workflow events go into the same shared buffer; `serial_log` preserves `flash`/`agent` source markers; human panel remains in `flashing`/`resuming` state with the same session.
- Existing 0001–0012 tests remain green.

## Real environment

`esptool` is not installed in the current Python environment, so live probe/flash was not run. `serial_flash` reports `flash/esptool-missing`; `plan` remains usable without esptool. The user must install `esptool` or configure the tool command before real flashing.

## DSH activation

The bundle was reinstalled after adding both Agent tools. `plugin_manager` reports `application: applied`, enabled, and Host row `include:serial-log` active. The live DSH tool list and approval prompt were not visually inspected due unavailable authenticated browser control.

## Human observation guarantee

The flash implementation keeps the same `SerialSession` id and buffer across `suspendForFlash()`/`resumeAfterFlash()`, writes esptool stdout/stderr and AI plan/start/success/failure/resume events into that buffer with `source` markers, and resumes in `finally`. Human panel and `serial_log` tool read the same buffer; AI never opens a separate COM port. Physical esptool flashing and human approval UI remain for issue 0011.
