# Verification — Issue 0031

- **Issue:** [0031 — 按键编码单一源：Host 与 Client 共用一张键表](../issues/0031-terminal-keys-single-source.md)
- **Date:** 2026-12-06
- **Environment:** DSH Desktop, Windows 10/11 x64, Node.js v24.15.0

## Automated checks

`npm test` passed 569/569（此前 565），新增 4 条 `test/terminal-keys.test.mjs`：

- 表内容：17 个键名与 xterm 字节（`Up` → `\x1b[A`、`PageUp` → `\x1b[5~`、`Ctrl+C` → `\x03` 等）。
- 名称归一化：大小写不敏感、去空白、未知值与非字符串返回 `null`。
- KeyboardEvent 映射：`ArrowUp` / `PageDown` / `Tab` / `Enter` / `Backspace` / `Escape` 与可打印字符。
- 修饰键边界：Ctrl+字母产生控制字节；Ctrl+Shift、Alt、Meta 返回 `null`；空输入返回 `null`。

`node scripts/build-client.mjs` 连续运行两次，第二次输出 `already up to date`；`client-src-drift.test.mjs`
覆盖新增的 `host/terminal-keys` 生成区。

## Real environment

不涉及硬件。未做真实终端人工按键验收；行为由既有 `ssh-tool` 与 `client` 测试覆盖。

## DSH activation

纯源码组织变化，产物仍是单文件 `client.js`；无 manifest、路由或权限变化。

## Human observation guarantee

不适用：本切片不改会话、缓冲或输入仲裁，只把字节表去重。人类与 AI 的输入仍走同一
`SshTerminalSession` 与同一 `TerminalInputArbiter`。

## Behaviour preserved

- `ssh_terminal keys` 的合法键名集合与错误文案不变（仍来自 `KEY_NAMES`）。
- 客户端快捷键行为不变：Ctrl+C/V/F 仍由 `SshTerminalViewport` 消费，`keyEventToBytes` 只处理进入
  xterm 的普通键。
- `keysToBytes` 仍返回 `Buffer`，仍把未知键名折叠为空字节。

## Caveats

- 键表未覆盖 `Ctrl+A`–`Ctrl+Z` 全谱：Host 工具只暴露 C/D/Z/L，客户端对任意 Ctrl+字母走字符码计算。
  两侧语义差异是**有意保留**的，本轮只统一命名键的字节表。
