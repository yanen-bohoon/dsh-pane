<p align="center">
  <img src="icon.svg" width="88" alt="dsh-pane icon">
</p>

<h1 align="center">dsh-pane</h1>

<p align="center">
  <b>Every device operation, in plain sight.</b><br>
  设备操作，全程可见。Agent 动手，你始终在场。
</p>

dsh-pane（中文名「明窗」——一块透明的玻璃，设备在动，你看得见）是 DeepSeek Harness（DSH）的串口 / SSH 工作台插件。它把 Agent 对串口与 SSH 的调用收口到同一组会话里：人和 AI 看到的是同一条字节流、同一个终端、同一份记录。人不用事后翻日志，AI 也不用另开一条连接。

![Agent 与人工输入配色](docs/input-colors.png)

Agent 输入（紫色）与人工输入（琥珀色）在同一个终端里一眼可分。

## 它解决什么

- **看不见**：Agent 打开串口、发指令、烧录，面板里应该同时看得到，而不是等它做完才汇报。
- **对不上**：AI 开的会话和人工开的会话常常是两套状态；这里只有一个 Host 会话，谁开的都进同一个列表。
- **收不住**：串口是独占资源。谁在发、发到哪、有没有人在等，必须在一个地方说得清。
- **复盘难**：日志、终端画面、人工 / Agent 输入事件分开保存，事后能还原“谁在什么时候做了什么”。

## 能力

### Pane View：实时观察

- 右侧栏工作台 + 会话标题栏入口按钮，不占用左侧栏。
- 串口与 SSH 会话混排在同一个会话列表、同一套标签页和分栏里。
- 三种布局：单栏、左右分栏、上下分栏；每个 pane 独立搜索、过滤、暂停、清空、保存、AI 摘要。
- 串口发送：文本 / HEX、CRLF/LF/CR/无、UTF-8/ASCII；终端内单行输入条，或内联 CLI 模式。
- ESP-IDF 日志解析：`I/W/E/D/V (time) TAG: message`；原始 / 解析双视图，级别、TAG、include/exclude、搜索组合过滤。
- 有界缓冲：默认 100,000 行 / 32 MiB，超出丢最旧行并计数；实时字节/行速率、丢弃行数。
- 深浅色跟随 DSH 主题；中英文界面；快捷键 `Ctrl/Cmd+K` 搜索、`Ctrl/Cmd+Shift+P` 暂停/继续、`Ctrl/Cmd+Shift+L` 清空、`Ctrl/Cmd+S` 保存、`Ctrl/Cmd+Enter` 连接/断开。

### 历史（Pane Trace）：复盘

- 只列真正留下内容的已结束会话：没有可显示内容的、没有会话记录的，不进入历史。
- COM / SSH 分栏；每条记录带逐行时间戳，可切换 HEX 显示。
- 打开记录查看终端存档；人工 / Agent 输入作为独立事件流水保存，谁输入了什么可审计。
- **历史与设备是分开的**：删一条历史记录不会忘记设备；删设备也不会删掉它的历史记录。

### 设备管理

设备是“可以连的东西”（COM 口身份或 SSH 端点），不是某一次会话。设备单独持久化，可从设备行直接重连；历史记录只记录发生过什么。两者互不牵连。

### SSH

- 持久 SSH 终端会话，人类用 xterm.js 看，AI 用 `@xterm/headless` 镜像同一份 PTY 字节。
- 屏幕快照返回可见行、光标、尺寸、`altScreen`、标题，ANSI/OSC 已剥离；也可读共享的有界转录。
- 输入仲裁：人一敲键盘就接管，Agent 的排队操作需重新获取；输入标记区分 human / agent，远端输出标记为 device。
- 认证：托管密钥（首次一次性密码引导，后续可轮换 / 修复）、外部 identity file、Host 侧不提示密码；主机密钥 TOFU，可查看指纹变更。
- 断线重连保留会话与缓冲区；SSH 只观察远端转录，**没有本地 shell / 本地 PTY / ConPTY 路径**。

### SSH 命令黑名单

Agent 通过 SSH 发起的命令会在写入 PTY 之前经过 Host 侧黑名单；人类手动输入不检查。

- **A 类（硬拦截，默认开启）**：删根 / 家目录 / 系统目录、格式化、写块设备、关机重启、停 SSH、写 `authorized_keys`、关防火墙、`curl … | sh` 等。
- **B 类（拦截，需人工执行）**：工作区之外的 `rm -rf`、`git reset --hard` / `git clean -fdx`、强推主分支、停系统服务、`mount`、`crontab`、`ssh -R` 等。
- **C 类（只记录）**：读私钥 / 凭据、`env`、`scp` / `rsync` 外传、`history` 等。
- **自定义**：只做全量匹配，不做模糊识别。

设置 → `SSH 命令黑名单` 里四类可以单独开关，默认只开 A；点类名查看该类规则、用途和历史拦截次数。命中时 Agent 拿到 `terminal/command-blocked` 和具体规则，终端顶部显示红色 `已拦截`，计数持久化在 Host 侧。

按行检查：逐字符输入也会在 Enter 前检查整行。这是安全网，不是沙箱——混淆写法仍可能绕过，真正的强约束要靠白名单或逐条人工确认。

![SSH 命令黑名单](docs/guard-blocked.png)

### 烧录（ESP32）

- `serial_flash`：`probe` / `plan` / `flash` / `erase`，与人工同权、无审批提示。
- 烧录期间同一个串口会话被挂起再恢复，esptool 输出实时回到面板，标记 `flash` 来源。
- 烧录前 `plan` 给出固件路径、SHA-256、大小、端口、offset 与命令预览；`plan` 不需要 esptool，`probe` / `flash` / `erase` 需要。
- 设备在烧录中消失走 `flash/device-lost`；间歇设备离线时 `flash` 立即返回 `device/offline`（除非给 `waitForDeviceMs`）。

### Agent 接口

Agent 侧工具（当前实现名，`pane_*` 是后续产品命名）：

| 工具 | 动作 | 说明 |
|---|---|---|
| `serial_log` | `ports` `tail` `search` `wait` | 只读访问同一份串口缓冲 |
| `serial_session` | `open` `close` `status` `list` `wait-online` `write` | 与人工共享同一个 Host 串口会话；`write` 以 `source:'agent'` 写入 |
| `serial_flash` | `probe` `plan` `flash` `erase` | 无人审批、与人工同权；共用串口会话 |
| `ssh_terminal` | `profiles` `open` `list` `snapshot` `type` `keys` `write` `read` `wait` `exec` `interrupt` `archive` `close` | 持久 SSH 会话；`profiles` 列出本项目的托管档案，`open` 用 `profileId` 走托管密钥；`read` 默认读屏幕，`mode:"transcript"` 读转录 |

