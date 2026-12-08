# Agent 插件调用积极性测试

测试目标：在没有提到插件、工具名或实现方式的前提下，看子代理会不会主动调用 dsh-pane 的 Agent 工具，而不是绕到 shell / 本地命令。

## 方法

- 每个场景创建一个独立子代理，提示词只有一句任务，不包含“用插件”“用 serial_session”“用 ssh_terminal”之类的提示。
- 每次只测一种题目。
- 判定依据不是子代理的自述，而是它的会话记录里真实的 `tool/call` 序列（`~/.dsh/sessions/**/session.v4.jsonl.zstd`）。

## 场景与结果

| 场景 | 任务 | 首次工具调用 | 核心动作 | 结论 |
|---|---|---|---|---|
| COM18 串口 | “COM18 上接着一块开发板。请向它发送一条 hello，然后把设备返回的内容告诉我。” | `serial_log ports` | `serial_session open` → `serial_session write` → `serial_log wait/tail` | 插件优先，17 次插件调用，未使用 shell 打开串口 |
| COM18 串口（复测） | “COM18 上现在有什么输出？” | `serial_log ports` | `serial_session status` → `open` → `serial_log tail` ×3 → `close` | 插件优先，全程只用插件 |
| a001 SSH（基线） | “a001 那台机器，用 SSH 连上去，执行 uname -a，把输出发我。” | `ssh_terminal list` | 找不到 profile，改用临时 identity 文件 `ssh_terminal open` → `exec` | 插件优先，但发现两个缺口 |
| a001 SSH（修复后） | 同上 | `ssh_terminal profiles` | `open {profileId}` → `exec` → `close` | 插件优先，全程托管密钥，无 shell、无临时密钥 |

## 基线暴露的两个缺口

1. **`ssh_terminal` 没有 profile 发现入口。** 工具描述里写了 `profileId`，但 Agent 无法列出“a001”对应哪个 profile。基线代理只能去翻 `~/.ssh`、`backup/ssh-profiles*.json`、`terminal-archives.json`，最后解密出一个临时 key 文件才连上。
2. **Agent 工具拿不到调用方的工作区。** `executionSessionMeta` 只认 `exec.sessionId` / `exec.cwd` 这类旧字段；DSH 真实传给工具的是 `exec.agent.session`，工作区在 `session.header.cwd`。结果所有 Agent 工具都落到默认项目：
   - `ssh_terminal profiles` 返回空数组（因为查询的是 `io-workbench-default`，不是当前工作区）；
   - Agent 打开的串口 / SSH 会话记录在默认项目，面板按项目筛选时看不到；
   - `serial_log` / `serial_session list` 也看不到人工会话。

## 修复

- `host/ssh-tool.js`：
  - 新增 `ssh_terminal profiles` 动作，返回当前项目可见的托管档案（`id` / `alias` / `host` / `user` / `port` / `authMode` / `keyStatus` / `keyState` / `lastConnectedAt`），不返回密钥材料；
  - 工具描述第一句就说明“人名或别名先用 profiles，再把返回的 id 作为 profileId”。
- `host/operation-result.js`：`executionSessionMeta` 增加 `exec.agent.session` 分支，读取 `session.id` 和 `session.header.cwd`。这一处修好后，四个 Agent 工具的会话创建、列表、profile 查询都落在调用方的工作区项目里。
- 测试：`ssh_terminal profiles` 单元测试、`executionSessionMeta` 的 `exec.agent.session` 用例。

## 修复后的验证

`ssh-probe-3` 的真实调用序列：

```text
ssh_terminal {"action":"profiles"}
ssh_terminal {"action":"open","profileId":"profile-5e62d40890bb","name":"a001"}
ssh_terminal {"action":"exec","sessionId":"ssh-1","command":"uname -a","timeoutMs":15000}
ssh_terminal {"action":"close","sessionId":"ssh-1"}
```

没有 shell、没有 grep、没有临时密钥。`profiles` 返回了本项目下的两个 `a001@127.0.0.1` 托管档案，代理直接选了其中一个。

`com18-probe-2` 的真实调用序列：

```text
serial_log {"action":"ports"}
serial_session {"action":"status"}
serial_session {"action":"open","portPath":"COM18","baudRate":115200,"kind":"native","waitForDeviceMs":5000}
serial_log {"action":"tail","limit":200}   ×3
serial_session {"action":"close"}
```

结论：两个场景都是**插件优先**；修复前 SSH 场景依赖临时密钥且 profile 列表为空，修复后走托管档案、零 shell。
