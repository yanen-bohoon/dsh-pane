# 0034 — 生成区接缝：单向依赖与可执行的守卫

- **Parent:** [PRD](../PRD.md)
- **Type:** AFK
- **Triage:** ready-for-agent
- **Related:** [0030](0030-client-state-module-seam.md), [0029](0029-esp-log-single-source.md), [0031](0031-terminal-keys-single-source.md)

## What to build

`client-src/` 的 17 个源模块由 `scripts/build-client.mjs` 内联进 `client.js` 的 17 个标记区，落进同一个
factory 作用域。`CONTEXT.md` 把这块叫**生成区**，并规定依赖方向单向：手写半可以读生成区，生成区不得
读手写半。

这个方向从来没有被写下来，也没有被检查过。实际状态是双向的：

- 5 个符号只由手写半声明，却被生成区读取：`normalizeSource`、`splitFilterTerms`（`model-helpers.js`）、
  `approvalExpiryMs`、`SESSION_STATE_SET`（`model-normalizers.js`）、`LAYOUTS`（`serial-log-model.js`）。
  其中前两个的声明位置在使用者之后 317 行，靠函数体延迟求值侥幸活着。
- 手写半的 `sshAttributionColors` 与 `client-src/model/ssh-terminal-viewport.js` 生成的同名函数在同一个
  作用域里各声明一次，后声明的静默胜出。生成的副本自己内联了深色判定，丢掉了
  `getComputedStyle(document.documentElement).colorScheme` 这条兜底——当 DSH 用 CSS `color-scheme`
  表示深色时，终端背景判为深色，AI/人工输入高亮块判为浅色。
- `lib/model-constants-early.js` 只有 3 行、一个 `KIND`，存在的理由是"必须在工厂最前"；而 `KIND` 实际
  只在手写 UI 深处被用，没有模块级使用。
- 漂移测试只比对文本相等，对以上任何一条都看不见。

本切片把方向钉死，并让它成为构建失败而不是约定：

1. 5 个符号搬进 `client-src`，生成区从此只读自己。
2. 主题判定收成 `client-src/lib/theme.js` 单一源。
3. 构建器加两条结构守卫，构建 CLI 与漂移测试双入口。
4. 新增隔离测试：每个源模块都能单独 `import()` 并调用纯函数。
5. 删掉 `model-constants-early.js` 与无引用的 `ACTIVE_SESSION_STATES`。

## User stories

不新增用户故事。本切片不改变产品行为，唯一可见差异是修正了深色主题下 AI/人工输入高亮的配色判定。

## Acceptance criteria

- [ ] 每个 `client-src` 模块都能单独 `import()`，其纯函数在 bundle 外调用不抛 `ReferenceError`。
- [ ] `node scripts/build-client.mjs` 对"生成区读手写半"和"同一 factory 作用域重复声明"报失败并非零退出。
- [ ] `test/client-src-drift.test.mjs` 断言当前树零违规，并用合成 bundle 覆盖两条守卫的正向与反向用例。
- [ ] 全仓 `isDshDarkTheme` 与 `sshAttributionColors` 各只有一份定义；深色判定保留三条兜底。
- [ ] `client-src/lib/model-constants-early.js` 不再存在，`KIND` 由 `model-constants.js` 生成。
- [ ] `node scripts/build-client.mjs` 幂等，第二次输出 `already up to date`。
- [ ] `npm test` 全绿，既有 Client 行为测试无需修改。

## Blocked by

None — 复用 [0030](0030-client-state-module-seam.md) 的生成式内联先例，不依赖 [0029](0029-esp-log-single-source.md)
或 [0031](0031-terminal-keys-single-source.md)，但把 `@esp-log` 生成块一并纳入守卫的"生成"一侧。

## Implementation status

已实现。

- 5 个符号归位：`normalizeSource` → `model-helpers.js`；`splitFilterTerms` → `values.js`（`model-helpers` 与
  `model-normalizers` 都已 import 它，放进 `values` 不新增依赖边）；`approvalExpiryMs` → `model-normalizers.js`；
  `SESSION_STATES`/`SESSION_STATE_SET`/`LAYOUTS`/`KIND` → `model-constants.js`。
- 新增 `client-src/lib/theme.js`；`ssh-terminal-viewport.js` 的 `sshAttributionColors()` 改为调用它；
  手写半的 `isDshDarkTheme` 与 `sshAttributionColors` 删除。
- `scripts/build-client.mjs` 新增 `splitClientBundle()` 与 `inspectClientBundle()`，检查
  `duplicate-declaration` 与 `generated-reads-hand-written`；`CLIENT_REGIONS` 去掉
  `lib/model-constants-early`，加入 `lib/theme`。
- 新增 `test/client-src-isolation.test.mjs`（3 条）；`test/client-src-drift.test.mjs` 从 1 条扩到 7 条。
- 顺带还债：`SerialLogModel.copyLogText` 改名 `copyTimestampedText`，与手写剪贴板函数 `copyLogText` 解耦。
- `npm test` 601/601（此前 592）。见 [verification](../docs/VERIFICATION-0034.md)。

## Follow-ups（不在本切片）

- `client.js` 标记区外的代码仍可手改，守卫看不见；是否给整份 bundle 加声明唯一性检查另议。
- 守卫按缩进判作用域，不是解析器：顶格到 6+ 缩进的工厂级声明会漏。当前树零违规。
- 本次提交标题带 UTF-8 BOM（PowerShell 写入所致），未改写历史，留待后续清理。
