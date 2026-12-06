# 0019 — AI 等待与命令执行：wait/exec

- **Parent:** [0014](0014-ssh-terminal-interaction.md)
- **Type:** AFK
- **Triage:** ready-for-agent

## What to build

让 AI 能可靠地等待终端状态和执行命令，而不是靠固定 sleep：

- `ssh_terminal wait` 支持 `screenRegex`、`prompt`、`idleMs`、`timeoutMs`，返回匹配时的屏幕快照。
- `ssh_terminal exec` 发送命令并等待结束，返回 exitCode、屏幕和 elapsedMs。
- 优先使用 shell integration 的 prompt 标记；缺失时使用明确 prompt 正则或 sentinel 协议。
- 支持长任务分段读取、超时、人工中断和会话断开错误。
- 所有结果有界，不把完整 scrollback 写入模型上下文。

## Acceptance criteria

- [ ] `wait` 能等待提示符出现、屏幕正则匹配和输出 idle。
- [ ] `exec` 能执行命令并返回 exitCode、屏幕和耗时。
- [ ] 超时、Ctrl+C、SSH 断开都返回明确错误码，不挂起工具调用。
- [ ] `exec` 期间人类终端可见，AI 输入与结果写入 transcript。
- [ ] fake PTY 测试覆盖 prompt、idle、timeout 和中断。

## Blocked by

- [0018](0018-ai-terminal-keys.md)


## Implementation status

Implemented in this workspace. The full suite (`npm test`) passes 525/525, including the new terminal, AI-screen/keys/wait-exec, input-arbiter, reconnect, compatibility, performance, key-store, bootstrap, profile and host-key tests. Host-key policy is `dev-auto` as defined by 0025; 0021 covers the authentication interaction only.
