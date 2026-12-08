# 0036 — 删除面板审批机制

- **Parent:** [PRD](../PRD.md)
- **Type:** AFK
- **Triage:** ready-for-agent
- **Related:** [0013](0013-ai-flash-tool.md), [0028](0028-flash-window-module.md)

## What to build

面板审批是一套完整的 HITL 通道：Host 的 `requestApproval` / `resolveApproval` 与待批 token 表、
`SerialSession` 的 `approval` 与 `approval-resolved` 帧、`serialLog/flash/approval` RPC 路由、
Client 的审批横幅与倒计时。它从未被产品路径使用：

- `serial_flash` 从 [0013](0013-ai-flash-tool.md) 起就**不调用** `requestApproval`；
- [HARDWARE-ACCEPTANCE.md:138](../docs/HARDWARE-ACCEPTANCE.md) 记录的产品决定是
  「no approval, AI/human equal rights」；
- 用户对插件的定位是「只是一个插件」，不应承担等待人类裁决的界面职责。

所以这套机器是纯负担：它让 Host 拥有一份永远为空的待批表，让 Client 拥有一份永远为 `null` 的审批状态，
并在 PRD 里留下「保留能力」这种没有实现意图的承诺。

本切片把它整条删掉。

## Acceptance criteria

- [ ] `host/serial-service.js` 不再有 `requestApproval` / `resolveApproval` / `#pendingApprovals` / `tokenFactory`。
- [ ] `host/serial-session.js` 不再有 `setPendingApproval` / `clearPendingApproval` / `getPendingApproval`，快照无 `pendingApproval` 键，不再产生 `approval` / `approval-resolved` 帧。
- [ ] `host/rpc.js` 不再注册 `flash/approval` 路由，也不再校验 approval payload。
- [ ] `client-src/` 与 `client.js` 中 approval 相关标识符为 0（工具描述里「不需要审批」的措辞除外）。
- [ ] `normalizeApproval`、`approvalExpiryMs`、`approvalCountdown` 三个纯函数及其测试一并删除。
- [ ] [PRD.md](../PRD.md) 的 Stream Contract、RPC 端点列表、`SerialLogService` 描述不再宣称审批能力。
- [ ] `npm test` 全绿。

## Blocked by

None — 独立删除，不依赖其他切片。

## Implementation status

已实现，分两个提交：

- Host 侧：删除服务与会话的审批方法、待批表、两种帧、RPC 路由，以及三条审批测试（−325 行）。
- Client 侧：删除模型的审批状态与倒计时、四个快照键、两个帧分支、面板横幅与 allow/reject 按钮、
  18 条 locale 文案、6 条 CSS 规则、三个 lib 辅助函数，以及四条审批测试（−235 行源码，−239 行测试）。

`npm test` 626/626（此前 638）。`client.js` 与 `client-src/` 中 approval 相关标识符归零；剩余 7 处均在
工具描述与测试名里，语义是「不需要审批」。

两处过程记录：

- 快照键 `pendingApproval` 等属于 `client-src/lib/snapshots.js` 的生成区，先在 `client.js` 里删会被
  `scripts/build-client.mjs` 原样生成回来——漂移守卫按设计挡住了这次错误改法。
- `#appendWorkflow` 一度被误删：它并非只服务审批，`withFlashSuspended` 也在用它写「会话为 esptool 让出」。
