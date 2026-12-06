# AGENTS.md

## UI

- Avoid unnecessary secondary labels and descriptions. Let the layout do the explaining.
  （避免不必要的次要标签和描述，让布局本身来传达信息。）

## Agent skills

### Issue tracker

Issue 以本地 markdown 文件形式存放在 `issues/NNNN-<slug>.md`，由 `issues/README.md` 索引。详见 `docs/agents/issue-tracker.md`。

### Triage labels

五个规范角色沿用默认字符串，写入各 issue 的 `Triage:` 行；`in-progress` 是进行中状态，不是 triage 角色。详见 `docs/agents/triage-labels.md`。

### Domain docs

单上下文：根目录一个 `CONTEXT.md`（按需惰性创建），现有领域材料为 `PRD.md` 和 `docs/DETAIL.md`。详见 `docs/agents/domain.md`。
