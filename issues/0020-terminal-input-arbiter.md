# 0020 — 人类与 AI 共享输入：所有权、队列与可见性

- **Parent:** [0014](0014-ssh-terminal-interaction.md)
- **Type:** AFK
- **Triage:** ready-for-agent

## What to build

一个 SSH 终端同时服务人类和 AI 时，保证输入不互相踩踏，并让人类看见 AI 的操作：

- 新增输入所有权/队列：`human` 优先；AI 操作在人类输入期间返回 `terminal/busy` 或排队。
- AI `type`、`keys`、`exec` 都经过同一个 arbiter，不能绕过。
- 终端 UI 显示当前操作者和 AI 正在运行/等待的状态。
- AI 每次发送的命令先写 transcript 事件（`source:'agent'`，带 session id、actor、时间和命令文本），即使远端关闭 echo 也可审计。
- 敏感输入只显示遮蔽标记。

## Acceptance criteria

- [ ] 人类正在输入时 AI 操作得到 `terminal/busy` 或排队，不会插入人类命令行。
- [ ] 人类按键优先；AI 恢复操作需要重新获取租约。
- [ ] 人类终端能看到 AI 命令回显和 `[AI]` transcript 事件。
- [ ] 远端 echo 关闭时 transcript 仍记录 AI 命令。
- [ ] 多个 AI 操作按顺序执行，不并发写同一个 PTY。
- [ ] 单元测试覆盖争用、排队、租约释放和可见性事件。

## Blocked by

- [0015](0015-ssh-terminal-core.md)
- [0018](0018-ai-terminal-keys.md)


## Implementation status

Implemented in this workspace. The full suite (`npm test`) passes 525/525, including the new terminal, AI-screen/keys/wait-exec, input-arbiter, reconnect, compatibility, performance, key-store, bootstrap, profile and host-key tests. Host-key policy is `dev-auto` as defined by 0025; 0021 covers the authentication interaction only.
