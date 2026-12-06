# 0024 — 终端性能与背压：raw ring buffer、慢客户端、多会话

- **Parent:** [0014](0014-ssh-terminal-interaction.md)
- **Type:** AFK
- **Triage:** ready-for-agent

## What to build

确保终端原始流不会重新引入 Host/UI 卡死：

- 原始输出 ring buffer 同时受字节数和行数限制，超出时丢最旧数据并记录 dropped。
- WebSocket 慢客户端不无限堆积；终端屏幕以 headless 镜像为准，原始流只用于重放。
- 多个 SSH 终端会话并存时，单个会话的高吞吐不影响其他会话。
- 输入写入、resize、关闭和输出流都有明确背压/错误处理。
- 用 fake PTY 做高吞吐、慢消费者和多会话压力测试。

## Acceptance criteria

- [ ] 高吞吐终端输出时 Host 内存有界，慢客户端不会阻塞 PTY。
- [ ] 原始 ring buffer 有 dropped 计数和上限。
- [ ] 多会话并行时互不阻塞。
- [ ] 连接关闭/失败时所有 buffer、定时器和 PTY 资源清理。
- [ ] 压力测试覆盖 1 MB/s 输出、慢消费者和两路并发会话。

## Blocked by

- [0015](0015-ssh-terminal-core.md)


## Implementation status

Implemented in this workspace. The full suite (`npm test`) passes 525/525, including the new terminal, AI-screen/keys/wait-exec, input-arbiter, reconnect, compatibility, performance, key-store, bootstrap, profile and host-key tests. Host-key policy is `dev-auto` as defined by 0025; 0021 covers the authentication interaction only.
