# 0022 — 终端断线重连与屏幕恢复

- **Parent:** [0014](0014-ssh-terminal-interaction.md)
- **Type:** AFK
- **Triage:** ready-for-agent

## What to build

让 SSH 终端在客户端刷新、暂时断线或重新打开面板时恢复现场：

- Host 的 headless 屏幕镜像保存可序列化快照。
- 客户端重新订阅时先收到屏幕快照，再用 ANSI 序列重建 xterm 屏幕。
- SSH 子进程仍存活时重新附着到同一 session id，不重新登录。
- SSH 子进程退出时给出明确 disconnected/error 状态，保留屏幕和 transcript 供查看。
- 原始输出 ring buffer 有界，重放不会无限增长。

## Acceptance criteria

- [ ] 客户端刷新/重连后终端屏幕、光标和尺寸恢复。
- [ ] 重新附着不创建第二个 SSH 连接或第二个 PTY。
- [ ] SSH 进程退出后屏幕和日志仍可查看，状态明确。
- [ ] 重放缓冲有字节/行数上限，不导致 Host 内存无限增长。
- [ ] fake PTY 测试覆盖快照序列化、重新附着和进程退出。

## Blocked by

- [0017](0017-ai-terminal-screen.md)


## Implementation status

Implemented in this workspace. The full suite (`npm test`) passes 525/525, including the new terminal, AI-screen/keys/wait-exec, input-arbiter, reconnect, compatibility, performance, key-store, bootstrap, profile and host-key tests. Host-key policy is `dev-auto` as defined by 0025; 0021 covers the authentication interaction only.
