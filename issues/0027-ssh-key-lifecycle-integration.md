# 0027 — SSH 首次连接引导与托管密钥集成

- **Parent:** [0025](0025-ssh-key-lifecycle.md)
- **Type:** AFK
- **Triage:** ready-for-agent

## What to build

把 0026 的 key/profile 深模块接入真实会话，完成「人类首次连接一次，之后人类和 AI 都用同一个 profile」：

- `SshBootstrapService`：
  - 人类首次连接时输入一次密码，密码只存在内存；
  - 通过 0015 的 PTY 连接目标机，安装 0026 生成的公钥到 `authorized_keys`，不覆盖已有内容；
  - 断开并用新 key 重连验证；
  - 成功后保存 profile，失败则不保存 profile、不留下半成品 key。
- `SshProfileService`：
  - 按 profile 打开人类 PTY 会话和 AI `ssh_terminal` 会话；
  - 统一 Host key 策略为全局 `dev-auto`：变化自动更新指纹、写审计事件、UI 非阻塞提示；
  - `key-missing` / `key-not-authorized` 时提供一次性密码重新安装路径；
  - 手动轮换 key：新 key 安装并验证后切换 `keyId`，旧 key 标记 retired。
- Host RPC / Agent / Client 接口：
  - `ssh_terminal` 的 `open` 支持 `profileId`，AI 不接触私钥、密码或加密 blob；
  - profile 列表、创建/编辑/删除、重新安装、轮换、host key 变更查询；
  - Client 新建 SSH 卡支持「托管密钥」和「已有密钥」；显示 `托管密钥` / `外部密钥` / `需要重新授权`；host key 变化显示非阻塞提示。
- 保留旧的 `host/user/port/identityFile` 路径和现有 SSH transcript 测试作为兼容回归。

## Acceptance criteria

- [ ] 人类首次只输入一次密码即可生成并安装托管 key，随后无密码用 key 连接成功。
- [ ] 首次连接失败不保存 profile，不留下临时 key 或临时 profile。
- [ ] profile 列表区分托管 key、外部 key、`key-missing` 三种状态。
- [ ] host key 变化时自动更新并恢复连接，记录 old/new SHA256，UI 有非阻塞提示。
- [ ] `authorized_keys` 被清空时返回 `ssh/key-not-authorized` / `key-missing`，并提供一次性密码重新安装路径。
- [ ] 没有密码、控制台或已有 key 时明确 `BLOCKED`，不无限重试。
- [ ] AI `ssh_terminal action=open profileId=...` 可直接连接；工具结果、transcript、日志均不含私钥/密码/加密 blob。
- [ ] 旧 `host/user/identityFile` 路径和现有 SSH 测试继续通过。
- [ ] 不同项目看不到彼此的 profile。
- [ ] fake SSH target 覆盖首次引导、host key 变化、authorized_keys 清空、重装、轮换和清理。

## Blocked by

0015, 0021, 0026

## Notes

- `0015` 提供 PTY 会话和关闭/输入接口；本 issue 不重复实现 PTY 传输。
- `0021` 只负责密码/MFA/passphrase 的认证交互，不实现 host key 拒绝策略；本 issue 接管 host key 行为。
- `0023` 的旧 `ssh_terminal` 兼容发布应在本 issue 的 profile 参数定稿后执行。


## Implementation status

Implemented in this workspace. The full suite (`npm test`) passes 525/525, including the new terminal, AI-screen/keys/wait-exec, input-arbiter, reconnect, compatibility, performance, key-store, bootstrap, profile and host-key tests. Host-key policy is `dev-auto` as defined by 0025; 0021 covers the authentication interaction only.
