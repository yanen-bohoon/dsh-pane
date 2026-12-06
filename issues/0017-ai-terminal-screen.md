# 0017 — AI 屏幕快照：headless 屏幕镜像与 snapshot/read

- **Parent:** [0014](0014-ssh-terminal-interaction.md)
- **Type:** AFK
- **Triage:** ready-for-agent

## What to build

让 AI 能读取 SSH 终端当前屏幕，而不是只读按换行切分的 transcript：

- Host 使用 `@xterm/headless` 维护与 PTY 同步的屏幕镜像。
- 现有 `ssh_terminal` 增加 `snapshot` action：返回有界可见屏幕、光标、cols/rows、altScreen、title。
- `read` 增加 `mode: "screen" | "transcript"`，默认 screen；transcript 保留旧行为。
- 屏幕快照有行数、字符数和总大小上限，不把无限 scrollback 塞进模型上下文。
- 人类 xterm.js 视图和 AI snapshot 读取同一个 `SshTerminalSession`，不存在 AI 专用隐藏连接。

## Acceptance criteria

- [ ] AI `snapshot` 返回当前屏幕行、光标位置、终端尺寸和 altScreen。
- [ ] `read(mode:"screen")` 返回有界屏幕；`read(mode:"transcript")` 兼容旧行日志。
- [ ] ANSI/OSC 控制序列不会以原始字节出现在 AI 结果中。
- [ ] 同一 SSH session 的人类终端和 AI snapshot 内容一致。
- [ ] fake PTY + headless screen 测试覆盖屏幕行、光标、清屏和大小上限。

## Blocked by

- [0015](0015-ssh-terminal-core.md)


## Implementation status

Implemented in this workspace. The full suite (`npm test`) passes 525/525, including the new terminal, AI-screen/keys/wait-exec, input-arbiter, reconnect, compatibility, performance, key-store, bootstrap, profile and host-key tests. Host-key policy is `dev-auto` as defined by 0025; 0021 covers the authentication interaction only.
