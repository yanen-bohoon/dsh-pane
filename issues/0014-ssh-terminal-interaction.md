# 0014 — SSH 终端交互升级（真实 PTY + xterm.js + AI 屏幕操作）

- **Parent:** [PRD](../PRD.md)
- **Type:** AFK
- **Triage:** ready-for-agent

## Problem Statement

当前 SSH 会话是「行日志 + 整行提交」的查看器：人类输入命令后要按回车一次性发送，无法按 Tab、方向键、`Ctrl+C`、`Ctrl+D`，也无法使用 `vim`、`top`、`less` 这类依赖终端屏幕的程序。远端 shell 的补全、提示符、光标和覆盖重绘都被压平成不完整的日志行。

AI 侧同样受限：`ssh_terminal` 只能读按换行切分的 transcript，无法看到当前屏幕、光标位置、alternate screen 或 Tab 补全后的结果；遇到 `sudo`、分页器、确认菜单等交互时，只能靠固定等待和猜测。

用户已经能通过 SSH 密码/密钥登录，但登录后的交互仍然不像真实终端。对 AI 来说，也缺少一种结构化、可观察、不会和人类抢输入的方式去操作同一个终端。

## Solution

把 SSH 从「行日志查看器」升级为「真实终端会话」，同时保留现有行转录作为 AI 读取和审计的旁路：

- **人类终端视图**：使用 xterm.js 渲染真实终端，Host 侧通过真实 PTY 运行系统 `ssh.exe`（Windows 使用 ConPTY）或纯 JS `ssh2` shell。所有按键原样发送到 PTY，`Tab` 不被前端拦截，直接由远端 shell 完成命令/路径补全（例如输入 `in` 按 Tab 变成 `init`）。
- **AI 终端视图**：Host 在内存中维护一份 headless 终端屏幕镜像，向 `ssh_terminal` 提供 `snapshot`、`read`、`type`、`keys`、`wait`、`exec` 等结构化能力。AI 可以读当前屏幕、发送 Tab/方向键/Ctrl 组合、等待提示符或输出静止，而不是只读日志行。
- **共享同一个会话**：人类和 AI 共享一个 PTY、一个 SSH 连接、一个屏幕状态和一个输入所有权队列；人类正在输入时 AI 不抢输入，AI 操作在终端和日志中可见。
- **兼容旧接口**：现有 `ssh_terminal` 的 `open/list/write/read/wait/interrupt/close` 保持可用；新增屏幕和按键能力作为增量扩展。

## User Stories

