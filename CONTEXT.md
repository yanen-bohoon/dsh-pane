# CONTEXT

IO Workbench（IO 工作台）的领域词汇。工程类技能在写 issue、重构提案、假设或测试名时，用这里的词，不要另造同义词。

## 系统

- **Host 半 / Client 半** — 插件分两半。Host 半运行在 DSH 本机 Node 进程里，拥有串口与 SSH 能力；Client 半是右侧栏的界面，只能通过 RPC 与 WebSocket 与 Host 通信。
- **会话（Session）** — 一个受 Host 管理的资源生命周期，带 id、有界缓冲和订阅者。分两种：串口会话、SSH 终端会话。
- **会话注册表（SessionRegistry）** — Host 里唯一知道"哪些会话开着"的地方：id 分配、打开顺序、按种类查活动会话。会话注册时带上种类（`serial` / `ssh-terminal`），服务不再靠检查会话对象来猜它是什么。唯一实现在 `host/session-registry.js`；新增会话种类 = 加一个种类和一个投影，不是改每个调用点的谓词。
- **端口目录（PortCatalog）** — 枚举本机 COM 口并分类为原生 USB / UART 桥 / 未知串口，提供稳定身份 `stableId`。
- **行装配（LineAssembler）** — 把字节流切成逻辑行，处理 CR/LF、跨块 UTF-8 与 ANSI 转义。
- **环形缓冲（LogRingBuffer）** — 按行数与字节数双上限保存最近的日志，满了丢最旧行并累计丢弃数。
- **ESP-IDF 解析（EspLogParser）** — 把一行日志拆成级别、设备时间、TAG 与消息；无法识别时原样返回。唯一实现在 `host/esp-log.js`，由 `scripts/sync-esp-log.mjs` 内联进 Client；改完必须重跑脚本并让漂移测试通过。
- **来源标记（source）** — 每条日志行的归属：`serial`/`device`（设备）、`flash`（esptool）、`agent`（AI 时间线）、`human`（人工输入）。
- **存在策略（presencePolicy）** — `strict`：设备消失即错误；`intermittent`：会话跨离线保留，进入 `waiting-device` 等待设备重新出现。
- **串口操作代理（serial CLI）** — 插件独占全部串口会话，`host/serial-cli-bridge.js` 在 `127.0.0.1` 暴露 token 保护的 JSON-RPC，`scripts/serial-cli.mjs` 供 Agent 后台脚本执行 `status/open/close/read/write/tail/flash`；脚本不直接打开 COM，也不产生聊天通知。
- **设备（device）** — 可连接的目标：COM 口身份（`stableId`/`path`）或 SSH 端点（`host:port` + 认证）。由 `client-src/model/serial-log-device-store.js` 持久化，供「设备管理」使用。**与历史会话记录是两种东西**：历史记录是一次会话的日志，设备是连接信息；删历史不删设备，删设备不删历史。
- **可见范围（scope level）** — 调用方能看多少：`global`（全部）/ `project`（当前工作区）/ `session`（当前会话）。一个设置同时作用于设备、会话、归档和历史，因为四者都走同一个 `entryVisible(记录, scope)`。**未知的等级落回 `project`，不是 `global`**；`session` 级别下没有调用方会话 id 时**匹配不到任何记录**，而不是放行全部。
- **操作结果（operation result）** — Host 向调用方报告一次串口/SSH 操作的结果：`{ ok, error: { code, message } }`，失败时可带顶层附加字段。错误码白名单与四个会话投影（`sessionInfo`/`sessionState`/`sessionStats`/`snapshotOf`）的唯一实现在 `host/operation-result.js`，RPC、四个 Agent 工具与串口操作代理共用；参数解析与动作分发仍留在各自的适配器里。
- **Client 状态层（client state）** — 不依赖 React 的状态机与存储：设置、历史、设备、端口列表、`SerialLogModel`、SSH 终端 viewport/model。真实源码在 `client-src/`，由 `scripts/build-client.mjs` 内联进 `client.js` 的标记区；产物仍是单文件 bundle，不要手改生成区。
- **生成区（generated region）** — `client.js` 里由 `scripts/build-client.mjs` 从 `client-src/` 内联的标记区。依赖方向单向：手写半可以读生成区，生成区不得读手写半。生成区之间也必须用真实 `import` 声明依赖（构建时被剥掉，只为让依赖图可读、让模块能独立导入），唯一豁免是加载器边界 `lib/ui-runtime`。`npm test` 的漂移测试、隔离测试与构建期检查共同保证这一点；新增跨半引用是构建失败，不是风格问题。
- **主题判定（theme detection）** — 深色/浅色的唯一判定，源文件 `client-src/lib/theme.js`，由构建脚本内联进 Client；来源标记配色与终端主题都只认它，不得各自内联一套判断。

## SSH

- **配置档案（profile）** — 一套可复用的 SSH 连接参数：host、port、user、认证方式、密钥。
- **托管密钥（managed key）** — 插件生成并加密保管的 Ed25519 私钥；任何接口都不返回明文。
- **host key 指纹** — 目标机主机密钥的 SHA256；首次连接按 TOFU 记录。
- **dev-auto** — 全局 host key 策略：指纹变化时自动更新并留下审计事件，不阻断连接。
- **headless 屏幕（TerminalScreen）** — 终端会话维护的可见屏幕镜像（可见行、光标、尺寸、altScreen、title），同时支撑人类 xterm.js 视图与 AI `snapshot`。
- **输入仲裁（TerminalInputArbiter）** — 人类与 agent 对同一终端的输入所有权、租约与队列。
- **按键编码（terminal keys）** — 命名键到 xterm 字节的唯一映射表，源文件 `host/terminal-keys.js`，由构建脚本生成进 Client；`keysToBytes`（Buffer）留在 Host，`keyEventToBytes`（KeyboardEvent）两侧共用。
- **SSH 连接失败码（ssh failure codes）** — 两种 `ssh2` 传输（命令执行、PTY）共用的失败词汇：`ssh/auth-failed`、`ssh/key-not-authorized`、`ssh/host-key-verification-failed`、`ssh/host-not-found`、`ssh/connection-failed`。唯一实现在 `host/ssh-failure.js`；新增码必须同时加进 Client 的错误表，否则会退化成通用"连接失败"横幅。
- **SSH 选项校验（ssh options）** — 什么是合法的 SSH 目标：host/user 字符集、端口范围、超时与终端尺寸边界，以及控制字符的 caret 转义。唯一实现在 `host/ssh-options.js`，PTY 终端传输、档案库、bootstrap 探测与 RPC 入口共用，保证同一组参数在每个入口的接受与拒绝一致。新增 SSH 入口必须走它，不得自己校验。

## 烧录

- **烧录窗口（flash window）** — 独占串口的一段区间：物理 transport 被释放，但会话 id、日志缓冲与订阅者保持不变；区间结束后恢复，或按设备丢失处理。唯一入口是 `SerialLogService.withFlashSuspended`。
- **设备丢失（device loss）** — 烧录或探测期间物理设备消失。走 `noteDeviceLost` 而不是 `resumeAfterFlash`：间歇会话进入 `waiting-device` 保留，严格会话置错误。两者语义不同，不可互相替代。
- **烧录计划（flash plan）** — 固件路径、SHA-256、大小、偏移、芯片与完整命令。`flash` 必须使用已校验的计划；偏移不得猜测。
