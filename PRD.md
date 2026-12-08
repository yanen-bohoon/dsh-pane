# dsh-pane — 产品需求文档（PRD）

- **Status:** implemented through v0.4.0（issue 0011 真实硬件验收待完成）
- **Next:** [0014 — SSH 终端交互升级](issues/0014-ssh-terminal-interaction.md)（真实 PTY + xterm.js + AI 屏幕操作，ready-for-agent）
- **SSH key lifecycle:** [0025 — SSH 配置档案与托管密钥生命周期](issues/0025-ssh-key-lifecycle.md)（全局 `dev-auto`，ready-for-agent）
- **Target release:** v0.4.0（v0.1–v0.3 已交付）
- **Platform:** DSH Desktop on Windows 10/11 x64
- **Repository:** https://github.com/yanen-bohoon/dsh-pane
- **Last updated:** 2026-12-05

> **文档说明（2026-12-05）**：本 PRD 最初按 v0.1 立项编写，实现已推进到 v0.4.0。下方与左侧栏全局面板、单活动串口会话、旧版只读 AI 工具相关的文字保留为历史需求背景；当前产品形态与接口以 [README](README.md) 和 [DETAIL](docs/DETAIL.md) 为准。本文的「Solution」「Implementation Decisions」「Milestones」「Out of Scope」已按 v0.4 更新。

## Problem Statement

使用 DSH 的嵌入式开发者经常需要在 Windows 上查看 ESP32 的实时日志，但目前只能在 DSH 之外打开串口助手、Putty、PlatformIO Monitor 或其他工具。实际使用中会遇到几类反复出现的问题：

- 同一块开发板可能通过板载 USB-UART 桥（CP2102、CH340、FTDI）连接，也可能通过 ESP32 原生 USB Serial/JTAG 或 USB OTG CDC 连接，两种方式在 Windows 上经常都表现为 `COMx`，但行为不同，用户很难判断自己连的是哪一种。
- 原生 USB 在芯片复位、深睡、固件异常时会从 Windows 消失，之后可能以新的 COM 号重新出现；普通串口工具不会自动重连。
- 很多串口工具打开端口时会自动操作 DTR/RTS，导致 ESP32 被复位或进入下载模式，用户以为“日志丢了”。
- 原生 USB 的波特率是虚拟的，用户在选择波特率上浪费时间；而 UART 桥的波特率必须匹配，否则看到乱码。
- 日志量大时，普通工具容易卡顿、丢行，或者无法保留足够的历史记录。
- 用户需要在 DSH 内边看代码、边看对话、边看设备日志，而不是在多个窗口之间切换。

因此，需要一个安装在 DSH 内、同时支持 USB-UART 桥和 ESP32 原生 USB 的 Windows 串口日志查看插件。

## Solution

提供一个 DSH bundle 插件 **dsh-pane / dsh-pane**（内部包 id 保持 `@local/dsh-serial-log`）：

- **Host 半**运行在 DSH 的 Windows 本机进程中，直接枚举和打开 COM 口，负责串口读取、行组装、环形缓冲、自动重连、SSH 远程会话和状态管理。
- **Client 半**在右侧栏注册 **dsh-pane** tab，并在会话标题栏右侧栏控件旁提供入口按钮；面板显示串口 + SSH 混合会话列表、连接控制、实时日志、过滤器和状态信息。
- 同一个工作台同时识别并支持：
  - USB-UART 桥设备，如 CP2102、CH340、FTDI；
  - ESP32 原生 USB Serial/JTAG；
  - ESP32 USB OTG CDC；
  - SSH 远程登录会话（key/agent 认证）。
- 默认以安全方式打开端口，不自动拉 DTR/RTS，避免复位开发板。
- 原生 USB 断开后按设备身份自动重连，不依赖固定的 COM 号；深睡发送机可用 `presencePolicy: "intermittent"` + `stableId` 跨离线保持会话。
- 支持原始/解析日志实时显示、主机时间戳、暂停、清空、保存、搜索和过滤，以及文本/HEX 串口发送和共享 SSH transcript。
- 支持多个并发串口会话和 SSH 会话；v0.1 的“一个活动串口会话”限制已在 v0.3 解除。

## User Stories