1. 作为 SSH 用户，我希望打开 SSH 会话后看到真实终端，而不是一行一行追加的日志，以便像使用本地终端一样操作远端主机。
2. 作为 SSH 用户，我希望输入 `in` 后按 Tab 能由远端 shell 补全为 `init`，以便不用手工补全命令名。
3. 作为 SSH 用户，我希望按 Tab 能补全当前目录下的文件名和路径，以便快速执行 `cd`、`cat`、`vim` 等命令。
4. 作为 SSH 用户，我希望连续按两次 Tab 能看到多个候选，以便选择正确的命令或路径。
5. 作为 SSH 用户，我希望方向键可以在当前命令中移动光标，以便修改命令中间的内容。
6. 作为 SSH 用户，我希望 Backspace、Delete、Home、End 按键行为与普通终端一致，以便自然编辑命令。
7. 作为 SSH 用户，我希望 `Ctrl+C`、`Ctrl+D`、`Ctrl+Z`、`Ctrl+L` 直接发送给远端终端，以便中断、退出、挂起和清屏。
8. 作为 SSH 用户，我希望可以复制终端选区和粘贴文本，以便复用命令和输出。
9. 作为 SSH 用户，我希望终端支持滚动查看历史输出，以便回看之前的命令结果。
10. 作为 SSH 用户，我希望终端支持搜索当前屏幕和历史滚动内容，以便定位错误。
11. 作为 SSH 用户，我希望改变面板宽度或高度时终端自动 resize，以便 `vim`、`top` 等程序正确排版。
12. 作为 SSH 用户，我希望 `vim`、`top`、`less`、`nano`、`tmux` 等全屏程序能够正常显示和交互，以便完成真实运维工作。
13. 作为 SSH 用户，我希望终端支持 ANSI 颜色、OSC 标题、光标移动、清屏、alternate screen 和滚动区域，以便复杂程序不乱码。
14. 作为 SSH 用户，我希望继续使用现有的密钥、密码和 ssh-agent 登录方式，以便不改变已有认证习惯。
15. 作为 SSH 用户，我希望首次连接时能看到服务器主机密钥指纹，并明确知道它已被记录，以便知道连接的是哪台设备。
16. 作为 SSH 用户，我希望密码、密钥口令、MFA、`sudo` 密码等提示都在终端里以正常方式输入且不回显，以便不把秘密写进日志。
17. 作为 SSH 用户，我希望终端断开时保留当前屏幕和滚动内容，以便重新连接后继续查看现场。
18. 作为 SSH 用户，我希望重新打开 DSH 或刷新客户端后能重新附着到仍存活的 SSH 会话，以便不丢失长时间运行的任务。
19. 作为 SSH 用户，我希望每个 SSH 会话有独立的终端标签/分屏，以便同时操作多台主机。
20. 作为 SSH 用户，我希望看到连接中、已连接、断开、重连和错误状态，以便知道当前终端是否可用。
21. 作为 SSH 用户，我希望终端跟随 DSH 明暗主题并使用等宽字体，以便和主界面保持一致。
22. 作为 SSH 用户，我希望终端在移动端或窄面板下仍能使用，至少能滚动、输入和复制，以便离开桌面后做紧急操作。
23. 作为 SSH 用户，我希望 AI 发起的 SSH 会话自动出现在同一个终端工作台，以便观察 AI 正在做什么。
24. 作为 SSH 用户，我希望人类终端和 AI 共享同一个 session id、屏幕和日志，以便审计双方操作。
25. 作为 SSH 用户，我希望 AI 正在输入或执行命令时界面有明确标记，以便知道当前输入来自 AI。
26. 作为 SSH 用户，我希望我在终端里按键时 AI 的自动操作自动暂停或排队，以便不会被 AI 抢走输入。
27. 作为 SSH 用户，我希望可以显式把终端控制权交给 AI 或从 AI 收回，以便在自动化和人工接管之间切换。
28. 作为 SSH 用户，我希望 AI 只能看到当前屏幕和有界历史，不能读取超出配置的完整滚动缓冲，以便控制上下文和隐私。
29. 作为 SSH 用户，我希望 AI 的 `snapshot` 结果包含光标位置、终端尺寸和是否 alternate screen，以便准确判断当前程序状态。
30. 作为 SSH 用户，我希望 AI 的 `read` 可以按需选择屏幕还是 transcript，以便既能看当前界面又能查历史日志。
31. 作为 SSH 用户，我希望 AI 的 `type` 能只输入文本不自动回车，以便它先检查再提交。
32. 作为 SSH 用户，我希望 AI 的 `keys` 能发送 Tab、Enter、Escape、方向键、PageUp/PageDown 和 Ctrl 组合，以便操作交互式程序和补全。
33. 作为 SSH 用户，我希望 AI 的 `wait` 能等待屏幕文本、提示符、输出静止或指定正则，以便不依赖固定 sleep。
34. 作为 SSH 用户，我希望 AI 的 `exec` 能执行一条命令并返回屏幕和结束状态，以便它完成“运行—观察—判断”的闭环。
35. 作为 SSH 用户，我希望 AI 能看到 `sudo`、`read`、分页器、确认菜单等交互提示，并通过 `keys` 回应，以便处理真实运维流程。
36. 作为 SSH 用户，我希望 AI 能读取 `vim`、`top` 等全屏程序的屏幕快照，以便在必要时辅助操作。
37. 作为 SSH 用户，我希望 AI 的每一条命令和按键都写入 transcript 的 `source: 'agent'` 记录，以便事后审计。
38. 作为 SSH 用户，我希望 AI 工具结果有界，不把整屏或整份历史无限塞进模型上下文，以便控制 token 和隐私。
39. 作为 SSH 用户，我希望 AI 在会话断开或终端程序退出时得到明确错误，以便停止或重试。
40. 作为 SSH 用户，我希望 AI 关闭会话时人类终端得到通知，以便不会留下一个看似在线但实际断开的面板。
41. 作为 AI Agent，我希望打开 SSH 后拿到一个终端 session id 和初始屏幕，以便知道可以开始操作。
42. 作为 AI Agent，我希望 `snapshot` 返回结构化的屏幕行、光标、尺寸和状态，以便不用解析 ANSI。
43. 作为 AI Agent，我希望 `read` 返回 bounded transcript tail，以便查看历史输出而不用读取整个缓冲区。
44. 作为 AI Agent，我希望 `type` 支持 UTF-8 文本和显式行结束控制，以便精确发送命令。
45. 作为 AI Agent，我希望 `keys` 使用稳定的键名列表而不是原始转义字符串，以便跨终端可靠操作。
46. 作为 AI Agent，我希望 `wait` 支持 prompt、screenRegex、idleMs 和 timeoutMs，以便处理命令完成、提示符和静默。
47. 作为 AI Agent，我希望 `exec` 返回退出码、屏幕快照和耗时，以便判断命令是否成功。
48. 作为 AI Agent，我希望在命令执行期间分段读取屏幕，以便观察长任务进度。
49. 作为 AI Agent，我希望当人类正在输入时得到 `terminal/busy` 或排队结果，以便不破坏人类当前命令行。
50. 作为 AI Agent，我希望可以只读观察人类终端，而不干扰人类输入，以便在需要时提供帮助。
51. 作为 AI Agent，我希望在 `exec` 超时或用户中断时得到明确状态，以便释放会话所有权。
52. 作为 AI Agent，我希望所有操作有可审计的 actor 和 session 信息，以便问题可以回溯。
53. 作为插件维护者，我希望 PTY/SSH 传输是一个可替换的深模块，以便用 fake PTY 做自动化测试。
54. 作为插件维护者，我希望终端屏幕镜像和行转录是两个独立模块，以便分别测试 ANSI 屏幕语义和 AI transcript 语义。
55. 作为插件维护者，我希望 Host 的终端协议不依赖具体是 node-pty 还是 ssh2，以便未来替换实现。
56. 作为插件维护者，我希望现有的 `ssh_terminal` 工具行为保持兼容，以便不破坏已有 AI 工作流。
57. 作为插件维护者，我希望串口日志、ESP-IDF 解析、烧录和现有 SSH 行日志测试继续通过，以便这次升级不退化为全局回归。
58. 作为插件维护者，我希望终端高吞吐输出和大量 ANSI 转义不会重新造成 Host/UI 卡死，以便性能护栏仍然有效。
59. 作为插件维护者，我希望 xterm.js 和 headless 屏幕库的打包体积、依赖和 Windows ABI 风险在 PRD 中明确，以便发布前可评估。
60. 作为发布负责人，我希望先以 feature flag 或新会话模式上线终端视图，以便在真实主机上验证后再替换旧 SSH UI。

