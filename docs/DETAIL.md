# Serial Log

Serial Log is a DSH bundle that adds a **Serial Log** tab to the right sidebar and a compact header utility button in the conversation title bar. The button sits with the right-sidebar controls and opens the tab; there is no left-sidebar "more" entry. The panel belongs to the right sidebar workspace, not a temporary dialog.

## UI

The right-sidebar panel is a multi-session Fluent workbench: a collapsible left rail lists serial sessions as accordions; the right side has terminal tabs, single / side-by-side / stacked pane layouts, a terminal-internal one-row composer, an inline CLI mode, and a per-pane fixed action bar. The old status bar, column header row, pane title bars, and responsive stacking were removed. All colors use DSH theme aliases, so light and dark modes follow the host theme; no external images or fonts are loaded.

## Current status

This release provides port discovery, multiple concurrent serial sessions, serial transmit (text/HEX), bounded raw logging, ESP-IDF parsing, filters/search/copy, settings persistence, and read-only AI log access:

- an installable DSH bundle with a Host half and a Client half;
- an empty state with connection guidance when no serial ports are available;
- a refreshable list of COM ports with VID, PID, serial number, PNP device ID, stable identity, and native-USB/UART-bridge/unknown classification;
- multiple concurrent serial sessions, each with independent logs, tabs, streams, and per-pane controls;
- 5–8 data bits, none/even/odd parity, 1–2 stop bits, none/RTS-CTS flow control, and configurable DTR/RTS; default DTR/RTS stay low so ESP32 boards are not reset;
- a one-row terminal-internal send composer with text/HEX, CRLF/LF/CR/none, UTF-8/ASCII, send history, and a CLI mode with an inline `❯` prompt;
- Host-side serial transmit (`session/write`) with human/agent source labels and TX lines in the same shared buffer;
- automatic reconnect for native USB ports by stable identity, retrying from 500 ms up to a 2-second interval;
- a bounded log stream with host timestamps, preserved ANSI colors, CR/LF handling, and streaming UTF-8 decoding;
- ESP-IDF `I/W/E/D/V (time) TAG: message` parsing, raw/parsed views, level/TAG/include/exclude filters, case-insensitive search highlighting, row selection, and copy;
- pause/resume with a hidden backlog, clear-without-disconnect, UTF-8 save, auto-scroll, byte/line rates, and dropped-line counts;
- persisted settings for default baud, Host buffer limits, auto-reconnect, raw mode, auto-scroll, and last port/baud; and
- a read-only Agent tool (`serial_log`) for bounded `ports`, `tail`, `search`, and `wait` access to the same buffer;
- an AI/human-equal `serial_flash` Agent tool for `probe`/`plan`/`flash`/`erase` (no approval prompt), with esptool output written back to the same live session and a `suspendForFlash()` → `resumeAfterFlash()` handoff so the human panel never loses observation; and
- a **Copy AI summary** action in the panel.

Port discovery is **read-only**. The plugin enumerates ports and does not write during discovery. For each connected session it opens only the selected port, reads its byte stream, and writes only when the human explicitly submits a composer/CLI payload or a flash operation runs. Manual **Disconnect** stops automatic reconnect and releases the port. Binary recording and panic address decoding are **not enabled** in this version.

## Usage

Install and enable the bundle in DSH, then click the Serial Log header button beside the right-sidebar controls (or open the **Serial Log** tab in the right sidebar). Use **Refresh ports** after connecting or removing a device. Select a port, choose the baud rate for a UART bridge, and click **Connect**. Use the filter bar, raw/parsed toggle, search, copy/save, pause, clear, and settings controls as needed. Keyboard shortcuts include `Ctrl/Cmd+K` (search), `Ctrl/Cmd+Shift+P` (pause/resume), `Ctrl/Cmd+Shift+L` (clear), `Ctrl/Cmd+S` (save), and `Ctrl/Cmd+Enter` (connect/disconnect).

The **Copy AI summary** button produces a bounded, human-readable excerpt for pasting into an AI conversation. The Agent `serial_log` tool exposes the same read-only semantics directly to the model.

## Serial access and privacy

Port discovery reads local device metadata through the operating system's serial-port enumeration. When you connect, the plugin opens only the port you selected on the machine running DSH and reads its byte stream to display logs. DTR and RTS are held low during open to avoid resetting the board. Serial data stays on the local machine unless you explicitly save or share it; the plugin does not upload serial data to a network service. Settings use local browser storage, not a network service. The plugin runs with the same local user permissions as DSH. Install third-party bundles only from sources you trust.

## AI boundary

The `serial_log` tool is read-only: it never opens, closes, reconnects, or writes a serial port. It returns bounded excerpts with session/port/time-range/truncated/dropped metadata; the full log stays in the plugin buffer. Hardware connection remains a human action in the panel.

`serial_flash` can prepare a probe/plan, and `flash`/`erase` run directly with the same rights as a human; there is no approval prompt. The Host temporarily suspends the same logical session, streams esptool output into the same log buffer with a `flash` source marker, and resumes the session in a `finally` path. The human panel stays open and observes the same session throughout; AI and human read the same buffer. AI never opens a separate COM port.

## Limitations

- The panel supports multiple concurrent serial sessions, but only one esptool flash may run at a time and flash uses the most recently opened active session.
- Automatic reconnect applies to native USB sessions; UART bridge sessions reconnect only when opened manually.
- Binary byte-level recording and panic/backtrace address decoding are not available.
- This release does not include a local shell, local PTY, or SSH terminal. A future human/AI shared terminal is scoped to SSH remote login only, not local terminal operations.
- The target platform is DSH Desktop on Windows 10/11 x64.

