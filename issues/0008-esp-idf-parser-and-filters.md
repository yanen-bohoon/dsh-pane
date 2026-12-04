# 0008 — ESP-IDF 解析、过滤、搜索与复制

- **Parent:** [PRD](../PRD.md)
- **Type:** AFK
- **Triage:** ready-for-agent

## What to build

增加 ESP-IDF 日志解析和阅读能力：识别 `I/W/E/D/V (12345) TAG: message`，提取级别、设备时间和 TAG；无法识别的行、bootloader 行和 panic 行原样保留。Client 支持原始/解析模式切换、级别/TAG/包含/排除关键字过滤、搜索高亮和复制选中日志行。

## User stories

Covers 24, 25, 26, 27, 42, 43, 47, 49.

## Acceptance criteria

- [ ] 标准 ESP-IDF 行能解析出级别、设备时间和 TAG，并在解析模式显示。
- [ ] 无 TAG、bootloader、panic 和未知格式行在解析模式下不被丢弃，按原文显示。
- [ ] 原始模式始终显示原文，不受解析器影响。
- [ ] 级别过滤可组合多选，TAG 过滤支持精确或前缀匹配。
- [ ] 包含/排除关键字过滤可以同时使用，结果符合预期。
- [ ] 搜索支持大小写不敏感和高亮，能定位到匹配行。
- [ ] 可以复制选中的日志行到剪贴板。
- [ ] 解析器、过滤组合和搜索状态有表驱动单元测试。

## Blocked by

- [0003](0003-uart-bridge-log-stream.md)
- [0007](0007-bounded-buffer-and-controls.md)

## Implementation status

Implemented. The Client parses ESP-IDF `I/W/E/D/V (time) TAG: message`, preserves unparsed/bootloader/panic lines, offers raw/parsed mode, level/TAG/include/exclude filters, case-insensitive ANSI-safe search highlighting, row selection, and copy. `npm test` passes 129/129. See [verification](../docs/VERIFICATION-0008.md). Live visual/UI interaction remains for user acceptance.