## Implementation Decisions

### Product shape and module boundaries

- 新增 Host 侧 `SshTerminalService`，负责管理一个或多个 SSH 终端会话；现有 `SshSession` 的行日志和 `ssh_terminal` 工具保留为 transcript 兼容路径。
- 新增深模块 `SshTerminalSession`，封装一个 PTY、SSH 连接、终端屏幕镜像、transcript tap、输入所有权和生命周期。外部只依赖稳定接口：`open`、`writeInput`、`resize`、`getScreenSnapshot`、`getTranscriptTail`、`waitForScreen`、`close`。
- 新增深模块 `SshPtyTransport` 接口，分离「如何获得 PTY」与「如何管理终端」：
  - `open(options)`：启动 PTY/SSH，返回 session 句柄。
  - `onData(listener)`：原始输出字节。
  - `write(bytes)`：原始输入字节。
  - `resize(cols, rows)`：窗口大小变化。
  - `onExit(listener)`、`close()`。
  - 默认实现优先使用 `node-pty` 启动系统 `ssh.exe`（保留 OpenSSH 配置、known_hosts、agent、ProxyJump）；`ssh2` 作为纯 JS 备选实现，保留在同一接口下。
- 新增 `TerminalScreen` 模块：使用 `@xterm/headless` 接收原始字节并维护屏幕网格，使用 `@xterm/addon-serialize` 生成可传输/可恢复的屏幕快照。它不承担 SSH 连接和日志策略。
- `SshTerminalSession` 将原始输出同时 tee 给 `TerminalScreen` 和现有 `LineAssembler`：
  - 屏幕用于人类 xterm.js、AI `snapshot`、重连恢复；
  - 行转录用于 AI `read`、`wait` transcript 模式、旧 `ssh_terminal` 兼容。
