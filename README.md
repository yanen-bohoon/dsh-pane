# DSH Serial Log

A Windows-first DeepSeek Harness (DSH) bundle for viewing serial logs from both USB-UART bridge boards and ESP32 native-USB boards in one place.

## Status

Issues 0001–0010, 0012, and 0013 are implemented, and the v0.2 multi-session workbench is implemented: plugin shell, port discovery, multiple concurrent live serial sessions, native USB reconnect, error diagnostics, bounded buffering and controls, ESP-IDF parsing/filters, settings persistence, keyboard/accessibility polish, the read-only AI `serial_log` tool, AI `serial_session` connection parity, AI/human-equal `serial_flash`, and serial TX with text/HEX + inline CLI input. The finalized UI uses a collapsible session rail, terminal tabs, single/side-by-side/stacked panes, a terminal-internal one-row composer, and per-pane action bars. Issue 0011 remains the real-hardware acceptance/release gate.

## Development

Run the unit tests with:

```powershell
node --test --test-isolation=none "test/*.test.mjs"
```

Install the local bundle from DSH's Plugins page using **Add plugin**, or point `plugin_manager` at this directory.

## AI and human use

The panel is the human-facing view; the `serial_log` Agent tool provides bounded read-only `ports`, `tail`, `search`, and `wait` access to the same buffer. `serial_session` lets AI open/close the same Host serial session as a human, and the panel auto-attaches to an AI-created session. `serial_flash` can probe/plan and directly flash or erase without approval, same as a human, while the Host suspends and resumes the same session so human and AI keep seeing the same live output. Hardware connection, flashing, and disconnect use the same service for both.

`serial_flash` execution needs `esptool` available to the DSH Host (`python -m esptool`); `plan` works without it. The flashing workflow never lets AI open a separate COM port; AI and human have the same flash/erase rights with no approval prompt. Production serial I/O runs in a forked worker process so a native USB COM handle is released when the session is closed or suspended for esptool.

## Firmware Flashing

- `esptool` must be installed for the Python used by DSH; `serial_flash` reports `flash/esptool-missing` otherwise.
- AI prepares `plan` with firmware path, SHA-256, size, port, offset, and command preview.
- No approval prompt: `flash` / `erase` run directly under the same rights as the human.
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
- A Client half that registers a **Serial Log** tab in the right sidebar and a header utility button in the conversation title bar; the left-sidebar "more" entry is no longer used.
- Multiple concurrent serial sessions, a terminal tab per session, and single / side-by-side / stacked pane layouts.
- Raw log capture, host timestamps, filters, optional ESP-IDF log parsing, and serial transmit from a one-row terminal composer or inline CLI prompt.

## Next Step

Complete the [issue 0011](issues/0011-hardware-acceptance.md) hardware acceptance matrix (ESP32-S3 dual USB, C3, CP2102, CH340, FTDI, Windows 10/11, hot-plug, 1 MB/s soak) and release v0.1.
