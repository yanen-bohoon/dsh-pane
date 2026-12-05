# IO Workbench

A Windows-first DeepSeek Harness (DSH) bundle for local serial ports and SSH remote-login terminals in one shared workbench.

## Status

The serial workbench and the SSH shared-terminal path are implemented: plugin shell, port discovery, multiple concurrent serial sessions, native USB reconnect, error diagnostics, bounded buffering and controls, ESP-IDF parsing/filters, settings persistence, keyboard/accessibility polish, the read-only AI `serial_log` tool, AI `serial_session` connection parity, AI/human-equal `serial_flash`, serial TX with text/HEX + inline CLI input, and SSH remote sessions shared between human and AI through the `ssh_terminal` tool.

The visible product is **IO 工作台 / IO Workbench**. The internal package id remains `@local/dsh-serial-log` for link-install compatibility; it is not the product name.

Issue 0011 remains the real-hardware acceptance/release gate for the serial matrix.

## Development

Run the unit tests with:

```powershell
node --test --test-isolation=none "test/*.test.mjs"
```

Install the local bundle from DSH's Plugins page using **Add plugin**, or point `plugin_manager` at this directory.

## AI and human use

The panel is the human-facing view; the `serial_log` Agent tool provides bounded read-only `ports`, `tail`, `search`, and `wait` access to the same serial buffer. `serial_session` lets AI open/close the same Host serial session as a human, and the panel auto-attaches to an AI-created session. `serial_flash` can probe/plan and directly flash or erase without approval, same as a human, while the Host suspends and resumes the same session so human and AI keep seeing the same live output. Hardware connection, flashing, and disconnect use the same service for both.

SSH is a separate, explicitly remote-only terminal path: `ssh_terminal` lets AI open/list/write/read/wait/interrupt/close a persistent `ssh.exe` session, and the same session appears in the human IO Workbench rail/tabs. The transcript is shared and tagged human/agent/device. Authentication is key/agent only (`BatchMode=yes`), and there is no local shell, local PTY, or ConPTY path.

`serial_flash` execution needs `esptool` available to the DSH Host (`python -m esptool`); `plan` works without it. The flashing workflow never lets AI open a separate COM port; AI and human have the same flash/erase rights with no approval prompt. Production serial I/O runs in a forked worker process so a native USB COM handle is released when the session is closed or suspended for esptool.

## Firmware Flashing

- `esptool` must be installed for the Python used by DSH; `serial_flash` reports `flash/esptool-missing` otherwise.
- AI prepares `plan` with firmware path, SHA-256, size, port, offset, and command preview.
- No approval prompt: `flash` / `erase` run directly under the same rights as the human.
- During flashing, the same serial session is suspended and resumed; esptool output appears live in the panel with a `flash` source marker.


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

- A DSH bundle with a Host half that owns serial-port and SSH terminal access.
- A Client half that registers an **IO Workbench** tab in the right sidebar and a header utility button in the conversation title bar; the left-sidebar "more" entry is not used.
- Multiple concurrent serial sessions plus SSH remote-login sessions in one shared session list, tab strip, and single / side-by-side / stacked pane layout.
- Raw serial log capture, host timestamps, filters, ESP-IDF parsing, serial transmit from a one-row composer or inline CLI, and a shared SSH transcript.
- SSH only: no local shell, local PTY, or ConPTY.

## Next Step

Complete the [issue 0011](issues/0011-hardware-acceptance.md) hardware acceptance matrix (ESP32-S3 dual USB, C3, CP2102, CH340, FTDI, Windows 10/11, hot-plug, 1 MB/s soak) and release v0.1.
