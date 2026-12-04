# DSH Serial Log — Issue Index

Parent plan: [PRD](../PRD.md)

All issues are published with triage `ready-for-agent`. `HITL` marks the single human-in-the-loop acceptance slice.

| # | Issue | Type | Blocked by |
|---|---|---|---|
| 0001 | [DSH 插件壳与全局 Serial Log 面板](0001-plugin-shell.md) | AFK | — |
| 0002 | [端口发现与分类列表](0002-port-catalog.md) | AFK | 0001 |
| 0003 | [USB-UART 桥连接与原始日志流](0003-uart-bridge-log-stream.md) | AFK | 0002 |
| 0004 | [ESP32 原生 USB 连接](0004-native-usb.md) | AFK | 0002, 0003 |
| 0005 | [自动重连与连接状态机](0005-auto-reconnect.md) | AFK | 0003, 0004 |
| 0006 | [错误诊断与恢复](0006-error-diagnostics.md) | AFK | 0003, 0004, 0005 |
| 0007 | [有界日志缓冲、会话控制与性能护栏](0007-bounded-buffer-and-controls.md) | AFK | 0003, 0004 |
| 0008 | [ESP-IDF 解析、过滤、搜索与复制](0008-esp-idf-parser-and-filters.md) | AFK | 0003, 0007 |
| 0009 | [设置持久化](0009-settings-persistence.md) | AFK | 0001, 0003, 0007 |
| 0010 | [主题、本地化与键盘操作](0010-theme-locale-shortcuts.md) | AFK | 0001, 0003, 0007 |
| 0011 | [真实硬件验收与发布](0011-hardware-acceptance.md) | HITL | 0001–0010, 0012, 0013 |
| 0012 | [AI 串口日志工具与人类可复核摘要](0012-ai-serial-log-tools.md) | AFK | 0003, 0007, 0008 |
| 0013 | [AI 固件探测、烧录计划与受控烧录](0013-ai-flash-tool.md) | AFK | 0003, 0012 |

## Dependency order

```text
0001
  └─ 0002
       └─ 0003
            ├─ 0004
            │    └─ 0005
            │         └─ 0006
            └─ 0007
                 ├─ 0008
                 ├─ 0009
                 └─ 0010
                       └─ 0012
                            └─ 0013
                                 └─ 0011 (HITL; also needs 0004–0010)
```

## Notes

- Each issue is a vertical slice: it must include the Host/Remote path, Client UI, and tests needed to demonstrate its behavior.
- No external issue tracker is configured; this directory is the local tracker of record.
- Do not write serial logs into the DSH Session log. The plugin keeps its own bounded buffer and optional local files.
