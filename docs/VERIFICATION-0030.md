# Verification — Issue 0030

- **Issue:** [0030 — Client 状态层拆分（S1：管线 + SshTerminalViewport）](../issues/0030-client-state-module-seam.md)
- **Date:** 2026-12-06
- **Environment:** DSH Desktop, Windows 10/11 x64, Node.js v24.15.0

## Automated checks

`npm test` passed 559/559（此前 554），S1a + S1b 共新增 11 条：

- `test/client-src-drift.test.mjs`（1 条）：对每个 `CLIENT_REGIONS` 重新渲染源模块并与 `client.js`
  生成区逐行比较；不一致即失败并提示 `node scripts/build-client.mjs`。
- `test/ssh-terminal-viewport-unit.test.mjs`（5 条）：直接 `import` `client-src/model/ssh-terminal-viewport.js`
  - 构造校验：缺 terminal / 缺可 resize 的 model 抛 `TypeError`。
  - 搜索：`openSearch()` 改状态；`setQuery('boom')` 调注入的 search adapter；清空查询清装饰。
  - 快捷键策略：Ctrl+F 不被吞；Ctrl+Shift+F 打开搜索并 `preventDefault`；Tab 不被吞。
  - 复制：走注入的 clipboard，状态置 `copied`。
  - dispose 后不再消费按键、复制返回 false。
- `test/client-state-stores-unit.test.mjs`（5 条）：直接 `import` 三个 store 模块
  - `SerialLogSettingsStore`：无存储时加载默认值；非法 `maxLines` 回退并产生 field error。
  - `SerialLogHistoryStore`：最新在前、按 key 去重、上限 30；`clear()` 持久化空数组。
  - `PortListModel`：`refresh()` 发布端口、`select()` 记住 stableId。

`node scripts/build-client.mjs` 连续运行两次，第二次输出 `client.js generated regions already up to date`。

## S2a — SerialLogModel dependency surface

`SerialLogModel` 依赖的 19 个常量与 12 个 helper 已全部移入 `client-src/lib`：

- `model-constants-early.js`：`KIND`（必须在工厂最前，第 9 行位置生成）。
- `model-constants.js`：`SSH_DEFAULT_PORT`、`SSH_PORT_MIN/MAX`、`SSH_AUTH_MODES`、`SSH_LOGIN_DRAFT`、
  `SSH_DRAFT_STORAGE_KEY`、`SSH_TERMINAL_STREAM_PATH`、`SSH_TERMINAL_DEFAULT_COLS/ROWS`、
  `SEND_MODES`、`DEFAULT_PRESENCE_POLICY`、`DEFAULT_RECONNECT_DELAYS_MS`、`DRAFT_CARD_PREFIX`、
  `SSH_DRAFT_CARD_ID`、`NEW_SESSION_CARD_ID`、`LINE_ENDINGS`、`COPY_TTL_MS`。
- `model-helpers.js`：`isAsciiText`、`terminalRouteUnavailable`、`normalizeSshTerminalMode`、
  `normalizeApproval`、`normalizeLine`、`normalizeLines`、`capLines`、`hostTimeDate`、`formatHostTime`、
  `parseAnsiSegments`、`plainText`、`filterLogLines`。
- `snapshots.js`：追加 `EMPTY_SERIAL_SNAPSHOT`（依赖 `DEFAULT_BAUD_RATE`、`EMPTY_LINES`、
  `SETTINGS_DEFAULTS`、`DEFAULT_SSH_TERMINAL_MODE`、`SSH_LOGIN_DRAFT`，已补 import）。

`SerialLogModel` 类本身仍在 `client.js`；本轮只清依赖面。两个新模块可独立 `import`（12 / 17 个导出）。

## S2b — SerialLogModel 本体

`SerialLogModel`（4,017 行）移入 `client-src/model/serial-log-model.js`。它额外依赖的 13 个派生视图
helper 与 presence / terminal / SSH 归一化函数（`normalizeSessionState` … `approvalCountdown`，357 行）
拆入 `client-src/lib/model-normalizers.js`；`MAX_LOG_LINES` 补进 `model-constants.js`。

`test/serial-log-model-unit.test.mjs` 3 条直接导入测试：构造校验、初始快照（`sendMode` / `layout` /
`sessions` / `settings`）、`subscribe` 首帧 + 退订。`npm test` 562/562。

## S3 — SshTerminalModel

`SshTerminalModel`（477 行）移入 `client-src/model/ssh-terminal-model.js`；`SSH_TERMINAL_RECONNECT_DELAY_MS`
与 `SSH_TERMINAL_RECONNECT_MAX_ATTEMPTS` 补进 `model-constants.js`。`test/ssh-terminal-model-unit.test.mjs`
3 条直接导入测试：构造校验、初始 `loading` 快照与默认 120×30、显式几何与 `subscribe`。

至此六个状态类全部移出 `client.js`；`client.js` 只剩渲染、注册与 locale。`npm test` 565/565。

## Real environment

不涉及硬件。Client 侧改动只做自动化验证，未在 DSH 内做人工点击验收。

## DSH activation

纯 Client 源组织方式的变化，构建产物仍是单个 `client.js`；无 manifest、路由或权限变化。
重载插件即生效。本轮未做安装包升级验证。

## Human observation guarantee

不适用：本切片不触碰会话、缓冲或烧录路径，`SshTerminalViewport` 只负责 xterm 视口的 resize、
搜索、复制粘贴与快捷键策略；人类可见行为与改动前一致（由既有 `client.test.mjs` 覆盖）。

## Behaviour preserved

- `client.js` 仍是单文件 bundle，`window.__ModuleLoader__.load({ id, factory })` 入口不变。
- 生成区内容与搬迁前逐字等价（仅去掉 `export`、加回工厂缩进）。
- 常量仍只有一份：原 876–888 行的 4 个常量已由 `client-src/lib/ssh-terminal-viewport-constants.js` 生成。

## Caveats

- 六个状态类全部在 `client-src/`（约 6,400 行）；`client.js` 约 12,984 行，只剩渲染、注册与 locale。
- `client.js` 行数没有下降（12,886 → 12,930 左右）：搬移不是删代码，收益是「源模块可直接 import 测试」。
