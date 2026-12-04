# Serial Log

Serial Log is a DSH bundle that adds a **Serial Log** entry to the DSH sidebar and opens a global **Serial Log** panel in the main area. The panel belongs to the main workspace rather than a temporary dialog.

## Current status

This version is a plugin shell only. It provides:

- an installable DSH bundle with a Host half and a Client half;
- the Serial Log sidebar entry;
- the global Serial Log panel; and
- an empty state that explains what to do next.

Port discovery, serial-port connections, and log streaming are **not enabled** in this version. The plugin does not enumerate, open, read, write, or otherwise access any serial port. These capabilities are planned for later releases.

## Usage

Install and enable the bundle in DSH, then select **Serial Log** in the sidebar. The main area shows the global panel and its empty state. No configuration is required because this version has no settings.

## Serial access and privacy

This version performs no serial access. When serial support is added, its scope will be local serial ports on the machine running DSH: the plugin will enumerate ports, open the port you choose, and read its byte stream to display logs. Serial data will stay on the local machine and will not be uploaded by the plugin; data leaves the plugin only when you explicitly save or share it. The plugin runs with the same local user permissions as DSH. Install third-party bundles only from sources you trust.

## Limitations

- No port list, connection controls, baud-rate selection, or live log view yet.
- No saved preferences, filtering, search, or log export yet.
- The target platform is DSH Desktop on Windows 10/11 x64.

---

# 串口日志

Serial Log 是一个 DSH bundle：它在 DSH 左侧栏添加「串口日志」入口，并在主区域打开全局「串口日志」面板。面板属于主工作区，不是临时弹窗。

## 当前状态

当前版本仅提供插件壳，包含：

- 可安装的 DSH bundle 及 Host/Client 两半；
- 左侧栏「串口日志」入口；
- 全局「串口日志」面板；
- 带有下一步指引的空状态。

当前版本**尚未启用**端口发现、串口连接和日志流。插件不会枚举、打开、读取、写入或以其他方式访问任何串口。这些能力计划在后续版本中提供。

## 使用方式

在 DSH 中安装并启用该 bundle 后，在左侧栏选择「串口日志」。主区域会显示全局面板及其空状态。当前版本没有设置项，无需额外配置。

## 串口访问范围与隐私

当前版本不访问任何串口。后续加入串口支持后，访问范围仅限于运行 DSH 的本机串口：插件会枚举端口、打开你选择的端口，并读取字节流以显示日志。串口数据只保留在本机，插件不会将其上传到网络；只有当你主动保存或分享时，数据才会离开插件。插件使用与 DSH 相同的本机用户权限运行。请只安装来源可信的第三方 bundle。

## 限制

- 尚无端口列表、连接控制、波特率选择或实时日志视图。
- 尚无偏好保存、过滤、搜索或日志导出。
- 目标平台为 Windows 10/11 x64 上的 DSH Desktop。
