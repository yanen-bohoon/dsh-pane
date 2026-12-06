# 0025 — SSH 配置档案与托管密钥生命周期（PRD）

- **Parent:** [PRD](../PRD.md)
- **Type:** PRD
- **Triage:** ready-for-agent
- **Implementation slices:** [0026](0026-ssh-key-store.md)（key/profile 存储，可先做）、[0027](0027-ssh-key-lifecycle-integration.md)（首次引导与集成，依赖 0015/0021/0026）
- **Status:** implemented via 0026 (key/profile store) and 0027 (bootstrap/integration); `npm test` 525/525
- **Related:** [0014 — SSH 终端交互升级](0014-ssh-terminal-interaction.md)、[0021 — SSH 主机密钥与认证交互](0021-ssh-host-key-auth.md)

> 本 PRD 取代 0021 中「host key 变化必须拒绝连接」的默认策略：本 PRD 采用**全局 `dev-auto`**。0021 仍负责密码/MFA/口令提示不落盘的认证交互；两者不得同时实现两套 host key 策略。

## Problem Statement

当前 IO 工作台的 SSH 连接需要用户自己准备密钥文件，或每次在表单里填写 `identityFile`；AI 的 `ssh_terminal` 也只能接受宿主路径的 key，无法复用人类刚刚建立的连接。对嵌入式开发者来说，这会反复产生同一组手工动作：

- 生成密钥、复制公钥、登录目标机、追加 `authorized_keys`、回到插件再填一次 key 路径；
- 刷写嵌入式 Linux 镜像后，目标机的 host key 和/或 `authorized_keys` 被重置，原来的连接配置失效；
- 开发板上没有稳定的 SSH 服务配置，频繁重新烧录导致 host key 指纹变化；
- 人类和 AI 各有一套连接参数，AI 经常因为不知道该用哪个 key 而无法接手排查。

用户希望：**人类只在 IO 工作台完成一次首次 SSH 登录，插件自动生成并保管专用密钥、完成目标机授权；之后人类和 AI 都通过同一个配置档案连接。** 刷机导致的 host key 变化不应阻断开发流程，但必须留下可追溯的变更记录；authorized_keys 被清空时，插件要给出明确的重新授权路径。

## Solution

在 IO 工作台增加一层“SSH 配置档案（profile）+ 托管密钥（managed key）”：

1. 人类新建 SSH 连接时填写 `host/user/port`，首次连接输入一次密码（仅内存使用），并勾选「生成并保存专用密钥」。
2. 插件生成 Ed25519 密钥对，把公钥安装到目标机 `~/.ssh/authorized_keys`，立即用新密钥验证一次连接。
3. 验证通过后保存 profile 和加密私钥；之后人类在面板中一键连接，Agent 通过 `ssh_terminal` 的 `profileId` 打开同一个 profile，不再接触 key 文件。
4. Host key 采用**全局 `dev-auto`**：首次连接记录 SHA256；后续指纹变化自动更新指纹并继续连接，同时记录 old/new 指纹和审计事件；UI 显示非阻塞提示。
5. 如果刷机只重置 host key，连接自动恢复；如果刷机同时清空 `authorized_keys`，插件把 profile 标记为“密钥未授权”，提供一次性密码的「重新安装密钥」操作；没有密码/控制台时明确 `BLOCKED`，不静默重试。

## User Stories

