# Serial Log

Serial Log is a DSH bundle that adds a **Serial Log** entry to the DSH sidebar and opens a global **Serial Log** panel in the main area. The panel belongs to the main workspace rather than a temporary dialog.

## Current status

This release provides read-only port discovery and raw serial logging inside the Serial Log panel, on top of the plugin shell. It includes:

- an installable DSH bundle with a Host half and a Client half;
- the Serial Log sidebar entry and global panel;
- an empty state with connection guidance when no serial ports are available;
- a refreshable list of the COM ports reported by the operating system;
- device metadata for each port, including friendly name, VID, PID, serial number, PNP device ID, and a stable identity derived from the PNP ID or serial number;
- classification badges for native ESP32 USB devices, UART bridge chips (CP210x, CH340, FTDI), and unknown serial devices;
- one active serial session, opened from the selected port with DTR and RTS held low so ESP32 boards are not reset;
- automatic reconnect for native USB ports by their stable identity, retrying from 500 ms up to a 2-second interval while the device is unavailable; and
- a raw log stream with host receive timestamps, preserved ANSI colors, correct CR/LF handling, and streaming UTF-8 decoding across reads.

Port discovery is **read-only**. The plugin enumerates serial ports and lists their metadata; it does not write data to a port or change device state during discovery. For a connected serial session, the plugin opens only the selected port, reads its byte stream, and displays the assembled raw log lines. Manual **Disconnect** stops automatic reconnect and releases the port. Filtering, search, log saving, ESP-IDF parsing, and multi-port sessions are **not enabled** in this version.

## Usage

Install and enable the bundle in DSH, then select **Serial Log** in the sidebar. Use **Refresh ports** to rescan after connecting or removing a device. Select a port, choose the baud rate for a UART bridge, and click **Connect** to open one session and begin viewing live raw logs. Click **Disconnect** to release the port for other programs. This version has no persisted settings, so no configuration is required.

## Serial access and privacy

Port discovery reads local device metadata through the operating system's serial-port enumeration. When you connect, the plugin opens only the port you selected on the machine running DSH and reads its byte stream to display logs. DTR and RTS are held low during open to avoid resetting the board. Serial data stays on the local machine unless you explicitly save or share it; the plugin does not upload serial data to a network service. The plugin runs with the same local user permissions as DSH. Install third-party bundles only from sources you trust.

## Limitations

- No filtering, search, log saving, or ESP-IDF parsing yet.
- Automatic reconnect applies to native USB sessions; UART bridge sessions reconnect only when opened manually.
- Only one active serial session is supported at a time.
- The target platform is DSH Desktop on Windows 10/11 x64.

---

# 串口日志

Serial Log 是一个 DSH bundle：它在 DSH 左侧栏添加「串口日志」入口，并在主区域打开全局「串口日志」面板。面板属于主工作区，不是临时弹窗。

## 当前状态

当前版本在插件壳之上提供只读的端口发现和原始串口日志功能，包含：

- 可安装的 DSH bundle 及 Host/Client 两半；
- 左侧栏「串口日志」入口与全局「串口日志」面板；
- 无可用串口时带有连接指引的空状态；
- 可通过「刷新端口」重新枚举系统报告的 COM 口；
- 每个端口的设备信息，包括友好名称、VID、PID、序列号、PNP 设备 ID，以及基于 PNP ID 或序列号生成的稳定身份；
- 原生 ESP32 USB 设备、UART 桥芯片（CP210x、CH340、FTDI）和未知串口设备的分类徽标；
- 同一时间一个活动串口会话，打开所选端口时保持 DTR 和 RTS 为低电平，避免 ESP32 被复位；
- 原生 USB 端口按稳定身份自动重连，设备不可用时从 500 毫秒开始退避，最长保持 2 秒重试间隔；以及
- 带主机接收时间戳的原始日志流，保留 ANSI 颜色，正确处理 CR/LF，并以流式 UTF-8 解码处理跨读取块的多字节字符。

端口发现是**只读**的：插件只枚举串口并列出其设备信息，不会在发现阶段向端口写入数据或改变设备状态。连接串口会话后，插件只打开所选端口、读取字节流，并在面板中显示组装后的原始日志行。手动「断开」会停止自动重连并释放端口。过滤、搜索、日志保存、ESP-IDF 解析和多串口会话在当前版本**尚未启用**。

## 使用方式

在 DSH 中安装并启用该 bundle 后，在左侧栏选择「串口日志」。连接或移除设备后，可点击「刷新端口」重新扫描。选择端口，为 UART 桥选择波特率，然后点击「连接」打开一个会话并查看实时原始日志；点击「断开」可释放端口供其他程序使用。当前版本没有持久化设置项，无需额外配置。

## 串口访问范围与隐私

端口发现只通过操作系统的串口枚举读取本机设备元数据。连接时，插件只打开你在运行 DSH 的本机上选择的端口，并读取其字节流以显示日志；打开时保持 DTR 和 RTS 为低电平，避免复位开发板。串口数据只保留在本机，除非你主动保存或分享，否则不会离开插件；插件不会将串口数据上传到网络服务。插件使用与 DSH 相同的本机用户权限运行。请只安装来源可信的第三方 bundle。

## 限制

- 尚无过滤、搜索、日志保存或 ESP-IDF 解析。
- 自动重连适用于原生 USB 会话；UART 桥会话仍需手动打开。
- 同一时间只支持一个活动串口会话。
- 目标平台为 Windows 10/11 x64 上的 DSH Desktop。
