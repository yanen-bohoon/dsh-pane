# 0031 — 按键编码单一源：Host 与 Client 共用一张键表

- **Parent:** [PRD](../PRD.md)
- **Type:** AFK
- **Triage:** ready-for-agent

## What to build

`ssh_terminal keys` 与人类在 xterm.js 里敲键，是两条独立实现的翻译：

- Host `ssh-tool.js` 的 `KEY_DEFINITIONS` 表把 `Up` / `PageUp` / `Ctrl+C` 等名字映射成 xterm 字节；
- Client `client.js` 的 `keyEventToBytes` 在函数体里内联了第二份 `named` 映射（`ArrowUp` → `\x1b[A` 等）。

两条路径对同一个物理键可能给出不同字节，而分叉只有等到 vim / htop / less 行为异常才会暴露。PRD
「AI 与人类共享同一终端」的承诺要求它们同源。

本切片：

- 新增 `host/terminal-keys.js`：`KEY_DEFINITIONS` 表、`KEY_NAMES`、`normalizeKeyName`，以及浏览器安全的
  `keyEventToBytes`（把 KeyboardEvent 映射到同一张表，含 `ArrowUp` → `Up` 这类别名）。
- `host/ssh-tool.js` 改为从该模块导入 `KEY_NAMES` / `normalizeKeyName`；`keysToBytes` 仍留在 Host
  （它依赖 `Buffer`），只做 `normalizeKeyName` 的拼接。
- `client.js` 的本地 `keyEventToBytes` 删除，改由 `scripts/build-client.mjs` 把 `host/terminal-keys.js`
  生成进 `// @client-src:host/terminal-keys` 标记区。产物仍是单文件。
- 新增 `test/terminal-keys.test.mjs`：表内容、名称归一化、KeyboardEvent 映射、修饰键边界。

## Acceptance criteria

- [ ] 键表只有一份：`host/terminal-keys.js`。
- [ ] `ssh-tool.js` 不再定义 `KEY_DEFINITIONS` / `KEY_BY_LOWER` / `normalizeKeyName`。
- [ ] `client.js` 不再手写 `named` 键映射，生成区与 Host 源文件一致（漂移测试覆盖）。
- [ ] `keyEventToBytes` 保持原有行为：Ctrl+字母、Tab/Enter/Backspace/Escape、方向键/Home/End/PageUp/PageDown/Delete、可打印字符、其余返回 `null`。
- [ ] `npm test` 全绿。

## Blocked by

None — 复用 0029/0030 的生成式内联管线。

## Implementation status

已实现。`host/terminal-keys.js` 成为唯一键表；`ssh-tool.js` 减少 33 行；`client.js` 的本地
`keyEventToBytes`（33 行）改为生成区。新增 4 条单元测试，`npm test` 569/569 通过。
见 [verification](../docs/VERIFICATION-0031.md)。
