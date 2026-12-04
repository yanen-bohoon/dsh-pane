# Verification — Issue 0007

- **Issue:** [0007 — 有界日志缓冲、会话控制与性能护栏](../issues/0007-bounded-buffer-and-controls.md)
- **Date:** 2026-12-04
- **Environment:** DSH Desktop 0.2.2-rc.5, Windows x64

## Automated checks

`npm test` passes 122/122, including:

- `LogRingBuffer` tests for line cap, UTF-8 byte cap, oldest-line dropping, cumulative dropped count, empty lines, snapshot copy, clear, and oversized lines.
- `SerialSession` tests for `dropped` frames, `stats` frames, cumulative stats, and a simulated 1 MB stream that remains within configured bounds.
- Client tests for pause/resume with hidden backlog, pending line count, clear without closing the session, `exportText`, dropped/stats frames, auto-scroll, toolbar/status controls, and Save download.
- All prior 0001–0006 tests remain green.

## Notes

- Host defaults: 100000 lines / 32 MiB, both configurable through `session/open` options.
- Client view remains bounded at 2000 lines, so the UI cannot grow without bound even with the larger Host buffer.

## DSH activation

The bundle was reinstalled after the buffer/control changes. `plugin_manager` reports `application: applied`, enabled, and Host row `include:serial-log` active.

## Remaining verification

The 1 MB/s stress test is simulated, not a real 10-minute hardware soak. Visual pause/save/auto-scroll behavior remains for user/manual acceptance, and the full 10-minute physical run belongs to issue 0011.
