# IO 工作台 SSH Agent 验收测试

版本：`0.4.0`
性质：**只由 AI Agent 执行的验收脚本**。不包含人类点击 UI、截图或手工输入步骤。  
目标：在实际嵌入式 Linux 项目中，由 Agent 用 `ssh_terminal` 建立真实 SSH 远程会话，验证共享 transcript、连续命令、来源标记、中断、长输出、多会话隔离和错误处理。

---

## 0. Agent 前置检查

执行前必须自己确认：

- `ssh_terminal` 工具存在，且提供 `open/list/write/read/wait/interrupt/close`
- 目标机已配置 key 认证；Agent 不需要也不应该获得密码
- 私钥 passphrase 已由 ssh-agent 处理
- 知道测试参数：`host`、`user`、`port`、可选 `identityFile`
- 当前实现只支持 **SSH 远程登录**；不得尝试 local shell / PTY / 本机命令

如果工具不存在、只有本机终端动作、或目标只能密码登录，立即停止并在报告中写 `BLOCKED`，不要改执行方式。

### 安全约束

Agent 必须：

- 只执行只读诊断命令
- 不写远端文件、不改服务、不重启、不扫描网络
- 不使用 `sudo`
- 不打印私钥、密码、token
- 不运行 `vim`、`top`、`htop`、`less` 等全屏 TUI
- 不并发同时对同一 pane 输入；多会话测试按顺序执行

---

## 1. 验收标记

使用一个固定 nonce，例如：

```text
A7F3
```

所有 sentinel 都输出为：

```text
__IO_A7F3_T1__
```

命令中不要直接写 sentinel 明文，改用八进制转义，避免 `[input]` 输入标记本身被 `wait` 误匹配：

```sh
printf '\137\137IO\137A7F3\137T1\137\137\n'
```

这样输入标记里出现的是转义文本，远端输出才是完整 sentinel。

---

## 2. T0：工具与打开

### 调用

```text
ssh_terminal action=list
ssh_terminal action=open host=<host> user=<user> port=22 identityFile=<optional>
```

### 检查

- `list` 返回 `ok:true`，`sessions` 是数组
- `open` 返回 `ok:true`，`session.transport === 'ssh'`
- `session.host`、`session.user`、`session.port` 与输入一致
- `session.state` 为 `connected` 或可接受的 `connecting`
- 没有 local shell/PTY 字段或动作

### 记录

- sessionId
- open 耗时
- 原始返回

通过条件：能用真实 SSH 打开一个 session。

---

## 3. T1：真实远端输出

### 调用

```text
ssh_terminal action=write sessionId=<id> lineEnding=lf text="printf '\137\137IO\137A7F3\137T1\137\137\n'"
ssh_terminal action=wait sessionId=<id> query="__IO_A7F3_T1__" timeoutMs=15000
ssh_terminal action=read sessionId=<id> limit=100
```

### 检查

- `wait` 返回 `matched:true`
- `matches[].text` 包含完整 `__IO_A7F3_T1__`
- `read` 的尾部同时包含：
  - `source: "agent"` 的输入标记
  - `source: "device"` 的远端 sentinel 输出
- `state === 'connected'`
- `droppedLines === 0`（若不为 0，记录并继续，但标记为风险）

通过条件：远端命令确实执行，不是只在本地回显。

---

## 4. T2：真实系统信息

按顺序执行以下命令，每条都先用 `write`，再用 `wait` 等该条 sentinel。不要一次拼成一整段长 shell 脚本，目的是验证连续会话。

### T2.1 内核

```text
write text="uname -a; printf '\137\137IO\137A7F3\137T2A\137\137\n'" lineEnding=lf
wait query="__IO_A7F3_T2A__"
```

检查 `uname` 输出包含 Linux 和内核版本；sentinel 出现。

### T2.2 发行版

```text
write text="cat /etc/os-release; printf '\137\137IO\137A7F3\137T2B\137\137\n'" lineEnding=lf
wait query="__IO_A7F3_T2B__"
```

检查包含 `PRETTY_NAME` 或 `ID=`；若文件不存在，记录 skip，不判失败。

### T2.3 内核日志