Agent 不需要、也不能另开一个 COM 口或第二条 SSH 连接：所有操作都落在面板看到的同一个会话上。

### 后台脚本

`scripts/serial-cli.mjs` 通过 `127.0.0.1` 上带 token 的本地 JSON-RPC 代理执行操作，适合 Agent 的后台脚本，不产生聊天通知：

```text
status  open  ssh-open  ssh-write  close  read  write  tail  flash
```

所有动作由插件 Host 进程执行，脚本不直接打开 COM 口。

#### 宿主没开的时候（退出码 3 / 4）

接头文件找不到、或文件里的进程已经没了、`/health` 也不再应答，才是「宿主没在运行」。脚本既不静默失败、也不自己决定启动：

| 码 | 含义 |
|---|---|
| 0 | 成功 |
| 1 | 一般失败（原有） |
| 2 | `tail` 超时且没有匹配行（原有） |
| 3 | 需要宿主：宿主没在跑，也没有被允许直接启动 |
| 4 | 启动宿主失败：找不到可执行文件（`reason:"not-found"`）或等到超时（`reason:"timeout"`） |

**Agent 的硬规矩：拿到退出码 3 必须先告诉 owner 并等他同意，同意后才执行 `launchCommand`；不许自己决定启动。** 这条规矩同时写在退出码 3 的 `prompt` 文案里——文档可能缺失，命令行的输出一定跟着 Agent 走。

退出码 3 时 stdout 只有一行：

```json
{"ok":false,"error":"host-not-running","action":"status","prompt":"Agent 想用串口插件（status），但桌面端宿主没在运行。请先把这件事告诉 owner 并等他同意，同意后才执行 node \"...\\scripts\\serial-cli.mjs\" host open --app desktop；不要自己决定启动。","canLaunch":["desktop"],"launchCommand":"node \"...\\scripts\\serial-cli.mjs\" host open --app desktop"}
```

`launchCommand` 是绝对路径（`fileURLToPath` 算出来的），Agent 的 cwd 不在仓库根也能直接执行。

宿主自己的三个动作：

```text
host status                                      宿主在不在（两种结果都是退出码 0）
host open [--app desktop] [--wait 秒]            不在就启动，并等这一次启动写出的、/health 确认活着的接头文件（默认等 60 秒）
host remember [--path exe] [--yes] [--ask always] 记住路径；静默自动启动要显式 --yes
```

`host remember` 不带 `--yes` 只记路径、仍然每次先问；带 `--yes` 才写 `askBeforeLaunch:false`（此后宿主没开就静默启动，只在 stderr 留一行说明），所以 `--yes` 只在 owner 明确说过「以后不用问」时才许带。`--ask always` 改回每次都问。`--path` 必须指向已存在、CLI 能启动的类型（`.exe`/`.cmd`/`.bat`/`.mjs`/`.js`），否则退出码 64，绝不写一条「记住了但用不了」的偏好。

记住的选择写在 `%LOCALAPPDATA%\dsh-serial-log\launcher.json`，里面只有 app / appPath / askBeforeLaunch / 时间，没有 token、没有 URL。

**怎么判断宿主在不在**：按候选顺序（见下）**逐个**读接头文件，每读到一份就打一次免 token 的 `GET /health`，结果分三态，**第一个判活的候选就是宿主**，某份是死文件就继续试下一个，绝不因为「读到一份文件」或「读到一份死文件」就下结论：

| `/health` 的结果 | 怎么算 |
|---|---|
| 回了 `{ok:true, pid}` | **活着**，pid 以它为准（文件里的 pid 可能过期） |
| 端口答了但答的不是我们的 `/health`（非 2xx、body 不是 JSON、形状不对：`text/html` / `text/plain` / 空 body / 302 无 `Location`），或者确实没人：连接被拒（`ECONNREFUSED`）、主机或名字不可达、URL 本身非法（`http://%` 这类） | **死**：不退回「pid 活着就算活」，否则残留文件里的 pid 被无关进程复用时，命令行会永久报「在跑」、`host open` 永不启动 |
| 问了没回（超时），或认不出的错误（例如对端接了就砍连接 `UND_ERR_SOCKET`、空 host 的 `http://` 走的是 `TimeoutError`、`file:` 这类非 http 协议） | **拿不到证据**：只这一类回退「宿主进程还活着吗」——活着就按在跑处理，pid 也不在才算死 |

第二条与第三条的分界是「有没有拿到否定的答案」：超时说明不了任何事，而**一旦拿不到证据就去启动**，宿主越忙（事件循环被卡 >1.5 秒）越容易被再开一个窗口，每次调用都再开一个（评审 B3 实测的发射循环）。第三条兜不住的情况只有「超时 + pid 恰好被无关进程复用」，这个残余风险写在自测记录里。

**接头文件写在哪**（两处，内容逐字相同）：

1. **固定目录**（与临时目录策略无关，主位置）：`%LOCALAPPDATA%\dsh-serial-log\cli-<pid>-<token 前 8 位>.json`（其它平台：`$XDG_RUNTIME_DIR/dsh-serial-log/`，没有 `XDG_RUNTIME_DIR` 就退化到 `~/.local/state/dsh-serial-log/`）。**每个宿主实例一份**：多开桌面端、或同一进程里两个窗口各加载一次插件，各自写自己的文件，谁都不会因为「别人先到」而沉默。
2. **老位置**（过渡期兼容，见下）：`%TEMP%\dsh-serial-log-cli.json`，给还没升级的老 CLI 用。

两处的内容都是 `{ url, token, pid }`；目录 0700、文件 0600（Windows 上 mode 位不生效，实际由 `%LOCALAPPDATA%` 继承的 ACL 决定：当前用户可读写，SYSTEM 与 Administrators 完全控制，由 IDE 派生的工人组只读——工人 CLI 必须读得到）。

- 宿主启动时：目标位置已有**别人的活文件**（pid 活着、且那个 url 的 `/health` 回的也是这个 pid）就不覆盖；已死的旧文件（pid 不在或 `/health` 明确没人应）直接覆盖。探测超时不当成「被占用」：被写的是本实例自己那份，拒写等于让自己隐身。
- 宿主正常退出：只删自己写的那两处（token 与 pid 双重比对）；别人的活文件、读不出来的半截文件都不碰。
- 写文件用「临时文件 + rename」的原子替换（与 `host/ssh-storage.js` 同一份实现），另一个宿主不会读到半截内容。

**过渡双写（老 CLI 兼容）**：这台机器上除本 worktree 外的检出跑的都还是老 CLI，而老 CLI 只读 `%TEMP%\dsh-serial-log-cli.json`；宿主不写老位置的话，老 CLI 面对活着的宿主会报「没开」并提示去开桌面端。所以宿主同时写老位置，两处内容一致。

