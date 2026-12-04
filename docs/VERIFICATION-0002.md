# Verification — Issue 0002

- **Issue:** [0002 — 端口发现与分类列表](../issues/0002-port-catalog.md)
- **Date:** 2026-12-04
- **Environment:** DSH Desktop 0.2.2-rc.5, Windows x64

## Automated checks

`npm test` passes 44/44, including:

- 13 Host tests for port classification, normalization, deduplication, natural sorting, abort handling, and the exact Fetch-route envelope.
- 11 client/port-list tests for model refresh, error/retry, concurrency, selection, disposal, table rendering, badges, and empty/loading states.
- Existing issue 0001 client and manifest checks updated for the new `connection` service and `host` package files.

## Live checks

`SerialPort.list()` on this machine returned:

- `COM15`: VID `0483`, PID `5740`, unknown device (STM32 CDC).
- `COM18`: VID `303A`, PID `1001`, classified as native ESP32 USB Serial/JTAG.

`listPorts` and the Host RPC handler both returned these entries with the expected `PortInfo` shape. The exact `/api/serialLog/ports/list` Fetch route returned a valid `server-response` envelope with `ok: true`.

## DSH activation

The bundle was removed and reinstalled after the transport fix. `plugin_manager` reports:

- `application: applied`
- `enabled: true`
- Host row `include:serial-log` is `active`

The unrelated `skill-preferences` import warning remains in the profile.

## Remaining verification

The live sidebar/panel table and refresh button were not visually confirmed because this session has no authenticated browser control over the running DSH window. The user should open Serial Log and press **Refresh ports** to see the two live ports above. CP210x/CH340/FTDI physical devices were not present in this environment; their classification is covered by fixtures.