- 新增 `TerminalInputArbiter`（可并入 session，但保持独立可测）：维护 `human` / `agent` 的输入所有权、排队和 `terminal/busy` 结果；人类键盘输入优先，AI 操作必须获取租约或排队。

### Single terminal guarantee

- 一个 SSH session 只有一个 PTY 和一个远端 SSH 连接；人类 xterm.js 和 AI `ssh_terminal` 都附着在同一个 `SshTerminalSession` 上，不存在 AI 专用的隐藏终端或第二条 SSH 连接。
- AI 的 `type`、`keys`、`exec` 产生的字节直接写入同一个 PTY；远端 echo 会出现在人类终端屏幕上，人类看到的终端就是 AI 操作的终端。
- 除屏幕回显外，AI 每次发送的命令还必须先写入 transcript 事件（`source: 'agent'`，带 session id、actor、时间和命令文本）。即使远端关闭 echo 或命令正在 `stty -echo` 状态下执行，人类仍能在 transcript / AI 记录视图中看到 AI 发送了什么。
- 密码、密钥口令、MFA 等敏感输入按安全策略只显示遮蔽标记，不把明文写入 transcript；普通命令、按键（如 `Tab`、`Enter`、`Ctrl+C`）和结果对人类的可见性不受影响。
- `ssh_terminal` 的旧 `write` action 在终端会话中等价于向同一 PTY 写入并记录 `[AI]` transcript 事件，不会创建新的终端视图或独立会话。

### Client

- 新增 `SshTerminalView` React 组件，使用 `@xterm/xterm` 和 `@xterm/addon-fit`，可选 `@xterm/addon-search`、`@xterm/addon-web-links`。
- `SshTerminalView` 只负责渲染和转发事件：
  - `terminal.onData(data)` → `sshTerminal/input`；
  - `terminal.onResize({cols, rows})` → `sshTerminal/resize`；
  - `terminal.onKey` 仅用于本地快捷键（如 `Ctrl+Shift+C/V`），Tab、方向键、Backspace、Ctrl+C/D/Z 不拦截，原样发送。
- SSH 会话在 IO Workbench 中的主视图改为终端；serial 会话继续使用现有行日志视图。SSH 的 transcript/日志视图可作为辅助面板或“AI 记录”视图保留。
- 终端重连/刷新时先请求 Host 的屏幕快照，再用序列化 ANSI 重放；不依赖客户端重新执行历史命令。
- 终端粘贴统一走 `term.paste()` 或原始输入，不把剪贴板内容当命令行提交。
- 现有 SSH 登录表单继续提供 host/user/port/identityFile/可选密码；密码仍只用于本次会话、不持久化。终端模式下由 PTY 处理后续 `sudo`、MFA、密钥口令等交互提示。

### Host protocol

- 保留 `/serialLog/stream?sessionId=` 作为 transcript/AI 事件流；新增终端通道 `/serialLog/ssh/terminal/stream?sessionId=`，使用 WebSocket binary 帧传输原始输出，JSON 控制帧传输 `ready`、`screen-snapshot`、`exit`、`title` 等元数据。
- 新增 RPC：
  - `serialLog/ssh/terminal/input`：`{sessionId, data(base64|string), encoding:'base64'|'utf8'}`，将原始按键写入 PTY。
  - `serialLog/ssh/terminal/resize`：`{sessionId, cols, rows}`。
  - `serialLog/ssh/terminal/snapshot`：`{sessionId, maxRows?}`，返回序列化屏幕或结构化 rows。
  - `serialLog/ssh/terminal/close` 可复用现有 `session/close`。
- 终端输出必须有有界原始 ring buffer（按字节和最多行数限制），慢客户端不能无限占用 Host 内存；终端屏幕以 `TerminalScreen` 为准，原始字节只用于重放。
- 会话信息增加 `terminal: true`、`cols`、`rows`、`cursor`、`altScreen`、`title` 等只读字段；不返回密码。

