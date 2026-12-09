# 面板标题排版规范（v2，对齐 DSH）

## 1. 结论：v1 有两处没对齐

查了 DSH 自己的字体 token（`@deepseek-ai/dsh-client-ui-theme/src/styles/gradient-shadow-text.css`）：

- **阶梯**是 `24 / 20 / 16 / 14 / 13 / 12 / 11`。v1 的 `15 / 13.5 / 12.5` 不在其中。
- **strong 是 500**：11–14px 的强调统一 500；600 只出现在 24px 展示字和 markdown 标题；没有 700。
- **行高是固定 px**：14→22、13→20、12→18、11→14。v1 的 `1.3` 是自造的。
- **弹层标题**：DSH 的 modal title 是 `16/24/500`；v1 写成了 14。
- 颜色是对的：标题用 `label-primary`，次要标题用 `label-secondary`。

所以 v1 的方向没问题，但数值是自造的。v2 改成**直接消费 DSH 的字体 token**，宿主换主题或调字号时面板跟着走。

## 2. 规范

### 2.1 直接消费 DSH 的字体 token

| 级别 | DSH token | 字号 / 行高 / 字重 |
|---|---|---|
| 产品名 | `--dsw-font-s-strong-14` | 14 / 22 / 500 |
| 弹层标题 | `--dsw-font-base-strong-16` | 16 / 24 / 500 |
| 空状态标题 | `--dsw-font-s-strong-14` | 14 / 22 / 500 |
| 区块标题 | `--dsw-font-xs-strong-13` | 13 / 20 / 500 |
| 条目标题 | `--dsw-font-xxs-strong-12` | 12 / 18 / 500 |
| 分组标签 | `--dsw-font-xxxs-strong-11` | 11 / 14 / 500 |

写法：

```css
font: var(--dsw-font-xxs-strong-12, 500 12px/18px var(--dsl-font-heading));
```

token 存在时完全等于 DSH；宿主没注入时，用同样的数字 + 面板自己的字体栈兜底，不会塌。

### 2.2 字体

| token | 值 | 用途 |
|---|---|---|
| `--dsl-font-heading` | `var(--dsw-font-family, var(--dsl-font-ui))` | 中文标题、弹层、区块、选择卡 |
| `--dsl-font-heading-mono` | `var(--ds-font-family-code, var(--dsl-font-mono))` | 标识符标题：`COM18`、`a001@127.0.0.1` |

“新建会话”通过后代选择器切回 `--dsl-font-heading`，不改结构。

### 2.3 颜色

| token | 值 | 用途 |
|---|---|---|
| `--dsl-heading` | `var(--dsw-alias-label-primary)` | 一级 / 二级 / 条目标题 |
| `--dsl-heading-muted` | `var(--dsw-alias-label-secondary)` | 分组标签、次要小标题 |
| `--dsl-danger` / `--dsl-warn-ink` | 现有语义色 | 错误、离线、主机密钥告警 |

### 2.4 字距与换行

- 标题字距统一 `0`，去掉品牌名现在的 `-.1px`。
- 弹层标题、空状态标题加 `text-wrap: balance`，避免窄栏最后一行只剩一两个字。

## 3. 层级表

| 级别 | 角色 | 选择器 | DSH token | 字体 |
|---|---|---|---|---|
| L0 | 产品名 | `.dsl-brand-name` | `s-strong-14` | heading |
| L1 | 弹层 | `.dsl-sheet-title` | `base-strong-16` | heading |
| L1 | 空状态 | `.dsl-empty-title` | `s-strong-14` | heading |
| L2 | 区块标题 | `.dsl-rail-title`、`.dsl-ssh-form-title` | `xs-strong-13` | heading |
| L3 | 条目标题（标识符） | `.dsl-session-main b`、`.dsl-history-main b`、`.dsl-reusable-main b`、`.dsl-history-entry-main b` | `xxs-strong-12` | mono |
| L3 | 条目标题（中文） | `.dsl-new-session-summary .dsl-session-main b`、`.dsl-new-session-choice b` | `xxs-strong-12` | heading |
| L4 | 分组标签 | `.dsl-rail-subtitle`、`.dsl-history-group-head` | `xxxs-strong-11` | heading |
| — | 状态标题 | `.dsl-session-empty b`、`.dsl-presence-summary b`、`.dsl-error b`、`.dsl-pane-error b` | `xxs-strong-12` | heading |

