# 架构

这份文档回答四个问题：稳定核心在哪、新能力从哪进来、什么改动算越界、谁在守这些规则。

领域词汇以 [`CONTEXT.md`](../CONTEXT.md) 为准；面向用户的行为以 [`docs/DETAIL.md`](DETAIL.md) 为准。本文只管**结构**。

## 一句话

Host 半拥有设备能力，Client 半只能通过 RPC / WebSocket 观察和操作。领域模块不认识外部世界；所有外部世界关在适配器里；组合根是唯一知道全局的地方。

## 分层

按"离外部世界多远"分层，不按"分几层好看"分层。

| 层 | 职责 | 允许依赖 | 模块 |
|---|---|---|---|
| **L0 领域核心** | 纯函数与纯数据结构。不碰 `fs`/`net`/`child_process`/串口/ssh2，也不 import 任何 npm 包 | 只有 L0 | `line-assembler` `log-ring-buffer` `esp-log` `operation-result` `ssh-failure` `ssh-options` `project-scope` `terminal-keys` `terminal-text` `terminal-wait` `terminal-shell-integration` `terminal-input-arbiter` `data-batcher` `serial-open-options` |
| **L1 适配器** | 把外部世界翻译成 L0 的形状 | L0 与其他 L1 | `serial-transport` `serial-worker` `serial-native-close` `port-catalog` `ssh-pty` `ssh-askpass` `ssh-storage` `ssh-key-store` `ssh-profile-store` `ssh-bootstrap-service` `host-key-verifier` `ssh-terminal-archive` `terminal-screen` |
| **L2 会话** | 一个资源生命周期：id、有界缓冲、订阅者、状态机 | L0 L1 | `serial-session` `ssh-terminal-session` |
| **L3 应用服务** | 会话集合、id 分配、烧录窗口、归档、profile 编排 | L0–L2 | `serial-service` `ssh-profile-service`；会话集合本身由 `session-registry` 承担 |
| **L4 驱动面** | 把能力暴露给外部调用者 | L0–L3 | `rpc` `stream` `ssh-terminal-stream` `xterm-assets` `serial-cli-bridge` `agent-tool` `session-tool` `flash-tool` `ssh-tool` |
| **L5 组合根** | 唯一 `new` 所有东西的地方 | 全部 | `index.js` |
| **C Client 半** | 状态层 + 界面，只通过 RPC / WebSocket 说话 | L0 的共享部分 | `client-src/lib/`（纯函数与常量）、`client-src/model/`（状态）、`client-src/ui/`（呈现）、`client.js`（外壳 + 组合根，35 个生成区） |

L0 大约 2,600 行，是**稳定核心**：它不含任何"怎么连设备"的知识，只含"日志长什么样、错误长什么样、终端屏幕怎么算"。换掉 `serialport` 或 `ssh2` 时 L0 一行都不用改。13 个模块里有 12 个**零 import**；`terminal-wait` 只 import `terminal-text`。

`terminal-screen` 看起来像核心，其实不是：它包着 `@xterm/headless`，是适配器。**"纯逻辑"和"不依赖外部"是两件事**，这一层按后者划线。

## 依赖方向

```text
            ┌───────────────┐
            │  index.js L5  │  组合根：唯一 import 全部的地方
            └───────┬───────┘
                    │
   ┌────────────────┼─────────────────┐
   │                │                 │
┌──▼──┐        ┌────▼────┐      ┌─────▼─────┐
│ L4  │        │  L3     │      │  scripts  │
│驱动面│        │应用服务  │      │ 开发脚本  │
└──┬──┘        └────┬────┘      └─────┬─────┘
   │                │                 │
   └────────┬───────┘                 │
            │                         │
        ┌───▼────┐                ┌───▼───┐
        │   L2   │                │  L1   │
        │  会话   │                │ 适配器 │
        └───┬────┘                └───┬───┘
            │                         │
            └──────────┬──────────────┘
                       │
                   ┌───▼───┐
                   │  L0   │  稳定核心：零外部依赖
                   └───▲───┘
                       │  只读白名单
                   ┌───┴────────┐
                   │ Client 半   │
                   └────────────┘
```