**老 CLI + 多实例的上限（已知限制，别据此再启动）**：老位置是**单文件**，多个实例时由最先发布的那份占用（后到者不覆盖它）；先到者退出后老位置被清掉，此时**老 CLI 看不到还活着的第二个实例**（老 CLI 没有目录扫描能力），它会报「没开」并建议开桌面端。**这个「没开」不是事实：不要据此执行启动**（`host open` 或按提示启动都会多开一个实例）。过渡期请优先用新 CLI；判不准就先跑一次新 CLI 的 `host status`。**撤除条件**：全仓检出都换成含固定目录的 CLI 之后，删掉双写与这一节。

**多实例时命令行连谁**：固定目录里按「先发布的优先」（文件 mtime 升序）逐个判活，所以连到**最先启动**的那个宿主；它退出后下一个立刻顶上。先到者的窗口里那些串口会话，Agent 用命令行看不到。

**接头文件候选位置**（按顺序逐个判活，第一个活着的胜出）：

1. `DSH_SERIAL_CLI_DISCOVERY_FILE`（设了就**只认它、宿主也只写它**——不再写其它位置，所以也就没有老 CLI 兼容；测试与高级用户用）
2. 固定目录里的全部实例文件 `cli-<pid>-<token 前 8 位>.json`（先发布的优先；其它平台见上）
3. `os.tmpdir()`
4. `%LOCALAPPDATA%\Temp`
5. `%USERPROFILE%\AppData\Local\Temp`
6. `%SystemRoot%\Temp`

后四条是老宿主与沙箱环境留下的：工人进程的 `TEMP` 被重定向到会话私有目录，老宿主写在未重定向的用户 Temp 里。**启动宿主时 CLI 仍会把 `TEMP`/`TMP` 还原成 `%LOCALAPPDATA%\Temp` 再传给它**，这样即使被拉起来的是老版本宿主，文件也落在别的会话看得见的地方。

可执行文件**逐级**找：偏好里的 `appPath` → `DSH_SERIAL_APP_PATH` → 卸载项的 `DisplayIcon` → 开始菜单里名字含 `DeepSeek Harness` 的快捷方式；显式路径失效也继续往下试，全都不中才报 `not-found`，`tried` 里同时列出试过的具体路径与探测位置（`registry:` / `start-menu:` / `platform:` 前缀）。测试和高级用户用 `DSH_SERIAL_CLI_LAUNCHER` 指向替身，避免真的弹出桌面端。

## 项目隔离

一个 DSH 工作区就是一个项目。作用域设置为三档：

| 级别 | 能看到什么 |
|---|---|
| `global` | 全部项目、全部会话 |
| `project`（默认） | 调用方 DSH 会话的 `cwd` 对应的项目 |
| `session` | 只看到调用方这个 DSH 会话创建的东西 |

规则只有一处：Host 从调用方 DSH 会话推导项目键，`session/list` 把它实际筛选用的键回传；客户端只接收、不推导，所有本地消费者（卡片、历史、设备管理）走同一个可见性谓词。**“还不知道项目”时不显示，而不是落回默认项目或展示全部。**

同一套作用域覆盖会话、SSH 配置档案、终端存档、设备与历史。

## 间歇设备

会休眠、会让原生 USB 消失的发送端，按“预期离线”处理而不是报错。`presencePolicy: "intermittent"` + `stableId`：

| 选项 | 含义 |
|---|---|
| `presencePolicy` | `strict`（默认）或 `intermittent`；间歇模式必须有 `stableId` |
| `stableId` | PnP id 或序列号；旧的 COM 路径只是提示 |
| `absenceTimeoutMs` | `0`（默认）永久等待；正数在超时后以 `device/timeout` 结束并保留历史 |
| `reconnectDelaysMs` | 发现退避，默认 `[250,500,1000,2000,5000,10000]` |
| `waitForDeviceMs` | 仅用于 open / flash：`0` 立即返回待设备会话，正数等待发现 |

`waiting-device` 期间会话 id、缓冲、订阅者、过滤器都保留；设备回来时路径迁移（例如 `COM18 → COM21`），工作流事件写入共享缓冲。多个匹配设备报 `ambiguous`，不猜。

## 背压丢帧与断流提示

Host 在 `bufferedAmount > 8 MiB` 时为保护自己而丢弃**除快照外**的所有帧（`host/stream.js`）。合帧之后一帧最多 2000 行 / 256 KB，所以一次丢弃最多 2000 行，而界面原先完全不知道。这里的难点不是「发个提示」，而是**提示本身也会被丢**：消费者停摆时，任何单独发出去的「我丢了 N 行」都会被同一个闸门丢掉。所以计数不放在单独一帧里，而是搭在每一帧上。

### 新增字段（只新增，不改既有字段语义）

`data`、`snapshot`、`stats` 三种帧各新增 4 个字段，都是**本连接**的累计值，由 `host/stream.js` 的发送闸门维护：

| 字段 | 语义 |
|---|---|
| `streamSeq` | 本连接被「提供」过的第几帧（`data`/`snapshot`/`stats` 各占一个号，**被丢弃的也占号**）。每次 WebSocket 升级重新从 1 开始 |
| `streamLines` | 本连接累计提供的日志行数。只累加 `data` 帧的行（快照里的行是重发，不计入） |
| `streamDroppedFrames` | 本连接被闸门丢掉的帧数。含 `state`/`event`/`dropped` 这类不占序号的帧 |
| `streamDroppedLines` | 本连接被丢掉的帧里的日志行数。只含 `data` 帧的行，所以它和用 `streamSeq`/`streamLines` 算出来的缺口严格相等 |

既有字段（`data.lines`、`snapshot.lines`/`droppedLines`、`stats.*`、`state.*`）语义一个都没动；`stats.droppedLines` 仍然是环形缓冲丢的行，`streamDroppedLines` 是流层丢的行，两件事不混。正常速率下帧数与改前相同——计数只是字段，不发额外的帧。

可复核口径（评审 S6）：「65 个 `data` 帧只发 67 次」指的是 `node scripts/bench-stream-backpressure.mjs` 的 `normalRate` 段：150 行/秒、7 行/帧、跑 3 s，65 个 `data` 帧进 → `sent: 67` = 1 个订阅快照 + 65 个 `data` + 1 个 `stats` 心跳；同段还打印 `notices`/`silentNotices`（都应为 0）与 `bufferedMiB`（0.058）。换成改前的 `host/stream.js` 跑同一输入，帧数与帧型序列相同（评审 R1 已逐字复核，唯一差异是 4 个新字段）。

### 客户端怎么「一定」发现：两个判据，互不依赖