```text
write text="dmesg | tail -n 30; printf '\137\137IO\137A7F3\137T2C\137\137\n'" lineEnding=lf
wait query="__IO_A7F3_T2C__"
```

检查：

- 若成功：有真实 dmesg 行
- 若权限不足：错误信息必须出现在 transcript，且不能卡住
- sentinel 必须出现（说明 shell 继续可用）

### T2.4 模块

```text
write text="lsmod | head -n 30; printf '\137\137IO\137A7F3\137T2D\137\137\n'" lineEnding=lf
wait query="__IO_A7F3_T2D__"
```

### T2.5 网络

```text
write text="ip addr; printf '\137\137IO\137A7F3\137T2E\137\137\n'" lineEnding=lf
wait query="__IO_A7F3_T2E__"
```

若 `ip` 不存在，记录 skip，不判失败；不能卡住。

通过条件：

- 五条命令在同一 SSH session 中连续执行
- 每一条都有独立 sentinel
- 失败命令不会终止会话
- 人类/AI 共享 transcript 中保留所有输出（Agent 通过 `read` 检查）

---

## 5. T3：连续 transcript 顺序

### 调用

依次写三条独立命令：

```text
write text="printf '\137\137IO\137A7F3\137T3A\137\137\n'" lineEnding=lf
write text="printf '\137\137IO\137A7F3\137T3B\137\137\n'" lineEnding=lf
write text="printf '\137\137IO\137A7F3\137T3C\137\137\n'" lineEnding=lf
read limit=300
```

### 检查

`read` 返回的行顺序中：

```text
__IO_A7F3_T3A__
__IO_A7F3_T3B__
__IO_A7F3_T3C__
```

- 三个 sentinel 都只出现一次
- 中间没有丢失
- 三条输入标记都带 `source: "agent"`
- 三条远端输出都带 `source: "device"`
- `totalLines` 合理，`truncated` 与 `limit` 一致

通过条件：共享 transcript 连续，不是三次碎片化工具结果。

---

## 6. T4：中断

### 调用

```text
write text="sleep 30" lineEnding=lf
ssh_terminal action=interrupt sessionId=<id>
write text="printf '\137\137IO\137A7F3\137T4\137\137\n'" lineEnding=lf
wait query="__IO_A7F3_T4__" timeoutMs=15000
```

### 检查

- `interrupt` 返回 `ok:true`，`bytesWritten` 为 1（Ctrl+C）
- 随后的 sentinel 出现，说明 shell 未挂死
- `state === 'connected'`
- 没有 30 秒超时
- transcript 里能看到 `^C` 或远端中断痕迹

通过条件：Agent 可中断远端长命令，并继续用同一会话。

---

## 7. T5：大输出与边界

### 调用

```text
write text="seq 1 2000; printf '\137\137IO\137A7F3\137T5\137\137\n'" lineEnding=lf
wait query="__IO_A7F3_T5__" timeoutMs=30000
read limit=500
```

### 检查

- `wait` 在 30 秒内匹配到 T5 sentinel
- `read` 最多返回 500 行
- `truncated` 为 true（如果总行数超过 500）
- `totalLines` > 500
- `droppedLines` 记录实际值；若 >0，报告中写明，但不直接判失败
- sentinel 在尾部
- 会话仍 `connected`

通过条件：大输出不会让工具或会话卡死，并给出截断/dropped 信息。

---

## 8. T6：双 SSH 会话隔离

### 调用

```text
open host=<host> user=<user> port=22
open host=<host> user=<user> port=22
list
```

得到 `s1`、`s2`。

分别写入：

```text
write sessionId=s1 text="printf '\137\137IO\137A7F3\137S1\137\137\n'" lineEnding=lf
write sessionId=s2 text="printf '\137\137IO\137A7F3\137S2\137\137\n'" lineEnding=lf
read sessionId=s1 limit=100
read sessionId=s2 limit=100
```

### 检查

- `list` 至少有两个 SSH session
- `s1` 的 read 不包含 `__IO_A7F3_S2__`
- `s2` 的 read 不包含 `__IO_A7F3_S1__`
- 两条命令都只影响自己的 session
- 关闭 `s1` 后 `s2` 仍为 connected
- 关闭 `s2` 后 `list` 不再包含它们