1. 作为 DSH 用户，我希望通过 Plugins 页面安装 Serial Log 插件，以便不用离开 DSH 就能获得串口日志能力。
2. 作为 DSH 用户，我希望在右侧栏看到 dsh-pane入口，以便快速打开串口/SSH 工作台。
3. 作为 DSH 用户，我希望 dsh-pane在右侧栏持续打开而不是临时弹窗，以便长时间观察日志。
4. 作为嵌入式开发者，我希望看到当前 Windows 上所有可用的 COM 口，以便选择正确的设备。
5. 作为嵌入式开发者，我希望每个端口显示设备名称、VID、PID 和序列号，以便区分多个同类开发板。
6. 作为嵌入式开发者，我希望端口被标记为“原生 USB”或“UART 桥”，以便知道应该关注波特率还是直接连接。
7. 作为嵌入式开发者，我希望知道 ESP32 原生 USB 的波特率是虚拟的，以便不再浪费时间尝试不同波特率。
8. 作为嵌入式开发者，我希望手动刷新端口列表，以便插入新设备后不用重启 DSH。
9. 作为使用 CP2102 开发板的用户，我希望以 115200 连接并看到正确日志，以便完成最基本的调试。
10. 作为使用 CH340 开发板的用户，我希望选择常见波特率并连接，以便适配不同厂商的板子。
11. 作为使用 ESP32-S3 原生 USB 的用户，我希望直接连接而不设置波特率，以便快速看到应用日志。
12. 作为使用 ESP32-C3 原生 USB 的用户，我希望插件能识别 Serial/JTAG 设备，以便不用额外安装厂商工具。
13. 作为使用 ESP32-S2 USB OTG 的用户，我希望插件能识别 OTG CDC 设备，以便兼容较老的 ESP32 型号。
14. 作为嵌入式开发者，我希望连接前看到当前状态（未连接、连接中、已连接、重连中、错误），以便知道插件在做什么。
15. 作为嵌入式开发者，我希望日志按行实时出现，以便快速定位启动失败或运行异常。
16. 作为嵌入式开发者，我希望每一行都带主机接收时间戳，以便知道日志是什么时候到达的。
17. 作为嵌入式开发者，我希望保留日志中的 ANSI 颜色，以便看清 ESP-IDF 的级别颜色和工具输出。
18. 作为嵌入式开发者，我希望正确处理 `\r\n`、`\n` 和单独的 `\r`，以便日志不会粘成一行或出现空行错乱。
19. 作为嵌入式开发者，我希望日志中的 UTF-8 多字节字符不会因为跨读取块而被截断，以便中文和特殊字符正常显示。
20. 作为嵌入式开发者，我希望暂停界面刷新但继续接收串口数据，以便阅读历史日志时不丢新日志。
21. 作为嵌入式开发者，我希望一键清空当前视图，以便开始新的测试。
22. 作为嵌入式开发者，我希望把当前日志保存为文件，以便事后分析或发给同事。
23. 作为嵌入式开发者，我希望开关自动滚动，以便在查看历史日志时不被新日志拉回底部。
24. 作为嵌入式开发者，我希望按关键字搜索日志，以便快速找到错误信息。
25. 作为嵌入式开发者，我希望按日志级别过滤（Info/Warn/Error/Debug/Verbose），以便只看关键信息。
26. 作为嵌入式开发者，我希望按 TAG 过滤，以便只看某个模块的输出。
27. 作为嵌入式开发者，我希望包含/排除关键字过滤，以便排除噪声日志。
28. 作为嵌入式开发者，我希望看到“已丢弃 N 行”的提示，以便知道日志量过大时界面没有假装完整。
29. 作为使用原生 USB 的用户，我希望拔掉设备再插上后自动重连，以便不用手动重新选择端口。
30. 作为使用原生 USB 的用户，我希望设备以新的 COM 号重新出现时仍能自动重连，以便不依赖固定 COM 号。
31. 作为嵌入式开发者，我希望手动断开后不再自动重连，以便在需要释放端口时保持断开状态。
32. 作为嵌入式开发者，我希望端口被其他程序占用时看到明确错误，以便知道要关闭哪个程序。
33. 作为嵌入式开发者，我希望缺少 CP210x/CH340 驱动时看到诊断提示，以便安装正确驱动。
34. 作为嵌入式开发者，我希望 ESP32 复位或进入深睡导致端口消失时看到“设备已断开”而不是“插件崩溃”，以便理解发生了什么。
35. 作为多设备用户，我希望在不重启插件的情况下切换端口，以便在多个开发板之间快速切换。
36. 作为长时间调试的用户，我希望连续运行数小时不崩溃、不无限增长内存，以便放心地挂着日志。
37. 作为 DSH 用户，我希望插件跟随 DSH 的明暗主题，以便和主界面保持一致。
38. 作为键盘用户，我希望用键盘完成连接、暂停、搜索、清空和保存，以便不用频繁切换鼠标。
39. 作为中文用户，我希望界面提供中文和英文，以便团队里不同成员都能使用。
40. 作为 DSH 用户，我希望插件记住上次使用的端口、波特率和界面偏好，以便下次打开时少点几次。
41. 作为关注隐私的用户，我希望日志只留在本机、不上传网络，以便放心查看包含设备信息的内容。
42. 作为使用 ESP-IDF 的开发者，我希望插件能识别 `I/W/E/D/V (12345) TAG: message` 格式，以便按级别和 TAG 过滤。
43. 作为使用 ESP-IDF 的开发者，我希望看到启动日志、复位原因和 panic 行，以便快速判断设备为什么重启。
44. 作为插件维护者，我希望不接真实硬件也能用假串口传输测试核心逻辑，以便在 CI 中稳定回归。
45. 作为插件维护者，我希望新增一种串口芯片分类时只改一个分类模块，以便不碰 UI 和会话逻辑。
46. 作为插件维护者，我希望日志解析和环形缓冲是独立模块，以便分别测试边界条件。
47. 作为 DSH 用户，我希望在原始日志和解析后的日志之间切换，以便既能看到原文，也能使用过滤功能。
48. 作为 DSH 用户，我希望看到当前连接的字节/秒和行/秒，以便判断日志速率和性能是否正常。
49. 作为 DSH 用户，我希望复制选中的日志行，以便粘贴到 issue 或聊天中。
50. 作为 DSH 用户，我希望面板有清晰的空状态和错误状态，以便第一次使用时知道下一步该做什么。
51. 作为 AI Agent，我希望列出本机串口及其 VID/PID/类型，以便帮助用户确认应该操作哪个设备。
52. 作为 AI Agent，我希望读取当前活动串口会话的有界日志尾部，并按级别、TAG 和关键字过滤，以便定位问题而不把整份日志塞进上下文。
53. 作为 AI Agent，我希望在插件缓冲区中搜索错误或模式并拿到有限条匹配及上下文，以便快速定位根因。
54. 作为 AI Agent，我希望等待某个日志模式、级别或启动标志出现并设置超时，以便观察复位/启动循环。
55. 作为用户，我希望 AI 能像人类一样通过 Host 服务打开/关闭串口，但不会静默替换我当前的活动会话，以便 agent loop 不被人工点击阻塞。
56. 作为用户，我希望 AI 的日志结论带上端口、会话、时间范围、截断和丢弃信息，以便判断结论是否可信。
57. 作为 AI Agent，我希望在烧录前探测目标芯片型号、MAC 和 Flash 信息，以便确认固件与板子匹配。
58. 作为 AI Agent，我希望生成包含固件路径、哈希、偏移和完整命令的烧录计划，以便在需要时审查。
59. 作为 AI Agent，我希望直接执行 esptool 烧录，以便把编译、烧录和启动日志验证串起来。
60. 作为用户，我希望 AI 与人类拥有相同的连接、烧录和擦除权限，不经过审批，以便 agent loop 全自动运行。
61. 作为用户，我希望烧录前 Host 保持同一个逻辑串口会话并暂停物理读取、烧录期间把 esptool 输出写回同一日志缓冲区，以便我始终能在 dsh-pane面板观察烧录进度，不会因为 AI 占用 COM 口失去观察权。
62. 作为 AI Agent，我希望擦除 Flash 是独立 action，不会被 flash 隐式触发，以便操作语义清楚。
63. 作为用户，我希望烧录失败、芯片不匹配、esptool 缺失和校验失败都有明确错误和可恢复建议，以便快速处理。
64. 作为用户，我希望烧录结束后 Host 自动恢复原串口会话并继续抓取启动日志，以便看到烧录后的启动结果。
65. 作为 AI Agent，我希望读取到与人类相同的烧录输出和启动日志，以便在同一个缓冲区里分析和验证结果。
66. 作为用户，我希望人类面板和 AI 工具看到相同的会话、时间线和来源标记，以便审计 AI 的结论。
67. 作为 agent loop 工作流用户，我希望 AI 的编码、构建、烧录和运行过程中串口日志始终在人类面板可见，以便全程观察而不被 AI 工具抢占 COM 口。
68. 作为人类，我希望 AI 的烧录计划、开始、成功、失败和恢复动作作为时间线事件出现在同一日志视口，以便知道 AI 到底对硬件做了什么。
69. 作为 AI Agent，我希望 flash/suspend/resume 全过程保持同一个 session id 和缓冲区，以便 tail/search 与人类观察引用同一份事实。
70. 作为人类，我希望 AI 停止或异常退出时串口会话自动恢复并有清晰状态，以便不会留下无人观测的占用端口。
71. 作为 AI Agent，我希望能够像人类一样通过 Host 服务打开和关闭串口，并能立即 tail/search/wait，以便在没有人类先点击 Connect 时也能自主完成接受/验证。
72. 作为人类，我希望 AI 打开的串口会话自动出现在面板中，并带有明确的外部会话提示，以便全程观察而不需要手工重新连接。
73. 作为人类，我希望没有审批弹窗阻断 agent loop；AI 与人类同权，同时烧录过程仍在同一面板可见。