**(a) 有帧 → 用累计计数算缺口。** 客户端把相邻两帧相减（`client-src/model/serial-log-model.js` 的 `#trackStreamAccounting`）：

```
丢弃行数 = 本帧.streamLines - 上一帧.streamLines - 本帧.lines.length
```

只要有任何一帧送达，缺口就能算出来；恢复后送达的**第一帧**就带最新计数（`stats` 心跳每秒一帧，串口空闲也有）。这条判据**不存在「提示帧自己被丢」的失败模式**。

**(b) 没帧 → 用「多久没收到帧」判据（评审 B1）。** 只有 (a) 是不够的：消费者永久零读取、或链路半开（缓冲永远排不空）时，`data`/`stats` 全被同一个闸门丢掉，客户端一帧都收不到——任何「由帧带出来的账」都不会到达，界面会停在「速率 1.2 MB/s、日志不动、零提示」的假活着状态。所以客户端另外维护 `streamLastFrameAt`（开流时起算、收到任何一帧就刷新），复用已有的 1 s ticker 检查：

- 判据：`state === 'connected'` 且距最后一帧 ≥ **3 s**（`STREAM_SILENT_TIMEOUT_MS`）→ 显示「数据流已中断 N 秒」。
- 为什么是 3 s：Host 连接期间每秒一帧 `stats`，串口空闲也发；3 s 等于连丢 3 个心跳，比一次长重绘（渲染预算是 200 行量级、最坏百毫秒）宽得多，又能赶在用户以为「日志只是没输出」之前点名。判据跑在 1 s ticker 上，所以提示最初出现在 3–4 s（实测 3.06 s）。
- 任何一帧到达（`data`/`stats`/`snapshot`/`state`）就立刻收掉这条提示；`state` 不是 `connected`（等待设备、重连中、已断开）时不计静默，避免把「预期离线」误报成卡死。
- 实测：150 行/秒 + 每秒心跳连续 3.6 s，`streamSilentMs` 始终 0、提示 0 条（`test/stream-gap-client.test.mjs` 有回归用例）。

### 三条提示：语义不同，可以同时出现

| 提示 | 判据 | 含义 | 动作 |
|---|---|---|---|
| 数据流已中断 N 秒（`data-dsl-stream-silent`） | (b) 超时判据 | 一帧都收不到：日志、状态、速率全停在最后一帧，等待不会自愈 | 重新加载会话 |
| 数据不连续：已丢弃 N 行（`data-dsl-stream-gap`） | (a) 计数缺口 | 还在收帧，但中间少了 N 行 | 重新加载会话 |
| Host 缓冲已溢出：N 行不可恢复（`data-dsl-stream-lost`） | 既有 `droppedLines > 0` | 环形缓冲已把这些行挤掉，重载也补不回 | 无（信息提示） |

- 三条各自常驻、互不覆盖：静默→恢复的瞬间会同时看到「已中断 N 秒」和「已丢弃 M 行」，后者消失时机由各自的证据决定。
- 丢行提示里还会附一行 `data-dsl-stream-stale`：「期间有状态帧被丢弃，状态与错误原因可能不同步」；判据是 Host 的 `streamDroppedFrames` 增量大于 `streamSeq` 缺口（等于有「不占序号」的 `state`/`event` 帧被丢），一帧完整 `state` 到达即解除。
- 提示用 `role="status"` + `aria-live="polite"`：计数最多每秒更新一次，不用 `alert`，免得读屏器逐帧播报。

### 重连 / 重订阅 / 清空的语义

- 计数是**本连接累计**：每次 WebSocket 升级从 `streamSeq = 1`、`streamLines = 0` 开始，第一帧是快照。客户端把快照当重新定基（整段换成 Host 环形缓冲的内容），所以**重连不会被报成断流**；也**不会漏报**——停摆期间丢的行只要还在缓冲里，重订阅的快照会把它们带回来。
- **重载的顺序（评审 S3）**：`reloadStream` 只清基线（`streamSeq`/`streamLines`/`streamDroppedFrames`），**不清缺口**；缺口由「新快照到达」来清。开流失败（Host 不可达 / 握手失败）时返回 `false`，提示与计数原地保留——否则一次失败的重载会把唯一证据抹掉。
- **永久丢失去哪看（评审 S1）**：环形缓冲溢出后，被挤掉的行重载也补不回，所以 `droppedLines`（既有字段、Host 累计）现在有独立提示；重载后它**继续显示**，不会因为换了个快照就看起来补齐了。
- **清空日志（评审 S4）**：清空是对「已经发生的丢失」做一个了结——丢行提示与 `streamGapLines` 复位，但流基线保留（否则清空后的下一帧会被当成新基线，把之后的缺口吞掉）。「不可恢复」提示不受清空影响：那些行确实已经不在 Host 缓冲里。

### 阈值与两条取舍

- **阈值 8 MiB 默认不动**。它对应的是「消费者长时间停摆」而不是慢一拍：0.65 MB/s 要约 13 s 才触顶、2.7 MB/s 约 3.1 s、消费者 0.4 MB/s 时约 33 s；8 MiB ≈ 32 个满帧（2000 行 / 256 KB），按 33 ms 合帧也只够约 1 s 的满帧量，实测的小帧（242 行 × 80 字符）从触顶到恢复约 2 s——已是最小可用缓冲，再调小会把一次长重绘误判成停摆，调大只是让 Host 多占内存。**要改由 owner 定**，这里只给数据。
- **丢 `state` 帧不重放，但不再假装无事**：2 s 的 `serialLog/session/list` 轮询只兜底 `state` 本身，不兜底被丢帧里的 `message`/`code`（串口的 list 条目不携带 error）。所以客户端用 `streamDroppedFrames` 增量识别「有非计数帧被丢」，并在丢行提示里明写「状态与错误原因可能不同步」；一帧完整 `state` 到达即解除。这样不扩 RPC 契约，也不用猜状态。`event`/`dropped` 帧同样不占 `streamSeq`，丢它们不会误报缺口。


## 安装

**前置条件**

- DSH Desktop `0.2.2-rc.5` 或更新（内置 Node 24）
- Windows 10 / 11 x64（主要开发与验收环境）
- ESP32 设备通过 USB-UART 桥（CP2102 / CH340 / FTDI）或原生 USB Serial/JTAG 连接

**安装到 DSH**

这个 bundle 没有发布到 npm，需要从本仓库安装：

1. 用 DSH 的「插件 → 添加插件」选择本仓库目录；
2. 确认 `@local/dsh-serial-log` 已加入当前 profile 的 bundle 列表并启用；
3. 重启 / 重载插件后，右侧栏出现 `dsh-pane` 标签，会话标题栏右侧出现入口按钮。

