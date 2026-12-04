# Serial Log

Serial Log is a DSH bundle that adds a **Serial Log** entry to the DSH sidebar and opens a global **Serial Log** panel in the main area. The panel belongs to the main workspace rather than a temporary dialog.

## Current status

This release provides read-only port discovery inside the Serial Log panel, on top of the plugin shell. It includes:

- an installable DSH bundle with a Host half and a Client half;
- the Serial Log sidebar entry and global panel;
- an empty state with connection guidance when no serial ports are available;
- a refreshable list of the COM ports reported by the operating system;
- device metadata for each port, including friendly name, VID, PID, serial number, PNP device ID, and a stable identity derived from the PNP ID or serial number; and
- classification badges for native ESP32 USB devices, UART bridge chips (CP210x, CH340, FTDI), and unknown serial devices.

Port discovery is **read-only**. The plugin enumerates serial ports and lists their metadata; it does not open a port, read a byte stream, send data, or display live logs. Serial-port connection and log streaming are **not enabled** in this version and are planned for later releases.

## Usage

Install and enable the bundle in DSH, then select **Serial Log** in the sidebar. The main area shows the global panel with the current port list. Use **Refresh ports** to rescan after connecting or removing a device. Selecting a port only highlights its row; it does not connect to the device. This version has no settings, so no configuration is required.

## Serial access and privacy

Port discovery reads local device metadata only, through the operating system's serial-port enumeration, on the machine running DSH. This version does not open or read any serial port. When serial connectivity is added, access will remain local: the plugin will open only the port you choose and read its byte stream to display logs, and serial data will stay on the local machine unless you explicitly save or share it. The plugin runs with the same local user permissions as DSH and does not upload serial data to a network service. Install third-party bundles only from sources you trust.

## Limitations

- No port connection, baud-rate selection, or live log view yet.
- No saved preferences, filtering, search, or log export yet.
- The target platform is DSH Desktop on Windows 10/11 x64.

---

# 串口日志

Serial Log 是一个 DSH bundle：它在 DSH 左侧栏添加「串口日志」入口，并在主区域打开全局「串口日志」面板。面板属于主工作区，不是临时弹窗。

## 当前状态

当前版本在插件壳之上提供只读的端口发现功能，包含：

- 可安装的 DSH bundle 及 Host/Client 两半；
- 左侧栏「串口日志」入口与全局「串口日志」面板；
- 无可用串口时带有连接指引的空状态；
- 可通过「刷新端口」重新枚举系统报告的 COM 口；
- 每个端口的设备信息，包括友好名称、VID、PID、序列号、PNP 设备 ID，以及基于 PNP ID 或序列号生成的稳定身份；以及
- 原生 ESP32 USB 设备、UART 桥芯片（CP210x、CH340、FTDI）和未知串口设备的分类徽标。

端口发现是**只读**的。插件只枚举串口并列出其设备信息，不会打开端口、读取字节流、发送数据或显示实时日志。串口连接和日志流在当前版本**尚未启用**，计划在后续版本中提供。

## 使用方式

在 DSH 中安装并启用该 bundle 后，在左侧栏选择「串口日志」。主区域会显示全局面板及当前端口列表。连接或移除设备后，可点击「刷新端口」重新扫描。选择端口只会高亮对应行，不会连接设备。当前版本没有设置项，无需额外配置。

## 串口访问范围与隐私

端口发现只通过操作系统的串口枚举读取本机设备元数据。当前版本不会打开或读取任何串口。后续加入串口连接后，访问范围仍限于运行 DSH 的本机串口：插件只会打开你选择的端口并读取字节流以显示日志，串口数据只保留在本机，除非你主动保存或分享，否则不会离开插件。插件使用与 DSH 相同的本机用户权限运行，不会将串口数据上传到网络服务。请只安装来源可信的第三方 bundle。

## 限制

- 尚无端口连接、波特率选择或实时日志视图。
- 尚无偏好保存、过滤、搜索或日志导出。
- 目标平台为 Windows 10/11 x64 上的 DSH Desktop。