三条硬规则，`test/architecture.test.mjs` 会检查：

1. **`host/` 不得 import `client-src/`**。Host 是能力所有者，不能反过来依赖界面。
2. **`client-src/` 只能 import `host/esp-log.js`**。这是唯一的共享内核白名单，新增一项要改测试里的 `SHARED_KERNEL` 并在本文登记。
3. **L0 模块只能 import 其他 L0 模块**。不得 import npm 包、Node 内置模块或任何 L0 以外的 `host/` 模块。核心一旦认识适配器，它就不再是核心。

另外两条由构建期守卫保证：

4. **生成区不得读手写半**。`scripts/build-client.mjs` 在构建时检查，越界是构建失败，不是风格问题。
5. **`scripts/` 不得 import `client-src/`**。构建脚本读文件，不 import。

## 跨半共享：只有两条通道

Host 和 Client 需要共用同一份逻辑时，只能选这两条之一，**不允许各写一份**。

| 通道 | 适用 | 一致性保证 | 例子 |
|---|---|---|---|
| **逐字块** | 必须字节级一致，不能被重排或缩进 | `scripts/sync-esp-log.mjs` 复制 + `test/esp-log-drift.test.mjs` 哈希比对 | `host/esp-log.js` → `client.js` 的 `@esp-log:generated` 块 |
| **生成区** | 只需逻辑一致，可以被剥 `import`、剥 `export`、重缩进 | `scripts/build-client.mjs` 的 `REGIONS` 登记 + seam guard | `client-src/**` 全部；`host/terminal-keys.js`；`host/project-scope.js` |

选哪条：**有漂移哈希测试用逐字块，否则用生成区。** 新增生成区必须同时改 `REGIONS` 和本文的清单。

一个 L0 模块被两半同时使用时（`project-scope` 就是这样），它必须**注册成生成区**，否则 `renderRegion` 剥掉客户端的 `import` 之后符号在产物里不存在——测试会以 `X is not defined` 的形式告诉你漏了这一步。同时要加进 `test/architecture.test.mjs` 的 `SHARED_KERNEL`，否则 seam guard 会把客户端对 `host/` 的引用判为越界。

### 加载器边界

`client-src/lib/ui-runtime.js` 是唯一调用 DSH loader 的 `require` 去拿 React 的模块，因此它不能被当作普通 ES 模块导入——`test/client-src-isolation.test.mjs` 把它列为显式豁免，其余每个 `client-src` 模块都必须能独立 `import`。

推论：需要 `h` 或 `KIND_LABEL_KEY` 的界面模块**不要** import `ui-runtime`（那会传染不可导入性），把它们当工厂作用域里的自由变量用，并在模块头注释里写明。守卫把 `ui-runtime` 的导出当作**环境符号**，是唯一豁免。

### 生成区之间也必须 import

35 个生成区共享一个工厂作用域，所以 `ui/cards` 不写 import 也能读到 `ui/log-view` 的函数——编译器不会拦，`renderRegion` 也照样工作。这正是耦合能悄悄长出来的地方。

规则：**借用的每个符号都要 import。** 构建时 `renderRegion` 会剥掉 import 行，所以它对产物没有任何影响；它的价值是让依赖图可读、让模块能独立 `import` 进测试。`test/architecture.test.mjs` 会重算依赖图，缺 import 就失败。

`lib/ui-runtime.js` 是唯一例外（见上）。新增豁免必须同时改守卫里的 `AMBIENT_REGION` 和本文。

## 扩展点

新能力按下面的配方接入，不要另开一条路。

### 新增一个 Agent 工具

