# Verification 鈥?Issue 0013

- **Issue:** [0013 鈥?AI 鍥轰欢鎺㈡祴銆佺儳褰曡鍒掍笌鍚屾潈鐑у綍](../issues/0013-ai-flash-tool.md)
- **Date:** 2026-12-04
- **Environment:** DSH Desktop 0.2.2-rc.5, Windows 10, Python 3.11

## Automated checks

`npm test` passed 210/210 at the time of this verification (current suite: 450/450; this record is historical), including:

- Native serial lifecycle: three live COM18 open/close cycles after reboot/re-enumeration, 174鈥?06 ms per close, immediate reopen, no residual `serial-worker` process; close-timeout retry retains the transport (`b4d334b`).
- Child-process serial transport: open/data/signals/close, remote exit, open timeout, kill fallback, and native Windows handle close.
- AI connection parity: `serial_session` open/close/status and `/api/serialLog/session/current`; panel auto-attach to an AI-created session.
- Direct `serial_flash` execution: no approval service, no token, no `exec.agent`; `flash`/`erase` run after plan validation.
- Probe parser accepts both esptool 5.7 `Chip type:` and legacy `Chip is`; flash command omits the obsolete `--verify` flag while esptool still verifies by default.
- Probe partial success: a timed-out esptool process that already emitted `Chip is ...` is accepted; no chip output still reports `flash/timeout`.
- Suspend/resume keeps the same session id, buffer, and subscribers; esptool output and AI timeline events are written to the shared buffer.
- Existing 0001鈥?012 tests remain green.

## Real environment

`esptool` availability is environment-dependent; the live acceptance run used esptool 5.7.0. Probe and flash passed on COM18 with `verify:false`; the code now omits the obsolete `--verify` flag so default execution works. The broader hardware matrix remains part of issue 0011.

## DSH activation

The bundle was reinstalled after adding the session and flash tools. `plugin_manager` reports `application: applied`.

## Human observation guarantee

The flash implementation keeps the same `SerialSession` id and buffer across `suspendForFlash()`/`resumeAfterFlash()`, writes esptool stdout/stderr and AI plan/start/success/failure/resume events into that buffer with `source` markers, and resumes in `finally`. Human panel and `serial_log` tool read the same buffer; AI never opens a separate COM port. There is no approval gate by product decision; AI and human have equal connection/flash/erase rights.