命令行等价方式（`dsh plugin` 的其余参数直接交给 pnpm）：

```powershell
dsh plugin --profile desktop add link:C:\path\to\dsh-pane
```

> 安装标识仍是 `@local/dsh-serial-log`，这是为了已有 profile 的 link 安装能继续工作，不是产品名。

## 配置与数据

设置（`dsh.serial-log.settings.v1`，浏览器 localStorage）：

| 键 | 默认 | 说明 |
|---|---|---|
| `defaultBaudRate` | `115200` | 新会话默认波特率 |
| `maxLines` | `100000` | 每会话保留行数上限 |
| `maxBytes` | `33554432` | 每会话保留字节上限（32 MiB） |
| `autoReconnect` | `true` | 原生 USB 按 `stableId` 自动重连 |
| `defaultRawMode` | `false` | 默认原始 / 解析视图 |
| `showTimestamps` | `false` | 行时间戳 |
| `showLevel` | `false` | 行级别标记 |
| `scopeLevel` | `project` | `global` / `project` / `session` |
| `sendMode` | `composer` | `composer` / `cli` |

其它本地数据：会话历史 `dsh.serial-log.session-history.v1`、设备 `dsh.serial-log.devices.v1`、SSH 草稿 `dsh.serial-log.ssh-draft.v1`。Host 侧 SSH 档案、审计、主机密钥与终端存档位于 `~/.dsh/storages/io-workbench/ssh/`；SSH 私钥由 DSH credentials 管理，密码从不落盘。

### 串口日志落盘与保留期（Host 侧）

串口收到的行**每装配出一行就落盘**，与界面订不订阅无关：界面卡住、关掉面板都不影响文件。Host 侧配置（环境变量，非法值会在启动时打一条告警并按默认值处理）：

| 配置 | 环境变量 | 默认 | 含义 |
|---|---|---|---|
| `logRetentionDays` | `DSH_SERIAL_LOG_RETENTION_DAYS` | `3` | 按天保留。**0 或负数 = 不按天删**，但仍受下面的容量上限约束 |
| `logMaxProjectBytes` | `DSH_SERIAL_LOG_MAX_PROJECT_BYTES`（也认 `DSH_SERIAL_LOG_PROJECT_MAX_BYTES`） | `2147483648`（**2 GiB**） | 每项目容量上限。与「3 天」**两层同时生效、谁先触发谁删**；`0` = 关掉容量这一层 |
| `logFsyncIntervalMs` | `DSH_SERIAL_LOG_FSYNC_INTERVAL_MS` | `1000` | fsync 间隔（200..5000 ms）⇒ **崩溃最多丢最近 1 秒**。**0 不是「关掉 fsync」**，会被当成默认值并告警 |
| `logCompressOnClose` | `DSH_SERIAL_LOG_COMPRESS_ON_CLOSE` | `true` | 会话关闭后把 `lines.ndjson` 压成 `lines.ndjson.gz`（实测约 11.8×，容量压力主要靠它降） |
| `logPruneIntervalMs` | `DSH_SERIAL_LOG_PRUNE_INTERVAL_MS` | `3600000` | 定时清理间隔（按小时级；最低 1 分钟）。每次只打一行汇总日志。打开面板时还会有一次（item 27 的查看器调 `serialLog/logs/prune`） |
| `logDrainTimeoutMs` | `DSH_SERIAL_LOG_DRAIN_TIMEOUT_MS` | `5000` | `close()`/`flush()` 等写队列排空的上限；超时**如实报 `logs/drain-timeout`** 并把没写成的行记进丢失数（不许假装写完、不许让「断开」永远转圈） |