## Implementation Decisions

### Product Shape

- 交付形态是 **DSH bundle 插件**，不是独立 EXE，也不是浏览器扩展。
- 插件分为 **Host 半**和 **Client 半**：
  - Host 半运行在 DSH 的 Windows 本机 Node/Electron 进程中，拥有串口访问权限。
  - Client 半是 React 界面，通过 DSH Slot 注册到界面。
- 主入口采用 **右侧栏 dsh-pane tab** + 会话标题栏入口按钮：
  - 在 `conversation.session.header.utilities` 注册紧凑按钮；
  - 在 `sidebarRightTabs` / `sidebar.right.pane.tab` 注册 tab 和面板；
  - 这样串口/SSH 是机器级资源，切换 DSH 会话不会改变工作台状态。
- 支持 **多个并发串口会话和 SSH 会话**；v0.1 的单活动会话限制已在 v0.3 解除。
- 插件安装后对所有 DSH 会话可见；串口数据不写入 DSH Session log，而是保存在插件自己的缓冲区和可选文件中。

### Modules

- **PortCatalog**：枚举 Windows 串口，读取 PNP 设备信息，输出端口描述、类型分类和稳定身份 `stableId`。它是深模块，UI 和会话层只依赖它的简单查询接口。
- **SerialTransport**：串口传输抽象。生产实现 `ChildProcessSerialTransport` 在 fork 出的 worker 进程中持有 `SerialPort`；测试实现可注入字节流、延迟、断线和重连事件。它是核心测试缝。
- **SerialSession**：管理一个串口会话的完整生命周期。负责打开、关闭、读取循环、状态机、自动重连、间歇设备 presence 状态和错误归一化。
- **SshTerminalSession**：管理一个持久 `ssh2` PTY 远程登录会话。维护 headless 屏幕、有界行转录、原始字节回放、状态、输入事件和人类/Agent 输入仲裁。
- **SSH 选项校验**（`host/ssh-options.js`）：所有 SSH 入口共用的目标校验与归一化，保证同一组参数在每个入口的接受与拒绝一致。
- **LineAssembler**：把字节流组装成逻辑行。处理 CR/LF、跨读取块的 UTF-8、超长行和 ANSI 转义序列。
- **LogRingBuffer**：按行数和字节数双上限保存最近日志。满了以后丢最旧行，并累计丢弃计数。
- **EspLogParser**：识别 ESP-IDF 日志格式，提取级别、设备时间和 TAG；无法识别时原样返回。
- **SerialLogService**：Host 半的会话门面。管理所有打开的串口/SSH 会话、active session 选择和烧录 suspend/resume。
- **SerialLogModel**：Client 半的纯状态模块（v0.1 文档中称 `SerialLogStore`），维护会话记录、草稿卡、标签、分栏、过滤条件、设置和 RPC/WebSocket 状态，方便不渲染 UI 直接测试。
- **SerialLogPanel**：Client 半的页面组件，组合左侧 rail、标签栏、终端 pane、发送栏、过滤栏、设置和状态信息。
- **SerialLogSettingsStore**：Client 半的本地设置持久化（v0.1 文档中称 `PluginConfig`），保存默认波特率、缓冲上限、自动重连策略、raw 模式和界面偏好；存储在 `localStorage`。
- **Agent tools**：`serial_log`（只读日志）、`serial_session`（串口连接管理）、`serial_flash`（ESP32 探测/计划/烧录/擦除）、`ssh_terminal`（SSH 远程终端）。

