# 0015 — SSH 终端核心：真实 PTY + xterm.js 回显

- **Parent:** [0014](0014-ssh-terminal-interaction.md)
- **Type:** AFK
- **Triage:** ready-for-agent

## What to build

提供一个端到端可用的 SSH 终端基础路径：Host 通过可替换的 PTY/SSH 传输打开真实终端，Client 使用 xterm.js 渲染，按键以原始字节发送，Tab 由远端 shell 完成补全。

范围包括：

- Host 侧 `SshPtyTransport` 接口和默认实现；优先用 `node-pty` 启动系统 `ssh.exe`，`ssh2` 作为备选适配器。
- `SshTerminalSession` 管理一个 PTY、原始输出订阅、原始输入、关闭和行转录 tee。
- 新增终端 WebSocket 二进制输出通道；新增原始输入和关闭 RPC。
- Client 新增 SSH 终端视图，使用 xterm.js；`onData` 原样发送，Tab、方向键、Backspace、Enter、`Ctrl+C/D/Z` 不被前端拦截。
- 现有 SSH 登录表单的 host/user/port/identityFile/密码继续可用；不把密码写入日志或设置。
- 终端会话在同一 IO Workbench 中显示，旧 SSH 行日志仍可作为兼容路径保留。

## Acceptance criteria

- [ ] 打开 SSH 终端后能看到远端提示符；输入 `echo hi` + Enter 能看到输出。
- [ ] 输入 `in` 后按 Tab，屏幕由远端 shell 补全为 `init`（远端存在该命令时）。
- [ ] Tab、方向键、Backspace、Enter、`Ctrl+C`、`Ctrl+D`、`Ctrl+Z` 作为原始字节到达 PTY。
- [ ] 终端不插入 `[input]` 本地标记；远端 echo 正常显示。
- [ ] 终端输出使用 binary WebSocket 帧；关闭会话能释放 PTY 和 SSH 子进程。
- [ ] 密码、密钥口令和 MFA 不回显、不写 transcript、不进设置。
- [ ] 使用 fake PTY 的测试覆盖 open/echo/input/Tab/close；现有 SSH transcript 测试保持通过。

## Blocked by

None - can start immediately


## Implementation status

Implemented in this workspace. The full suite (`npm test`) passes 525/525, including the new terminal, AI-screen/keys/wait-exec, input-arbiter, reconnect, compatibility, performance, key-store, bootstrap, profile and host-key tests. Host-key policy is `dev-auto` as defined by 0025; 0021 covers the authentication interaction only.
