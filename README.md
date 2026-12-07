# IO Workbench

A Windows-first DeepSeek Harness (DSH) bundle for local serial ports and SSH remote-login terminals in one shared workbench.

## Status

The serial workbench and the SSH shared-terminal path are implemented: plugin shell, port discovery, multiple concurrent serial sessions, native USB reconnect, error diagnostics, bounded buffering and controls, ESP-IDF parsing/filters, settings persistence, keyboard/accessibility polish, the read-only AI `serial_log` tool, AI `serial_session` connection parity, AI/human-equal `serial_flash`, serial TX with text/HEX + inline CLI input, intermittent-device presence handling, and SSH remote sessions shared between human and AI through the `ssh_terminal` tool.

**Current version:** v0.4.0. Current automated suite: **472/472 passing**.

The visible product is **IO 宸ヤ綔鍙?/ IO Workbench**. The internal package id remains `@local/dsh-serial-log` for link-install compatibility; it is not the product name.

Issue 0011 remains the real-hardware acceptance/release gate for the serial matrix.

## Development

Run the unit tests with:

```powershell
node --test --test-isolation=none "test/*.test.mjs"
```

Install the local bundle from DSH's Plugins page using **Add plugin**, or point `plugin_manager` at this directory.

## AI and human use

The panel is the human-facing view; the `serial_log` Agent tool provides bounded read-only `ports`, `tail`, `search`, and `wait` access to the same serial buffer. `serial_session` lets AI open/close the same Host serial session as a human, and its `write` action sends text or hex bytes through an existing session with `source: 'agent'`; the panel auto-attaches to an AI-created session. `serial_flash` can probe/plan and directly flash or erase without approval, same as a human, while the Host suspends and resumes the same session so human and AI keep seeing the same live output. Hardware connection, flashing, and disconnect use the same service for both.

SSH is a separate, explicitly remote-only terminal path: `ssh_terminal` lets AI open/list/snapshot/write/read/wait/interrupt/close a persistent SSH session, and the same session appears in the human IO Workbench rail/tabs. A headless `@xterm/headless` screen mirrors the exact PTY bytes behind the human xterm.js view: `snapshot` and `read` (default `mode:"screen"`) return bounded visible rows, cursor, dimensions, `altScreen`, and `title` with ANSI/OSC sequences stripped; `read` with `mode:"transcript"` keeps the legacy bounded line log. AI snapshots never open a second SSH connection. The transcript is shared and tagged human/agent/device. The human panel supports key/agent authentication and an optional in-memory password (used only for that live session, never persisted); the AI `ssh_terminal` path remains key/agent only (`BatchMode=yes`). There is no local shell, local PTY, or ConPTY path.

### SSH terminal modes

The human SSH login path has a runtime rollout switch persisted with the other settings (`sshTerminalMode` in `dsh.serial-log.settings.v1`). Change it in **Settings → SSH terminal mode**; no DSH restart or profile edit is required.

- **`terminal`** (default): SSH login opens a real remote terminal session. The pane uses the xterm.js view, and the `ssh_terminal` tool can attach to the same session for `snapshot`/`type`/`keys`/`wait`/`exec`, while `read` with `mode:"transcript"` still returns the shared bounded line log.
- **`legacy`**: SSH login uses the pre-terminal `serialLog/ssh/open` line-log path. The pane keeps the legacy transcript view and the original `ssh_terminal` `open/list/write/read/wait(query)/interrupt/close` semantics. `snapshot`/`type`/`keys`/screen-`wait`/`exec` are unavailable on a line-log session and return `ssh/screen-unavailable`.

`terminal` is the shipped default; `legacy` is the explicit rollback for hosts or workflows that still depend on the old line log.

The mode is evaluated for the next new SSH login. Open sessions are never converted: a terminal session stays on xterm.js and a legacy session stays on the line log until it is closed, and both remain visible and closable in the same rail, tabs, and split panes. Reconnecting an existing card keeps that card's original transport. If the Host predates the terminal route, terminal mode falls back to the legacy route automatically.

`serial_flash` execution needs `esptool` available to the DSH Host (`python -m esptool`); `plan` works without it. The flashing workflow never lets AI open a separate COM port; AI and human have the same flash/erase rights with no approval prompt. Production serial I/O runs in-process by default, so opening and reconnecting a port is fast enough to catch the device boot banner; a child-process transport remains available when native-module isolation is required (the worker batches USB packets into bounded base64 IPC messages).

## Intermittent Serial Devices

A sender that sleeps for minutes and lets native USB disappear is supported as an expected offline state instead of an error. Set `presencePolicy: "intermittent"` together with a stable identity (`stableId`); `strict` remains the default for receivers and always-online boards.

| Option | Meaning |
|---|---|
| `presencePolicy` | `strict` (default) or `intermittent`. Intermittent requires a `stableId`. |
| `stableId` | PnP id or serial number used to rediscover the device; the old COM path is only a hint. |
| `absenceTimeoutMs` | `0` (default) waits forever; a positive value ends the wait with `device/timeout` while keeping the session history. |
| `reconnectDelaysMs` | Discovery backoff, defaults to `[250,500,1000,2000,5000,10000]`. |
| `waitForDeviceMs` | For open/flash only: `0` returns a pending session, a positive budget waits for discovery. |

An intermittent session keeps its id, buffered lines, subscribers, and log filters while in `waiting-device`; `serial_log` `tail`/`search` keep reading the buffer, and `serial_session wait-online` waits for the next wake-up instead of repeatedly calling `open`. When the device reappears the session path is migrated (for example `COM18 鈫?COM21`), a workflow event is written into the shared buffer, and the session reconnects. Multiple matching devices produce `ambiguous` rather than a guess. `serial_flash` returns `device/offline` immediately for an offline session (unless `waitForDeviceMs` is given) and `flash/device-lost` if the device disappears during a write.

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
- [Implementation detail](docs/DETAIL.md)
- [Hardware acceptance checklist](docs/HARDWARE-ACCEPTANCE.md)
- [Agent SSH acceptance tests](docs/AGENT-SSH-ACCEPTANCE.md)
- [Issue Index](issues/README.md)

## Architecture

- A DSH bundle with a Host half that owns serial-port and SSH terminal access.
- A Client half that registers an **IO Workbench** tab in the right sidebar and a header utility button in the conversation title bar; the left-sidebar "more" entry is not used.
- Multiple concurrent serial sessions plus SSH remote-login sessions in one shared session list, tab strip, and single / side-by-side / stacked pane layout; cards show Agent/Human origin, collapse after connecting, and reuse past sessions from the history button beside **+**.
- Raw serial log capture, host timestamps, filters, ESP-IDF parsing, serial transmit from a one-row composer or inline CLI, and a shared SSH transcript.
- SSH only: no local shell, local PTY, or ConPTY.

## Next Step

Complete the [issue 0011](issues/0011-hardware-acceptance.md) hardware acceptance matrix (ESP32-S3 dual USB, C3, CP2102, CH340, FTDI, Windows 10/11, hot-plug, 1 MB/s soak) and release v0.4.0.