- **位置与格式**：`~/.dsh/storages/io-workbench/logs/<项目 key 的 sha256 前 16 位>/<sessionId>/`，`lines.ndjson` 一行一条 `{"t":毫秒,"s":"rx|tx|flash|sys","x":"该行文本\n"}`，`meta.json` 记 `sessionId/kind/path/baudRate/createdAt/closedAt`。收尾压缩后是 `lines.ndjson.gz` + `lines.ndjson.gz.index.json`（分段索引，供分页读随机定位），读取接口（`serialLog/logs/read`）对两种文件透明。
- **崩溃最多丢最近 1 秒**：fsync 默认每 1 秒一次，断电/被杀时最坏丢最近 1 秒的行（115200 约 25 KB、1 Mbaud 约 216 KB）。关闭会话时会先排空写队列、再 fsync、再关文件；排空有 5 秒上限（`logDrainTimeoutMs`），超时如实报失败。崩溃窗口内丢的行**既不在文件里、也不在任何计数里**（进程都没了，没人记账）——这一点必须知道。会话诊断里的 `persistence.crashWindowMs`（= fsync 间隔）就是这句话的机器可读版本。
- **保留期与容量是两层，优先序是钉死的**：① **retention 赢**——一个目录同时超过保留期、又落在容量淘汰从旧到新的顺序里时，它记为 `retention`（保留期判定先执行，不会先被容量拿走）；② **容量淘汰只在「存活」的已收尾会话里挑**——已经超保留期的目录不参与容量候选，容量只在未超保留期的已收尾会话里挑最旧的整目录淘汰；③ **崩溃残留清理先于这两层判定**——`closedAt=null` 且目录 mtime 早于 `max(days, 1 天)` 的会话先按 `crash-residue` 清掉，不进入保留期/容量。按天用 `floor((now - closedAt) / 1 天) > logRetentionDays`，所以 `days=3` 实际是**满 4 天才删**；按容量则是「本项目目录下本模块创建的会话目录的**磁盘实际大小**（压缩后就是压缩后大小）超过 2 GiB 时，按 `closedAt` 最旧的**已收尾**会话整目录淘汰，直到降回上限」。**活动会话（写者租约活着）与未收尾会话永不参与淘汰**；淘汰完仍超限会写一条 `logs/capacity-exceeded` 告警（不静默）。
- **`logs/prune` 汇总新增逐目录原因**：既有字段含义一律不变（`scanned` / `deleted` / `keptActive` / `keptUnfinished` / `keptRetained` / `crashed` / `evicted` / `freedBytes` / `errors` / `days` / `dryRun`）；**新增** `removed: [{ directoryName, reason }]`，每个被删目录一条，`reason` 由 Host 判定为 `retention`（保留期到期）/ `capacity`（容量淘汰）/ `crash-residue`（崩溃残留清理）。`deleted` 与 `removed.length` 自洽（`dryRun` 时两者都是「将要删」）。前端逐目录原因**只照抄**这个字段，不按顺序猜。
- **`dryRun` 口径（相对旧版的明确变化）**：`dryRun:true` 时 `deleted` 现在把**容量淘汰候选**也算进去（只报不删），与 `removed.length` 一致；旧版本 dryRun 只把保留期到期/崩溃残留算进 `deleted`、不含容量候选。真删时两种口径本来就一致；如果下游把 dryRun 的 `deleted` 当「严格会删掉的数量」用，请按本句更新预期。
- **只清理能确认是自己创建的东西**：`meta.closedAt` 非空的目录才按天清理；`closedAt` 为空（崩溃）的要目录 mtime 早于 `max(days, 1 天)` 才当崩溃会话清理。活动判据是写者租约（`.writing` 的 pid + 2 秒心跳，6 秒不刷新即失效），**不是目录 mtime**。
- **高码率下的物理边界**：写队列 256 KiB 越线会按住串口读，能吸收的字节上限由 `host/read-backpressure.js` 的 68 KiB 驱动缓冲决定，即**安全窗口 = 68 KiB ÷ 码率（baud/10）**：1 Mbaud 约 **0.70 秒**、921600 约 0.76 秒、115200 约 6.04 秒；把写队列攒满 256 KiB 的时间也算进去，1 Mbaud 下磁盘卡顿约 3.3 秒才会撞到安全窗口上限。到点会**先放行一个窗口再告警**（`read-paused-overflow`，文案写明「已先放行、此后分批放行」），因此长停摆不再把「可恢复的闸门丢帧」换成「不可恢复的驱动侧丢字节」——真丢只发生在计时器比窗口迟到的那几毫秒里（旧口径只按到点那一刻算，长停摆会把丢字节少报 2~3 个数量级）。注意 100 ms 放行只是把「无限期按住」换成「分批让路」，消费者一直不读时发送缓冲照样会涨：5 Mbaud 约 17.7 秒、921600 约 93 秒、115200 约 12 分钟顶到 8 MiB 兜底闸门（此后丢的是**已记账的帧**，不是设备侧字节）；而且「放行 100 ms」的依据只在 Windows + serialport→Duplex 上量过（`resume()` 到首个 `data` 回调是个位数毫秒），跨平台要自己量这个指标。回压也按不住时（传输层不支持暂停）写队列有 **8 MiB 硬上限**，到顶后新行明确拒绝并计入 `linesLost`、发一次 `logs/queue-overflow`，绝不无限涨内存。
- **分页读契约**（`serialLog/logs/read`）：`{ bytes, eof, badLines, nextOffsetBytes }`。一页只含**完整行**（`maxBytes` 比一行小时自动放大到那一行），`bytes` 是 base64；撕裂写留下的坏行（有换行但 JSON 非法）会被**跳过并计入 `badLines`**，前后行照常返回；下一页起点用 `nextOffsetBytes`，不要用 `bytes.length`。
- **权限边界**：`serialLog/logs/prune` 与 `serialLog/logs/read` **只认 Host 从 `dshSessionId` 推出的项目**。没带会话上下文 → `session/scope-required`；payload 里的 `projectKey` 与派生值不一致 → `session/validation-failed`（伪造的 key 一个字节也读不到、一个目录也删不掉）。
- **统计口径**：`acceptedLines`（已入队）/ `persistedLines`（已写进文件）/ `durableLines`（已 fsync）三个数分开；只有第三个能叫「已经持久化」。`linesLost = (accepted − persisted) + rejected`。
- **`queue-overflow` 里的 `lostLines` 是快照，不是总账**：写队列到 8 MiB 时只告警一次，那一行里的 `lostLines` 是「截至那一刻」的数；写入器随后仍在拒行（实测告警里 80000、最终 160000）。任何「一共丢了多少」的展示都必须取最终汇总（prune 汇总 + `persistence.lostLines`），不许拿告警里的数当总数。
- **`MIN_DRAIN_TIMEOUT_MS = 1000` 是静默钳位**：`logDrainTimeoutMs` 传小于 1000 或大于 30000 的值会**整段退回默认 5000**（不是钳到边界）。想用 500 ms 快速造超时的验收脚本会实际等 5 秒。
- **容量按未压缩算**：压缩只在 `archive.closeSession(sessionId)` 触发（`writer.close()` 自己**不压缩**），所以「当前占用」在会话关闭前看到的是未压缩大小；关闭压缩之后才是压缩后大小。

### 界面侧消费（item 27）

