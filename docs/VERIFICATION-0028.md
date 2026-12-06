# Verification — Issue 0028

- **Issue:** [0028 — 烧录窗口：把 suspend/resume 协议收进门面](../issues/0028-flash-window-module.md)
- **Date:** 2026-12-06
- **Environment:** DSH Desktop, Windows 10/11 x64, Node.js v24.15.0

## Automated checks

`npm test` passed 544/544，其中 `test/serial-service.test.mjs` 新增 5 条跨缝测试：

- 正常路径：suspend → `output` / `event` → resume，事件顺序为 `start` → 调用方事件 → `resume`。
- `work` 抛错时仍执行恢复（`finally` 保证）。
- 设备丢失：调用 `noteDeviceLost`，**不**执行 `resumeAfterFlash`，并发出 `offline` 事件。
- 恢复失败且 `work` 返回 `ok:true` 时，结果改写为 `flash/resume-failed`。
- 无活动会话时抛 `session/not-found`，且不产生任何会话事件。

`test/flash-tool.test.mjs` 的 service fake 从 8 个成员缩到 6 个，不再实现 suspend/resume 分支；
`test/intermittent-tools.test.mjs` 同步，并删除已无意义的 `withDeviceLossHook` 变体。

## Real environment

未在真实硬件上验证。烧录矩阵（ESP32-S3 / ESP32-C3 / CP2102 / CH340 / FTDI，Windows 10 与 11）
仍归 [0011](0011-hardware-acceptance.md)。

## DSH activation

纯 Host 半源码改动，无 manifest、路由或权限变化，重载插件即生效；本轮未做 DSH 安装包升级验证。

## Human observation guarantee

烧录窗口仍保持同一 session id、日志缓冲与订阅者：`suspendForFlash` 只释放物理 transport，
`resumeAfterFlash` 在原会话上重开；esptool 输出以 `source:'flash'` 写入同一缓冲区，人类面板与
`serial_log` 读同一份数据。本轮未做人工观察验收，归 0011。

## Behaviour preserved

- probe / flash / erase 的 action 名与全部错误码不变。
- 事件 kind 不变：`plan` / `start` / `success` / `failure` / `probe` / `resume` / `offline`。
- `appendWorkflowEvent` 保留在门面上：plan 与 esptool-missing 事件必须先于挂起发生。
- 一处文案修正：erase 的恢复事件过去硬编码为 "Serial session resumed after flash."，现在按 action
  输出 "resumed after erase."；probe 的 `start` 文案改为小写 action 名。

## Caveats

- `test/tmp-full-managed.test.mjs` 依赖本机回环 sshd 的时序，属不稳定测试；它在本轮通过，但不能
  当作可靠门禁。