---

# 串口日志

Serial Log 是一个 DSH bundle：它在右侧栏添加「串口日志」标签，并在会话标题栏右侧栏控件旁添加一个紧凑入口按钮；不再使用左侧栏「更多」里的入口。面板属于右侧栏工作区，不是临时弹窗。

## 界面

面板采用多会话 Fluent 串口工作台：左侧可收起会话列表，以手风琴方式展开参数；右侧是终端标签、单终端/左右/上下分栏、终端内单行发送栏、内联命令行模式和每个 pane 固定的操作条。旧的底部状态条、列标题、pane 标题和响应式堆叠已删除。所有颜色使用 DSH theme alias，自动跟随浅色/深色主题；不加载外部图片或字体。

## 当前状态

当前版本提供端口发现、多个并发串口会话、串口发送（文本/HEX）、有界原始日志、ESP-IDF 解析、过滤/搜索/复制、设置持久化和只读 AI 日志访问：

- 可安装的 DSH bundle 及 Host/Client 两半；
- 可刷新的 COM 口列表，含 VID、PID、序列号、PNP 设备 ID、稳定身份及原生 USB/UART 桥/未知分类；
- 多个并发串口会话，每个会话有独立日志、标签、数据流和 pane 操作条；
- 5–8 数据位、无/偶/奇校验、1–2 停止位、无/RTS-CTS 流控，以及可配置 DTR/RTS；默认保持低电平，避免 ESP32 复位；
- 终端内单行发送栏：文本/HEX、CRLF/LF/CR/无、UTF-8/ASCII、发送历史；另有内联 `❯` 命令行模式；
- Host 串口发送（`session/write`），TX 行带 human/agent 来源，写回同一共享缓冲区；
- 原生 USB 按稳定身份自动重连，从 500ms 起退避到 2 秒；
- 有界日志流，带主机时间戳、ANSI 颜色、CR/LF 处理和流式 UTF-8 解码；
- ESP-IDF `I/W/E/D/V (time) TAG: message` 解析、原始/解析视图、级别/TAG/包含/排除过滤、大小写不敏感搜索高亮、行选中和复制；
- 暂停/继续（隐藏积压）、不清空会话的清空视图、UTF-8 保存、自动滚动、字节/行速率和丢弃行统计；
- 持久化设置：默认波特率、Host 缓冲上限、自动重连、raw 模式、自动滚动、上次端口/波特率；以及
- 只读 Agent 工具 `serial_log`（ports/tail/search/wait）读取同一缓冲区；
- 与人类同权的 `serial_flash` Agent 工具（probe/plan/flash/erase，无审批），esptool 输出写回同一实时会话，并通过 `suspendForFlash()` → `resumeAfterFlash()` 保持人类观察；以及
- 面板「复制 AI 摘要」。

端口发现是**只读**的：枚举阶段不会向端口写入数据。每个连接会话只打开所选端口、读取字节流；仅在人类明确提交发送栏/命令行内容或执行烧录时写入。手动「断开」会停止自动重连并释放端口。二进制录制和 panic 地址还原在当前版本**尚未启用**。

## 使用方式

在 DSH 中安装并启用该 bundle 后，在会话标题栏右侧栏控件旁点击「串口日志」按钮（或在右侧栏打开「串口日志」标签）。连接或移除设备后点击「刷新端口」。选择端口、为 UART 桥选择波特率，然后点击「连接」。可使用过滤栏、原始/解析切换、搜索、复制/保存、暂停、清空和设置。快捷键包括 `Ctrl/Cmd+K`（搜索）、`Ctrl/Cmd+Shift+P`（暂停/继续）、`Ctrl/Cmd+Shift+L`（清空）、`Ctrl/Cmd+S`（保存）和 `Ctrl/Cmd+Enter`（连接/断开）。

「复制 AI 摘要」会生成有界、可读的日志摘要，便于粘贴给 AI；Agent 的 `serial_log` 工具直接提供同样语义的只读访问。

## 串口访问范围与隐私

端口发现只通过操作系统的串口枚举读取本机设备元数据。连接时，插件只打开你在运行 DSH 的本机上选择的端口，并读取其字节流以显示日志；打开时保持 DTR/RTS 低电平，避免复位开发板。串口数据只保留在本机，除非你主动保存或分享，否则不会离开插件；插件不会将串口数据上传到网络服务。设置使用本地浏览器存储，不走网络。插件使用与 DSH 相同的本机用户权限运行。请只安装来源可信的第三方 bundle。

## AI 边界

`serial_log` 工具是只读的：不会打开、关闭、重连或写入串口。它返回有界片段，并携带会话/端口/时间范围/截断/丢弃信息；完整日志留在插件缓冲区。硬件连接仍由人类在面板中操作。

`serial_flash` 可以生成探测/烧录计划；`flash`/`erase` 与人类同权直接执行，没有审批弹窗。Host 临时挂起同一个逻辑会话，把 esptool 输出以 `flash` 来源写回同一日志缓冲区，并在 `finally` 中恢复会话；人类面板全程保持打开并观察同一会话，AI 和人类读取同一缓冲区。AI 不另开 COM 口。

## 限制

- 面板支持多个并发串口会话，但同一时间只允许一个 esptool 烧录，烧录使用最近打开的 active 会话。
- 自动重连适用于原生 USB 会话；UART 桥会话仍需手动打开。
- 不提供二进制字节级录制和 panic/backtrace 地址还原。
- 本版本不包含本机终端、local PTY 或 SSH 终端；未来的人机同权终端范围仅限 SSH 远程登录，不做本机终端操作。
- 目标平台为 Windows 10/11 x64 上的 DSH Desktop。
