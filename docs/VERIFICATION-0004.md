# Verification — Issue 0004

- **Issue:** [0004 — ESP32 原生 USB 连接](../issues/0004-native-usb.md)
- **Date:** 2026-12-04
- **Environment:** DSH Desktop 0.2.2-rc.5, Windows x64

## Covered by existing implementation

Issue 0004 is the native-USB path through the already-built port catalog and serial session:

- `303A:1001` is classified as `native` / `ESP32 USB Serial/JTAG`.
- `303A:0002` is classified as `native` / `ESP32 USB OTG CDC`.
- The composite-device fixture keeps only the COM-bearing CDC interface and excludes the JTAG/WinUSB node.
- Client native ports force 115200 and disable the baud selector; the Host opens the selected COM at 115200 for compatibility.
- The same session/stream path as issue 0003 is used, with no UART-bridge-specific branch.

## Evidence

- `test/port-catalog.test.mjs` covers the native VID/PID table, case/`0x` normalization, and the composite fixture.
- `test/serial-log.test.mjs` covers native baud disablement and the `session/open` payload.
- Live `SerialPort.list()` on this machine returned `COM18` as `VID_303A` / `PID_1001` and classified it as `ESP32 USB Serial/JTAG`.
- `SerialLogService` opened and closed COM18 successfully; `snapshot` and `state` frames were emitted.

## Remaining verification

ESP32-C3 and ESP32-S2 OTG hardware were not present in this environment; their paths are covered by fixtures. The live panel view and native log output were not visually confirmed because this session has no authenticated browser control over the DSH window. Real C3/S2/C6/P4 hardware remains for the issue 0011 acceptance matrix.
