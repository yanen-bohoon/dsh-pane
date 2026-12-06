# IO Workbench SSH Agent Acceptance Report

- 执行日期：2026-12-05
- 执行方式：仅 AI Agent，使用 `ssh_terminal` 工具；无人工 UI 点击、截图或手工输入
- 测试文档：[AGENT-SSH-ACCEPTANCE.md](AGENT-SSH-ACCEPTANCE.md)
- 目标：Mac 生产机（别名 `mac-production`）

```text
pluginVersion: 0.4.0
dshVersion: unknown
windows: yes
targetAlias: mac-production
targetOs: Darwin 24.6.0 (macOS, arm64)
targetKernel: Darwin Kernel Version 24.6.0: Mon Jul 14 11:30:40 PDT 2025; root:xnu-11417.140.69~1/RELEASE_ARM64_T6041
networkRtt: loopback tunnel (~0 ms class)
identityType: key
agentTool: ssh_terminal
sessionIds: ssh-1 (T0/T1/T2/T2P/T3/T4/T5), ssh-2 (T6 s1), ssh-3 (T6 s2 / T7.3)
openLatencyMs: ~300 ms (tool 未提供精确计时字段)
```

## 结果

| 测试 | 结果 | 证据摘要 |
|---|---|---|
| T0 open | pass | `list` 返回 ok；`open` 返回 `transport:"ssh"`、`host:"127.0.0.1"`、`user:"a001"`、`port:12222`、`state:"connected"` |
| T1 remote marker | pass | `wait` 返回 `matched:true`，`__IO_A7F3_T1__` 唯一匹配；`read` 同时含 `source:"agent"` 输入标记与 `source:"device"` 远端输出，`droppedLines:0` |
| T2.1 uname | pass | `Darwin ... 24.6.0 ... arm64`，`__IO_A7F3_T2A__` 出现 |
| T2.2 os-release | skip | macOS 无 `/etc/os-release`：`No such file or directory`，`__IO_A7F3_T2B__` 出现，会话继续 |
| T2.3 dmesg | skip (permission) | `Unable to obtain kernel buffer: Operation not permitted`，`__IO_A7F3_T2C__` 出现，未卡住 |
| T2.4 lsmod | skip | `zsh: command not found: lsmod`，`__IO_A7F3_T2D__` 出现 |
| T2.5 ip addr | skip | `zsh: command not found: ip`，`__IO_A7F3_T2E__` 出现 |
| T2P production status | pass | `pm2 list`：13 个应用进程全部 online，`pm2-logrotate` 模块 online；`/api/health`：`status:"ok"`、`commandDispatch` 两项均为 `mqtt-command` |
| T3 continuity | pass | `read limit=300`：`totalLines:122`、`truncated:false`；`__IO_A7F3_T3A__` → `T3B` → `T3C` 各出现一次，输入 `agent`、输出 `device` |
| T4 interrupt | pass | `interrupt` 返回 `ok:true`、`bytesWritten:1`、`ctrlC:true`；随后 `__IO_A7F3_T4__` 出现，`state:"connected"` |
| T5 large output | pass | `seq 1 2000` 完成；`wait` 匹配 `__IO_A7F3_T5__`；`read limit=500` 返回 500 行，`totalLines:2145`、`truncated:true`、`droppedLines:0` |
| T6 isolation | pass | `ssh-2` 仅见 `__IO_A7F3_S1__`，`ssh-3` 仅见 `__IO_A7F3_S2__`；关闭 `ssh-2` 后 `ssh-3` 仍 connected |
| T7 errors | pass | 非法 open → `tool/invalid-arguments`；不存在 session → `ssh/not-found`；重复 close → 第一次 `ok:true`、第二次 `ssh/not-found` |
| T8 cleanup | pass | 最终 `list` 返回 `sessions:[]`、`total:0`、`activeSessionId:null` |

## Sentinel 证据

```text
__IO_A7F3_T1__: device 行，index=8，唯一匹配
__IO_A7F3_T3A__: device 行，order 1
__IO_A7F3_T3B__: device 行，order 2
__IO_A7F3_T3C__: device 行，order 3
__IO_A7F3_T4__: device 行，interrupt 后出现
__IO_A7F3_T5__: device 行，read tail 中位于 "2000" 之后
```

`droppedLines` 全部为 0；`truncated` 仅在 T5 为 true（limit=500，totalLines=2145）。

## 生产状态证据

```text
pm2 list:
2m-agent-bridge        online
2m-caddy-mac           online
2m-caddy-remote        online
2m-event-worker        online
2m-mqtt-command        online
2m-mqtt-ingest         online
2m-postgres            online
2m-qwen-tts            online
2m-skill-evaluator     online
2m-skill-executor      online
2m-voice-worker        online
2m-vps-tunnel          online
2m-web-agent           online
pm2-logrotate          online

/api/health:
{"status":"ok","commandDispatch":{"railOwner":"mqtt-command","configOwner":"mqtt-command"}}
```

## 结论

```text
failures: none
knownLimitationsAccepted: key-only, line-transcript, no full-screen TUI, no local shell
verdict: PASS
```

## Linux/macOS 等价验收决定

项目方确认：本项目的 Linux 与 macOS 目标在 SSH 传输层、会话模型、Agent 工具和日志语义上视为等价，可用本次 macOS 生产机结果等同验证，不为平台专属命令额外阻塞 SSH Agent 验收。

该等价仅覆盖：

- SSH transport / PTY 行转录
- `ssh_terminal` 的 open/list/write/read/wait/interrupt/close
- 人机共享会话与 source 标记
- 双会话隔离、错误处理、关闭与清理

不覆盖：

- 目标机命令是否存在或具备权限（`/etc/os-release`、`dmesg`、`lsmod`、`ip`）
- 人类面板的实际点击/输入路径
- 串口真实硬件矩阵

因此本报告对 **Linux/macOS 的 SSH Agent 验收均为 PASS**；平台命令差异按目标环境能力处理，不属于插件缺陷。

补充：`ssh_terminal` 最终 `list` 已为空；Windows 侧未发现残留 `ssh.exe`。测试过程中未打印私钥、密码或 token，未写远端文件、未使用 sudo、未重启服务。
