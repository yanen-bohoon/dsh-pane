# 0016 — 终端视口：resize、滚动、搜索、复制粘贴

- **Parent:** [0014](0014-ssh-terminal-interaction.md)
- **Type:** AFK
- **Triage:** ready-for-agent

## What to build

把 SSH 终端从「能输入输出」提升为可日常使用的终端视口：

- xterm.js 使用 fit addon，面板尺寸变化时计算 cols/rows 并发送 resize。
- Host 将 resize 转到真实 PTY；`vim`、`top`、`less` 的布局随窗口变化。
- 终端滚动缓冲区、滚动条、搜索、复制、粘贴和全屏程序可正常使用。
- 终端面板在单栏、分屏、窄屏和移动宽度下保持可用。
- 快捷键不抢占终端输入：只处理终端自身的复制/粘贴/搜索快捷键，Tab 和普通按键仍原样发送。

## Acceptance criteria

- [ ] 改变面板宽度/高度后 PTY 收到新的 cols/rows，`vim/top` 排版更新。
- [ ] 终端可以滚动查看历史输出，搜索能在 scrollback 中定位。
- [ ] 复制终端选区、粘贴文本可用，粘贴不会自动执行。
- [ ] `vim`、`top`、`less`、`nano` 可打开并基本交互。
- [ ] 窄屏/分屏下终端不溢出或遮挡，输入焦点正常。
- [ ] fake PTY 测试覆盖 resize 和 fit 计算；现有 client 布局测试保持通过。

## Blocked by

- [0015](0015-ssh-terminal-core.md)


## Implementation status

Implemented in this workspace. The full suite (`npm test`) passes 525/525, including the new terminal, AI-screen/keys/wait-exec, input-arbiter, reconnect, compatibility, performance, key-store, bootstrap, profile and host-key tests. Host-key policy is `dev-auto` as defined by 0025; 0021 covers the authentication interaction only.
