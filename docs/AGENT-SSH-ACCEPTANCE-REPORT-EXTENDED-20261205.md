# IO Workbench SSH Agent — Extended Acceptance Report (T9–T13)

- 执行日期：2026-12-05
- 插件：`@local/dsh-serial-log` **0.4.0**
- 执行方式：远程动作全部由 AI Agent 通过 `ssh_terminal` 完成；`pwsh` 仅用于 Windows 本机 `ssh.exe` 进程检查/精确 kill 和读取本机文件
- 目标：
  - Mac 生产机：`mac-production`（经本地 SSH 隧道 `127.0.0.1:12222`，用户 `a001`，key `id_ed25519`）
  - VPS：`vps-secondary`（`182.92.89.212:22`，用户 `admin`，`vps_key`）
- Nonce：`A7F3`
- 最终状态：所有 session 已关闭，`list` 为空，无残留 `ssh.exe`；PM2 无测试残留进程，生产 13 个应用 + `pm2-logrotate` 全部 online

## 结果

| 测试 | 结果 | 证据摘要 |
|---|---|---|
| T9 异常断线与重连 | pass | kill 插件子进程 `ssh.exe` PID 33724 后，约 73 ms 内检测到；`read` 返回 `state:"error"`，`wait` 返回 `ssh/disconnected`；新 session 重连并收到 `__IO_A7F3_T9B__` |
| T10 多目标/不同凭据 | pass | Mac `ssh-3` 仅见 `__IO_A7F3_M1__` + Darwin；VPS `ssh-4` 仅见 `__IO_A7F3_M2__` + Linux；互不串流 |
| T11 受控变更操作 | pass | 临时文件写入/读取/删除成功；disposable PM2 `io-acceptance-dummy` 创建、restart（restarts=1）、delete 成功；`DUMMY_ABSENT`，生产进程全部 online |
| T12 长流/中文/退出码 | pass | `tail -f` 实时收到 `stream-line-1`（<1 ms 观测）；interrupt 后继续；`中文测试` UTF-8 正常；`EXIT:7` 正常；临时文件清理 |
| T13 范围检查 | pass（out-of-scope） | action 枚举仅 `open/list/write/read/wait/interrupt/close`；无 upload/download/SCP/SFTP；无 `-L/-R`/local shell/PTY 参数；`action=upload` 被拒绝为 `tool/invalid-arguments` |

## 关键证据

```text
T9:
  plugin child: C:\Windows\System32\OpenSSH\ssh.exe -tt -p 12222 -o BatchMode=yes ...
  killed PID 33724 at 15:03:19.272; read state:"error"; wait -> ssh/disconnected
  recovery: ssh-2 connected; __IO_A7F3_T9B__ source:"device"

T10:
  Mac: __IO_A7F3_M1__ index=8 source:"device"; Darwin 24.6.0 arm64
  VPS: __IO_A7F3_M2__ index=43 source:"device"; Linux 6.8.0-63-generic x86_64
  cross-contamination: none

T11:
  T11A file: io-acceptance-A7F3 / EXIT:0 / __IO_A7F3_T11A__
  T11B pm2: dummy online -> restart(1) -> delete; DUMMY_ABSENT; __IO_A7F3_T11B__
  T11C: TMP_ABSENT; __IO_A7F3_T11C__
  final pm2: 14 rows (13 apps + logrotate) all online; dummy absent

T12:
  stream-line-1 matched source:"device"; interrupt bytesWritten=1 ctrlC=true
  中文测试 source:"device"; __IO_A7F3_T12C__
  EXIT:7 source:"device"; __IO_A7F3_T12E__
  STREAM_TMP_ABSENT

T13:
  {"ok":false,"error":{"code":"tool/invalid-arguments","message":"action must be one of open, list, write, read, wait, interrupt, close"}}
  buildSshArgs = fixed OpenSSH args; spawn(..., {shell:false}); no local shell/PTY
```

## 观察项

- T9 异常子进程退出后，`read`/`list` 显示 `state:"error"`，而阻塞中的 `wait` 返回 `ssh/disconnected`。功能上能及时检测和恢复，但状态命名不统一；建议后续把 `error` 归一为 `disconnected` 或明确映射，避免 UI/Agent 对状态判断不一致。
- 文件传输（SCP/SFTP）和端口转发（`-L`/`-R`）确认不在当前 `ssh_terminal` API 范围内；本次不尝试绕过，按 out-of-scope 记录。

## 结论

```text
T9:  pass
T10: pass
T11: pass
T12: pass
T13: pass (out-of-scope checks)
failures: none (T9 status-label observation is non-blocking)
verdict: PASS (extended scope)
```
