# 0010 — 主题、本地化与键盘操作

- **Parent:** [PRD](../PRD.md)
- **Type:** AFK
- **Triage:** ready-for-agent

## What to build

把面板打磨成 DSH 原生体验：所有颜色使用 DSH 主题变量，明暗主题下都清楚可读；所有可见文案走 DSH locale，至少提供中文和英文；补齐连接、断开、暂停/继续、聚焦搜索、清空、保存等键盘快捷键；空状态和错误状态有清晰文案和视觉层次。

## User stories

Covers 37, 38, 39.

## Acceptance criteria

- [ ] 面板在 DSH 明暗主题下都使用主题变量，没有硬编码背景/文字颜色导致不可读。
- [ ] 中文和英文界面完整，不出现未翻译的硬编码文案。
- [ ] 连接、断开、暂停/继续、搜索、清空、保存都有可用快捷键。
- [ ] 快捷键在输入框、日志选择和弹窗场景下不会误触发。
- [ ] 空状态说明如何连接设备；错误状态说明原因和下一步动作。
- [ ] 键盘焦点顺序合理，按钮/开关有可访问名称和状态。
- [ ] 通过 DSH 的视觉检查，确认文字截断、对比度和点击区域没有明显问题。

## Blocked by

- [0001](0001-plugin-shell.md)
- [0003](0003-uart-bridge-log-stream.md)
- [0007](0007-bounded-buffer-and-controls.md)

## Implementation status

Implemented. Theme tokens cover the panel and new controls; en/zh copy is complete; keyboard shortcuts cover search focus, pause/resume, clear, save, and connect/disconnect with input-field guards; log rows expose listbox/option and aria metadata. `npm test` passes 162/162. See [verification](../docs/VERIFICATION-0010.md). Live keyboard/dark-light visual review remains for user acceptance.

