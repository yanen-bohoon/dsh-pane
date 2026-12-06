# Triage 标签

技能内部按五个规范 triage 角色说话。本文件把这些角色映射到本仓库实际使用的字符串。

这里的「标签」指 `issues/` 下某个 issue 文件中 `- **Triage:**` 行的取值。

| 规范角色 | 本仓库字符串 | 含义 |
| --- | --- | --- |
| `needs-triage` | `needs-triage` | 待维护者评估 |
| `needs-info` | `needs-info` | 等待报告者补充信息 |
| `ready-for-agent` | `ready-for-agent` | 已完整定义，AFK agent 可直接接手 |
| `ready-for-human` | `ready-for-human` | 需要人工实现 |
| `wontfix` | `wontfix` | 不予处理 |

当技能提到某个角色（例如「打上 AFK-ready 的 triage 标签」），就把右列对应的字符串写进该 issue 的 `- **Triage:**` 行。

## `in-progress` 不是 triage 角色

`issues/0011-hardware-acceptance.md` 的 `Triage:` 值是 `in-progress` 加一段括号说明（本意是「待真实硬件验收」）。这是**进行中状态**，不是 triage 结论：该 issue 已经过 triage，正在处理，卡在真实硬件上。

注意：该文件当前括号部分在磁盘上是乱码字节（显示为 `in-progress锛堝緟鐪熷疄纭欢楠屾敹锛?`）。**按 `in-progress` 前缀识别，不要依赖括号里的具体字符**，也不要在本任务范围外顺手改它。

`triage` 技能必须把 `in-progress`（带不带括号说明都一样）视为范围之外：不要把它改写成五个角色之一，也不要再加第二行 `Triage:`。如果 triage 工作确实需要重新归类 0011，先问。

## 当前使用情况

- `ready-for-agent` — 26 个 issue：除 `0011` 之外的全部。
- `in-progress` 前缀 — 仅 `0011`。
- `needs-triage`、`needs-info`、`ready-for-human`、`wontfix` — 已预留，尚未使用。

## Type 与 Triage 是两个维度

`Type` 取 `AFK`（agent 可做）、`HITL`（需要人参与）或 `PRD`；`Triage` 是状态机位置。一个已定义但尚未开工的 `HITL` 切片取 `ready-for-human`；已经开工的取 `in-progress`。`0011` 是 `HITL` + `in-progress`。
