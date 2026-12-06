# Verification — Issue 0029

- **Issue:** [0029 — ESP-IDF 解析单一源：Host 与 Client 共用一份实现](../issues/0029-esp-log-single-source.md)
- **Date:** 2026-12-06
- **Environment:** DSH Desktop, Windows 10/11 x64, Node.js v24.15.0

## Automated checks

`npm test` passed 548/548，新增 4 条测试：

- `test/esp-log-drift.test.mjs`：`client.js` 内联区必须与 `host/esp-log.js` 的渲染结果逐字节相同，
  且标记行记录的 SHA-256 与源文件一致；过期时报错并提示重跑 `scripts/sync-esp-log.mjs`。
- `test/esp-log-client-parity.test.mjs`（3 条）：14 条夹具覆盖标准行、bootloader、panic 标签、空 TAG、
  ANSI TAG、空串、时间戳 0、消息含冒号；另测非字符串输入与 `parseEspLog` 的数组/字符串形态。
  Host 与 Client 输出逐项一致。

既有 `test/esp-log.test.mjs` 5 条行为测试保持通过；`client.test.mjs` 的「client.js 不得含类标签」守卫
（`client.js:2045`）通过，说明生成区没有引入 JSX。

## Real environment

未涉及硬件。解析行为为纯函数，本轮只跑自动化测试。

## DSH activation

纯源码改动：`client.js` 内容变化，需重载插件后生效；无 manifest、路由或权限变化。

## Human observation guarantee

不涉及会话或硬件观察权。唯一影响是面板与 `serial_log` 工具从此共用同一份解析实现，
AI 结论与人类看到的级别/TAG 不可能再来自两套规则。

## Behaviour preserved

- 解析成功的四元组（`level` / `deviceTime` / `tag` / `message` / `parsed`）形状不变。
- 未识别行、bootloader、panic、空 TAG 仍原样返回。
- 唯一语义变化：Client 的 TAG 去 ANSI 从 `parseAnsiSegments` 改为 Host 的正则 `stripAnsi`；
  设备时间从 `Number(x)` 改为 `Number.parseInt(x, 10)`。两者对合法 ESP-IDF 行等价。
- 解析结果不再 `Object.freeze`（统一为 Host 的普通对象）。

## Caveats

- `client.js` 现在含一段生成代码。手工修改该区域会被漂移测试发现，但开发者需要知道改的是
  `host/esp-log.js` 而不是 `client.js`；标记行与生成器注释已写明这一点。
