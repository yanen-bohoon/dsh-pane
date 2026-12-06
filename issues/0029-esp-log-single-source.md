# 0029 — ESP-IDF 解析单一源：Host 与 Client 共用一份实现

- **Parent:** [PRD](../PRD.md)
- **Type:** AFK
- **Triage:** ready-for-agent

## What to build

把 ESP-IDF 解析收敛成一份实现，消除 Host/Client 分叉。

现状：`host/esp-log.js` 与 `client.js` 各有一份几乎逐字的解析器——相同正则、相同
`boot|bootloader|panic` 拒绝规则、相同级别别名表。但已出现三处漂移：结果对象是否
`Object.freeze`、TAG 去 ANSI 的方式（正则 `stripAnsi` vs `parseAnsiSegments`）、设备时间
（`Number.parseInt(x, 10)` vs `Number(x)`）。而 PRD 承诺「AI 工具结果与面板使用相同的解析、
过滤和丢弃统计语义」——两份实现让这条承诺无法被验证。

- `host/esp-log.js` 作为唯一实现源；Client 不再手写解析器。
- `scripts/sync-esp-log.mjs` 把该文件去掉 `export ` 前缀后内联进 `client.js` 的
  `@esp-log:generated` 标记区，并写入源文件 SHA-256。
- `client.js` 只保留 UI 专用的 `ESP_LEVEL_LABEL_KEY` 与通用文本工具 `plainText`。
- 结果对象统一为普通对象；TAG 去 ANSI 统一用 Host 的 `stripAnsi`。
- `test/esp-log-drift.test.mjs` 在副本过期时失败并提示重跑脚本；
  `test/esp-log-client-parity.test.mjs` 用同一张夹具表同时跑 Host 与 Client 解析器。

## User stories

Covers 42–43、47（ESP-IDF 级别/TAG 识别、原始与解析视图、面板与 AI 同一语义）。

## Acceptance criteria

- [ ] `host/esp-log.js` 是唯一实现；`client.js` 不再手写 `parseEspLogLine` / `parseEspLog` / `normalizeLevel`。
- [ ] `node scripts/sync-esp-log.mjs` 可重复执行，内容不变时不写文件。
- [ ] 副本过期时 `test/esp-log-drift.test.mjs` 失败，并提示重跑脚本。
- [ ] 夹具表覆盖标准行、bootloader、panic 标签、空 TAG、ANSI TAG、空串、时间戳 0、消息含冒号、非字符串输入。
- [ ] Host 与 Client 对全部夹具输出一致。
- [ ] `client.js` 仍不含 JSX/HTML 标签（既有守卫通过）。
- [ ] `npm test` 全绿。

## Blocked by

- [0008](0008-esp-idf-parser-and-filters.md)

## Implementation status

已实现。`host/esp-log.js` 为唯一源；`scripts/sync-esp-log.mjs` 生成 `client.js` 的标记区并记录源哈希；
新增 `test/esp-log-drift.test.mjs` 与 `test/esp-log-client-parity.test.mjs`（3 条）。`JSDoc` 中的
`Array<ReturnType<...>>` 改为 `object[]`，避免内联后触发「client.js 不得含类标签」守卫。
`npm test` 548/548 通过。见 [verification](../docs/VERIFICATION-0029.md)。