### Port Classification

- 端口分类基于 `VID/PID + PNPDeviceID + 是否存在 COM 接口`，不依赖设备友好名称。
- 已知分类：
  - Espressif `303A:1001`：ESP32 USB Serial/JTAG，归类为原生 USB；
  - Espressif `303A:0002`：ESP32-S2 USB OTG，归类为原生 USB；
  - Silicon Labs `10C4:EA60`：CP210x，归类为 UART 桥；
  - WCH `1A86:7523`：CH340，归类为 UART 桥；
  - FTDI `0403:6001` 和 `0403:6010`：FTDI，归类为 UART 桥；
  - 其他设备归类为未知，但仍允许用户手动连接。
- ESP32 USB Serial/JTAG 是复合设备，Windows 上可能出现两个设备节点。PortCatalog 必须选择带 COM 口的 CDC 接口，不能选择只有 JTAG/WinUSB 的接口。
- 端口身份使用 `serialNumber` 或完整 `PNPDeviceID` 作为稳定键；`COMx` 只作为当前显示路径，不作为持久化身份。
- 分类结果只是 UI 提示，不阻止用户连接未知设备。

### Connection Behavior

- 打开端口时默认 `DTR=false`、`RTS=false`、无流控，不自动复位开发板。
- UART 桥默认波特率 115200，允许用户选择常见值；每个端口记住上次成功使用的波特率。
- 原生 USB 端口的波特率选择器禁用，并显示“USB CDC，波特率忽略”；打开时仍传 115200 作为兼容值。
- 原生 USB 断开后自动重连：
  - 断开后 500ms 开始重试；
  - 重试间隔逐步退避到 2 秒；
  - 面板打开期间持续重试；
  - 用户手动断开后停止重试；
  - 重新出现时按 `serialNumber`/`PNPDeviceID` 匹配，即使 COM 号变化也能恢复。