### AI tools

- `ssh_terminal` 工具增量扩展，不为旧 action 改变默认语义：
  - `snapshot`：返回当前屏幕的行数组、光标、尺寸、altScreen、title；结果有行数和字符上限。
  - `read`：新增 `mode: "screen" | "transcript"`，默认 `screen`；`transcript` 保留原行为。
  - `type`：发送文本，`submit` 决定是否追加 Enter；不插入本地 `[input]` 标记。
  - `keys`：稳定键名数组，如 `Tab`、`Enter`、`Escape`、`Up`、`Down`、`Left`、`Right`、`Home`、`End`、`PageUp`、`PageDown`、`Ctrl+C`、`Ctrl+D`、`Ctrl+Z`、`Ctrl+L`。
  - `wait`：支持 `screenRegex`、`prompt`、`idleMs`、`timeoutMs`；等待结果返回屏幕快照。
  - `exec`：发送一条命令并等待结束，返回 `exitCode`、`screen`、`elapsedMs`；优先使用 shell integration 的 prompt 标记，缺失时使用明确的 prompt 正则或 sentinel 协议。
- `ssh_terminal` 的 `open` 默认创建 `SshTerminalSession`；如果同一 host/user/port 的会话已存在，则附着复用，不新建第二条 SSH 连接。`terminal: false` 只作为旧版本 line-only 会话的兼容读取路径，新会话不得再创建隐藏的非终端 SSH 连接。
- AI 每次输入在 transcript 中记录 actor=`agent`、session id、时间；不把密码、密钥或完整屏幕外的隐私内容写进日志。

### Completion

- P1 只实现原生 shell Tab 补全：`Tab` 是原始字节 `0x09`，由远端 bash/zsh/fish 处理；前端不得实现命令/路径补全算法。
- 不引入 Fig/Warp 式候选弹层作为 P1 范围；保留 `CompletionProvider` 扩展点供后续历史、片段和 AI 补全使用。
- 验证标准：输入 `in` 按 Tab，屏幕显示 `init`；`cd Doc` + Tab 补全到 `Documents/`；多候选时连续 Tab 显示候选列表。

### Security and ownership

- 终端不把密码回显到屏幕；密码、密钥口令、MFA 只存在于 PTY 输入，不写入 transcript 或设置。
- 主机密钥：按 [0025](0025-ssh-key-lifecycle.md) 的全局 `dev-auto` 策略记录首次指纹、自动更新变化并留下审计；UI 显示非阻塞变更提示，不再实现人工确认/拒绝变更的 P2 路径。
- 人类与 AI 共享一个终端时必须互斥输入；AI 操作返回 `terminal/busy` 或排队，人类按键优先。所有 AI 操作在 UI 显示操作者和命令。

## Testing Decisions

好的测试只验证外部行为：输入字节、屏幕文本、光标位置、resize 调用、RPC 结果、错误码和状态转换；不测试 xterm.js 内部实现、不依赖真实 SSH 网络。

### Modules and prior art

- `SshPtyTransport` 合同测试：使用 fake PTY 验证 `open/write/resize/onData/onExit/close`，参照现有 `test/ssh-harness.mjs` 的 fake child 模式。
- `TerminalScreen`：输入已知 ANSI/OSC 序列，断言屏幕行、光标、清屏、alternate screen、resize 和 serialize 输出；独立于 SSH。
- `SshTerminalSession`：使用 fake PTY 验证原始输出 tee、transcript、输入字节、resize、屏幕快照、重连快照和关闭；参照 `test/serial-session.test.mjs` 的 fake transport 结构。
- `TerminalInputArbiter`：验证 human/agent 争用、排队、`terminal/busy`、超时释放和最终写入顺序。
- Host RPC：验证 `ssh/terminal/input`、`resize`、`snapshot` 的参数校验、base64/UTF-8 解码、未知 session 和错误码；参照 `test/host-rpc.test.mjs`。
- WebSocket 流：验证 binary 输出帧、snapshot 控制帧、慢客户端背压和断线清理；参照 `test/stream.test.mjs`。
- Client `SshTerminalView`：使用 fake terminal adapter 验证 `onData` 映射到输入 RPC、`onResize` 映射到 resize RPC、Tab 不被拦截、粘贴不自动提交；参照 `test/client.test.mjs` 的模型级测试。
- 端到端 fake PTY：模拟 `in` + `\t`，断言 Host 收到 `in\t`、fake PTY 返回 `init`、屏幕快照显示 `init`；这是 Tab 补全的回归护栏。
- 现有 `SshSession` transcript/`ssh_terminal` 兼容测试必须继续通过；新增终端测试不得替代它们。