通过条件：多会话缓冲/写入隔离成立。

---

## 9. T7：错误与幂等关闭

### 7.1 非法 open

```text
ssh_terminal action=open host="bad host" user="bad user" port=0
```

- 必须返回 `ok:false`
- 错误码应为 `tool/invalid-arguments` 或 `ssh/validation-failed`
- 不得启动 ssh.exe
- 不得创建 session

### 7.2 不存在的 session

```text
ssh_terminal action=write sessionId="does-not-exist" text="uname" lineEnding=lf
```

- 返回 `ok:false`，`ssh/not-found` 或等价
- 不崩溃

### 7.3 重复 close

```text
close sessionId=s1
close sessionId=s1
```

- 第一次 `ok:true`
- 第二次 `ok:false`（not-found/idempotent close 可接受，但必须明确）
- 不挂死

通过条件：错误明确、进程可回收、Agent 能继续执行。

---

## 10. T8：清理

```text
ssh_terminal action=list
ssh_terminal action=close sessionId=<each remaining>
ssh_terminal action=list
```

检查：

- 最终 `sessions` 为空
- 没有残留 sessionId
- 没有残留 ssh.exe（由 Host 状态间接证明；Agent 不直接杀进程）
- 关闭总耗时 < 3 秒/会话（若目标网络极慢，记录）

---

## 11. 通过门槛

必须在报告中给出：

```text
T0 open           pass/fail
T1 remote marker  pass/fail
T2 uname          pass/fail
T2 os-release     pass/fail/skip
T2 dmesg          pass/fail/skip(permission)
T2 lsmod          pass/fail/skip
T2 ip addr        pass/fail/skip
T3 continuity     pass/fail
T4 interrupt      pass/fail
T5 large output   pass/fail
T6 isolation      pass/fail
T7 errors         pass/fail
T8 cleanup        pass/fail
```

### 可进入项目试用

- T0、T1、T2.1、T3、T4、T5、T6、T7、T8 全部通过
- T2 的 skip 项必须写明原因（缺命令/权限），不能静默吞掉
- 无会话串流
- 无关闭挂死
- 无凭据进入 transcript
- 连续操作 30 分钟内无崩溃

### 直接判失败

- `ssh_terminal` 不可用或只有本机终端动作
- 打开后 `list` 看不到 session
- 远端 sentinel 从未出现
- 两次 write 的输出进入同一错误 session
- `interrupt` 后会话无法继续
- `close` 后仍能用旧 sessionId 写入
- 任何 local shell/PTY 被启动
- 输入标记中出现私钥/密码/token

---

## 12. 报告模板

```text
IO Workbench SSH Agent Acceptance Report

pluginVersion: 0.3.0
dshVersion:
windows:
targetAlias: <不写真实 IP>
targetOs:
targetKernel:
networkRtt:
identityType:
agentTool: ssh_terminal
sessionIds:
openLatencyMs:

results:
  T0:
  T1:
  T2:
  T3:
  T4:
  T5:
  T6:
  T7:
  T8:

sentinelEvidence:
  __IO_A7F3_T1__:
  __IO_A7F3_T3A__:
  __IO_A7F3_T3B__:
  __IO_A7F3_T3C__:
  __IO_A7F3_T4__:
  __IO_A7F3_T5__:

droppedLines:
truncated:
failures:
knownLimitationsAccepted: key-only, line-transcript, no full-screen TUI, no local shell
verdict: PASS / FAIL / BLOCKED
```

---

## 13. 当前版本明确限制

这些不是 Agent 测试失败项：

- AI `ssh_terminal` 只支持 key/agent 认证；人工面板支持可选的内存密码（不持久化）
- 首次 host key 为 `accept-new`
- 行转录，不是完整 xterm 屏幕
- `vim`、`htop`、`less` 不保证显示
- 无实际 PTY resize
- SSH 断线不自动重连
- 不持久化 SSH profile
- 不提供本机终端

Agent 只需明确记录这些限制，不要尝试绕过认证或启动本机终端。