1. 作为 DSH 用户，我希望在 IO 工作台新建 SSH 时只填 host、user、port，而不必先打开终端手动生成密钥，以便快速开始第一次连接。
2. 作为 DSH 用户，我希望首次连接时可以输入一次密码，以便把公钥安装到目标机，而不用离开 DSH 手工执行 `ssh-copy-id`。
3. 作为 DSH 用户，我希望密码只在首次安装密钥时使用一次，连接完成后立即从内存清除，以便不把密码写入设置、日志或 transcript。
4. 作为 DSH 用户，我希望插件自动生成专用 Ed25519 密钥，以便不同目标机不必共用同一把 key。
5. 作为 DSH 用户，我希望看到目标机公钥安装和密钥验证的进度，以便知道首次连接卡在哪一步。
6. 作为 DSH 用户，我希望首次连接成功后保存为可复用 profile，以便后续一键连接。
7. 作为 DSH 用户，我希望 profile 显示最后一次连接时间和当前密钥状态，以便判断是否需要重新授权。
8. 作为 DSH 用户，我希望在 profile 列表中看到目标机 host、user、port 和别名，以便区分多块开发板。
9. 作为 DSH 用户，我希望可以编辑 profile 的别名、host、port 和 user，而不必删除后重建，以便设备换网段后继续使用。
10. 作为 DSH 用户，我希望可以删除 profile，并同时删除插件持有的对应托管私钥，以便清理不再使用的目标机。
11. 作为 DSH 用户，我希望可以选择使用已有外部 key（`identityFile`）而不是托管 key，以便保留现有工作流。
12. 作为 DSH 用户，我希望托管 key 和外部 key 在 profile 中显示不同状态，以便知道当前连接依赖哪一把密钥。
13. 作为 DSH 用户，我希望首次连接失败时看到明确原因（密码错误、目标不可达、公钥安装失败、key 验证失败），以便决定重试还是换认证方式。
14. 作为 DSH 用户，我希望首次连接失败后不留下半成品 profile，以便不污染 profile 列表。
15. 作为 DSH 用户，我希望取消首次连接向导时不会在目标机或本地留下孤立 key，以便保持环境干净。
16. 作为 DSH 用户，我希望刷机后 host key 变化时连接自动恢复，以便不中断开发节奏。
17. 作为 DSH 用户，我希望 host key 自动更新时看到提示和 old/new SHA256 指纹，以便知道目标机身份发生了变化。
18. 作为 DSH 用户，我希望 host key 每次变化都有审计记录（时间、旧指纹、新指纹、profile），以便事后追溯。
19. 作为 DSH 用户，我希望刷机后如果 `authorized_keys` 被清空，插件明确告诉我“密钥未授权”，而不是反复重试连接。
20. 作为 DSH 用户，我希望插件提供「重新安装密钥」流程，让我再次输入一次密码后自动恢复 key 授权，以便不用手工登板操作。
21. 作为 DSH 用户，我希望没有密码且没有控制台时插件直接报告 `BLOCKED` 并说明原因，以便知道必须人工恢复。
22. 作为 DSH 用户，我希望可以手动轮换某个 profile 的托管 key，并在轮换完成后停用旧 key，以便设备共享或人员变动时可控。
23. 作为 DSH 用户，我希望轮换 key 失败时保留旧 key 和旧 profile 可用，以便不把自己锁在目标机外。
24. 作为 DSH 用户，我希望不同 DSH 项目/工作区的 SSH profile 互相隔离，以便一个项目不会看到另一个项目的设备信息。
25. 作为 DSH 用户，我希望 profile 的私钥不出现在设置 JSON、客户端存储、日志、错误消息或 Agent 上下文中，以便降低泄露风险。
26. 作为 DSH 用户，我希望托管私钥在磁盘上加密保存，并仅在 Host 进程内按需解密，以便即使文件被复制也无法直接使用。
27. 作为 DSH 用户，我希望首次连接时可以同时使用密码和 key 认证的目标机都能完成引导，以便适配不同嵌入式 Linux 发行版。
28. 作为 DSH 用户，我希望目标机只允许密码登录时首次连接能工作，但如果之后要转 key，我能看到明确说明，以便知道需要修改目标机 sshd 配置。
29. 作为 DSH 用户，我希望目标机只允许 key 且没有现成 key 时能报告 `BLOCKED`，以便不尝试无法完成的自动引导。
30. 作为 DSH 用户，我希望长时间连接断开后能重新用 profile 连接，而不是重新填一遍 host/user/port，以便恢复现场。
31. 作为 DSH 用户，我希望 profile 列表支持多个并发 SSH 会话，以便同时查看多台设备。
32. 作为 DSH 用户，我希望 AI 打开的 SSH 会话和人类打开的使用同一个 profile 和同一套 Host 连接语义，以便在面板中看见 AI 的操作。
33. 作为 DSH 用户，我希望 profile 的 host key 更新和密钥重新安装都有明确成功/失败回执，以便知道下一步是否需要人工介入。
34. 作为 DSH 用户，我希望 host key 自动更新是一个可见事件，而不是静默风险，以便在共享网络或误连设备时能及时发现。
35. 作为 AI Agent，我希望 `ssh_terminal` 支持用 `profileId` 打开连接，以便不需要知道私钥路径或密码。
36. 作为 AI Agent，我希望打开 profile 时返回目标 host/user/port、密钥状态和 host key 状态，以便决定是否能继续操作。
37. 作为 AI Agent，我希望私钥永远不进入工具参数、工具结果或 transcript，以便模型上下文不持有凭据。
38. 作为 AI Agent，我希望遇到 `profile-not-found`、`key-not-authorized`、`host-key-changed` 等明确错误码，以便区分是配置问题还是网络问题。
39. 作为 AI Agent，我希望不能在未授权时自动切换为密码登录或读取 key 文件，以便认证边界不被绕过。
40. 作为 AI Agent，我希望保留旧的 `host/user/identityFile` 打开方式用于兼容场景，以便已有脚本和测试不中断。
41. 作为插件维护者，我希望密钥存储、profile 存储、host key 校验和 SSH 传输彼此解耦，以便可以用假实现做确定性测试。
42. 作为插件维护者，我希望首次连接引导失败时不会留下不完整 profile 或临时 key，以便状态可预测。
43. 作为插件维护者，我希望 host key 变化和 authorized_keys 失效是两种不同错误/事件，以便 UI 给出不同恢复路径。
44. 作为插件维护者，我希望所有 profile/key 操作都有审计事件，以便问题可追溯。
45. 作为插件维护者，我希望现有串口、ESP-IDF、烧录、SSH 行转录和 `ssh_terminal` 测试继续通过，以便新增密钥层不回归已有功能。
46. 作为安全审查者，我希望全局 `dev-auto` 的风险在 UI 和文档中明确说明，以便用户知道它适合开发机而不是高安全生产环境。
47. 作为安全审查者，我希望未来可以在不改变全局默认的情况下，为单个 profile 增加更严格策略，以便生产目标可以收紧。
48. 作为发布负责人，我希望本功能可以在不改变现有 profile 使用方式的前提下增量上线，以便真实设备验证后再启用默认托管 key。

