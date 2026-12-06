# 0026 — SSH 密钥与配置档案存储（深模块）

- **Parent:** [0025](0025-ssh-key-lifecycle.md)
- **Type:** AFK
- **Triage:** ready-for-agent

## What to build

只实现 Host 侧可独立测试的密钥与配置档案基础模块，不接 UI、不接 SSH 会话、不改 `ssh_terminal`：

- `SshKeyStore`：生成 Ed25519 密钥对；私钥加密后写入插件受控存储；读取公钥和 SHA256 指纹；退休/删除密钥；任何读取接口都不返回明文私钥。
- `SshProfileStore`：按项目隔离的 SSH profile CRUD；字段至少包含 `alias`、`host`、`port`、`user`、`authMode`、`keyId`、`hostKeyFingerprint`、`hostKeyPolicy`、`lastConnectedAt`。
- `HostKeyVerifier`：首次 TOFU 记录、指纹一致、`dev-auto` 变化自动更新并产生变更事件、缺失/损坏指纹的错误处理；策略默认全局 `dev-auto`，为未来 per-profile `strict` 留接口但不实现 UI。
- 加密存储优先使用 DSH credential store；如果当前版本没有可用接口，则使用插件数据目录的受限文件作为降级实现，并在代码中保留可替换的存储接口。

## Acceptance criteria

- [ ] 生成 Ed25519 密钥对，公钥与私钥匹配，指纹稳定可复现。
- [ ] 私钥只以加密或受限 blob 形式持久化；任何公开 API/错误消息/日志都不包含明文私钥。
- [ ] profile CRUD 正常；不同项目互相看不到对方的 profile。
- [ ] 首次 host key 记录为 TOFU；相同指纹通过；`dev-auto` 收到变化时更新指纹并产生 old/new SHA256 事件。
- [ ] 删除 profile 时清理对应 active key；retired key 保留策略明确。
- [ ] fake credential store / fake clock 的单元测试覆盖生成、损坏、缺失、隔离和 host key 变化。
- [ ] 不依赖真实 SSH、真实文件系统或真实目标机即可完成全部测试。

## Blocked by

None — can start immediately and run in parallel with 0015.


## Implementation status

Implemented in this workspace. The full suite (`npm test`) passes 525/525, including the new terminal, AI-screen/keys/wait-exec, input-arbiter, reconnect, compatibility, performance, key-store, bootstrap, profile and host-key tests. Host-key policy is `dev-auto` as defined by 0025; 0021 covers the authentication interaction only.
