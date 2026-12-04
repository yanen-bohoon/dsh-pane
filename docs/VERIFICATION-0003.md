# Verification — Issue 0003

- **Issue:** [0003 — USB-UART 桥连接与原始日志流](../issues/0003-uart-bridge-log-stream.md)
- **Date:** 2026-12-04
- **Environment:** DSH Desktop 0.2.2-rc.5, Windows x64

## Automated checks

`npm test` passes 92/92, including:

- 13 `LineAssembler` tests: CRLF/LF/CR across chunks, split UTF-8, ANSI preservation, blank lines, timestamps, flush.
- 7 `SerialSession`/`SerialPortTransport` tests: open states, DTR/RTS disablement, data frames, snapshots, errors, close/flush, failed-open cleanup, bounded close fallback.
- 5 `SerialLogService` tests: single active session, replacement, close matching, subscription, disposal.
- 12 `serial-log.test.mjs` client tests: selected-port connect, WS frames, 2000-line cap, open failure, disconnect, errors, native baud lock, bridge baud memory, ANSI/timestamp rendering, auto-scroll, port lock, dispose.
- Host RPC and stream tests for the three exact routes and authenticated upgrade path.

## Live checks

- `serialport` opened COM18 (ESP32-S3 native USB Serial/JTAG) and produced a connected session; close completed with the bounded fallback.
- `SerialLogService` emitted `snapshot` and `state` frames and closed cleanly.
- COM18 previously reproduced a `serialport` close hang; `SerialPortTransport.close` now waits for callback/close event, then `destroy()` after 1800ms and resolves.
- Real CP210x/CH340/FTDI hardware was not present; their path uses the same transport and is covered by fake-transport tests.

## DSH activation

The bundle was reinstalled after adding `ws` and the session/stream code. `plugin_manager` reports `application: applied`, enabled, and Host row `include:serial-log` is `active`.

## Remaining verification

The live client panel and WebSocket log view were not visually confirmed because this session has no authenticated browser control over the running DSH window. The user should open Serial Log, select COM18 or a UART bridge, and click Connect. Filtering/search/save/auto-reconnect are intentionally not part of this issue.