1. `host/<name>-tool.js`，导出 `create<Name>Tool({ service, ... })` 与 `register<Name>Tool(ctx, deps)`。
2. 结果一律走 `host/operation-result.js` 的 `failure()` 和四个投影，不要自己拼 `{ ok, error }`。
3. 参数解析与动作分发留在工具内部——`operation-result` 只管结果的形状（见 CONTEXT.md「操作结果」）。
4. `index.js` 加一行 `register<Name>Tool(...)`。
5. 测试用假 service，不起真进程：`test/<name>-tool.test.mjs`。

### 新增一个 RPC 路由

1. `host/rpc.js` 的 `SERIAL_LOG_ROUTES` 加 `{ path, method, endpoint }`——路由表同时驱动 fetch 注册和分发。
2. 同一个 switch 里加 `case '<endpoint>'`。
3. 真正的动作写在 `SerialLogService` 或它注入的服务里；RPC 只做校验和转发。
4. 新错误码要么落在 `operation-result.js` 的 `SERVICE_ERROR_PREFIXES` 覆盖范围内，要么像 `ssh/` 那样单独成族。
5. **人类可见的错误码必须同时加进 `client.js` 的错误表**，否则会退化成通用横幅。

### 新增一个 WebSocket 流

1. `host/<name>-stream.js`，导出 `register<Name>Stream({ webServer, connection, service, WebSocketServer })`，返回 dispose 函数。
2. `index.js` 用 `ctx.effect(...)` 挂上，label 用 `serial-log: <name>`。
3. 帧格式与现有流同构（`ready` / `snapshot` / `output` / `error`），不要发明第二套握手。

### 新增一个 Client 状态模块

1. 有状态的放 `client-src/model/`，纯函数的放 `client-src/lib/`，界面放 `client-src/ui/`。
2. 在 `scripts/build-client.mjs` 的 `REGIONS` 里登记 `{ id, file }`——**不登记就不会进 bundle**，`test/architecture.test.mjs` 会拦。
3. `client.js` 里只通过 `@client-src:<id>` 标记引用它，不要手写副本。
4. 不 import `host/`（白名单除外）。需要共享纯逻辑就把源文件放进 `host/` 并登记成生成区。
5. 单元测试直接 `import` 源文件，不必过 bundle。

**`client.js` 里不该再有实现。** 它现在只剩三样东西：加载器外壳（3 行）、几行静态赋值与文档注释、以及插件注册（`inject` / `apply`，组合根）。新增界面一律进 `client-src/ui/`；如果发现自己在 `client.js` 里写函数，说明生成区还没建。

### 新增一个跨半共享的纯模块

- 需要字节级一致（配哈希漂移测试）→ 学 `host/esp-log.js` + `scripts/sync-esp-log.mjs`。
- 只需逻辑一致 → 放进 `host/` 并在 `REGIONS` 登记，学 `host/terminal-keys.js`。
- 两条都不选、在 Client 侧重写一遍 —— 禁止。

### 新增一个可见性维度

项目作用域（`host/project-scope.js`）是第一个例子，照它的形状加：

1. **词汇放在 L0**：`resolveProjectKey` / `scopeAllows`。规则只有一处，别在调用点各写一遍。
2. **注册表的查询接受 `{ scope }`**：`get` / `sessionOfKind` / `entries` / `byKind` / `active` 都有。`scope` 为 `undefined` 表示"不筛"，只给 Host 内部用。
3. **驱动面必须把调用方的作用域解析成具体值再往下传。** `ssh_terminal` 的 `resolveSession` 就是那个漏斗：所有 action 都过它，所以筛一处就够。
4. **省略不等于"看全部"**：`resolveProjectKey(undefined)` 落进默认项目。任何"没传就全给"的默认值都会让隔离失效——测试里有一条专门盯这个。
5. **流也是读**：`subscribe` 走的是同一套 scope。WS 升级时从查询串取 `projectKey` 解析后传给 `service.subscribe`，否则"列表筛掉了、猜个 id 还能订阅"——数据照样跨边界。客户端也把 scope 带进流地址。
6. **客户端不推导，只接收**：项目键是 Host 事实（从调用方 DSH Session 的 `cwd` 得来）。`session/list` 的响应必须回传它实际筛选用的那个键，客户端在 `refreshSessions` 里采纳，之后的卡片重查、历史、设备管理都读同一个 `#projectKey`。客户端不认识的项目键一律不显示——"还不知道"不等于默认项目，更不等于全部。浏览器环境（`__DSH_BOOT__`）里没有项目字段，别去那里猜。

