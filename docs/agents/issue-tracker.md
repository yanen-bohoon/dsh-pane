# Issue 追踪器：本地 Markdown

本仓库的 issue 和 PRD 以 markdown 文件形式存放在 `issues/`。这里没有外部追踪器：没有配置任何 git remote，且 `issues/README.md` 明确写明该目录就是 issue 的存档地。`issues/` 与其他源码一样受 git 跟踪。

## 约定

- 一个 issue 一个文件：`issues/NNNN-<slug>.md`，从 `0001` 起补零编号，编号不复用。
- `issues/README.md` 是索引：`| # | Issue | Type | Blocked by |` 表格、`## Dependency order` 依赖树、`## Parallelization` 并行说明，以及 `## Notes`。新增 issue 必须补表格行；若改变了依赖关系，还要更新依赖树和并行说明。
- PRD 本身也是一个 issue，标 `- **Type:** PRD`（见 `0025`）。它的实现切片是独立的 `AFK` issue，通过 `- **Parent:**` 回指。
- 每个 issue 文件的头部：

  ```markdown
  # NNNN — 标题

  - **Parent:** [PRD](../PRD.md)      ← 或父 PRD issue，例如 0025
  - **Type:** AFK | HITL | PRD
  - **Triage:** <triage-labels.md 中的字符串>
  ```

  可选头部字段，参照 `0025`：`- **Implementation slices:**`、`- **Status:**`、`- **Related:**`。

- 正文小节按此顺序排列，不适用的省略：

  | 小节 | 内容 |
  | --- | --- |
  | `## What to build` | 这个垂直切片要做什么 |
  | `## User stories` | 指向 `PRD.md` 的编号（如 "Covers 51–56"）或直接描述 |
  | `## Acceptance criteria` | `- [ ]` 复选框 |
  | `## Blocked by` | 阻塞它的 issue 链接，或 `None — …` |
  | `## Implementation status` | 落地后追加：交付了什么、`npm test` 数量、验证文档链接 |

- 验证记录存放在 `docs/VERIFICATION-NNNN.md`。格式参照 `docs/VERIFICATION-0013.md`：Issue 链接、Date、Environment、Automated checks、Real environment、DSH activation、Human observation guarantee。
- 每个 issue 都是一个垂直切片：包含 Host/Remote 路径、Client UI，以及能证明该行为的测试。

## 已实现 ≠ 已勾选

已经落地的 issue 仍保持验收项为未勾选的 `- [ ]`，完成情况写在 `## Implementation status` 里。照此模式执行：没有验证记录支撑就不要勾选框。

## 当技能要求「发布到 issue 追踪器」

1. 从 `issues/` 里取下一个空号。
2. 按上面的头部与正文约定写 `issues/NNNN-<slug>.md`。
3. 在 `issues/README.md` 的表格里加一行；若改变了依赖关系，更新 `## Dependency order` 和 `## Parallelization`。

## 当技能要求「取回相关工单」

读 `issues/NNNN-<slug>.md`。用户通常会直接给出路径或编号。

## 当技能要求「关闭 issue」

补全 `## Implementation status` 并写 `docs/VERIFICATION-NNNN.md`。除非该验收项确实经过验证，否则保持 `- [ ]` 原样。
