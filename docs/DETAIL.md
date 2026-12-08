# dsh-pane · 明窗

**Every device operation, in plain sight. / 设备操作，全程可见。**

dsh-pane（中文名「明窗」）is a DSH bundle that adds a **明窗 / dsh-pane** tab to the right sidebar and a compact header utility button in the conversation title bar. It unifies local serial ports and SSH remote-login sessions in one session list. The button sits with the right-sidebar controls and opens the tab; there is no left-sidebar "more" entry.

## UI

The right-sidebar panel is a multi-session workbench: a collapsible left rail lists serial and SSH sessions in one mixed accordion; each card carries an Agent/Human/External origin badge and collapses after a successful connection. **Pane Trace** (复盘) beside **+** opens reusable past sessions, and the settings panel controls session scope (all sessions or the current project). The right side has terminal tabs, single / side-by-side / stacked pane layouts, a terminal-internal one-row composer for serial, an inline CLI mode for all sessions, and a per-pane fixed action bar. SSH sessions are ordinary cards in the same session list, not a separate SSH list. All colors use DSH theme aliases, so light and dark modes follow the host theme; no external images or fonts are loaded.

## Current status

This release (v0.4.0) provides port discovery, multiple concurrent serial sessions, serial transmit (text/HEX), bounded raw logging, ESP-IDF parsing, filters/search/copy, settings persistence, read-only AI log access, AI session connection parity, no-approval serial flashing, intermittent-device presence handling, and shared SSH remote-login sessions:

- an installable DSH bundle with a Host half and a Client half;
- an empty state with connection guidance when no serial ports are available;
- a refreshable list of COM ports with VID, PID, serial number, PNP device ID, stable identity, and native-USB/UART-bridge/unknown classification;
- multiple concurrent serial sessions, each with independent logs, tabs, streams, and per-pane controls;
- 5–8 data bits, none/even/odd parity, 1–2 stop bits, none/RTS-CTS flow control, and configurable DTR/RTS; default DTR/RTS stay low so ESP32 boards are not reset;
- a one-row terminal-internal send composer with text/HEX, CRLF/LF/CR/none, UTF-8/ASCII, send history, and a CLI mode with an inline `❯` prompt;
- Host-side serial transmit (`session/write`) with human/agent source labels and TX lines in the same shared buffer;
- SSH remote login in the same session list/tabs/panes, backed by one persistent terminal session and a shared transcript;
- AI/human-equal `ssh_terminal` Agent tool (`open|list|snapshot|write|read|wait|interrupt|close`) and `serialLog/ssh/terminal/open` for the human form;
- SSH input markers labelled human/agent, remote output labelled device, and the same per-pane search/filter/pause/clear/save/AI controls;
- automatic reconnect for native USB ports by stable identity, retrying from 500 ms up to a 2-second interval;
- a bounded log stream with host timestamps, preserved ANSI colors, CR/LF handling, and streaming UTF-8 decoding;
- bounded line assembly: a pending line is capped at 64 KiB and emitted as a `truncated` fragment, so binary or newline-less streams cannot grow an unbounded buffer or rescan the whole buffer per read; the transport also batches USB packets into bounded IPC messages when the child-process worker is used;
- ESP-IDF `I/W/E/D/V (time) TAG: message` parsing, raw/parsed views, level/TAG/include/exclude filters, case-insensitive search highlighting, row selection, and copy;
- pause/resume with a hidden backlog, clear-without-disconnect, UTF-8 save, auto-scroll, byte/line rates, and dropped-line counts;
- persisted settings for default baud, Host buffer limits, auto-reconnect, raw mode, auto-scroll, and last port/baud; and
- a read-only Agent tool (`serial_log`) for bounded `ports`, `tail`, `search`, and `wait` access to the same buffer;
- an AI/human-equal `serial_flash` Agent tool for `probe`/`plan`/`flash`/`erase` (no approval prompt), with esptool output written back to the same live session and a `suspendForFlash()` → `resumeAfterFlash()` handoff so the human panel never loses observation; and
- a **Copy AI summary** action in the panel.

