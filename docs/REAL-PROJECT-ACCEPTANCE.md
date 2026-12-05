# IO 工作台真实项目验收要求

版本：`0.4.0`  
范围：本机串口 + **仅 SSH 远程登录**的人机同权终端；不含本机终端 / local PTY / ConPTY。  
目标：验证 IO 工作台能在真实嵌入式 Linux 项目中替代“AI 只在工具调用里看碎片输出”的方式，让人类和 AI 共用同一份可持续终端记录。

---

## 1. 验收前准备

### 1.1 环境

- Windows 10/11 x64，DSH Desktop `0.2.2-rc.5` 或更高
- 插件 `@local/dsh-serial-log` 版本 `0.4.0`，显示名应为 **IO 工作台 / IO Workbench**
- 完整重启 DSH 桌面端后验证；只刷新页面不算 Host 更新
- 确认 OpenSSH 客户端存在：`C:\Windows\System32\OpenSSH\ssh.exe`
- 至少一个真实串口设备（ESP32-S3 原生 USB 和/或 UART 桥）
- 至少一台真实嵌入式 Linux 目标机，开启 SSH，并已配置可用 key

### 1.2 SSH 认证要求

当前实现使用：

```text
ssh.exe -tt -o BatchMode=yes -o StrictHostKeyChecking=accept-new ...
```

因此测试前必须准备：

- 目标机 `authorized_keys` 已加入测试公钥
- 如私钥有 passphrase，先装入 ssh-agent
- 密码登录、keyboard-interactive 不在本版本支持范围
- 首次连接会接受新 host key；正式项目建议先预置 `known_hosts`

### 1.3 测试资料

记录以下信息（敏感信息脱敏）：

- DSH 版本、IO 工作台版本、提交号
- 目标机发行版、内核、OpenSSH/Dropbear 版本
- 网络路径（LAN/WAN/VPN）和大致 RTT
- 串口设备型号、VID/PID、COM 口、波特率
- 使用的 key 类型与是否经 ssh-agent
- 所有截图、导出日志和失败时间点

---

## 2. P0 必过项

以下任何一项失败，版本不能进入真实项目日常使用。

### SSH-01 人类从同一会话列表登录 SSH

步骤：

1. 打开 IO 工作台。
2. 在左侧会话列表点击「SSH 登录」。
3. 在**同一列表**内填写 host、user、port、identity file，提交。

通过标准：

- 登录表单是会话列表中的 draft card，不是独立 SSH 列表/独立面板
- 登录成功后 draft card 被真实 SSH 会话卡替换
- 会话卡显示 `user@host`、端口、状态
- 没有出现本机 shell、PTY、CMD/PowerShell 入口

### SSH-02 AI 打开 SSH 后人类能看到同一会话

步骤：

1. 让 Agent 调用 `ssh_terminal` 的 `open`，参数包含 host/user/port/identityFile。
2. 等待不超过 3 秒。

通过标准：

- 人类 IO 工作台同一会话列表自动出现该 SSH 卡
- 点击后能看到同一远端 transcript
- 不需要人类重新登录或复制 session id
- 不存在“AI 一个 SSH、人类另一个 SSH”的双连接

### SSH-03 人类和 AI 写同一个会话

步骤：

1. 人类在 SSH pane 的 `❯` 输入 `uname -a`，回车。
2. AI 调用 `ssh_terminal write`，发送 `dmesg | tail -n 20`（带 LF/CRLF）。
3. 人类与 AI 顺序执行，不做同时按键压力测试。

通过标准：

- 两条命令都出现在同一远端 shell
- 人类能看见 AI 命令的 `agent` 输入标记
- AI 的 `read` 能读到人类命令产生的输出
- AI 的输出没有成为独立于 UI 的一次性 tool result
- 远端 echo 不应造成客户端本地重复回显

### SSH-04 会话关闭的双向一致性

步骤：

1. 人类关闭 SSH 标签。
2. 通过 `ssh_terminal list` 确认该 session 消失。
3. 重新打开 SSH，AI 调用 `ssh_terminal close`。
4. 确认人类侧标签/会话卡同步消失。

通过标准：

- 关闭标签会实际关闭 Host SSH 子进程/会话，不只是隐藏
- 失败时标签保留并显示可读错误
- 关闭操作不影响其他串口/SSH 会话

### SSH-05 真实命令日志完整性

在目标机依次执行：

```sh
uname -a
cat /etc/os-release
dmesg | tail -n 50
journalctl -n 50 --no-pager
lsmod
cat /proc/cpuinfo | head -n 40
ip addr
```

通过标准：

- 人类看到的 transcript 与 `ssh_terminal read` 返回内容来自同一缓冲
- 命令和输出顺序正确，没有整段丢失
- 换行、ANSI 颜色、TAB 基本可用
- 连续输出超过一屏时仍可滚动/保存
- 输入标记和远端输出可区分

### SSH-06 串口回归

- COM18（ESP32-S3 原生 USB）打开/关闭 3 次
- COM15（STM32 CDC）打开/关闭 3 次
- 同时打开两个串口，各自独立日志
- 人类发送文本；再发送 HEX；确认 TX 行/字节数正确
- 串口与 SSH 同时存在，切换标签不串流

