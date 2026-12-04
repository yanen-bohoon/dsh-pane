# DSH Serial Log

A Windows-first DeepSeek Harness (DSH) bundle for viewing serial logs from both USB-UART bridge boards and ESP32 native-USB boards in one place.

## Status

Issues 0001–0010, 0012, and 0013 are implemented: plugin shell, port discovery, live serial sessions, native USB reconnect, error diagnostics, bounded buffering and controls, ESP-IDF parsing/filters, settings persistence, keyboard/accessibility polish, the read-only AI `serial_log` tool plus Copy AI summary, and human-approved `serial_flash` with live flash output in the same human-visible session. Issue 0011 remains the real-hardware acceptance/release gate.

## Development

Run the unit tests with:

```powershell
node --test --test-isolation=none "test/*.test.mjs"
```

Install the local bundle from DSH's Plugins page using **Add plugin**, or point `plugin_manager` at this directory.

## AI and human use

The panel is the human-facing view; the `serial_log` Agent tool provides bounded read-only `ports`, `tail`, `search`, and `wait` access to the same buffer. `serial_session` lets AI open/close the same Host serial session as a human, and the panel auto-attaches to an AI-created session. `serial_flash` can probe/plan and, after panel-local one-time human approval, flash or erase while the Host suspends and resumes the same session so human and AI keep seeing the same live output. Hardware connection and disconnect remain available to both human and AI through the same service.

`serial_flash` execution needs `esptool` available to the DSH Host (`python -m esptool`); `plan` works without it. The flashing workflow never lets AI open a separate COM port, and every flash/erase requires human approval.

## Firmware Flashing

- `esptool` must be installed for the Python used by DSH; `serial_flash` reports `flash/esptool-missing` otherwise.
- AI prepares `plan` with firmware path, SHA-256, size, port, offset, and command preview.
- Human approval is one-shot per flash/erase.
- During flashing, the same Serial Log session is suspended and resumed; esptool output appears live in the panel with a `flash` source marker.


## Target Environment

- DSH Desktop `0.2.2-rc.5` or newer
- Windows 10/11, x64
- ESP32 devices connected through:
  - a USB-UART bridge such as CP2102, CH340, or FTDI
  - an ESP32 native USB Serial/JTAG or USB OTG CDC interface

## Documents

- [Product Requirements Document](PRD.md)
- [Issue Index](issues/README.md)

## Planned Shape

- A DSH bundle with a Host half that owns serial-port access.
- A Client half that registers a global **Serial Log** panel in the DSH left sidebar and main area.
- One active serial session at a time in the first release, with fast switching between ports.
- Raw log capture, host timestamps, filters, and optional ESP-IDF log parsing.

## Next Step

Complete the [issue 0011](issues/0011-hardware-acceptance.md) hardware acceptance matrix (ESP32-S3 dual USB, C3, CP2102, CH340, FTDI, Windows 10/11, hot-plug, 1 MB/s soak) and release v0.1.