## Implementation Decisions

### Product model and scope

- 新增 **SSH Profile** 作为人类与 AI 共用的连接身份：

```text
SshProfile {
  id, projectKey, alias,
  host, user, port,
  authMode: 'managed-key' | 'external-key',
  keyId?: string,
  hostKeyFingerprint?: string,   // SHA256 of server host key
  hostKeyPolicy: 'dev-auto',     // global default; per-profile strict is a later override
  keyState: 'ready' | 'key-missing' | 'installing' | 'error',
  lastConnectedAt?: timestamp
}
```

- 新增 **SshManagedKey**：

```text
SshManagedKey {
  id, algorithm: 'ed25519',
  publicKey,                     // OpenSSH authorized_keys format
  encryptedPrivateKey,           // only Host can decrypt
  state: 'active' | 'retired',
  createdAt, lastUsedAt
}
```

- Profile 按 DSH 项目/工作区作用域隔离；同一项目内的人类和 AI 共享 profile，但不同项目不可见。
- 托管 key 可以按 profile 独立生成；MVP 不实现跨设备共享 key。外部 key profile 不复制私钥到插件存储。

### Key generation and storage

- Host 生成 Ed25519 密钥对；私钥只存在于 Host 进程内存和加密存储，不进入 Client、Agent 工具上下文、设置、日志或 transcript。
- 私钥优先存入 DSH/Host 的凭据存储或 Windows DPAPI 保护的加密 blob；如果运行环境没有凭据存储，使用插件数据目录下的受限文件（仅当前用户可读），并在 UI 中明确该存储级别。
- 私钥不以明文写入普通 JSON；设置中只保存 `keyId`、公钥和不可逆指纹。
- 公钥使用标准 OpenSSH `authorized_keys` 行格式，并带有可识别的 profile 注释，便于人工审计和吊销。
- Key 生成只在人类首次连接时触发，不在每次连接、重连或 AI 调用时生成。