最容易漏的是第 5 条：列表、详情、操作都挡住了，唯独数据流没挡，而数据流恰恰是内容本身。第 6 条则是"每个消费者各写一遍 null 处理"的根治：只留一个谓词，null 的语义只有一种。

新增维度时同理：加一个 scope 参数，不要加一个谓词。谓词会长在每个调用点，作用域参数只长在漏斗上。

### 新增一个 SSH 失败码

`host/ssh-failure.js` 加常量与分类规则，**同时**加进 `client.js` 的错误表（CONTEXT.md 已写明）。

### 新增第三种会话类型

**已经有了扩展点的雏形，但不是完整的一条路。** 现在加一种会话要动：

1. `host/session-registry.js` 的 `SESSION_KINDS` 加一个种类；
2. `host/serial-service.js` 加一个创建方法（像 `open` / `openSshTerminal`），注册时带上新种类；
3. `listSessions` 加一个投影分支——这是**唯一**还按种类分支的地方，也是刻意保留的：不同种类的对外字段本来就不同；
4. `host/rpc.js` 加路由、一个驱动面工具、`client-src` 加模型。

`SerialLogService` 里的会话谓词已经没了：活动指针、查找、关闭、归档、presence 都走 `registry.active(kind)` / `registry.byKind(kind)` / `registry.get(id).kind`。所以第 2–3 步是**增量**，不是横切。

还差的一步：`serial-service.js` 仍同时拥有烧录窗口、终端输入、归档编排。真要加第三种会话，这些也该按种类拆出去——但那是第二步，不是前置条件。

## 腐化防护

### 可执行的守卫

| 守卫 | 位置 | 拦什么 |
|---|---|---|
| 依赖方向与核心纯度 | `test/architecture.test.mjs` | Host 反向依赖 Client、Client 越过共享内核白名单、L0 认识适配器、`client-src` 模块漏登记 `REGIONS`、生成区借用符号却不 import、会话种类谓词回流 |
| 生成区 seam | `scripts/build-client.mjs` | 生成区读手写半 |
| 共享块漂移 | `test/esp-log-drift.test.mjs` | `@esp-log` 块与 `host/esp-log.js` 不一致 |
| 生成区隔离 | `test/generated-region-isolation.test.mjs` | 生成区之间越权引用 |
| 全部行为 | `npm test` | 其余一切 |

### 一个会咬人的坑

`client.js` 是构建产物，工作副本应当保持 LF。如果为了回滚用了 `git restore`，git 会按 `core.autocrlf` 写成 CRLF，而 `host/esp-log.js` 仍是 LF——`@esp-log` 漂移测试会失败，看起来像内容被改坏了，其实只是行尾。跑一次 `node scripts/sync-esp-log.mjs` 规范化即可。

同理：手工删 `client.js` 里的代码块时不要靠行号，也不要用"下一处 `    }`"猜函数结尾——手写半的缩进不统一，且 `@esp-log` 块会混在相邻的 gap 里。用内容锚点加括号匹配，删完立刻跑 `node scripts/build-client.mjs` 让 seam guard 复核。

### 评审五问
每个改动合入前问一遍，答不上来就说明结构没想清楚：

