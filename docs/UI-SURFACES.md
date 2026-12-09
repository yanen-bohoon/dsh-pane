# 卡片、边框与高度规范（v1 提案）

范围：`client-src/lib/panel-css.js` 里所有“面”的样式——卡片、面板、终端、弹层、下拉、按钮、输入框、标签页、行、图标按钮、标签。间距和布局不在这一轮。

## 1. 结论

面板的圆角、边框、阴影都是自造的，和 DSH 的标准对不上：

| 维度 | 面板现在 | DSH |
|---|---|---|
| 圆角 | `3 / 4 / 5 / 6 / 7 / 8 / 10` | `4 / 8 / 12 / 16 / 20 / 28` |
| 边框 | `1px` 自混色（`--dsl-edge` 22%、`--dsl-divider` 14%） | `.5px` 的 `border-l1..l4`（6/12/16/20%） |
| 高度 | 三个手写阴影 | `elevation-soft / panel / prominent`，带 0.5px 描边 |
| 表面 | `--dsl-surface` 指向不存在的 token | `bg-base / layer-1 / layer-2 / layer-3` |

**最严重的一条**：`--dsl-surface: var(--dsw-alias-bg-primary)`，而 `--dsw-alias-bg-primary` 在 DSH 的主题里不存在（全量搜过 `design-platform.css`、`base.css`、`gradient-shadow-text.css` 和前端产物）。结果是所有 `background: var(--dsl-surface)` 都无效，卡片、按钮、输入框、弹层实际上是**透明**的；`--dsl-layer` 也因为同样的原因失效，appbar 没有自己的背景。现在的“卡片感”全靠边框和阴影撑着。

## 2. DSH 的标准

### 2.1 圆角

| token | 值 | 典型用途 |
|---|---|---|
| `--dsw-radius-xs` | 4px | 行内代码、小标签 |
| `--dsw-radius-sm` | 8px | 28px 高的小按钮 / 标签页、紧凑列表行、图标按钮 |
| `--dsw-radius-md` | 12px | 普通按钮、输入框、菜单项、菜单面板 |
| `--dsw-radius-lg` | 16px | 卡片、预览、代码块 |
| `--dsw-radius-xl` | 20px | 大卡片 |
| `--dsw-radius-panel` | 28px | 对话框 |

### 2.2 边框

| token | 深色 | 浅色 | 用途 |
|---|---|---|---|
| `border-l1` | 6% | 4% | 分割线、最轻的结构线 |
| `border-l2` | 12% | 10% | 卡片、菜单外框 |
| `border-l3` | 16% | 12% | 控件外框、选中指示器 |
| `border-l4` | 20% | 16% | 输入框、chip、elevation 描边 |
| `border-selected` | neutral-400 | neutral-400 | 选中态 |

DSH 的“面”一律用 **0.5px** 描边；1px 只出现在标签的 outline 变体上。

### 2.3 高度

| token | 组成 |
|---|---|
| `elevation-soft` | 0.5px 描边 + `0 4px 16px 3%` + `0 0 24px 3%` |
| `elevation-panel` | 0.5px 描边 + `0 3px 8px 3%` + `0 0 16px 2%` |
| `elevation-prominent` | 0.5px 描边 + `0 3px 8px 4%` + `0 0 20px 5%` |

描边颜色跟着主题走：深色 `border-l4`，浅色 `border-l3`。所以卡片不需要再写 1px 边框，`elevation` 已经带了一条 hairline。

### 2.4 表面

| token | 深色 | 用途 |
|---|---|---|
| `bg-base` | 950 | 页面底 |
| `bg-layer-1` | 875 | 抬起的卡片、面板 |
| `bg-layer-2` | 850 | 对话框、更抬起的层 |
| `bg-layer-3` | 800 | 输入框、控件 |

浅色主题四层都是白色，靠边框和 elevation 分开——这也是 DSH 到处用 hairline 的原因。

## 3. 面板映射

### 3.1 新增 / 修正的 token

```css
--dsl-surface: var(--dsw-alias-bg-layer-1);          /* 修：原 bg-primary 不存在 */
--dsl-surface-muted: var(--dsw-alias-bg-layer-2);    /* 原 layer-1 让给 surface */
--dsl-control: var(--dsw-alias-bg-layer-3);
--dsl-hover: var(--dsw-alias-interactive-bg-hover);
--dsl-radius-sm: var(--dsw-radius-sm, 8px);
--dsl-radius-md: var(--dsw-radius-md, 12px);
--dsl-radius-lg: var(--dsw-radius-lg, 16px);
--dsl-radius-panel: var(--dsw-radius-panel, 28px);
--dsl-hairline: .5px;
--dsl-border: var(--dsw-alias-border-l2);
--dsl-border-strong: var(--dsw-alias-border-l3);
--dsl-border-control: var(--dsw-alias-border-l4);
--dsl-elevation-soft: var(--dsw-elevation-soft, ...);
--dsl-elevation-panel: var(--dsw-elevation-panel, ...);
--dsl-elevation-prominent: var(--dsw-elevation-prominent, ...);
--dsl-layer: color-mix(in srgb, var(--dsw-alias-label-primary) 4%, var(--dsw-alias-bg-base)); /* 修 base */
```

