# AGENTS.md

## UI

- Avoid unnecessary secondary labels and descriptions. Let the layout do the explaining.
  （避免不必要的次要标签和描述，让布局本身来传达信息。）

## 架构

改代码前先读 [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)。三条硬规则由 `test/architecture.test.mjs` 执行，越界是测试失败，不是风格问题：

1. `host/` 不得 import `client-src/`。
2. `client-src/` 只能 import `host/esp-log.js`（共享内核白名单）。
3. L0 领域核心只能 import 其他 L0 模块——不得 import npm 包、Node 内置模块或适配器。

新能力按 `docs/ARCHITECTURE.md` 的「扩展点」配方接入。不存在扩展点时，先抽边界再加能力，不要横切现有模块。

## Agent skills

### Issue tracker

Issue 以本地 markdown 文件形式存放在 `issues/NNNN-<slug>.md`，由 `issues/README.md` 索引。详见 `docs/agents/issue-tracker.md`。

### Triage labels

五个规范角色沿用默认字符串，写入各 issue 的 `Triage:` 行；`in-progress` 是进行中状态，不是 triage 角色。详见 `docs/agents/triage-labels.md`。

### Domain docs

单上下文：根目录一个 `CONTEXT.md`（按需惰性创建），现有领域材料为 `PRD.md` 和 `docs/DETAIL.md`。详见 `docs/agents/domain.md`。
