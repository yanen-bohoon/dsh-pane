# 0028 — 烧录窗口：把 suspend/resume 协议收进门面

- **Parent:** [PRD](../PRD.md)
- **Type:** AFK
- **Triage:** ready-for-agent

## What to build

把「烧录窗口」的协议从调用方收进 Host 门面。

现状：`serial_flash` 的 probe、flash、erase 三条 action 各自在 `flash-tool.js` 里手工编排
`suspendForFlash → appendFlashOutput / appendWorkflowEvent → resumeAfterFlash`，并把六个分支
（suspend 失败、设备丢失、resume 抛错、resume 失败改写结果、`suspended` 标志、异常路径恢复）
重复写了两遍。

- 在 `SerialLogService` 上提供唯一入口 `withFlashSuspended(label, work)`：取 active 会话 → 挂起 →
  发 `start` 事件 → 执行 `work` → 按设备丢失与否走 `noteDeviceLost` 或 `resumeAfterFlash` →
  发 `resume` / `offline` 事件；恢复失败且操作成功时把结果改写为 `flash/resume-failed`。
- 窗口上下文只暴露三件事：`output(text)`（写 `source:'flash'`）、`event(text, kind)`（写
  `source:'agent'`）、`markDeviceLost(reason)`。
- 删除门面上的 `suspendForFlash` / `appendFlashOutput` / `resumeAfterFlash`；保留
  `appendWorkflowEvent`，因为 plan 与 esptool-missing 事件发生在窗口之前，此时还没有窗口上下文。
- `flash-tool.js` 的 probe 与 flash/erase 都改走该入口；窗口生命周期事件归模块，操作语义事件
  （`plan` / `success` / `failure` / `probe`）归调用方。

设备丢失不能合并进 `resumeAfterFlash`：`noteDeviceLost` 对间歇会话静默进入 `waiting-device` 且不抛，
对严格会话置 error 且不抛；`resumeAfterFlash` 两者都会抛，并会尝试重开一个已经不存在的 COM 口。
两者语义不同，必须保留显式分支，但该分支留在缝的后面。

## User stories

Covers 57–73（AI 烧录、人机同权、同一缓冲区观察、失败可恢复）。

## Acceptance criteria

- [ ] probe、flash、erase 三条 action 都不再直接调用 suspend / resume 原语。
- [ ] 设备丢失走 `noteDeviceLost` 且不执行 `resumeAfterFlash`；间歇会话进入 `waiting-device`，严格会话置 error。
- [ ] `work` 抛错时仍会恢复会话。
- [ ] 恢复失败且操作成功时返回 `flash/resume-failed`。
- [ ] 无活动会话时抛 `session/not-found`。
- [ ] `serial-service.test.mjs` 覆盖正常顺序、异常恢复、设备丢失、恢复失败改写、无会话五个分支。
- [ ] `flash-tool.test.mjs` 与 `intermittent-tools.test.mjs` 的 service fake 不再复刻协议。
- [ ] `npm test` 全绿。

## Blocked by

- [0013](0013-ai-flash-tool.md)

## Implementation status

已实现。`SerialLogService.withFlashSuspended` 接管烧录窗口；`flash-tool.js` 1,084 → 994 行，两处
协议副本各缩为一次调用；门面公开方法 33 → 31。事件文案统一使用 action 名（此前 probe 首字母大写、
erase 的恢复文案误写为 "after flash"）。`npm test` 544/544 通过。见
[verification](../docs/VERIFICATION-0028.md)。