`--dsl-edge` / `--dsl-divider` 不再使用，统一换成 `border-l1..l4`。

### 3.2 组件映射

| 组件 | 现在 | 目标 |
|---|---|---|
| 面板底 | `bg-base` | 不变 |
| appbar | `--dsl-layer`（失效） | `bg-base` + 底部 `.5px border-l1` |
| 会话卡 `.dsl-session` | 1px edge / r8 / 手写阴影 / 透明底 | `bg-layer-1`，`.5px border-l3`，r12，无阴影 |
| 分栏容器 `.dsl-split-area` | 1px edge / r10 / `surface-muted` | `bg-layer-2`，`.5px border-l2`，r16 |
| pane `.dsl-pane` | 1px edge / r6 | `bg-layer-1`，`.5px border-l1`，r12 |
| 终端 `.dsl-terminal` | 1px l1 / r8 / 手写阴影 | `bg-layer-1`，`.5px border-l1`，r16 |
| 弹层 `.dsl-sheet` | 1px edge / r12 / 手写阴影 | `bg-layer-2`，`border: 0`，r28，`elevation-prominent` |
| 下拉 `.dsl-export-menu-list` | 1px l1 / r7 / 手写阴影 | `bg-layer-1`，`.5px border-l2`，r12，`elevation-prominent` |
| 按钮 `.dsl-btn` | 1px l1 / r6 / 透明底 | `bg-layer-1`，`.5px border-l4`，r8（30px 高） |
| 输入 / 下拉 `.dsl-input` `.dsl-select` | 1px l1 / r6 / `surface-muted` | `bg-layer-3`，`.5px border-l4`，r8 |
| 标签页 `.dsl-term-tab` | 1px 透明 / r6 | r8；选中 `bg-layer-3` |
| 历史 / 设备行 | r5，hover `surface-muted` | r8，hover `--dsl-hover` |
| 图标按钮 `.dsl-icon-btn` | r4 / r5 | r8 |
| 标签 `.dsl-tag` | r4 | r4（`radius-xs`，不变） |
| 拖拽中的卡片 | `0 14px 32px 22%` | `elevation-prominent` |

### 3.3 状态

| 状态 | 现在 | 目标 |
|---|---|---|
| hover 行 | `surface-muted` | `--dsl-hover`（DSH 的 6% interactive） |
| 选中会话 | 主色 32% 边框 + `surface-muted` | 主色边框 + `bg-layer-2`（按确认保留主色） |
| 展开卡片 | 主色 35% 边框 | `border-l3` |
| 错误卡片 | danger 40% 边框 | `border-l4` + danger 3px inset？保持现有语义色，边框换 hairline |
| 焦点 | 宿主 focus ring | 不变 |

主色留给选中会话、选中 tab 和主按钮；其他卡片边框用中性色。

## 4. 范围

### 会改

- `client-src/lib/panel-css.js`：15 个 token、约 30 条规则。
- 不改 DOM、不改文案、不改布局和间距。
- 重建 `client.js`。

### 不改

- 终端内部 xterm 主题、日志行高亮、按钮文字排版。
- 间距（padding / gap / margin）——下一轮再对 4/8 网格。
- 深浅色主题本身；只消费它的 token。

## 5. 风险与验证

- **表面修正后视觉会变**：卡片从“透明 + 1px 边框”变成“layer-1 + 0.5px 边框”，深色下会稍微亮一点，浅色下可能更依赖边框。需要深浅两套各看一次。
- **0.5px 在 Windows 1x**：可能渲染成 1px；DSH 自己也是这么写的，接受。
- **28px 弹层圆角**：560px 宽的弹层用 28 是否过大；302px 窄栏全宽时更明显。先按 DSH，目视不合适再降到 16。
- **30px 按钮配 8px 圆角**：和 DSH 的 28px 小按钮一致；如果觉得太方，可以整体把按钮高度提到 34 / 圆角 12。
- **选中态**：会话卡保留主色边框（已确认），标签页选中态改为中性 `border-l3` + `bg-layer-3`，和 DSH 的分段控件一致。
- 回归：`node --test --test-isolation=none "test/*.test.mjs"` 全绿；302 / 560 / 720 三个宽度 + 深浅色 + 弹层 / 下拉各看一次。

## 6. 实施顺序

1. 修 `--dsl-surface` / `--dsl-layer` 的死 token（先让卡片真的有底）。
2. 加圆角 / 边框 / elevation token。
3. 卡片、分栏、pane、终端。
4. 弹层、下拉。
5. 按钮、输入框、标签页、行、图标按钮。
6. 状态与拖拽。
7. 测试 + 目视。