Port discovery is **read-only**. The plugin enumerates ports and does not write during discovery. For each connected session it opens only the selected port, reads its byte stream, and writes only when the human explicitly submits a composer/CLI payload or a flash operation runs. Manual **Disconnect** stops automatic reconnect and releases the port. Binary recording and panic address decoding are **not enabled** in this version.

## Intermittent devices

Deep-sleep senders that disappear from USB are supported as an expected state, not an error. Set `presencePolicy: "intermittent"` together with a stable identity (`stableId`); `strict` remains the default for receivers and always-online boards. Intermittent sessions require a stable id and bind to it instead of a COM path.

- Transport loss moves the session to `waiting-device`, preserving its id, bounded logs, subscribers, filters, selected lines, and active UI view.
- Discovery uses `stableId` with unref'd backoff delays (`250ms → 500ms → 1s → 2s → 5s → 10s`), updates `session.path` when the device reappears on a different COM, and writes human-visible workflow lines for offline/recovery.
- `absenceTimeoutMs: 0` waits indefinitely; a positive value ends the wait with `device/timeout` while keeping the transcript.
- Multiple stable-id matches enter `ambiguous` and are never auto-picked.
- Offline open returns a pending `waiting-device` session with `waitForDeviceMs=0`, or waits for the device with a positive value.
- The UI disables send/flash while offline with a reason and re-enables on recovery; `serial_log` keeps reading the retained buffer, `serial_session wait-online` waits for the next wake-up, and `serial_flash` returns `device/offline` immediately unless `waitForDeviceMs` is supplied.
- During flashing, a disappearing device maps to `flash/device-lost`; an intermittent session remains in `waiting-device` instead of hanging.

## Usage

Install and enable the bundle in DSH, then click the dsh-pane header button beside the right-sidebar controls (or open the **明窗 / dsh-pane** tab in the right sidebar). Use **Refresh ports** after connecting or removing a device. Click **+** in the rail to open the new-session card, then choose **COM port** (from detected ports only) or **SSH remote login**. Select a port, choose the baud rate for a UART bridge, and click **Connect**. For human SSH login, provide an identity file or an optional password; the password is held in memory for that live session only and is never persisted. Use the filter bar, raw/parsed toggle, search, copy/save, pause, clear, and settings controls as needed. **Pane Trace** (复盘) beside **+** opens past sessions. Keyboard shortcuts include `Ctrl/Cmd+K` (search), `Ctrl/Cmd+Shift+P` (pause/resume), `Ctrl/Cmd+Shift+L` (clear), `Ctrl/Cmd+S` (save), and `Ctrl/Cmd+Enter` (connect/disconnect).

The **Copy AI summary** button produces a bounded, human-readable excerpt for pasting into an AI conversation. The Agent `serial_log` tool exposes the same read-only semantics directly to the model.

## Serial access and privacy

Port discovery reads local device metadata through the operating system's serial-port enumeration. When you connect, the plugin opens only the port you selected on the machine running DSH and reads its byte stream to display logs. DTR and RTS are held low during open to avoid resetting the board. Serial data stays on the local machine unless you explicitly save or share it; the plugin does not upload serial data to a network service. Settings use local browser storage, not a network service. The plugin runs with the same local user permissions as DSH. Install third-party bundles only from sources you trust.

## AI boundary

The `serial_log` tool is read-only: it never opens, closes, reconnects, or writes a serial port. It returns bounded excerpts with session/port/time-range/truncated/dropped metadata; the full log stays in the plugin buffer. Writing is a separate `serial_session` action: it reuses an existing session (never opens a port), records `source: 'agent'`, and is visible to the human in the shared buffer. Hardware connection and flashing remain shared human/AI actions through `serial_session open` and `serial_flash`.

`serial_flash` can prepare a probe/plan, and `flash`/`erase` run directly with the same rights as a human; there is no approval prompt. The Host temporarily suspends the same logical session, streams esptool output into the same log buffer with a `flash` source marker, and resumes the session in a `finally` path. The human panel stays open and observes the same session throughout; AI and human read the same buffer. AI never opens a separate COM port.