通过标准：

- 串口不复位（默认 DTR/RTS 低）
- 两会话可同时存在，关闭一个不影响另一个
- 串口发送写入 Host，不出现假按钮
- 串口与 SSH 共用 UI，但缓冲区互不污染

---

## 3. P1 重要项

### SSH-07 分栏

- 串口 + SSH 左右分栏
- 两个 SSH 左右分栏
- 串口 + SSH 上下分栏
- 点击任一 pane，活动标签与左侧会话卡同步

通过标准：

- 两个 pane 都可见、可滚动
- 每 pane 操作条不遮日志
- SSH pane 始终使用内联 CLI，不出现串口 HEX composer
- 关闭其中一个标签不影响另一个 pane

### SSH-08 发送模式

- SSH CLI：文本、CRLF、输入后回车
- SSH 不显示 HEX、行结束符、编码下拉
- 串口 composer：文本/HEX/CRLF/LF/CR/无/UTF-8/ASCII
- ASCII 非 7-bit 数据被拒绝并显示错误

通过标准：

- SSH 发送不因模式切换变成串口 composer
- 串口 HEX 仍可发送
- 输入标记只出现一次，远端 echo 不造成本地双份输入

### SSH-09 中断

- AI 执行 `ssh_terminal interrupt`
- 人类在 SSH pane 中按 Ctrl+C（若 UI 支持按键透传）或通过 CLI 发送

通过标准：

- 远端长命令（如 `ping`、`sleep`）被中断
- 人类能看到中断后的 shell 返回
- 会话没有断开

### SSH-10 错误处理

逐项验证：

- 错误 host
- 错误 user
- 错误 port
- key 文件不存在 / 权限错误
- 目标机拒绝 key
- 网络中断
- 远端主动退出
- close 时 SSH 不响应

通过标准：

- 错误落在对应 SSH 卡或 pane，不污染其他会话
- 人类可读错误 + 原始错误信息
- 失败登录不会留下半开子进程
- close 有界，不挂死 DSH

### SSH-11 保存与 AI 摘要

- 每个 SSH pane 的 Save 输出当前 transcript
- AI Summary 只包含当前 SSH pane
- 搜索/过滤/暂停/清空只作用于当前 pane

通过标准：

- 导出内容包含人类/AI 输入标记和远端输出
- 不包含其他 pane 的日志
- 不包含密码、token、私钥内容

### SSH-12 长时间输出

- `dmesg | tail -n 5000`
- `journalctl --no-pager | tail -n 5000`
- 或连续 `while` 输出 2–5 分钟

通过标准：

- Host 缓冲有界，不无限增长
- 丢弃时 UI 有 dropped 提示
- 关闭后 SSH 子进程退出
- DSH 不卡死

---

## 4. P2 已知限制，不作为本版本失败

以下行为是当前明确限制：

- 只支持 key/agent，不支持密码登录
- 首次 host key 使用 `accept-new`，不是严格人工确认
- 不是完整 xterm 屏幕模型
- `vim`、`htop`、`less` 等全屏 TUI 不会正确显示
- 没有实际 PTY resize，只有 COLUMNS/LINES
- stdout/stderr 共用行组装器，极端情况下可能串行
- SSH 断线不自动重连，需要会话卡重新登录
- 不保存 SSH profile，每次需要重新填 host/user/port/key
- 没有本机终端/local shell/PTY，这是设计范围而不是缺陷
- 重启 DSH 后 SSH 会话不会恢复

---

## 5. 证据要求

每个 P0 项至少保留：

1. 操作前截图
2. 操作后截图
3. 相关 transcript 导出
4. 时间戳
5. 插件版本/提交号
6. 失败项原始错误文本

SSH 目标机信息需脱敏：

- 不记录私钥内容
- 不记录密码、token
- 主机名/IP 可替换为 `<target-a>` 这类代号

---

## 6. 验收结论模板

```text
版本：
提交：
测试日期：
Windows：
DSH：
目标机：
SSH 认证方式：
串口设备：

P0:
  SSH-01  pass/fail
  SSH-02  pass/fail
  SSH-03  pass/fail
  SSH-04  pass/fail
  SSH-05  pass/fail
  SSH-06  pass/fail

P1:
  SSH-07  pass/fail
  SSH-08  pass/fail
  SSH-09  pass/fail
  SSH-10  pass/fail
  SSH-11  pass/fail
  SSH-12  pass/fail

阻塞缺陷：
已知限制确认：
最终结论：可进入项目试用 / 需修复后重测
```

---

## 7. 最低通过标准

进入真实项目日常使用的最低条件：

- 全部 P0 通过
- P1 中 SSH-07、SSH-08、SSH-10 通过
- 无“会话串流”“AI 与人类连到不同 SSH”“关闭挂死”“凭据进入日志”四类问题
- 至少连续使用 30 分钟无崩溃、无残留 ssh.exe
- 明确接受：key-only、行转录、无全屏 TUI、无本机终端