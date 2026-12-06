# 0023 — 兼容与发布：旧 ssh_terminal + feature flag

- **Parent:** [0014](0014-ssh-terminal-interaction.md)
- **Type:** AFK
- **Triage:** ready-for-agent

## What to build

把终端升级安全地接入现有 IO Workbench，不让旧 AI/SSH 工作流回归：

- 旧 `ssh_terminal` 的 `open/list/write/read/wait/interrupt/close` 保持可用；旧行为默认不改变。
- 新终端会话可由 feature flag/设置选择；回退到旧 SSH 行日志不需要重启 DSH。
- 终端会话出现在现有 IO Workbench 会话列表、标签、分屏和状态模型中。
- 串口、ESP-IDF、烧录、SSH transcript 的既有测试全部保留并通过。
- 发布文档说明终端模式、限制和回退方式。

## Acceptance criteria

- [ ] 旧 `ssh_terminal` 全部 action 和现有测试继续通过。
- [ ] 新终端模式可以通过配置启用/禁用，回退不丢失已有 SSH 行日志能力。
- [ ] 终端会话在现有会话列表和标签中正确显示，状态/错误一致。
- [ ] README/DETAIL 更新终端模式说明和限制。
- [ ] 全量 `npm test` 通过，无串口/烧录回归。

## Blocked by

- [0015](0015-ssh-terminal-core.md)
- [0017](0017-ai-terminal-screen.md)
- [0020](0020-terminal-input-arbiter.md)


## Implementation status

Implemented in this workspace. The full suite (`npm test`) passes 525/525, including the new terminal, AI-screen/keys/wait-exec, input-arbiter, reconnect, compatibility, performance, key-store, bootstrap, profile and host-key tests. Host-key policy is `dev-auto` as defined by 0025; 0021 covers the authentication interaction only.
