# Verification — Issue 0034

- **Issue:** [0034 — 生成区接缝：单向依赖与可执行的守卫](../issues/0034-generated-region-seam.md)
- **Date:** 2026-12-07
- **Environment:** Windows 10/11 x64, Node.js v24.15.0

## Baseline

改动前在 `main`（`0c6bf43`）上记录：`npm test` 592/592 通过，13.1s。此时跨半引用 6 条（5 个符号），
同一 factory 作用域内重复函数声明 1 处（`sshAttributionColors`）。

## Automated checks

`npm test` 通过 601/601（此前 592），新增 9 条。

- `test/client-src-isolation.test.mjs`（3 条）：
  - 17 个源模块逐个 `import()`，任一抛错即失败。
  - 25 个纯函数在 bundle 外真调用，覆盖 5 个搬迁符号：
    `normalizeSource`、`splitFilterTerms`、`approvalExpiryMs`、`normalizeSessionState`（`SESSION_STATE_SET`）、
    `sessionFilterCount`（`splitFilterTerms`）、`approvalCountdown`（`approvalExpiryMs`）。
  - 回归锚点：断言四个搬迁符号仍在预期模块上导出。
- `test/client-src-drift.test.mjs`（1 → 7 条）：
  - 生成区与源文件逐行相等（原有）。
  - 当前 `client.js` 零违规（新增）。
  - 合成 bundle 覆盖守卫的正向与反向用例：生成区重复声明手写名字、两个生成区同名、生成区读手写符号、
    类字段初始化器读手写符号、`@esp-log` 块算作生成。

`node scripts/build-client.mjs` 连续运行两次，第二次输出 `client.js generated regions already up to date`，
退出码 0。

## Seam guard

`scripts/build-client.mjs` 新增两个导出：

- `splitClientBundle(contents)` — 按标记把 bundle 切成 `hand` 与 `generated`；`@client-src` 与 `@esp-log`
  两种生成块都算 generated。
- `inspectClientBundle(contents)` — 返回 `{ violations, declarations }`，检查项：

| check | 含义 |
| --- | --- |
| `duplicate-declaration` | 同一 factory 作用域内同名声明出现两次（手写↔生成、生成↔生成） |
| `generated-reads-hand-written` | 生成区引用了只有手写半声明的名字 |

守卫上线时先只查生成区之间的重复，漏掉了手写↔生成；补上后它立刻报出 `sshAttributionColors`，确认能抓住
原始缺陷。

## Symbols moved

| 符号 | 原位置 | 新位置 |
| --- | --- | --- |
| `normalizeSource` | `client.js:1524` | `client-src/lib/model-helpers.js` |
| `splitFilterTerms` | `client.js:1631` | `client-src/lib/values.js` |
| `approvalExpiryMs` | `client.js:1508` | `client-src/lib/model-normalizers.js` |
| `SESSION_STATES` / `SESSION_STATE_SET` | `client.js:2166` / `2179` | `client-src/lib/model-constants.js` |
| `LAYOUTS` | `client.js:2164`（顶格） | `client-src/lib/model-constants.js` |
| `KIND` | `client-src/lib/model-constants-early.js` | `client-src/lib/model-constants.js` |

删除：`client-src/lib/model-constants-early.js`、`ACTIVE_SESSION_STATES`（声明后无引用）。

## Theme single source

新增 `client-src/lib/theme.js` 的 `isDshDarkTheme()`，保留三条判定：`body[data-ds-dark-theme]`、
`matchMedia('(prefers-color-scheme: dark)')`、`getComputedStyle(document.documentElement).colorScheme`。
`ssh-terminal-viewport.js` 的 `sshAttributionColors()` 改为调用它。手写半的 `isDshDarkTheme` 与
`sshAttributionColors` 删除。

全仓现存定义各一份（`client.js:1247` 与 `client.js:9643`，均由生成区产生）。

## Real environment

不涉及硬件。本次改动为源码组织方式与构建守卫，未在 DSH 内做人工点击验收。

## DSH activation

构建产物仍是单个 `client.js`，`window.__ModuleLoader__.load({ id, factory })` 入口不变；无 manifest、
路由或权限变化。重载插件即生效。本轮未做安装包升级验证。

## Human observation guarantee

不适用：不触碰会话、缓冲、烧录或输入仲裁路径。唯一的可见差异是深色主题下 AI/人工输入高亮块的配色
判定恢复了 `color-scheme` 兜底，由既有 `client.test.mjs` 的终端视图测试覆盖。

## Behaviour preserved

- `client.js` 仍是单文件 bundle；17 个生成区仍按原顺序排列（`lib/theme` 插在 `lib/values` 之后）。
- 生成区内容与搬迁前逐字等价（仅去掉 `export`、加回工厂缩进）。
- 搬迁后所有声明都在其消费者之前，不再依赖函数体延迟求值。

## Caveats

- 守卫按缩进判作用域，不是解析器。两个已知盲区：顶格到 6+ 缩进的工厂级声明会漏；纯对象键理论上可能
  多报。当前树零违规，7 条用例钉住行为。
- `client.js` 标记区外的代码仍可手改，守卫不管。
- 本次提交标题带 UTF-8 BOM，未改写历史。