- 端口被其他程序占用时返回明确错误 `port/busy`，不尝试强制抢占。
- 驱动缺失、设备未知、端口打开失败分别返回可区分的错误码和用户可读提示。
- 关闭会话必须停止读取循环、释放端口、清空订阅，不让后台任务继续占用 COM 口。

### Stream Contract

Host 向 Client 推送的日志流包含以下帧类型：

- **snapshot**：连接或重新打开时发送最近的日志行、端口信息和会话状态，便于 UI 立即恢复上下文。
- **data**：批量发送新日志行；每行包含文本、主机接收时间、来源（`serial`/`flash`/`agent`/`human`）和可选的解析信息。
- **state**：连接中、已连接、重连中、`flashing`、`resuming`、`waiting-device`、`ambiguous`、已断开、错误等状态变化；错误通过 `state` 的 `code`/`message` 字段表达，没有独立的 error 帧。
- **dropped**：因缓冲上限或客户端消费过慢而丢弃的行数。
- **stats**：字节/行速率、累计量、丢弃行数。

Client 通过 DSH Connection RPC 调用 Host 的端点：

- `serialLog/ports/list`、`serialLog/session/open`、`serialLog/session/close`、`serialLog/session/current`、`serialLog/session/list`、`serialLog/session/write`；
- `serialLog/ssh/terminal/open`、`serialLog/ssh/terminal/input`、`serialLog/ssh/terminal/resize`、`serialLog/ssh/terminal/archive`、`serialLog/ssh/terminal/archive-now`；

暂停、过滤、搜索、清空视图等操作只在 Client 侧处理，不能停止 Host 的串口读取，否则会反压设备或丢失数据。

### Log Pipeline and Performance

- Host 读取循环每次读取 4–64 KB，使用流式 UTF-8 解码，按行组装后再批量推送。
- UI 刷新按约 30–60 FPS 批量合并，不能每收到一行就触发一次 React 渲染。
- 环形缓冲默认上限为 100,000 行或 32 MB，以先到者为准；两个值都可通过插件配置调整。
- 缓冲满时丢最旧行并累计 `dropped` 计数，绝不阻塞串口读取。
- 目标性能：持续 1 MB/s 输入时 UI 可交互、日志不崩、内存不无限增长；UART 桥在 921600 波特率下不应丢行。
- 目标稳定性：连续运行 8 小时不崩溃；断线重连在设备重新出现后 2 秒内完成。
- 日志保存为 UTF-8 文本，保留换行和 ANSI 转义序列；第一版不承诺二进制字节级回放。
- Host 侧保留原始读取计数，用于状态栏的字节/秒和行/秒。

### UI and Interaction

- 页面由四部分组成：
  - 顶部工具栏：端口选择、刷新、连接/断开、波特率、清空、保存；
  - 过滤栏：级别、TAG、包含关键字、排除关键字、搜索；
  - 日志视口：等宽字体、时间戳、ANSI 颜色、自动滚动、文本选择；
  - 状态栏：连接状态、端口类型、字节/秒、行/秒、丢弃行数。
- 空状态说明如何连接设备；错误状态提供重试、刷新端口和驱动帮助。
- 原生 USB 端口在端口列表中显示“原生 USB”徽标；UART 桥显示具体芯片类型；未知设备显示“未知串口”。
- 日志视口支持“原始”和“解析”两种显示模式；解析模式启用级别/TAG 过滤，原始模式始终显示原文。
- 所有可见文本走 DSH locale 服务，至少提供中文和英文。
- 样式只使用 DSH 主题变量 `--dsw-alias-*`，不硬编码颜色；明暗主题都必须可读。
- 不使用 iframe，不直接操作 DSH 根 DOM，不替换应用根节点。
- 键盘快捷键至少覆盖：聚焦搜索、暂停/继续、清空、保存、连接/断开。

### DSH Integration