### Acceptance criteria

- [ ] 人类 SSH 终端可以输入 `in`，按 Tab 后屏幕显示 `init`，Enter 能执行。
- [ ] Tab、方向键、Backspace、Delete、Home、End、`Ctrl+C/D/Z/L` 都作为原始按键发送到 PTY。
- [ ] xterm.js 能显示 ANSI 颜色、OSC 标题、光标移动、清屏和 alternate screen；`vim`、`top`、`less` 可用。
- [ ] 终端 resize 后 PTY 收到正确 cols/rows，`vim/top` 排版跟随变化。
- [ ] 人类终端和 AI 共享同一个 session id 和屏幕；刷新/重连通过快照恢复。
- [ ] AI 的 `type/keys/exec` 与人类操作同一个 PTY；人类终端能看到 AI 命令的回显，transcript 同时记录 `[AI]` 命令事件；没有 AI 专用隐藏 SSH 连接。
- [ ] 即使远端关闭 echo 或命令处于 `stty -echo` 状态，人类仍能在 transcript / AI 记录视图中看到 AI 发送的命令（密码类输入只显示遮蔽标记）。
- [ ] AI `snapshot` 返回有界屏幕、光标、尺寸和 altScreen。
- [ ] AI `keys` 能发送 Tab、Enter、方向键和 Ctrl 组合；AI 可以完成 `in` + Tab → `init`。
- [ ] AI `wait` 支持提示符、屏幕正则和 idle；`exec` 返回 exitCode 和屏幕。
- [ ] 人类输入时 AI 操作得到 `terminal/busy` 或排队，不会抢输入。
- [ ] 密码、密钥口令、MFA 不回显、不写 transcript、不进设置。
- [ ] 现有串口、ESP-IDF、烧录、SSH transcript 和 `npm test` 全部通过。
- [ ] 使用 fake PTY 的单元测试覆盖 Tab 补全、resize、屏幕快照、输入所有权和背压。

## Out of Scope

- L1 历史/片段补全弹层和 Fig/Warp 式 AI 命令建议（保留 provider 接口，后续 PRD）。
- SFTP、端口转发、agent forwarding、X11 forwarding。
- 多用户共享同一 SSH 会话或远程协作。
- 远程 `tmux` 集成的实现（可在后续作为持久化后端）。
- 完整 Windows/Linux/macOS PTY 打包矩阵；P1 先以当前 Windows DSH 环境验收。
- 现有串口日志和 `serial_flash` 行为的功能变更。
- 把密码或密钥持久化到设置、日志或会话快照。

## Further Notes

- 当前代码已经有 `SshSession` 行日志、密码 askpass、ANSI/OSC 基础清洗和 CR 覆盖处理；本 PRD 是在此基础上的终端升级，不是从零开始。
- 推荐开源参考：[xterm.js](https://github.com/xtermjs/xterm.js)、[@xterm/headless](https://github.com/xtermjs/xterm.js/tree/master/addons/addon-headless)、[@xterm/addon-serialize](https://github.com/xtermjs/xterm.js/tree/master/addons/addon-serialize)、[node-pty](https://github.com/microsoft/node-pty)、[ssh2](https://github.com/mscdex/ssh2)、[ttyd](https://github.com/tsl0922/ttyd)、[Wetty](https://github.com/butlerx/wetty)。
- 主要风险：`node-pty` 的 Electron ABI/打包、xterm.js 客户端包体积、Windows ConPTY 行为、终端原始流与现有 WebSocket 背压、AI 与人类输入竞争。
- 建议先以新 SSH 会话模式上线，保留现有 SSH 行日志作为 fallback；验收通过后再默认切换。
