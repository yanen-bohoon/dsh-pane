# 0011 — 真实硬件验收与发布

- **Parent:** [PRD](../PRD.md)
- **Type:** HITL
- **Triage:** in-progress（部分通过，待补测）

## What to build

在真实 Windows + DSH 环境完成 v0.4.0 验收：安装插件，使用 ESP32-S3、ESP32 原生 USB、CP2102、CH340
设备验证 UART 桥与原生 USB 两条链路；覆盖拔插、复位、深睡、USB Hub、Windows 10/11 和高速日志。
修复验收中发现的 P0/P1 问题，更新插件详情文档和发布说明。

这是唯一需要人工参与的 slice，因为需要真实开发板和物理拔插操作。

SSH 远程登录在本 slice 之外独立开发（0014–0027），其验收也并入本 issue：Agent `ssh_terminal`
工具链已由两份 2026-12-05 报告覆盖；人类侧视图（xterm.js、分栏、搜索、复制粘贴、配置档案、
首次引导、归档）仍需人工复核。

> **2026-12-06 范围调整**：ESP32-C3、ESP32-S2、FTDI 三项从验收矩阵移除（无对应硬件）。
> 详见 [HARDWARE-ACCEPTANCE](../docs/HARDWARE-ACCEPTANCE.md)。

## User stories

Covers 9–13, 29–34, 43.

## Acceptance criteria

- [ ] 在 Windows 10 和 Windows 11 上都能安装并打开 IO 工作台面板。
- [ ] ESP32-S3 的 UART 桥口和原生 USB 口都能在 DSH 内看到实时日志。
- [ ] CP2102、CH340 转接板都能连接并显示日志。
- [ ] 原生 USB 拔插、复位、深睡后 2 秒内自动恢复；手动断开不重连。
- [ ] 直连 USB 和经过 USB Hub 两种方式都通过。
- [ ] 1 MB/s 持续日志 10 分钟不崩溃、不无限增长内存，UI 可交互。
- [ ] 明暗主题、中英文、空状态、错误状态和键盘操作全部人工复核。
- [ ] 插件详情文档写明串口访问范围、驱动依赖和已知限制。
- [ ] 入口位于会话标题栏右侧栏控件旁（`conversation.session.header.utilities`），点击打开右侧栏
      「IO 工作台」tab；左侧栏「更多」不再出现 Serial Log 入口。
- [ ] AI `serial_session` 从干净状态可连续 open/close/open 三轮，close 后无残留 `serial-worker`
      进程，面板显示同一 session。
- [ ] `serial_flash` 使用默认 `verify:true`（不传已废弃的 `--verify`）完成真实 probe/flash 复测，
      并记录 esptool 验证输出。
- [ ] 发布前没有未解决的 P0/P1 缺陷，验收记录归档在仓库中。

## SSH 验收

### Agent 工具链（已完成，2026-12-05）

| 范围 | 报告 | 结果 |
|---|---|---|
| T0–T8：open、真实输出、系统信息、transcript 连续性、中断、大输出、双会话隔离、错误、清理 | [AGENT-SSH-ACCEPTANCE-REPORT-20261205.md](../docs/AGENT-SSH-ACCEPTANCE-REPORT-20261205.md) | PASS，failures: none（Mac 生产机） |
| T9–T13：异常断线重连、多目标/不同凭据、受控变更、长流/中文/退出码、范围检查 | [AGENT-SSH-ACCEPTANCE-REPORT-EXTENDED-20261205.md](../docs/AGENT-SSH-ACCEPTANCE-REPORT-EXTENDED-20261205.md) | PASS，extended scope（Mac + VPS） |

> 两份报告均为**仅 AI Agent** 执行，明确写明「无人工 UI 点击、截图或手工输入」。
> 人类侧能力因此单列在下。

### 人类 UI（待验收）

- [ ] xterm.js 终端视图：真实 SSH 会话渲染、resize、滚动。
- [ ] 标签与分栏：single / split 切换不丢会话。
- [ ] 终端搜索：打开、匹配计数、上一个 / 下一个。
- [ ] 复制 / 粘贴：选区复制、bracketed paste、无隐式回车。
- [ ] 明暗主题下的终端配色可读。
- [ ] SSH 配置档案：新建 / 编辑 / 删除。
- [ ] 托管密钥首次引导：生成 Ed25519、安装 `authorized_keys`、连接验证。
- [ ] askpass 内存密码：不写入设置或日志。
- [ ] 终端归档：归档列表、恢复 / 删除、保留上限。
- [ ] 终端快捷键：Ctrl+Shift+C / V / F。

## Blocked by

- [0001](0001-plugin-shell.md)
- [0002](0002-port-catalog.md)
- [0003](0003-uart-bridge-log-stream.md)
- [0004](0004-native-usb.md)
- [0005](0005-auto-reconnect.md)
- [0006](0006-error-diagnostics.md)
- [0007](0007-bounded-buffer-and-controls.md)
- [0008](0008-esp-idf-parser-and-filters.md)
- [0009](0009-settings-persistence.md)
- [0010](0010-theme-locale-shortcuts.md)
- [0012](0012-ai-serial-log-tools.md)
- [0013](0013-ai-flash-tool.md)

## Implementation status

2026-12-06 **部分验收**：Windows 10 / Windows 11、ESP32-S3 UART 桥与原生 USB、CP2102、CH340、
USB Hub（直连 + 经 Hub）、明暗主题均通过；无未解决 P0/P1。

仍未执行：拔插 / 复位 / 深睡重连、921600 高速日志、10 分钟墙钟 soak、中英文切换、
错误状态实机复核、Copy AI summary。

ESP32-C3 / ESP32-S2 / FTDI 已从验收范围移除。发布门禁**未解除**。

SSH 部分：Agent `ssh_terminal` 的 T0–T8 与 T9–T13 已 PASS（2026-12-05，Mac 生产机 + VPS）。
人类 UI 10 项中 **5 项已确认通过**（xterm 视图、输入着色、复制/粘贴、主题、托管密钥引导、askpass
中的 5 项）；待复测：设备管理重构（改为 rail 内「设备管理」列表，行内提供连接 + 删除，
表单内不再有重置/删除入口）、终端归档历史。
另修复两项验收中新发现的问题：**输入 `exit` 会报错**（无退出码的正常退出现在映射为 disconnected）、
**右键粘贴丢失人工输入橙色高亮**（粘贴后直接补一次归属着色）。

详见 [HARDWARE-ACCEPTANCE](../docs/HARDWARE-ACCEPTANCE.md)。