`ssh_terminal` follows the same no-approval, equal-rights rule for SSH only. It opens a persistent remote-login session with key/agent authentication, writes with `source:'agent'`, and can interrupt/close it. `snapshot` and `read` (default `mode:"screen"`) return a bounded headless-screen view (visible rows, cursor, dimensions, `altScreen`, `title`) from the same `SshTerminalSession` that feeds the human xterm.js view; `read` with `mode:"transcript"` returns the shared bounded line log. AI never opens a second SSH connection. The human uses the same Host session through the dsh-pane rail/tabs; a human-opened session may authenticate with an identity file or an in-memory password. The transcript holds remote output only; human and agent input is recorded as a separate event list and returned with the archive, so who typed what stays auditable. There is no local shell/local PTY path.

## Limitations

- The panel supports multiple concurrent serial sessions, but only one esptool flash may run at a time and flash uses the most recently opened active session.
- Automatic reconnect applies to native USB sessions; UART bridge sessions reconnect only when opened manually.
- Binary byte-level recording and panic/backtrace address decoding are not available.
- This release does not include a local shell, local PTY, or ConPTY. SSH remote login is supported; there is no local-terminal path.
- Human SSH login supports key/agent authentication and an optional in-memory password; the password is never written to settings or logs. The AI `ssh_terminal` tool remains key/agent only: it never supplies a password, so no interactive prompt is exposed to model calls.
- SSH host keys use the Host's own verifier with a `dev-auto` policy: first contact records the SHA256 fingerprint, a matching fingerprint passes, and a changed fingerprint is accepted and published as an `ssh/host-key-auto-updated` event. `strict` rejects a changed fingerprint instead. This is independent of `~/.ssh/known_hosts`.
- Every SSH session keeps a bounded line transcript and a headless xterm screen (visible rows, cursor, altScreen, title). The screen represents vim/htop/less and backs both the human xterm.js view and AI `snapshot`; the transcript backs `read` with `mode:"transcript"` and flattens full-screen TUIs.
- The target platform is DSH Desktop on Windows 10/11 x64.

---

# 明窗 · dsh-pane

**Every device operation, in plain sight. / 设备操作，全程可见。**

明窗（dsh-pane）是一个 DSH bundle：它在右侧栏添加「明窗」标签，把本机串口与 SSH 远程登录会话整合进同一个会话列表，并在会话标题栏右侧栏控件旁添加一个紧凑入口按钮；不使用左侧栏「更多」里的入口。

## 界面

面板采用多会话工作台：左侧可收起会话列表，串口与 SSH 会话手风琴式混合排列；每张卡片带 Agent / Human / External 来源徽标，连接成功后自动收起。**+** 旁的 **Pane Trace（复盘）** 打开可复用的历史会话，设置面板控制会话范围（全部会话或当前项目）。右侧是终端标签、单终端/左右/上下分栏、串口终端内单行发送栏、所有会话可用的内联命令行模式和每个 pane 固定的操作条。SSH 不是单独列表，而是同一会话列表中的普通卡片。所有颜色使用 DSH theme alias，自动跟随浅色/深色主题；不加载外部图片或字体。

## 当前状态

当前版本提供端口发现、多个并发串口会话、SSH 远程登录会话、串口发送（文本/HEX）、有界原始日志、ESP-IDF 解析、过滤/搜索/复制、设置持久化和只读 AI 日志访问：

