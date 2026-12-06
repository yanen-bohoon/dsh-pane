# 0030 — Client 状态层拆分（S1：管线 + SshTerminalViewport）

- **Parent:** [PRD](../PRD.md)
- **Type:** AFK
- **Triage:** ready-for-agent

## What to build

`client.js` 是一个单文件 bundle，六个状态类合计 5,442 行（占 42%），且全部不含 `h(` / `t(` 渲染调用——它们本该是独立模块。当前它们的真实接口是「整个插件工厂」：`test/client-harness.mjs` 必须 `readFileSync` + `vm.runInContext`，再伪造 React、connection、slots 才能测一行状态逻辑。

本切片只建立管线，并搬走其中依赖最干净的第一个单元：

- 新增 `client-src/` 作为真实源目录。`scripts/build-client.mjs` 把模块内联到 `client.js` 的
  `// @client-src:<id>` … `// @client-src:end` 标记区；产物仍是单文件，满足 DSH module loader 约束。
- 搬迁 `SshTerminalViewport` 及其 4 个几何/搜索常量、`EMPTY_TERMINAL_VIEW_STATE`、
  `EMPTY_TERMINAL_VIEW_STORE` 与两段剪贴板 helper，分别落到
  `client-src/model/ssh-terminal-viewport.js` 与 `client-src/lib/ssh-terminal-viewport-constants.js`。
- 新增 `test/client-src-drift.test.mjs`：生成区与源文件不一致时失败，提示重跑构建脚本。
- 新增 `test/ssh-terminal-viewport-unit.test.mjs`：直接 `import` 源模块，用假 xterm adapter 覆盖
  构造校验、搜索、快捷键策略、复制与 dispose——不需要 React、不需要 vm。

## 明确不在本切片

- `SerialLogSettingsStore` / `SerialLogHistoryStore` / `PortListModel`：依赖 `SETTINGS_DEFAULTS`、
  `EMPTY_LINES`、`SSH_TERMINAL_MODES` 常量簇，需先把设置层抽成 lib，属 S2。
- `SerialLogModel`（4,017 行、依赖 19 个 helper）与 `SshTerminalModel`：S2 / S3。
- 渲染层（`render*` / `SshTerminalView`）不拆：它们本质上依赖 React 与 DSH 上下文。

## Acceptance criteria

- [ ] `client-src/` 下存在 `SshTerminalViewport` 的真实源文件，`client.js` 中对应区域由脚本生成。
- [ ] `node scripts/build-client.mjs` 幂等；重复运行输出 `already up to date`。
- [ ] 生成区与源文件漂移时 `client-src-drift.test.mjs` 失败。
- [ ] `SshTerminalViewport` 的测试直接 import 源模块，不加载 `client.js`、不创建 React 元素。
- [ ] `client.js` 的对外行为不变：既有 `client.test.mjs` 全部通过。
- [ ] `npm test` 全绿。

## Blocked by

None — 复用 0029 的生成式内联先例，但不依赖它。

## Implementation status

已实现 S1。`client.js` 12,881 → 12,886 行（生成标记各占一行，源模块本身即 704 行），
`SshTerminalViewport` 与其依赖已移入 `client-src/`，`scripts/build-client.mjs` 负责生成且幂等。
新增 6 条测试（1 条漂移守卫 + 5 条 viewport 单元测试），`npm test` 554/554 通过。
见 [verification](../docs/VERIFICATION-0030.md)。