- **生效设置只从 Host 读**：`serialLog/logs/settings`（只读，无参数）返回 `{ settings: { retentionDays, fsyncIntervalMs, maxProjectBytes, compressOnClose, pruneIntervalMs, drainTimeoutMs } }`，值就是 Host 构造归档时真正生效的那份。设置面板里「Host 生效值」、查看器里「保留 N 天」都来自这里；**读不到就写「读不到」，绝不显示前端默认值**（输入框里是用户自己存的值，未设置时为空）。`SerialLogArchive` 另有 `settings` 与 `drainTimeoutMs` 两个只读 getter。
- **会话目录列表**：`serialLog/logs/sessions` 列出本项目目录下的每个会话目录（`sessionId` / `directoryName` / `directoryIndex` / `fileKind` / `bytes` / `createdAt` / `closedAt`）。同名会话重启产生的 `~2`…`~11` 目录**各自一条**，历史列表分别显示、分别可打开——只按 sessionId 合并会把旧的那份藏起来。
- **落盘状态四态**：`有文件`（Host 报了 `fileKind`）、`无文件`（目录在但没有日志文件）、`已删除`（Host 里没有、但**持久化删除台账**里有记录，并带原因：保留期到期 / 容量超限淘汰 / 崩溃残留清理 / 原因无记录）、`无记录`（Host 里没有、台账里也没有——如实说不知道，不猜成「无文件」）。台账只在 localStorage 里记「谁、为什么、多大、什么时候」，不存日志内容，所以刷新页面/新开窗口之后仍分得清这四种状态。
- **打开面板清一次**：历史面板打开时调一次 `serialLog/logs/prune`（`dryRun=false`）。**只有用户在设置里显式写过保留天数，请求才带 `days`**；键不存在 / storage 读异常 / 值非法一律**不带 `days`**，由 Host 用它自己的生效值执行（界面会写「未设置（跟随 Host 当前生效值：N 天）」，N 来自 `logs/settings`）。清理结果按原因分开报（保留期到期 / 容量超限淘汰 / 崩溃残留清理）；**逐目录原因照抄 Host**：`logs/prune` 新增 `removed: [{ directoryName, reason }]`，`reason` 由 Host 判定为 `retention` / `capacity` / `crash-residue`；旧 Host 没这个字段时逐目录显示「原因未知」，界面绝不按顺序猜。失败时把错误码和消息原样显示，不静默。
- **只读查看器**：分页拉 `serialLog/logs/read`（固定 `maxBytes`，靠 `nextOffsetBytes` 推进），**不把整份文件读进内存**。驻留内存的内容有**两道闸门**，默认值都写死在这里：`MAX_VIEWER_LINES = 40000` 行与 `MAX_VIEWER_BYTES = 16 MiB`（`16777216` B，构造函数参数 `maxResidentLines` / `maxResidentBytes` 可覆盖）。任一超限就**从最旧的行开始释放**（顺序确定：只按驻留顺序从头丢，不挑「最占内存的那一行」；先丢再切一次片，不是逐条 shift）。**字节口径是 UTF-16**：JS 字符串在 V8 里每个码元 2 字节，所以每行按 `2 × text.length` 估算，**不拿字符数冒充字节数**；这个估算**只是字符串内容字节数**，不含每行对象的固定开销（头部/对齐），误差有三个方向：① 纯 ASCII 文本 V8 内部用 one-byte 表示（1 B/码元），按 2 B 计，这一项单独看是**偏保守 2 倍**（相对 ASCII 的字符数据）；② 中文等非 Latin-1 文本才是真的 2 B/码元，估算与字符数据基本相等；③ 每行对象的固定开销**完全没算**，实测 **93–163 B/行**（ASCII 12 码元 92.8 B、中文 6 码元 132.8 B、混合 15 码元 162.5 B；4 万行约 5.0–6.5 MiB，即名义 16 MiB 上限的约 1/3～1/2）。所以**整体误差方向是低估，不是偏安全**：中文长行实测低估约 1.5%（CJK 没有 ASCII 的那 2 倍余量来吸收固定开销），4 万行短行可低估 5–12 倍（估算只有实际的 0.08–0.21×），最坏组合（4 万行 × 200 中文字）实测真实占用 **22.24 MiB**，比名义 16 MiB 高约 6.24 MiB。**不要把 `2×length` 当成精确上界。** 但它仍然**有界**，而且有界性建立在**行数闸门**上、不建立在「估算偏保守」上：`MAX_VIEWER_LINES = 40000` 是硬闸门，每行对象的固定开销有上界（实测 ≤ 163 B/行，ConsString 节点也只有几十字节），所以真实占用上界 ≈ **22–25 MiB** 量级；相对它要挡的「一行 100 KB × 4 万行 ≈ 3.8 GiB（3906 MiB）」小约 155–175 倍，渲染进程不会被吃穿。**为什么必须有字节这道闸**：一行 100 KB 时 4 万行 ≈ 3.8 GiB，只按行数兜底会把渲染进程吃穿。两道闸门触发的是**同一条**界面提示（同一个 i18n key，`kept` 用真实驻留行数）：「仅显示最近 N 行（已丢弃更早的 K 行）；更早的内容请在文件里查看」——**不许静默丢**。按行号区间与按来源（`rx`/`tx`/`flash`/`sys`）过滤都在**客户端**做，只作用于已加载的页（Host 的分页只按字节切，要按行号/来源裁剪就得先知道每行是什么，那等于整份读一遍）；只要过滤生效，界面上就常驻提示「过滤只作用于已加载的 N 行」。行号是文件里的行号，不随过滤重排。长行沿用实时日志的 `nowrap` + 省略号，DOM 里始终是全文，复制取原文。
- **设置项「日志保留天数」**：**默认 3 天只是 Host 的出厂默认**；界面**未设置**时跟随 Host 生效值，不会替用户下发。输入框未设置时是空（显示「未设置」），存过才是一个具体数字，值存在 `dsh.serial-log.settings.v1` 的 `logRetentionDays`；`0` = 不自动删（仍受容量上限约束）。**改动保存后下次打开历史面板生效**。三种情况必须分开：**键不存在**（未设置 → 不下发）、**键存在且值 = 3**（用户设的就是 3 → 下发 `days:3`）、**值非法**（不下发，按 Host 生效值）；前两种绝不能混为一谈。
- **`MAX_LOG_LINES = 2000` 不动**：实时滚动缓冲的语义是另一件事，本卡的查看器只读落盘文件。

## 架构

- **Host 半**（`host/`，Node ESM）拥有全部串口与 SSH 访问：端口目录、会话注册表、传输、SSH PTY、归档、RPC、Agent 工具、CLI 代理。
- **Client 半**（`client-src/` → 构建进单文件 `client.js`）只做展示与交互：工作台面板、卡片、终端视图、历史浏览器、设置。
- 六层分层（L0 纯函数核心 → L5 组合根 + Client），三条硬规则由 `test/architecture.test.mjs` 执行：`host/` 不得 import `client-src/`；`client-src/` 只能 import 共享内核白名单；L0 不得 import npm / Node 内置 / 适配器。
- 两半共享的纯模块走“生成区”：`scripts/build-client.mjs` 把 `client-src/**` 内联进 `client.js` 的标记区；`scripts/sync-esp-log.mjs` 把 `host/esp-log.js` 内联并做哈希漂移检查。
- 构建产物的编码与行尾已钉死：`scripts/build-client.mjs` 按 UTF-8 / LF 显式写出 `client.js`；`.gitattributes` 把**全部**被跟踪文件按类型分开钉住——179 个文本文件 `text eol=lf`（`*.js`、`*.mjs`、`*.md`、`locale/*.json` 按通配全仓匹配，`index.js`、`host/**`、`test/**`、`client-src/**` 都在内，再逐条点名 `.gitattributes`、`.gitignore`、`cordis.patch.yml`、`package.json`、`package-lock.json`、`icon.svg`），2 张 png 标 `binary`。这里**不写** `* text=auto`：实测上了它同样是 0 个文件变更、同样要全仓重新检出，却把「哪个是二进制」交给 git 的内容嗅探；改成 `test/encoding.test.mjs` 的守卫去堵「新增文件类型忘了钉」——用 `git check-attr` 批量断言每个文本文件 `text=set` 且 `eol=lf`、每个二进制 `text`/`diff` 都是 `unset`，并用 `git ls-files --eol` 断言仓库里存的行尾是纯 LF（连单 CR 也算），忘了钉就是 `npm test` 红。字节层面另有断言守 `client.js` 工作副本无 BOM、无 NUL、无 CRLF、无孤立 CR。
- `.gitattributes` 的改动只对**下一次检出**生效：已经存在的旧工作副本不会被自动改写，每台机器/每个工作区要把**还停在 CRLF 的工作副本先删掉再检出**（本卡钉住的是这 5 个：`.gitignore`、`cordis.patch.yml`、`icon.svg`、`package.json`、`package-lock.json`；更早的检出里可能不止这 5 个，下面的命令会自己列全）。注意：单独跑 `git checkout -- <文件>` **不会生效**（`git checkout -f --`、`git restore --`、`git checkout-index -f --` 同样不会）——归一化后工作副本与索引内容等价，git 认为不需要重写文件；实测 `icon.svg` 是 607 字节，删掉再检出才落成 601 字节，差的正是 6 个 CRLF 的 `\r`。可直接复制（PowerShell，每个检出各跑一次，先确认列出的文件上没有你自己的未提交改动）：
  `git ls-files --eol | Select-String 'w/crlf' | ForEach-Object { $_.Line.Split([char]9)[1] } | ForEach-Object { Remove-Item -LiteralPath $_; git checkout -- $_ }`
  重检出的目的**不是**消除 diff：属性生效**之后** `git status` / `git diff` 本来就是干净的（CRLF 工作副本经归一化后与索引等价，实测那 5 个文件 `git diff` 为空），重检出是为了把这些文件的**字节**换成 LF，好让 `npm publish` 之类直接按字节读工作副本的工具拿到 LF。历史上那种「整文件噪声 diff」是属性生效**之前**（索引里存的就是 CRLF）的症状。