- 可安装的 DSH bundle 及 Host/Client 两半；
- 可刷新的 COM 口列表，含 VID、PID、序列号、PNP 设备 ID、稳定身份及原生 USB/UART 桥/未知分类；
- 多个并发串口会话，每个会话有独立日志、标签、数据流和 pane 操作条；
- 5–8 数据位、无/偶/奇校验、1–2 停止位、无/RTS-CTS 流控，以及可配置 DTR/RTS；默认保持低电平，避免 ESP32 复位；
- 终端内单行发送栏：文本/HEX、CRLF/LF/CR/无、UTF-8/ASCII、发送历史；另有内联 `❯` 命令行模式；
- Host 串口发送（`session/write`），TX 行带 human/agent 来源，写回同一共享缓冲区；会话创建时会从端口目录补全设备身份（`kind`、`chip`，例如 `native` / `ESP32 USB Serial/JTAG`），写入策略据此选择；
- SSH 远程登录与串口共用同一会话列表、标签和分栏，由持久终端会话和共享转录支撑；
- AI 与人类同权的 `ssh_terminal` 工具（open/list/snapshot/write/read/wait/interrupt/close）及人类表单使用的 `serialLog/ssh/terminal/open`；
- SSH 输入标记带 human/agent 来源，远端输出标 device；每个 pane 的搜索/过滤/暂停/清空/保存/AI 操作同样适用；
- 原生 USB 按稳定身份自动重连，从 500ms 起退避到 2 秒；
- 有界日志流，带主机时间戳、ANSI 颜色、CR/LF 处理和流式 UTF-8 解码；
- ESP-IDF `I/W/E/D/V (time) TAG: message` 解析、原始/解析视图、级别/TAG/包含/排除过滤、大小写不敏感搜索高亮、行选中和复制；
- 暂停/继续（隐藏积压）、不清空会话的清空视图、UTF-8 保存、自动滚动、字节/行速率和丢弃行统计；
- 持久化设置：默认波特率、Host 缓冲上限、自动重连、raw 模式、自动滚动、上次端口/波特率；以及
- 只读 Agent 工具 `serial_log`（ports/tail/search/wait）读取同一缓冲区；
- 与人类同权的 `serial_flash` Agent 工具（probe/plan/flash/erase，无审批），esptool 输出写回同一实时会话，并通过 `suspendForFlash()` → `resumeAfterFlash()` 保持人类观察；以及
- 面板「复制 AI 摘要」。

端口发现是**只读**的：枚举阶段不会向端口写入数据。每个连接会话只打开所选端口、读取字节流；仅在人类明确提交发送栏/命令行内容或执行烧录时写入。手动「断开」会停止自动重连并释放端口。写回执以**操作系统接收字节**为准，不等待 USB CDC 的 flush 回调——ESP32 USB Serial/JTAG 上该回调可能永不返回，等待它会造成 `session/write-timeout`。二进制录制和 panic 地址还原在当前版本**尚未启用**。

## 间歇在线设备

深睡发送机从 USB 消失属于预期状态，不是故障。使用 `presencePolicy: "intermittent"` 加稳定身份 `stableId`；接收机和常在线板默认 `strict`。间歇会话必须绑定 stableId，不能绑定 COM 路径。

- transport 丢失后进入 `waiting-device`，保留 session id、有界日志、订阅者、过滤器、选中行和当前 UI 视图。
- 发现循环按 `stableId` 匹配，使用不 busy-loop 的退避（`250ms → 500ms → 1s → 2s → 5s → 10s`）；设备在另一个 COM 出现时更新 `session.path`，并写入人类可见的离线/恢复事件。
- `absenceTimeoutMs: 0` 无限等待；正值超时后转 `device/timeout` 并保留转录。
- 多个 stableId 匹配时进入 `ambiguous`，绝不自动挑选。
- 离线时 open 且 `waitForDeviceMs=0` 返回 pending `waiting-device` 会话；正值则等待设备出现。
- UI 离线时禁用发送/烧录并显示原因，恢复后重新启用；`serial_log` 继续读取缓冲，`serial_session wait-online` 等待下一次唤醒，`serial_flash` 离线立即返回 `device/offline`（除非传 `waitForDeviceMs`）。
- 烧录期间设备消失映射为 `flash/device-lost`；间歇会话保留在 `waiting-device`，不会挂死。

## 使用方式

在 DSH 中安装并启用该 bundle 后，在会话标题栏右侧栏控件旁点击「明窗」按钮（或在右侧栏打开「明窗」标签）。连接或移除设备后点击「刷新端口」；点击 rail 顶部「+」打开新建会话卡，再选择「COM 口连接」（仅限检测到的端口）或「SSH 远程登录」。选择端口、为 UART 桥选择波特率，然后点击「连接」。点击 **+** 旁的 **Pane Trace（复盘）** 可查看并复用之前的会话；设置面板可切换全部会话/当前项目范围。人工 SSH 登录支持身份文件或可选密码；密码仅在该次活动会话的内存中使用，不写入设置或日志。可使用过滤栏、原始/解析切换、搜索、复制/保存、暂停、清空和设置。快捷键包括 `Ctrl/Cmd+K`（搜索）、`Ctrl/Cmd+Shift+P`（暂停/继续）、`Ctrl/Cmd+Shift+L`（清空）、`Ctrl/Cmd+S`（保存）和 `Ctrl/Cmd+Enter`（连接/断开）。