- Host 半通过 DSH Connection 的精确 Fetch 路由 + `client-request`/`server-response` envelope 暴露端口和会话接口；Client 通过 `ctx.connection.rpc.call` 调用，日志通过认证 WebSocket `/serialLog/stream?sessionId=` 推送。该选择避免手写 bundle 依赖 Typert 生成物，同时保留 DSH 的认证和传输适配。
- Client 半通过 `ctx.slots` 注册：
  - `conversation.session.header.utilities` 的入口按钮；
  - `sidebarRightTabs` 与 `sidebar.right.pane.tab` 的右侧栏 tab 和面板；
  - `main` 的 keyed panel 作为兼容挂载点（不是主入口）。
- Client 插件设置 `immediately: true`，使右侧栏 tab 和标题栏按钮在 DSH 启动后即可用。
- 插件必须提供本地化标题、描述、图标和详情文档，安装后在 Plugins 页面显示正确元数据。
- 插件安装是 profile 级操作；安装后所有会话可用，但串口会话本身是机器级的，不绑定某个 DSH 会话。
- 不把串口日志写成新的 Session 事件类型；Agent 读取日志通过独立的 Host 工具读取插件缓冲区，而不是污染 Session log。

### AI Integration

Host 半注册四个 Agent 工具，让模型和人类共用同一批 Session 和插件缓冲区：

- `serial_log`（只读）：
  - `action: ports`：列出端口及 VID/PID/原生或桥分类。
  - `action: tail`：读取当前活动会话的最近 N 行，可按级别、TAG、关键字过滤。
  - `action: search`：在缓冲区内搜索错误/模式，返回有限匹配和上下文。
  - `action: wait`：等待指定模式或级别出现，带明确超时和可选 `waitForDevice`。
- `serial_session`：`open` / `close` / `status` / `list` / `wait-online`，与人类使用同一个 `SerialLogService`。`open` 在已有 active serial session 时拒绝，避免静默替换人类当前会话。
- `serial_flash`：`probe` / `plan` / `flash` / `erase`，AI 与人类同权、无审批；详见下节。
- `ssh_terminal`：`open` / `list` / `write` / `read` / `wait` / `interrupt` / `close`，仅 SSH 远程登录，不提供本机 shell/local PTY。
- 工具输出必须是有界的：默认 100 行，最大 500 行；`serial_log` 结果带 `session`、端口、时间范围、`totalMatches`、`truncated`、`droppedLines`，明确标注截断。
- 工具读取的是插件自己的环形缓冲，不把完整串口日志写进 Session log；工具结果只包含必要的片段，便于人类复核，也避免上下文膨胀。
- 面板的人类 UI 提供“复制 AI 摘要/当前日志片段”入口，方便用户把同一份有界上下文交给 AI；AI 工具结果与面板使用相同的解析、过滤和丢弃统计语义。
- 如果当前没有活动会话，`serial_log` 返回明确的“请先在 dsh-pane面板连接设备”提示，不自动打开端口。

### AI Firmware Flashing

- 串口同时是 ESP32 的程序下载口，AI 使用必须把“查看日志”和“修改设备”严格分开。
- Host 注册独立的受控工具 `serial_flash`，动作：
  - `probe`：用 `esptool` 探测芯片型号、MAC、Flash 大小；失败时给出可诊断错误。
  - `plan`：读取用户明确给出的固件文件，计算 SHA-256/大小，生成包含端口、芯片、波特率、偏移和完整参数的烧录计划；不执行烧录。
  - `flash`：在校验通过后直接执行 `esptool write_flash`；AI 与人类同权，不需要审批弹窗或 token。
  - `erase`：独立 action，直接执行 `esptool erase_flash`；不会作为 `flash` 的默认副作用。
- 使用 `python -m esptool` 或用户配置的 esptool 命令；参数以数组传递，不经过 shell 拼接，避免注入。
- **串口所有权必须始终属于 Host 的同一个逻辑会话**，不能让 AI 或 esptool 单独占用 COM 口而导致人类面板失去观察权：
  - 烧录前 Host 对当前 `SerialSession` 执行 `suspendForFlash()`：暂时关闭物理 transport、保持 session id/缓冲/WebSocket 订阅不变，并发出 `state:'flashing'`；
  - esptool 的 stdout/stderr 逐行写回同一 `LogRingBuffer`，行带 `source:'flash'`（人类面板与 `serial_log` 工具都能读到）；
  - 烧录结束执行 `resumeAfterFlash()`，重新打开原端口并继续串口日志；
  - 人类面板在整个过程中保持打开并显示烧录输出，不出现“COM 口被 AI 占用”的空窗。
- 烧录前必须：
  - 确认固件文件存在、哈希/大小已展示；
  - 如果指定了期望芯片，实际探测芯片必须匹配，否则中止；
  - 确认当前存在活动 Serial Log 会话；没有会话时提示用户先用 `serial_session` 或面板连接；
  - 不存在审批门槛；只要上述校验通过就直接烧录。
