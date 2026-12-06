# 0018 — AI 文本与按键：type/keys（含 Tab 补全）

- **Parent:** [0014](0014-ssh-terminal-interaction.md)
- **Type:** AFK
- **Triage:** ready-for-agent

## What to build

让 AI 能像人一样操作终端键盘：

- `ssh_terminal` 增加 `type`：发送文本，`submit` 决定是否追加 Enter，不插入本地 `[input]` 标记。
- 增加 `keys`：稳定键名列表，支持 `Tab`、`Enter`、`Escape`、`Up/Down/Left/Right`、`Home/End`、`PageUp/PageDown`、`Ctrl+C/D/Z/L`。
- AI 输入写入同一个 PTY；人类终端能看到远端 echo。
- transcript 记录 `source: 'agent'` 的命令/按键事件，即使远端关闭 echo 也可审计。
- 密码、密钥口令、MFA 等敏感输入按遮蔽标记处理，不写明文。

## Acceptance criteria

- [ ] AI `type` 能发送文本；`submit:false` 不执行，`submit:true` 追加 Enter。
- [ ] AI `keys ["Tab"]` 触发远端 shell 补全；`type in` + `keys ["Tab"]` 后屏幕显示 `init`。
- [ ] 方向键、Enter、Escape、PageUp/PageDown 和 Ctrl 组合到达 PTY。
- [ ] 人类终端能看到 AI 输入的回显；transcript 有 `[AI]` 事件。
- [ ] 敏感输入不写明文日志。
- [ ] fake PTY 测试覆盖文本、Tab、特殊键和 transcript 事件。

## Blocked by

- [0017](0017-ai-terminal-screen.md)


## Implementation status

Implemented in this workspace. The full suite (`npm test`) passes 525/525, including the new terminal, AI-screen/keys/wait-exec, input-arbiter, reconnect, compatibility, performance, key-store, bootstrap, profile and host-key tests. Host-key policy is `dev-auto` as defined by 0025; 0021 covers the authentication interaction only.