「复制 AI 摘要」会生成有界、可读的日志摘要，便于粘贴给 AI；Agent 的 `serial_log` 工具直接提供同样语义的只读访问。

## 串口访问范围与隐私

端口发现只通过操作系统的串口枚举读取本机设备元数据。连接时，插件只打开你在运行 DSH 的本机上选择的端口，并读取其字节流以显示日志；打开时保持 DTR/RTS 低电平，避免复位开发板。串口数据只保留在本机，除非你主动保存或分享，否则不会离开插件；插件不会将串口数据上传到网络服务。设置使用本地浏览器存储，不走网络。插件使用与 DSH 相同的本机用户权限运行。请只安装来源可信的第三方 bundle。

## AI 边界

`serial_log` 工具是只读的：不会打开、关闭、重连或写入串口。它返回有界片段，并携带会话/端口/时间范围/截断/丢弃信息；完整日志留在插件缓冲区。写串口是独立的 `serial_session write` 动作：复用已有会话（不会新开端口），记录 `source: 'agent'`，人类在同一缓冲区可见。连接与烧录仍是人类/AI 共用的 `serial_session open` 和 `serial_flash`。

`serial_flash` 可以生成探测/烧录计划；`flash`/`erase` 与人类同权直接执行，没有审批弹窗。Host 临时挂起同一个逻辑会话，把 esptool 输出以 `flash` 来源写回同一日志缓冲区，并在 `finally` 中恢复会话；人类面板全程保持打开并观察同一会话，AI 和人类读取同一缓冲区。AI 不另开 COM 口。

`ssh_terminal` 对 SSH 范围同样无审批、人机同权：它用 key/agent 认证打开持久远程会话，以 `source:'agent'` 写入，并可 interrupt/close。`snapshot` 和 `read`（默认 `mode:"screen"`）从与人类 xterm.js 视图相同的 `SshTerminalSession` 返回有界 headless 屏幕（可见行、光标、尺寸、`altScreen`、`title`）；`read` 使用 `mode:"transcript"` 时返回共享的有界行日志。AI 不会另开第二条 SSH 连接。人类通过明窗同一会话卡和标签使用同一个 Host 会话；人工打开的会话可用身份文件或内存密码认证。转录只含远端输出；人工与 Agent 的输入另存为独立事件列表，随归档一起返回，因此谁输入了什么仍可审计。没有本机 shell/local PTY 路径。

## 限制

- 面板支持多个并发串口会话，但同一时间只允许一个 esptool 烧录，烧录使用最近打开的 active 会话。
- 自动重连适用于原生 USB 会话；UART 桥会话仍需手动打开。
- 不提供二进制字节级录制和 panic/backtrace 地址还原。
- 本版本不包含本机终端、local PTY 或 ConPTY；只支持 SSH 远程登录，不做本机终端路径。
- 人工 SSH 登录支持 key/agent，也可使用可选的内存密码；密码绝不写入设置或日志。AI `ssh_terminal` 工具仍仅支持 key/agent：它从不提供密码，因此不会把交互式提示暴露给模型调用。
- SSH 主机密钥由 Host 自己的校验器按 `dev-auto` 策略处理：首次连接记录 SHA256 指纹，指纹一致则通过，指纹变化会被接受并发布 `ssh/host-key-auto-updated` 事件；`strict` 策略则拒绝变化的指纹。该机制独立于 `~/.ssh/known_hosts`。
- 每个 SSH 会话同时维护有界行转录和 headless xterm 屏幕（可见行、光标、altScreen、title）。屏幕用于呈现 vim/htop/less，并同时支撑人类 xterm.js 视图和 AI `snapshot`；转录支撑 `read` 的 `mode:"transcript"`，并会把全屏 TUI 压平。
- 目标平台为 Windows 10/11 x64 上的 DSH Desktop。