1. 这个改动让哪个模块多知道了什么？它该知道吗？
2. 新代码属于 L0 还是 L1？**L0 里出现 `fs` / `net` / `child_process` / 真实 `Date.now`，就是放错了层。**
3. 新增的跨半引用走的是两条通道之一吗？
4. 新增的错误码进 Client 的错误表了吗？
5. 这是不是"第三种 X"？现有代码里有没有一张谓词表要跟着改？有的话，先抽扩展点再新增。

### 什么时候该拆一个文件

**不按行数判。** 行数只说明它承载的领域有多大。拆分的判据是下面三条，任一条成立才拆：

1. **有多个变更理由** —— 两类改动经常为了不同的原因改同一个文件。这是边界的定义，也是唯一硬的一条。
2. **依赖没有被强制** —— 没有测试或守卫拦得住越界，耦合可以悄悄长。
3. **一句话说不清职责** —— 描述它需要"以及"。

三条都不成立时，拆它会把内聚的代码换成隐式的回调边：调用方从"调一个对象"变成"调三个对象并自己保证顺序"，耦合没减少，只是从文件内部搬到了文件之间。

反例（**不要**照着做）：`serial-log-model.js` 的七个领域共享 `#publish()` 和会话记录，拆开需要为每个领域设计回调；`serial-service.js` 的烧录窗口、终端 I/O、归档共用 `noteDeviceLost` / 归档钩子，且几乎总是一起改。两个文件都大，但都只有**一个**变更理由。

正例：`session-registry`（原来是 17 处谓词，第 1 条成立）、`session-view`（原来是投影混在状态机里，第 2 条成立）、`client.js` 的呈现层（第 2 条：界面能改到状态层，反向不行）。

### 什么时候更新本文

改分层、加共享通道、加扩展点、推翻或新增一条「已接受的决定」——同步改这份文档。依赖方向被破坏时测试会失败；但"扩展点清单"和"重开条件"只能靠人维护，测试管不了。

## 已接受的决定

这些不是遗漏，是判断过的结果。每条都写明**重开条件**——条件成立就重开，不成立就不要动它。没有重开条件的"待还的账"只会诱使下一个人继续拆，把内聚的代码拆成回调边。

| # | 决定 | 理由与重开条件 |
|---|---|---|
| 1 | `client.js` 只剩 3 行加载器外壳、约 11 行静态赋值与注释、102 行插件注册 | 组合根必须知道全局，留在 `client.js` 是有意的。**重开条件**：出现第二条注册路径 |
| 2 | `serial-service.js`（1,076 行）仍是 Host 门面：会话生命周期 + 烧录窗口 + 终端 I/O + 归档 | 会话簿记已交给 `session-registry`（谓词 17 → 0）。剩下三块共用 `noteDeviceLost`、归档钩子和 `#publish`，且几乎总是一起改——拆开只会让 RPC 从调一个对象变成调三个并自己保证顺序。**重开条件**：烧录窗口或终端 I/O 开始为了与另外两块无关的原因改动 |
| 3 | 两条跨半共享通道并存（逐字块 / 生成区） | 各有理由：逐字块要求字节一致（有哈希漂移测试），生成区可以被剥 import 和重缩进。选择规则写在「跨半共享」一节。**重开条件**：出现第三类共享需求，或漂移测试开始频繁失败 |
| 4 | `serial-log-model.js`（3,860 行）保持一个类、七个领域 | 领域图在文件头，所有权已定：`#history` 归 store，投影（`visibleLines` / `lineId` / `buildSessionView`）已是纯函数。七个领域共享 `#publish()` 与会话记录，拆开需要为每个领域设计回调。**重开条件**：某个领域不再需要 `#publish` 或会话记录——那时它就能像 `session-view` 一样搬走 |
| 5 | `ssh/screen-unavailable` 在真实会话上不可达（`SshTerminalSession` 总有屏幕） | 测试替身用它代替"没有屏幕的会话"。**重开条件**：那批测试改用假 PTY |