- 烧录后：
  - 报告 esptool 的有限输出、退出码、耗时和校验结果；
  - 可选自动恢复串口会话并抓取启动日志；
  - 失败时保留错误现场，给出端口占用、驱动、芯片不匹配、校验失败等可恢复建议。
- AI 不得猜测 Flash 偏移；偏移必须来自用户、构建产物或明确的 ESP-IDF 烧录配置。`plan` 与 `flash` 使用同一份经过校验的计划。

### Agent Loop Observation Guarantee

- 面向 agent loop 工作流：编码、构建、烧录、复位和运行都由 AI 发起，但人类必须能全程观察串口和烧录过程。
- Host 是唯一串口所有者；AI 的 `serial_log`/`serial_session`/`serial_flash` 工具只能通过 Host 的同一个 `SerialSession` 操作，不允许 AI 另开 esptool/串口进程绕过该会话。SSH 会话同理，AI 只通过 Host 的 `SshTerminalSession` 操作。
- 日志行带来源：`serial`/`device`（设备串口）、`flash`（esptool/烧录输出）、`agent`（AI 计划/开始/结束/错误等时间线事件）、`human`（人工输入）。人类面板和 AI `serial_log` 看到同一份 buffer 和来源。
- 面板在 `connected`、`reconnecting`、`flashing`、`resuming` 状态下都保持日志视口和会话 id，不因 AI 操作卸载或清空会话；只有显式 `close`（人类或 AI）才释放会话。
- AI 的 `serial_flash` 直接生成计划并执行：`suspendForFlash()` → 烧录输出实时写回 → `resumeAfterFlash()`；失败、取消、AI 崩溃或工具超时都要在 `finally` 恢复会话。没有审批环节。
- 人类面板显示“AI 正在通过本会话烧录/恢复”的明确状态和操作者提示，避免误以为串口断开。

### Error Taxonomy

至少定义以下可区分的错误：

- `port/not-found`：端口已消失；
- `port/busy`：端口被占用；
- `port/driver-missing`：设备存在但驱动未就绪；
- `port/open-failed`：打开失败，原因未知；
- `port/unsupported`：不是可用的 CDC/串口设备；
- `session/closed`：会话已关闭；
- `stream/overflow`：客户端消费过慢，已丢弃数据；
- `reconnect/timeout`：重连超过配置时限。

UI 对每类错误显示不同提示，而不是统一显示“连接失败”。

### Milestones

- **v0.1（已交付）**：插件壳、端口枚举与分类、单活动串口会话、USB-UART 桥与 ESP32 原生 USB、实时原始日志、主机时间戳、暂停/清空/保存、自动重连、错误诊断、有界缓冲、ESP-IDF 解析、设置持久化、明暗主题/中英文。
- **v0.2（已交付）**：右侧栏 dsh-pane tab、多并发串口会话、串口发送（text/HEX + CLI）、UI 重构；AI 工具 `serial_log`/`serial_session`/无审批 `serial_flash` 早期形态。
- **v0.3（已交付）**：SSH 共享终端（`ssh_terminal` + `serialLog/ssh/terminal/open`）。
- **v0.4（当前）**：间歇在线设备（`presencePolicy`/`stableId`）、AI/human session 生命周期一致、worker 串口隔离与原生句柄释放。
- **发布门禁**：完成 issue 0011 的串口硬件矩阵与 SSH 验收（Agent 工具链 + 人类 UI）后发布 v0.4.0。

## Testing Decisions

### What Makes a Good Test

- 只测试模块的公开行为和可观察输出，不测试私有方法、内部状态字段或具体实现细节。
- 串口相关测试通过 `SerialTransport` 假实现注入确定性字节流、断线、延迟和重连事件，不依赖真实硬件。
- 解析器、行组装、环形缓冲使用表驱动测试，覆盖边界条件和异常输入。
- UI 逻辑优先测试纯状态模块 `SerialLogModel`（v0.1 文档中称 `SerialLogStore`），不把 React 渲染细节当作主要测试目标。
- 真实硬件验收单独列为手工测试清单，不用自动化测试伪装成硬件验证。

### Modules to Test

