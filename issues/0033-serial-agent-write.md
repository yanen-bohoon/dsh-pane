# 0033 — 串口 Agent 写入：serial_session write

- **Parent:** [PRD](../PRD.md)
- **Type:** AFK
- **Triage:** ready-for-agent

## What to build

给 Agent 工具 `serial_session` 增加 `write` 动作，让 AI 能像人类发送栏一样向**已有**串口会话写数据：

- 参数：`sessionId`（缺省用 active session）、`data`、`encoding: text | hex`
- 复用 `SerialLogService` 中已存在的会话，不新开端口
- 写入标记 `source: 'agent'`，人类在同一缓冲区看到 TX 行
- 与人类同权、无审批，和 open/close 一致

同时修复 worker 写入回执：`port.write` 的 flush 回调在部分 USB CDC 设备（ESP32 USB Serial/JTAG）上不返回，改为「提交即确认」，异步错误单独上报。

## Acceptance

- 对一个人类已打开的 COM18 会话执行 `serial_session write {data:"test\r\n"}` 返回 `{ok:true, bytesWritten:6}`，缓冲区出现 `source=agent` 的 TX 行
- `encoding: hex` 支持 `01 0A ff`，非法 hex 返回 `session/validation-failed`
- 没有活动会话时返回 `session/not-found`
- `serial_log` 仍然是只读