## 4. 逐项改动

| 选择器 | 现在 | 改为 |
|---|---|---|
| `.dsl-brand-name` | 15 / 600 / 字距 `-.1px` | `s-strong-14`，字距 `0`，`--dsl-heading` |
| `.dsl-sheet-title` | 13.5 / 600 | `base-strong-16`，`--dsl-heading`，`balance` |
| `.dsl-empty-title` | 14 / 600 | `s-strong-14`，`--dsl-heading`，`balance` |
| `.dsl-rail-title` | 12 / 600 | `xs-strong-13`，`--dsl-heading` |
| `.dsl-ssh-form-title` | 12 / 600 | `xs-strong-13`，`--dsl-heading` |
| `.dsl-rail-subtitle` | 10 / 600 / muted / 字距 `.03em` | `xxxs-strong-11`，`--dsl-heading-muted`，字距 `0` |
| `.dsl-history-group-head` | 10 / 600 / muted / 字距 `.06em` | `xxxs-strong-11`，`--dsl-heading-muted`，字距 `0` |
| `.dsl-session-main b` | `600 12.5/1.35 mono` | `500 12/18 mono`（`xxs-strong-12` 的数字） |
| `.dsl-new-session-summary .dsl-session-main b` | 同上（mono） | `500 12/18`，heading 字体 |
| `.dsl-history-main b` | `600 12/1.3 mono` | `500 12/18 mono` |
| `.dsl-reusable-main b` | `600 11/1.3 mono` | `500 12/18 mono` |
| `.dsl-history-entry-main b` | 11.5 / 700（默认） | `500 12/18 mono` |
| `.dsl-new-session-choice b` | 12.5 / 700（默认） | `500 12/18`，heading 字体 |
| `.dsl-session-empty b` | 12 / 700（默认） | `500 12/18`，`--dsl-heading` |
| `.dsl-presence-summary b` | 12 / 700（默认） | `500 12/18`，`--dsl-heading` |
| `.dsl-error b` | 12 / 700 / danger | `500 12/18`，`--dsl-danger` |
| `.dsl-pane-error b` | 12 / 700 / danger | `500 12/18`，`--dsl-danger` |
| `.dsl-history-detail-title` | 11 / 400 / muted | `400 11/14`，`--dsl-heading-muted` |

响应式只改一处：`@container (max-width: 560px)` 里的 `.dsl-rail-title, .dsl-rail-count { font-size: 12px }` 拆开，`.dsl-rail-count` 保持 12，`.dsl-rail-title` 保持 13；`.dsl-brand-name` 的 14 / 13 两档保留。

## 5. 范围

### 会改

- `client-src/lib/panel-css.js`：新增 6 个 token；改 18 条标题 / 标签规则 + 1 条响应式。
- 不改 DOM、不改 i18n 文案、不改布局和间距。

### 不改

- 终端 / 日志正文、按钮、标签页、输入框、下拉、徽章、计数、元信息。
- 宿主 UI、`.dsl-header-button`。
- 深浅色主题 token：标题走 alias，自动跟随。
- 不引入字体文件。

## 6. 风险与验证

- **500 在 Windows**：Segoe UI 没有独立的 500，可能回退或合成；但 DSH 自己的侧栏、设置页就是 500，面板跟它一致，不单独换字体。
- **16px 弹层标题**：302px 窄栏下要确认不折成孤字，用 `balance`。
- **11px 分组标签**：`--dsw-alias-label-secondary` 上要 ≥ 4.5:1，深浅色各量一次。
- **mono 12px**：`a001@127.0.0.1 · ssh-8` 在 302px 左栏的省略位置会变，设备行 11→12 后行高也要看。
- **回归**：`node --test --test-isolation=none "test/*.test.mjs"` 全绿。
- 可选契约测试：标题规则里不再出现 `font-size: 15px`、`12.5px`、`13.5px`、`font-weight: 600/700`。

## 7. 实施顺序

1. 加 6 个 token。
2. L0–L2：品牌、弹层、空状态、区块。
3. L3：会话卡、历史、设备、选择卡、状态标题。
4. L4：两个分组标签。
5. 响应式那一处。
6. 测试 + 302 / 560 / 720 目视 + 深浅色对比度。