### First-connection bootstrap

- 人类在 IO 工作台新建 SSH 时选择：
  - `托管密钥`（默认）：填写 host/user/port，输入一次性密码；
  - `已有密钥`：填写 host/user/port 和 `identityFile`；
  - `临时密码连接`：不保存 profile，仅本次会话使用（保持当前 v0.4 人类行为）。
- 托管密钥首次连接按以下顺序：
  1. 用一次性密码建立人类 SSH 终端；
  2. Host 生成 key pair；
  3. 通过当前会话安装公钥（创建 `.ssh`、设置权限、追加 `authorized_keys`，不覆盖已有内容）；
  4. 关闭密码会话，使用新 key 重新连接并验证；
  5. 验证成功后原子保存 profile + key + host key 指纹；
  6. 立即清除密码和临时连接。
- 任一步失败都不保存 profile；临时 key 和远端已安装公钥的清理策略必须可重试、可审计，不能留下“key 已安装但 profile 没保存”的静默状态。
- 如果目标机只允许 key 且没有任何可用 key，或只允许密码且禁用公钥认证，首次自动引导返回 `BLOCKED` 并说明需要的目标机配置；不得尝试读取密码之外的系统凭据。
- AI 不触发 bootstrap；`ssh_terminal` 只接受已存在的 profile。

### Host key policy — global dev-auto

- 全局默认且 MVP 唯一策略为 **`dev-auto`**：首次连接记录 host key SHA256；后续 host key 变化时自动更新指纹并继续连接。
- 每次变化记录：
  - profile id、host、port；
  - old SHA256、new SHA256；
  - 发生时间、客户端会话 id；
  - 结果 `auto-accepted`。
- UI 必须显示非阻塞提示：「主机指纹已变化，已自动信任并更新」，并提供查看 old/new 指纹的入口；不能完全静默。
- `dev-auto` 不改变 authorized_keys 认证失败的处理：host key 变化自动通过，但 key 未授权必须单独提示。
- 未来可增加 profile 级 `strict` 覆盖，但 MVP 不默认启用；本 PRD 的全局默认与 0021 的“变化必须拒绝”冲突，以本 PRD 为准。
- Host key 校验必须由 Host 统一执行；人类 `ssh2` PTY 路径和 AI `ssh_terminal` 路径不得各自使用不同策略。

### Reflash and recovery

- **仅 host key 变化**：自动更新指纹，连接继续；记录审计事件；UI 提示。
- **仅 authorized_keys 被清空**：连接返回 `ssh/key-not-authorized`；profile 进入 `key-missing`；提供「重新安装密钥」：用一次性密码重新执行公钥安装和验证。
- **host key + authorized_keys 同时变化**：先按 `dev-auto` 更新 host key，再执行密钥重新安装；两个事件分别记录。
- 重新安装失败时保留 profile 和旧 key 状态，不能把 profile 删除；允许用户重试或改为外部 key。
- 手动轮换 key：新建 key → 安装并验证 → 切换 profile 的 `keyId` → 旧 key 标记 `retired`；切换失败时旧 key 继续可用。
- 删除 profile 时删除对应的 active managed key；retired key 的清理按审计保留策略处理。

### Host/Client/Agent contracts

- Host 增加 profile 管理能力：
  - 列出当前项目可见的 profile；
  - 创建/编辑/删除 profile；
  - 用 profile id 打开人类终端或 AI 会话；
  - 重新安装/轮换 key；
  - 查询 host key 变更记录。