- 产物写坏了怎么修，按三种情况分：① 行尾（工作副本是 CRLF）——跑一次 `node scripts/build-client.mjs` 就归一回 LF；② UTF-8 BOM、③ UTF-16——构建**修不了**编码，会直接报 `client.js 不是 UTF-8 文本（检测到 … BOM）`，要用 `git restore -- client.js` 从 git 取回快照（或手动转成无 BOM 的 UTF-8）再重跑构建。发现方式都是 `npm test` 里 `test/encoding.test.mjs` 那条约红；`.gitattributes` 生效之前就已检出的旧工作副本会先红一次，跑一次构建或 `git restore` 即自愈。本卡之后 `git restore -- client.js` 是安全的（`eol=lf` 让它落成 LF）；历史上出现整文件噪声 diff 是因为当时没有这条规则。
- 测试覆盖单元、Host RPC、Client 渲染、架构守卫、生成区漂移、编码/行尾与字节级一致性。

## 开发

```powershell
# 全部测试
npm test

# 改了 client-src 后重建 client.js（不要手改生成区）
node scripts/build-client.mjs

# 改了 host/esp-log.js 后同步两半并校验
node scripts/sync-esp-log.mjs

# 背压/断流实测：停摆 → 触顶丢帧 → 恢复（真 host/stream.js + 真 client.js，消费者是模拟的）
node scripts/bench-stream-backpressure.mjs
```

调试正在运行的插件（地址与 token 在 `%LOCALAPPDATA%\dsh-serial-log\cli-<pid>-*.json`；老宿主仍在 `%TEMP%\dsh-serial-log-cli.json`）：

```powershell
node scripts/serial-cli.mjs status --dsh-session <session-id>
```

### 洪水期间「断开」花了多少时间：口径与复跑

先说最容易误读的一句：**合帧（33 ms 一帧）修的是帧率，不是点击延迟**。同一输入下 WebSocket 帧数从 **3,416–3,433 帧/秒降到 23 帧/秒**（`scripts/bench-serial-frame-rate.mjs`）；而用户在面板里点「断开」的等待，是渲染预算那张卡（`5245894`）降下来的——单次重绘从 ~80 ms 降到 ~1.4 ms。

- **Host 侧 `service.close()`**：量的是「关闭动作本身」多久（脚本先退订再关闭，客户端不参与）。修复前 **0.59–0.74 ms**、修复后 **0.54–0.98 ms**，两批区间重叠、**没有可分辨差别**；它说不了任何关于「点一下要等多久」的事。
- **用户点「断开」**：代价是「点击排队（等一次在飞的重绘）+ 点击回调里同步重建快照并立即重绘」。渲染预算合入前是**排队 p95 46 ms（最坏 105 ms）+ 同步 60–88 ms**；`5245894` 之后是**排队 p95 17.2–18.6 ms + 同步 1.9–3.1 ms**。

复跑上面两行（不需要真机：假 socket + 真实 `client.js` + 真实面板树）：

```powershell
node scripts/bench-serial-frame-rate.mjs 6 0.65          # 帧率 + Host 侧 closeMs
node scripts/bench-serial-click-latency.mjs 4 900 1000   # 点击排队 + closeSession 同步段
```

逐次实测、复现步骤与限制（不含浏览器 layout/paint、未接真机）写在**本机笔记** `docs/SERIAL-FLOOD-DISCONNECT-METRICS.md` 里。注意 `docs/*` 被 `.gitignore` 忽略，那份笔记**不进版本库**，只留在写它的机器上——能随仓库走、供后人查阅的是本节。

## 兼容性与已知限制

- 主要面向 Windows 10/11 x64；非 Windows 有基本分支处理但未做验收。
- `@local/dsh-serial-log` 是内部包名；`pane_*` 工具重命名尚未落地，当前 Agent 工具名见上表。
- `parity-guard`（规则化的放行 / 拦截引擎）仍是路线图项；当前由 Host 侧作用域与参数校验承担同等职责。
- 硬件验收矩阵（ESP32-S3 双 USB、C3、CP2102、CH340、FTDI、Windows 10/11、热插拔、1 MB/s 长稳）尚未全部跑完。
- 二进制录制与 panic 地址解码未启用。
- 动作栏换行在挂载时量一次、之后靠 `ResizeObserver` 跟随 pane 宽度：**没有尺寸观察器能力的宿主需重新渲染一次才恢复**（宿主拖侧栏 / 窗口变窄后，英文 380–419 与分栏窄栏会保持被裁，切语言包、切分栏或收起 rail 后自动补上）。
- 动作栏的卸载清理依赖宿主 React ≥19 的 `ref` cleanup：宿主退到 React 18 或更老时卸载不会回调 ref 返回值，`ResizeObserver` 不再断开（观察器数量随开关会话线性增长、已卸载的动作栏仍被持有，且不报错）。发现办法：跑 `test/client.test.mjs` 的 `unmounting an action row disconnects its ResizeObserver and forgets the node`，或在浏览器里数 `ResizeObserver` 的 `disconnect` 次数（每次卸载应 +1）；宿主仍是 18 时需改成「可遍历集合 + effect cleanup」兜底。

## 状态

**v0.4.0** · 自动化测试 **791 条**（`npm test` 全量）。

串口工作台与 SSH 共享终端路径均已实现：插件外壳、端口发现、多并发串口会话、原生 USB 重连、错误诊断、有界缓冲与控制、ESP-IDF 解析与过滤、设置持久化、键盘与无障碍、只读 `serial_log`、`serial_session` 人机同权、`serial_flash` 无人审批烧录、串口 TX（文本 / HEX + 内联 CLI）、间歇设备、项目级隔离、人机共享的 SSH 终端，以及 Agent 命令黑名单（A / B / C + 自定义）。
