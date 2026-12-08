# 领域文档

工程类技能在探索代码库时，应按本文件的规则消费本仓库的领域文档。

## 布局：单上下文

整个仓库只有一个上下文。它是一个 npm 包（`@local/dsh-serial-log`，v0.4.0）——一个 DSH 插件：根目录的 `index.js` / `client.js`，Host 侧代码在 `host/`，测试在 `test/`。

```text
/
├── CONTEXT.md          ← 领域词汇表
├── docs/ARCHITECTURE.md ← 分层、依赖方向、扩展点、腐化防护
├── docs/adr/           ← 尚未创建
├── PRD.md
├── docs/DETAIL.md
├── docs/VERIFICATION-NNNN.md
├── issues/
├── host/
├── client.js
└── test/
```

没有 `CONTEXT-MAP.md`，也没有按上下文划分的 `CONTEXT.md`；不必去找。

## 探索前先读这些

- **`PRD.md`** — Problem Statement、Solution、User Stories、Implementation Decisions、Testing Decisions、Out of Scope。issue 里引用的用户故事编号（例如 `0012` 写的 "Covers 51–56"）都在这个文件里解析。
- **`docs/DETAIL.md`** — 中英双语，描述面向用户的行为：界面、当前状态、使用方式、串口访问范围与隐私、AI 边界、限制。它的术语对本项目有权威性，`PRD.md` 的术语同样有。
- **`docs/ARCHITECTURE.md`** — 分层与依赖方向、跨半共享的两条通道、每类新能力的扩展点配方、腐化防护（可执行守卫、评审五问、什么时候该拆一个文件），以及**已接受的决定**（每条带重开条件）。**改结构之前读它**；它描述的规则由 `test/architecture.test.mjs` 执行。
- **`CONTEXT.md`**（根目录）— 领域词汇表：会话、端口目录、行装配、环形缓冲、存在策略、配置档案、托管密钥、headless 屏幕、输入仲裁、烧录窗口等。命名领域概念时以它为准，新术语在确定时追加。
- **`docs/adr/`**（若存在）— 读与即将改动的区域相关的 ADR。

`docs/adr/` 目前不存在。缺失时**静默继续**：不要提示缺失，也不要建议先创建。生产者技能（`/grill-with-docs`）会在架构决策真正确定时按需创建。`CONTEXT.md` 已建立；遇到新概念就补进去，不要另起一份术语表。

`docs/VERIFICATION-*.md` 是某一次验收运行的历史记录，不是当前规格——可以当证据读，但不要把里面的数字当成今天的现状。

## 使用术语表里的词

当输出要命名某个领域概念时——issue 标题、重构提案、假设、测试名——使用 `PRD.md` / `docs/DETAIL.md` / `CONTEXT.md` 中定义的词。不要漂移到这些文档刻意回避的同义词。

如果需要的概念哪里都没覆盖，这是一个信号：要么你在发明项目不用的语言（重新考虑），要么确实存在空白（记下来交给 `/grill-with-docs`）。

## 标出 ADR 冲突

如果输出与已有 ADR 矛盾，要显式指出，而不是悄悄覆盖：

> _与 ADR-0007（event-sourced orders）矛盾——但值得重开，因为……_