- **PortCatalog**：VID/PID 分类、复合设备选择、未知设备回退、序列号/PNPDeviceID 稳定身份、端口列表排序。
- **LineAssembler**：`\r\n`、`\n`、单独 `\r`、跨块 UTF-8、超长行、ANSI 转义序列、空行。
- **LogRingBuffer**：行数上限、字节上限、丢最旧行、丢弃计数、snapshot 内容、clear 行为。
- **SerialSession**：打开参数、DTR/RTS 默认值、读取循环、断线状态、自动重连、手动断开不重连、COM 号变化后按身份恢复、间歇设备 `waiting-device`/`ambiguous` 状态。
- **SshTerminalSession**：PTY 字节流、headless 屏幕快照、有界行转录、原始字节回放、输入仲裁、写失败、退出/关闭超时。
- **EspLogParser**：标准 ESP-IDF 行、无 TAG 行、bootloader 行、panic 行、无法解析时原文回退。
- **SerialLogService**：端口列表、打开/关闭、多会话顺序、active session、流帧顺序、snapshot 后接 data、取消订阅后的资源释放。
- **SerialLogModel**：过滤组合、搜索高亮、暂停时继续接收、自动滚动开关、错误状态转换、外部会话采纳。
- **Agent tools**：`serial_log` 输出边界与只读语义、`serial_session` 生命周期、`serial_flash` 校验与 suspend/resume、`ssh_terminal` 七个 action。
- **SerialLogPanel**：安装后在 DSH 中可见、空状态、连接状态、错误状态、明暗主题和键盘操作。

### Test Cases and Prior Art

- 测试基线已建立：当前 450 个测试覆盖 Host 基础模块、串口/SSH 会话、Service/RPC/stream、四个 Agent 工具、间歇设备和 Client 模型/渲染；新增行为先补对应层测试。
- DSH 现有 Terminal 插件的 Host/Client 分层和 Sidebar 面板注册方式可作为架构和集成测试的参照；本插件的串口层是新增领域，测试重点放在 PortCatalog、SerialSession 和 LineAssembler。
- 关键测试用例：
  - 分类夹具：`303A:1001`、`303A:0002`、`10C4:EA60`、`1A86:7523`、`0403:6001`、未知 VID/PID。
  - 行组装夹具：一行被拆成三个读取块；UTF-8 中文字符跨块；`\r\n` 与 `\n` 混合；连续空行。
  - 会话夹具：打开失败、端口占用、读取中拔线、重新插上后 COM 号变化、手动断开。
  - 性能夹具：假传输每秒 1 MB，持续 10 分钟，检查内存上限和 UI 帧率。
- 硬件验收矩阵：
  - ESP32-S3 开发板：UART 桥口 + 原生 USB 口；
  - ESP32-C3 原生 USB Serial/JTAG；
  - CP2102 开发板；
  - CH340 开发板；
  - FTDI 转接板；
  - Windows 10 与 Windows 11；
  - 直连 USB 与经过 USB Hub；
  - 拔插、复位、深睡、快速连续日志。
- 验收标准：
  - 两种连接方式都能在 DSH 内看到实时日志；
  - 原生 USB 拔插后 2 秒内自动恢复；
  - 1 MB/s 输入 10 分钟不崩溃、内存不超过配置上限；
  - 暂停 UI 后恢复，暂停期间的日志仍然存在；
  - 端口被占用时错误提示可理解；
  - 明暗主题下文字对比度满足可读性要求。

## Out of Scope

- macOS 和 Linux 版本。
- 远程 DSH Host、浏览器 Web Serial 方案。
- 24×7 后台日志服务、Windows 服务、开机自启动。
- JTAG/GDB 调试会话（当前只有 ESP32 串口烧录与 SSH 远程登录，不做芯片级调试）。
- 本机 shell、local PTY、ConPTY（SSH 是唯一终端路径）。
- panic/backtrace 的地址还原和符号解析。
- 网络串口、蓝牙 SPP、TCP/UDP 日志源。
- 二进制协议解析、CAN/LIN 解析、Modbus 解析。
- 原始二进制字节级录制与回放。
- 日志上传、云同步、团队共享。
- Agent 自主分析日志（当前只提供 `serial_log` 等工具，不内置自动诊断流程）。
- 自动波特率探测。

## Further Notes

- 当前 DSH Desktop 运行环境为 DSH `0.2.2-rc.5`、Electron 44、Node 24、Windows x64；`serialport` 的 N-API binding 理论上可用，但安装后必须在目标机器上实际打开 CP210x/CH340 和 ESP32 原生 USB 验证。
- 如果 `serialport` 的预编译包在 DSH Electron ABI 下不可用，备选方案是由 Host 启动一个很小的本地串口 helper 进程，通过标准输入输出或本地管道通信；该备选方案不应改变 Client 的 UI 和 Remote 契约。
- 原生 USB 复合设备在 Windows 设备管理器里可能出现两个节点；验收时必须确认插件选择的是带 COM 口的 CDC 接口，而不是 JTAG 接口。
- 插件读取串口属于本机用户权限，不受 Agent 沙箱限制；安装第三方插件等同于信任其代码，插件详情页应明确说明串口访问范围。
- 本仓库没有配置外部 issue tracker；[issues/](issues/README.md) 是本地 issue 索引与记录。PRD 提供产品背景，[DETAIL](docs/DETAIL.md) 提供当前实现说明；每个 issue 对应可独立验证的外部行为。
