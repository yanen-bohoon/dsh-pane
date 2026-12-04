# 0009 — 设置持久化

- **Parent:** [PRD](../PRD.md)
- **Type:** AFK
- **Triage:** ready-for-agent

## What to build

增加插件配置和用户偏好持久化：默认波特率、环形缓冲行数/字节上限、自动重连策略、ESP-IDF 解析开关；记住上次使用的端口、波特率和界面偏好。所有设置必须通过 DSH 的插件配置/本地存储机制保存，不能改写用户 profile 的全局配置文件。日志只保存在本机，不上传网络。

## User stories

Covers 40, 41.

## Acceptance criteria

- [ ] 插件配置项有默认值和校验，非法值被拒绝并显示可理解提示。
- [ ] 修改默认波特率、缓冲上限、自动重连和解析开关后，重启 DSH 仍然生效。
- [ ] 重新打开面板时恢复上次成功的端口、波特率和界面偏好。
- [ ] 端口不存在时回退到空选择，不自动连接错误设备。
- [ ] 配置保存失败时向用户报告，不静默丢失。
- [ ] 插件没有网络上传路径；日志保存只写本地文件。
- [ ] 配置读取/保存和偏好恢复有单元测试。

## Blocked by

- [0001](0001-plugin-shell.md)
- [0003](0003-uart-bridge-log-stream.md)
- [0007](0007-bounded-buffer-and-controls.md)

## Implementation status

Implemented. `SerialLogSettingsStore` persists validated settings in local `localStorage` (`dsh.serial-log.settings.v1`), restores last port/baud/raw mode/auto-scroll, sends `maxLines`/`maxBytes` to the Host, and reports invalid/storage failures. `npm test` passes 138/138. See [verification](../docs/VERIFICATION-0009.md). Real DSH restart and visual settings panel remain for user acceptance.

