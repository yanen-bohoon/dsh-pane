# 0021 — SSH 认证交互（host key 策略见 0025）

- **Parent:** [0014](0014-ssh-terminal-interaction.md)
- **Type:** AFK
- **Triage:** ready-for-agent

> **Host key policy superseded:** [0025](0025-ssh-key-lifecycle.md) sets the global default to `dev-auto` (auto-update + audit on host key change). This issue now covers only authentication interaction (password/passphrase/MFA and sensitive input masking). Do not implement a competing strict-reject host-key policy here.

## What to build

把 SSH 首次连接和认证体验补完整：

- 首次连接记录并显示服务器主机密钥指纹（SHA256）和 host/user/port；按 0025 的全局 `dev-auto` 策略自动信任并保存。
- 已知主机的 host key 变化时按 0025 自动更新并记录 old/new 指纹，不静默丢弃变更记录。
- 密码、密钥口令、MFA/keyboard-interactive 提示在终端内正常出现；输入不回显、不写 transcript。
- 现有 SSH 密码/密钥/askpass 登录路径保持兼容。

## Acceptance criteria

- [ ] 首次连接记录主机指纹并显示；按 0025 的 `dev-auto` 策略无需人工确认即可保存。
- [ ] host key 变化按 [0025](0025-ssh-key-lifecycle.md) 的全局 `dev-auto` 策略处理：自动更新并记录 old/new 指纹，不阻断连接。
- [ ] 密码/MFA/密钥口令不回显、不写日志/设置。
- [ ] 现有 key/agent、askpass 密码登录和 `ssh_terminal` 旧行为仍可用。
- [ ] 测试覆盖首次指纹记录、`dev-auto` 自动更新和敏感输入遮蔽；不要测试拒绝变更路径。

## Blocked by

- [0015](0015-ssh-terminal-core.md)


## Implementation status

Implemented in this workspace. The full suite (`npm test`) passes 525/525, including the new terminal, AI-screen/keys/wait-exec, input-arbiter, reconnect, compatibility, performance, key-store, bootstrap, profile and host-key tests. Host-key policy is `dev-auto` as defined by 0025; 0021 covers the authentication interaction only.
