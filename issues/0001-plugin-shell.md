# 0001 — DSH 插件壳与全局 Serial Log 面板

- **Parent:** [PRD](../PRD.md)
- **Type:** AFK
- **Triage:** ready-for-agent

> **入口已被取代（v0.3）**：本 slice 的左侧栏入口/主区域全局面板已改为右侧栏「IO 工作台」tab + 会话标题栏按钮；保留此 issue 作为插件壳与元数据的历史记录。

## What to build

交付一个可安装的 DSH bundle 插件壳：Host 半提供插件生命周期，Client 半在左侧栏注册 Serial Log 入口，并在主区域注册同名全局面板。面板先显示空状态和连接指引，不包含真实串口访问。插件需要带中英文标题、描述、图标和详情文档，安装后在 Plugins 页面可见。

这是一个端到端切片：安装、入口、面板、元数据和空状态都在 DSH 内可验证。

## User stories

Covers 1, 2, 3, 50.

## Acceptance criteria

- [ ] 本地目录安装 bundle 成功，Plugins 页面能看到 Serial Log 条目。
- [ ] 左侧栏出现 Serial Log 入口，点击后主区域打开全局面板。
- [ ] 面板在无设备时显示清晰的空状态和下一步连接指引。
- [ ] 插件标题、描述、图标和详情文档在中英文环境下都正确显示。
- [ ] 面板使用 DSH 主题变量，明暗主题下文字和控件可读。
- [ ] 禁用或卸载插件后，左侧栏入口和面板消失，不残留全局状态。
- [ ] 不通过 iframe、替换应用根节点或直接操作 DSH 根 DOM 实现界面。

## Blocked by

None - can start immediately.

## Implementation status

Implemented in the plugin-shell slice. Automated tests pass 17/17; the bundle is installed in the local DSH profile with `application: applied`, and its Host row `serial-log` is active. See [verification](../docs/VERIFICATION-0001.md). Visual confirmation of the sidebar entry and panel remains for the user because this session has no authenticated browser control over the running DSH window.