- `ssh_terminal` 工具增加 `profileId`（或 `profile`）参数：
  - `open` 可传 `profileId`；Host 解析 key 和 host key 策略；
  - 结果不返回私钥、加密 blob 或密码；
  - 旧的 `host/user/port/identityFile` 路径继续兼容，但新代码默认使用 profile；
  - 工具 schema 不新增 `password` 参数。
- 人工 UI：
  - SSH 新建卡增加「托管密钥」和「已有密钥」两种模式；
  - profile 列表显示密钥状态（`托管密钥` / `外部密钥` / `需要重新授权`）；
  - host key 变更用非阻塞提示，不打断会话；
  - `key-missing` profile 提供「重新安装密钥」按钮，不能直接重连造成死循环。
- 所有 profile/key 操作记录审计事件，但审计记录不包含私钥、密码或口令。

### Error taxonomy

- `ssh/profile-not-found`
- `ssh/profile-invalid`
- `ssh/key-generation-failed`
- `ssh/key-store-unavailable`
- `ssh/key-install-failed`
- `ssh/key-not-authorized`
- `ssh/bootstrap-password-required`
- `ssh/bootstrap-blocked`
- `ssh/host-key-auto-updated`（事件，不是失败）
- `ssh/host-key-verification-failed`（未来 strict 或校验异常）
- `ssh/profile-in-use`

错误消息面向用户说明下一步；Agent 结果说明是否可重试，不返回敏感字段。

## Testing Decisions

### What makes a good test

- 只验证外部可观察行为：生成的 profile/key 状态、连接是否成功、host key 事件、错误码、审计字段和 UI 模型状态；不直接断言私有加密实现或具体文件路径。
- 用 fake key store、fake credential store、fake SSH transport 和 fake clock 构造确定性测试；禁止依赖真实网络或真实目标机。
- 安全测试必须断言：密码/私钥不出现在 tool result、transcript、设置对象、错误消息和日志中。
- Host key 的 `dev-auto` 行为按“事件 + 状态 + 后续连接可用”测试，而不是只测某个内部回调。

### Modules to test

- **SshKeyStore**：生成 Ed25519、公私钥对应关系、加密/解密失败、key 不存在、key 轮换/退休、删除 profile 时 key 清理。
- **SshProfileStore**：profile CRUD、项目作用域隔离、编辑 host/port/user、删除原子性、lastConnectedAt 更新。
- **HostKeyVerifier**：首次 TOFU 记录、相同指纹、`dev-auto` 变化自动更新并产生审计事件、缺失/损坏指纹、未来 strict 的拒绝分支。
- **SshBootstrapService**：一次性密码引导、公钥安装命令、安装后 key 验证、密码清除、失败回滚、已存在 authorized_keys 的追加不覆盖、目标机只允许 key/只允许密码的 `BLOCKED` 分支。
- **SshProfileService**：按 profile 打开人类 PTY、按 profile 打开 AI 行转录、key 未授权时转 `key-missing`、重新安装/轮换流程、profile 并发使用。
- **SshTerminalService / SerialLogService**：profile 解析、会话元数据、旧 `identityFile` 兼容、多个 profile 并发、关闭清理。
- **Host RPC**：profile CRUD、open by profile、host key 变更查询、参数校验、敏感字段遗漏检查。
- **`ssh_terminal` Agent 工具**：`profileId` 打开、错误码、结果不含 key、旧参数兼容、profile 不存在时不降级为密码。
- **Client 模型**：新建向导状态、托管/外部 key 模式切换、`key-missing` 状态、host key 变更提示、重新安装流程、无密码时不显示密码输入。
- **审计**：host key 变化、key 安装、轮换、删除都产生可查询记录，且不含 secret。

### Prior art and test fixtures

