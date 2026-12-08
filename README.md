# dsh-pane · 明窗

> **Every device operation, in plain sight.**
> **Agent 动手，你始终在场。**

dsh-pane 把 Agent 对串口与 SSH 的调用收口为一组可观察、可打断、可复盘、可拦截的接口，让人不再事后翻日志，而是全过程在场。

一块带细密刻度线的玻璃，一侧是波形 / 字节流，另一侧是人的光标——玻璃是透明的，但确实存在。这就是「明窗」。

## 三个部件

| | 做什么 | 今天的实现 |
|---|---|---|
| **Pane View** | 前端实时流：会话、终端、字节流在同一块玻璃上 | 侧边栏工作台：共享会话列表、单栏 / 并排 / 上下分栏终端、实时日志 |
| **Pane Trace** | 复盘：一次会话的完整记录，可回放、可检索 | 历史会话、终端存档、人机输入事件流水 |
| **parity-guard** | 放行规则引擎：每条 Agent 调用先过校验，再决定放行还是拦截 | 设计中；当前由 Host 侧的会话 / 项目作用域与工具参数校验承担 |

「校验位」放在最需要校验的地方。parity-guard 不是事后审计，而是调用路径上的一道闸。

## Agent 接口

Agent 侧统一收口到 `pane_*` 工具族：

| 工具 | 作用 |
|---|---|
| `pane_open` | 打开串口 / SSH 会话 |
| `pane_exec` | 向会话写入（文本或 HEX）并等待结果 |
| `pane_read` | 读实时流、屏幕快照或历史区间 |
| `pane_halt` | 中断当前操作 |
| `pane_policy` | 查询 / 设置放行规则 |

每条调用的状态显式建模成 **pending → visible → committed / vetoed**。这个三态本身就是「人机同权」最硬的技术表达：人看得见它要做什么，能在它发生前拦下，也能在它发生后复盘每一条字节。

> 当前代码里的 Agent 工具仍叫 `serial_log` / `serial_session` / `serial_flash` / `ssh_terminal`；`pane_*` 是产品命名，重命名在下一批改动中落地。

## Status

The serial workbench and the SSH shared-terminal path are implemented: plugin shell, port discovery, multiple concurrent serial sessions, native USB reconnect, error diagnostics, bounded buffering and controls, ESP-IDF parsing/filters, settings persistence, keyboard/accessibility polish, the read-only AI `serial_log` tool, AI `serial_session` connection parity, AI/human-equal `serial_flash`, serial TX with text/HEX + inline CLI input, intermittent-device presence handling, and SSH remote sessions shared between human and AI through the `ssh_terminal` tool.

**Current version:** v0.4.0. Automated suite: **666/666 passing**.

The internal package id remains `@local/dsh-serial-log` for link-install compatibility; it is not the product name.

## Development

Run the unit tests with:

```powershell
node --test --test-isolation=none "test/*.test.mjs"
```

Install the local bundle from DSH's Plugins page using **Add plugin**, or point `plugin_manager` at this directory.

## AI and human use

The panel is the human-facing view; the `serial_log` Agent tool provides bounded read-only `ports`, `tail`, `search`, and `wait` access to the same serial buffer. `serial_session` lets AI open/close the same Host serial session as a human, and its `write` action sends text or hex bytes through an existing session with `source: 'agent'`; the panel auto-attaches to an AI-created session. `serial_flash` can probe/plan and directly flash or erase without approval, same as a human, while the Host suspends and resumes the same session so human and AI keep seeing the same live output. Hardware connection, flashing, and disconnect use the same service for both.

SSH is a separate, explicitly remote-only terminal path: `ssh_terminal` lets AI open/list/snapshot/write/read/wait/interrupt/close a persistent SSH session, and the same session appears in the human panel rail/tabs. A headless `@xterm/headless` screen mirrors the exact PTY bytes behind the human xterm.js view: `snapshot` and `read` (default `mode:"screen"`) return bounded visible rows, cursor, dimensions, `altScreen`, and `title` with ANSI/OSC sequences stripped; `read` with `mode:"transcript"` returns the shared bounded line log. AI snapshots never open a second SSH connection. The transcript is remote output only; human and agent input is recorded as a separate event list that ships with the archive, so both sides can audit who typed what. The human panel supports key/agent authentication and an optional in-memory password (used only for that live session, never persisted); the AI `ssh_terminal` path remains key/agent only (the Host never prompts for a password). There is no local shell, local PTY, or ConPTY path.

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

An intermittent session keeps its id, buffered lines, subscribers, and log filters while in `waiting-device`; `serial_log` `tail`/`search` keep reading the buffer, and `serial_session wait-online` waits for the next wake-up instead of repeatedly calling `open`. When the device reappears the session path is migrated (for example `COM18 → COM21`), a workflow event is written into the shared buffer, and the session reconnects. Multiple matching devices produce `ambiguous` rather than a guess. `serial_flash` returns `device/offline` immediately for an offline session (unless `waitForDeviceMs` is given) and `flash/device-lost` if the device disappears during a write.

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
- A Client half that registers a workbench tab in the right sidebar and a header utility button in the conversation title bar; the left-sidebar "more" entry is not used.
- Multiple concurrent serial sessions plus SSH remote-login sessions in one shared session list, tab strip, and single / side-by-side / stacked pane layout; cards show Agent/Human origin, collapse after connecting, and reuse past sessions from the history button beside **+**.
- Devices (what you connect to) and session history (what happened) are separate stores: deleting a history record never forgets the device, and deleting a device never erases its session records.
- Raw serial log capture, host timestamps, filters, ESP-IDF parsing, serial transmit from a one-row composer or inline CLI, and a shared SSH transcript.
- SSH only: no local shell, local PTY, or ConPTY.

## Next Step

Complete the [issue 0011](issues/0011-hardware-acceptance.md) hardware acceptance matrix (ESP32-S3 dual USB, C3, CP2102, CH340, FTDI, Windows 10/11, hot-plug, 1 MB/s soak) and release v0.4.0.