- 复用现有 `ssh-pty`/SSH terminal fake transport 模式，验证真实 PTY 适配层。
- 复用 `ssh-harness` / `ssh-terminal-harness` 的 fake child/SSH 会话模式，模拟认证成功、认证失败、host key 变化和连接断开。
- 复用 `host-rpc`/`client` 的模型级测试结构，测试 profile API 与 UI 状态。
- 新增 fake target 服务：模拟 `authorized_keys` 安装、公钥校验、host key 轮换和 authorized_keys 清空，用于 bootstrap/reflash 场景，不需要真实 SSH 服务器。
- 现有 `ssh-session`、`ssh-tool`、`ssh-terminal-service` 测试必须作为兼容回归保留。

### Acceptance criteria

- [ ] 首次连接只输入一次密码即可生成并安装托管 key，随后无密码用 key 连接成功。
- [ ] 首次连接失败不保存 profile，不留下未处理的临时 key/profile。
- [ ] profile 列表能区分托管 key、外部 key、`key-missing` 三种状态。
- [ ] host key 变化时连接自动恢复，产生 old/new SHA256 审计事件，UI 显示非阻塞提示。
- [ ] authorized_keys 被清空时返回 `ssh/key-not-authorized` / `key-missing`，并提供一次性密码重新安装路径。
- [ ] 重新安装失败或没有密码时明确 `BLOCKED`，不无限重试。
- [ ] AI `ssh_terminal` 只传 `profileId` 即可连接，工具结果和 transcript 不含私钥/密码。
- [ ] 旧的 `host/user/identityFile` 路径和现有 SSH 测试继续通过。
- [ ] 不同项目看不到彼此的 profile。
- [ ] 串口、ESP-IDF、烧录、现有 SSH 行转录和终端测试全部通过。

## Out of Scope

- 没有密码、控制台或已有 key 时的无凭据自动引导；这种情况必须 `BLOCKED`。
- SFTP、SCP、端口转发（`-L`/`-R`）、agent forwarding、X11 forwarding。
- 多用户共享同一 profile/key storage。
- 跨项目或跨机器的全局 key 同步、云备份、团队共享。
- 硬件安全模块（HSM/TPM）或企业密钥托管。
- 对既有生产 profile 自动执行 key 轮换；轮换必须由人类显式触发。
- 串口、ESP-IDF 解析、固件烧录和现有 SSH 终端交互的功能变更。
- 非 Windows Host 的密钥存储实现；Windows 是当前目标平台，macOS/Linux Host 后续单独评估。
- 通过密码或键盘交互让 AI 自动完成引导；AI 不得接触密码。
- 变更远端 sshd 配置；只安装 `authorized_keys`，不修改服务端 SSH 策略。

## Further Notes

- 当前 v0.4.0 的人工 SSH 使用 `ssh2` PTY 并支持一次性密码；AI `ssh_terminal` 仍走系统 `ssh.exe` 行转录路径且只接受 `identityFile`。本 PRD 的 profile/key store 应先成为两者共同的数据源；长期建议把 AI 路径统一到 PTY 传输，避免 host key 策略和认证行为分叉。
- 现有 issue 0021 的 host key 策略已按本 PRD 加注为「仅认证交互」；host key 变化行为以本 PRD 为准，两个 agent 不得同时实现两套策略。
- `dev-auto` 是产品明确选择，适合频繁刷机的嵌入式开发；它降低“误连设备/中间人”防护，必须在 UI 和文档中明确提示。未来可增加 per-profile `strict` 覆盖，但不在本次 MVP。
- 首次连接是唯一需要密码的步骤；密码只用于安装公钥和验证，不进入 profile、设置、审计、transcript 或 Agent 上下文。
- 建议按 MVP 顺序实现：profile/key store → 首次连接引导 → AI `profileId` → `dev-auto` host key 事件 → reflash/重新安装流程 → UI/审计完善。

## Blocked by

- [0015](0015-ssh-terminal-core.md)
- [0021](0021-ssh-host-key-auth.md)（认证交互部分；host key 策略以本 PRD 为准）
