window.__ModuleLoader__.load({
  id: '@local/dsh-serial-log',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    const NS = 'serialLog';
    const TAB_ID = '@local/dsh-serial-log/serial-log';
    const KIND = 'serial-log';

    const zh = {
      panel: 'IO 工作台',
      title: 'IO 工作台',
      description: '在 DSH 内连接本机串口或 SSH 远程主机，实时查看日志。',
      emptyTitle: '还没有会话',
      emptyBody: '用 USB 连接开发板并刷新端口，或使用 SSH 登录远程主机。',
      step1: '用 USB 线连接开发板。',
      step2: '确认 Windows 设备管理器中出现了新的 COM 口。',
      step3: '在下方端口表中选择该端口，然后点击「连接」。',
      status: '本机串口与 SSH · 多会话',
      limitation: '串口与 SSH 会话由 Host 共享；面板只读观察日志，发送与烧录由 Host 执行。',
      portsHeading: '可用端口',
      refreshPorts: '刷新端口',
      refreshing: '正在刷新端口…',
      loadingHint: '正在查找本机 COM 口。',
      portsFound: '端口：{count}',
      noPorts: '未发现端口',
      loadFailed: '端口列表读取失败',
      retry: '重试',
      errorNoPorts: '没有返回端口数据。请确认 Host 插件已启用，然后重试。',
      tablePort: '端口',
      tableDevice: '设备',
      tableKind: '类型',
      tableChip: '芯片',
      tableIdentity: '序列号 / PNP ID',
      kindNative: '原生 USB',
      kindBridge: 'UART 桥',
      kindUnknown: '未知串口',
      notAvailable: '—',
      vidPid: 'VID {vid} · PID {pid}',
      selectHint: '选择端口后可连接；连接期间不能切换端口。',
      connectionHeading: '连接',
      baudRate: '波特率',
      connect: '连接',
      disconnect: '断开',
      connecting: '正在连接…',
      connected: '已连接',
      reconnecting: '正在重连…',
      flashing: '烧录中',
      resuming: '恢复中',
      externalSessionAttached: '已附着 AI/外部创建的会话。',
      externalSessionHint: '人工视图保持实时；暂停、过滤和复制 AI 摘要仍然可用。',
      approvalHeading: '需要人工审批',
      approvalAction: '动作：{action}',
      approvalReason: '原因：{reason}',
      approvalApproveOnce: '批准一次',
      approvalReject: '拒绝',
      approvalExpiresIn: '{seconds} 秒后过期',
      approvalExpired: '审批已过期',
      approvalFailed: '审批失败：',
      approvalResolving: '正在提交…',
      flashHint: 'AI 正在通过这个串口会话烧录；烧录输出实时显示，串口只是临时暂停，并未断开。',
      resumeFlashHint: '烧录已完成，正在恢复串口会话；人工观察保持中。',
      humanObservationActive: '人工观察保持中 · 会话 {session}',
      sessionId: '会话 {id}',
      flashSource: '烧录',
      agentSource: 'AI',
      humanSource: '人工',
      reconnectHint: '设备已断开，正在等待它重新出现…',
      disconnecting: '正在断开…',
      disconnected: '已断开',
      connectionIdle: '未连接',
      connectionError: '连接错误',
      connectionFailed: '无法打开会话。',
      errorPortBusyTitle: '串口被占用',
      errorPortBusyBody: '串口正被其他程序占用。请关闭占用该 COM 口的程序（如串口助手、烧录工具或其他 IDE），然后重试。',
      errorPortNotFoundTitle: '串口已不存在',
      errorPortNotFoundBody: '该端口已从系统中移除。请重新插拔开发板，或刷新端口列表后重新选择。',
      errorDriverMissingTitle: '串口驱动缺失',
      errorDriverMissingBody: '设备存在，但 CP210x/CH340 驱动尚未就绪。请安装对应驱动后刷新端口。',
      errorUnsupportedTitle: '不支持的串口设备',
      errorUnsupportedBody: '该设备没有提供可用的 COM/CDC 接口，无法作为串口打开；请选择其他端口。',
      errorOpenFailedTitle: '无法打开会话',
      errorOpenFailedBody: '会话打开失败；请查看下面的原始错误信息并重试。',
      errorCloseFailedTitle: '无法关闭会话',
      errorCloseFailedBody: '会话关闭失败，端口或远端可能仍被占用；请重试或检查状态。',
      errorStreamTitle: '日志流错误',
      errorStreamBody: '连接中断或日志流报告错误；已有日志会保留。',
      errorSessionClosedTitle: '会话已关闭',
      errorSessionClosedBody: '会话已经结束；请重新连接以继续查看日志。',
      errorOverflowTitle: '日志数据被丢弃',
      errorOverflowBody: '客户端消费过慢，部分日志数据已丢弃；已有日志会保留。',
      errorReconnectTimeoutTitle: '重连超时',
      errorReconnectTimeoutBody: '在超时时间内未能重新连接；请检查连接后重试。',
      baudIgnored: 'USB CDC，波特率忽略。',
      logHeading: '实时日志',
      logEmpty: '连接后开始查看日志。',
      logWaiting: '正在等待日志数据…',
      linesCount: '行数：{count}',
      pause: '暂停',
      resume: '继续',
      clear: '清空',
      save: '保存',
      autoScroll: '自动滚动',
      settingsHeading: '设置',
      settingsHint: '设置仅保存在本机，日志内容不会上传。',
      settingsDefaultBaud: '默认波特率',
      settingsMaxLines: '最大日志行数',
      settingsMaxBytes: '最大日志字节数',
      settingsAutoReconnect: '自动重连',
      settingsDefaultRawMode: '默认原始模式',
      settingsSave: '保存设置',
      settingsSaved: '设置已保存。',
      settingsSaveFailed: '设置保存失败。',
      settingsLoadWarning: '{count} 项本地设置无效，已恢复默认值。',
      settingsBytesHint: '1 MiB–256 MiB（字节）',
      settingsLinesHint: '1,000–1,000,000 行',
      settingsValidationHint: '波特率必须为正整数；行数和字节数必须在给定范围内。',
      filtersHeading: '过滤与搜索',
      levelFilter: '级别',
      levelInfo: 'Info',
      levelWarn: 'Warn',
      levelError: 'Error',
      levelDebug: 'Debug',
      levelVerbose: 'Verbose',
      tagFilter: 'TAG 过滤',
      tagPlaceholder: '例如 wifi 或 HTTP',
      tagMode: '匹配方式',
      tagPrefix: '前缀匹配',
      tagExact: '精确匹配',
      tagFilterHint: 'TAG 过滤不区分大小写；前缀匹配只比较开头。',
      includeFilter: '包含关键字',
      includePlaceholder: '多个关键字用逗号分隔',
      excludeFilter: '排除关键字',
      excludePlaceholder: '匹配任一关键字即排除',
      search: '搜索',
      searchPlaceholder: '在可见日志中搜索',
      clearSearch: '清空搜索',
      rawMode: '原始',
      parsedMode: '解析',
      copy: '复制',
      copyAiSummary: '复制 AI 摘要',
      copyAiSummaryCopied: '已复制 AI 摘要。',
      copySucceeded: '已复制。',
      copyFailed: '复制失败。',
      shortcutsHint: '快捷键：Ctrl/Cmd+K 搜索 · Ctrl/Cmd+Shift+P 暂停/继续 · Ctrl/Cmd+Shift+L 清空 · Ctrl/Cmd+S 保存 · Ctrl/Cmd+Enter 连接/断开',
      shortcutSearch: '搜索（Ctrl/Cmd+K）',
      shortcutPause: '暂停（Ctrl/Cmd+Shift+P）',
      shortcutResume: '继续（Ctrl/Cmd+Shift+P）',
      shortcutClear: '清空（Ctrl/Cmd+Shift+L）',
      shortcutSave: '保存（Ctrl/Cmd+S）',
      shortcutConnect: '连接（Ctrl/Cmd+Enter）',
      shortcutDisconnect: '断开（Ctrl/Cmd+Enter）',
      selectedCount: '已选中 {count} 行',
      noFilteredLines: '没有符合当前过滤条件的日志。',
      paused: '已暂停',
      pausedPending: '已暂停 · {count} 条新日志',
      statsBytes: '字节/秒：{value}',
      statsLines: '行/秒：{value}',
      droppedLines: '已丢弃 {count} 行',
      timeUnavailable: '--:--:--.---',
      disconnectToSwitch: '请先断开连接再切换端口。',
      sessionsHeading: '会话',
      sessionCount: '{count} 个会话',
      newSession: '新建会话',
      newTerminal: '新建终端',
      hostSharedReadonly: 'Host 共享 · 只读',
      portLabel: '端口',
      sshLogin: 'SSH 登录',
      sshLoginHeading: 'SSH 远程登录',
      sshHost: '主机',
      sshUser: '用户',
      sshPort: '端口',
      sshIdentityFile: '身份文件',
      sshIdentityFileOptional: '身份文件（可选）',
      sshIdentityPlaceholder: '例如 ~/.ssh/id_ed25519',
      sshConnect: '登录',
      sshConnecting: '正在登录…',
      sshCancel: '取消',
      sshCloseForm: '关闭 SSH 登录',
      sshLoginHint: 'SSH 输入以普通转录行显示，不启动本地 shell。',
      sshRequired: '请填写主机和用户。',
      sshPortInvalid: 'SSH 端口必须是 1–65535 的整数。',
      sshInvalidTitle: 'SSH 登录信息不完整',
      sshInvalidBody: '请填写主机和用户；端口必须是 1–65535。',
      sshUnavailableTitle: 'SSH 登录不可用',
      sshUnavailableBody: 'Host 尚未提供 SSH 登录接口；请更新 Host 插件后重试。',
      sshOpenFailedTitle: 'SSH 登录失败',
      sshOpenFailedBody: '无法建立 SSH 会话；请检查主机、用户、端口和身份文件。',
      sshSession: 'SSH 会话',
      sshSessionFallback: 'SSH 远程',
      sshNotSet: '未设置（使用 SSH 默认密钥）',
      sshNoIdentity: '未设置',
      sshTransport: 'SSH',
      sshCliPlaceholder: '输入 SSH 命令，回车发送（CRLF）',
      dataBits: '数据位',
      parity: '校验位',
      stopBits: '停止位',
      flowControl: '流控',
      parityNone: '无校验',
      parityEven: '偶校验',
      parityOdd: '奇校验',
      stopOne: '1 停止位',
      stopTwo: '2 停止位',
      flowNone: '无流控',
      flowRtsCts: 'RTS/CTS',
      rts: 'RTS',
      dtr: 'DTR',
      autoReconnect: '自动重连',
      stateIdle: '空闲',
      stateConnected: '已连接',
      stateConnecting: '连接中',
      stateReconnecting: '正在重连',
      stateDisconnecting: '断开中',
      stateDisconnected: '已断开',
      stateError: '错误',
      stateExternal: '外部',
      stateFlashing: '烧录中',
      stateResuming: '恢复中',
      stateWaitingDevice: '等待设备唤醒',
      stateAmbiguous: '多设备匹配歧义',
      stateRestored: '已恢复',
      presencePolicy: '在线策略',
      presenceStrict: '严格在线',
      presenceIntermittent: '间歇设备',
      presenceIntermittentHint: '间歇设备 · 稳定 ID',
      presencePolicyHint: '间歇设备睡眠时离线是正常状态；会话与日志保留，设备按稳定 ID 自动恢复。',
      presenceStableId: '稳定 ID',
      presenceStableIdPlaceholder: '序列号或 PnP ID',
      presenceStableIdAuto: '已从端口自动读取稳定 ID，无需手动输入。',
      presenceStableIdRequired: '间歇设备需要稳定 ID；请选择带序列号的端口或填写稳定 ID。',
      presenceAbsenceTimeout: '离线等待',
      presenceAbsenceInfinite: '无限等待',
      presenceAbsenceMinutes: '{minutes} 分钟',
      presenceReconnectBackoff: '重连退避：250ms → 500ms → 1s → 2s → 5s → 10s',
      presenceOfflineExpected: '设备离线（预期）',
      deviceOfflineEvent: '设备离线，等待重新出现',
      presenceReconnecting: '正在重连',
      presenceLastSeen: '最后在线 {time}',
      presenceLastSeenUnknown: '最后在线时间未知',
      presenceOfflineFor: '已离线 {duration}',
      presenceReconnectAttempt: '重连尝试 {count}',
      presenceRestoredPlain: '设备已恢复连接。',
      presenceRestoredPath: '已恢复 · {from} → {to}',
      presenceAmbiguousHint: '检测到多个设备匹配同一稳定 ID；请刷新端口后人工选择，面板不会自动猜测。',
      presenceOfflineBlocked: '设备离线，等待唤醒后才能发送或烧录。',
      presenceAmbiguousBlocked: '设备匹配歧义，请刷新端口人工选择后再操作。',
      offlineActionBlocked: '设备离线，等待唤醒后才能{action}。',
      offlineActionSend: '发送',
      offlineActionFlash: '烧录',
      durationUnderSecond: '不到 1 秒',
      durationSeconds: '{seconds} 秒',
      durationMinutes: '{minutes} 分 {seconds} 秒',
      durationHours: '{hours} 小时 {minutes} 分钟',
      errorDeviceOfflineTitle: '设备离线',
      errorDeviceOfflineBody: '设备当前不在线。请等待设备唤醒后重试，或对该端口使用间歇设备策略以保持会话。',
      errorDeviceTimeoutTitle: '等待设备超时',
      errorDeviceTimeoutBody: '在限定时间内没有等到设备唤醒；请检查电源或线缆，然后重试。',
      errorAmbiguousTitle: '多设备匹配歧义',
      errorAmbiguousBody: '多个设备匹配同一稳定 ID，面板不会自动选择；请刷新端口并人工确认。',
      errorStableIdTitle: '间歇设备缺少稳定 ID',
      errorStableIdBody: '间歇设备必须绑定稳定的设备标识；请选择带序列号或 PnP ID 的端口。',
      layoutSingle: '单终端',
      layoutSplitV: '左右分栏',
      layoutSplitH: '上下分栏',
      sendModeLabel: '发送方式',
      sendComposer: '发送栏',
      sendCli: '命令行',
      layoutLabel: '终端分栏',
      rxRate: 'RX {value}',
      rowsCount: '{count} 行',
      rowsUnit: '行',
      noSessions: '还没有会话',
      noSessionsBody: '连接开发板并刷新端口，或使用 SSH 登录；然后选择端口或会话。',
      selectSessionHint: '选择左侧会话，或新建终端。',
      emptyTerminalTitle: '终端还没有会话',
      emptyTerminalHint: '也可以使用「SSH 登录」连接远程主机。',
      refreshSessions: '刷新会话',
      copyVisible: '复制日志',
      aiSummary: 'AI 摘要',
      saveSession: '保存 {path}',
      copiedSession: '日志已复制。',
      savedSession: '日志已保存。',
      sessionOpenFailed: '无法打开会话',
      sessionCloseFailed: '无法关闭会话',
      sessionWriteFailed: '发送失败',
      sessionWriteUnavailable: '当前版本不支持发送。',
      invalidHex: 'HEX 数据无效。',
      writeSent: '已发送 {bytes} 字节。',
      sendPlaceholder: '输入要发送的内容…',
      cliPlaceholder: '输入命令，回车发送',
      send: '发送',
      textMode: '文本',
      hexMode: 'HEX',
      lineEnding: '行结束符',
      crlf: 'CRLF',
      lf: 'LF',
      cr: 'CR',
      noLineEnding: '无',
      encoding: '编码',
      encodingUtf8: 'UTF-8',
      encodingAscii: 'ASCII',
      encodingGbk: 'GBK',
      nonAsciiPayload: 'ASCII 模式只能发送 7 位 ASCII 字符。',
      emptyPayload: '没有可发送的内容。',
      settingsOpen: '打开设置',
      closeSettings: '关闭设置',
      filterButton: '过滤',
      filterOpen: '过滤 {path}',
      filterClose: '关闭过滤',
      filterReset: '重置',
      refreshShort: '刷新 {name}',
      sessionNameFallback: '会话',
      closeTab: '关闭终端并断开 {path}',
      connectHint: '连接 {path}',
      disconnectHint: '断开 {path}',
      collapseRail: '收起左侧栏',
      expandRail: '展开左侧栏',
      noPortYet: '还没有选择串口。',
    };
    const en = {
      panel: 'IO Workbench',
      title: 'IO Workbench',
      description: 'Connect local serial ports or SSH remote hosts and watch logs live inside DSH.',
      emptyTitle: 'No sessions yet',
      emptyBody: 'Connect a board over USB and refresh ports, or use SSH login for a remote host.',
      step1: 'Connect the development board with a USB cable.',
      step2: 'Confirm that Windows Device Manager lists a new COM port.',
      step3: 'Select that port row below, then choose Connect.',
      status: 'Local serial & SSH · multi-session',
      limitation: 'Serial and SSH sessions are shared with the Host; this panel observes logs while sending and flashing run on the Host.',
      portsHeading: 'Available ports',
      refreshPorts: 'Refresh ports',
      refreshing: 'Refreshing ports…',
      loadingHint: 'Looking for COM ports on this computer.',
      portsFound: 'Ports: {count}',
      noPorts: 'No ports found',
      loadFailed: 'Port list failed to load',
      retry: 'Retry',
      errorNoPorts: 'No port data was returned. Check that the Host half is running, then retry.',
      tablePort: 'Port',
      tableDevice: 'Device',
      tableKind: 'Kind',
      tableChip: 'Chip',
      tableIdentity: 'Serial / PNP ID',
      kindNative: 'Native USB',
      kindBridge: 'UART bridge',
      kindUnknown: 'Unknown serial',
      notAvailable: '—',
      vidPid: 'VID {vid} · PID {pid}',
      selectHint: 'Select a port to connect; switching is locked while connected.',
      connectionHeading: 'Connection',
      baudRate: 'Baud rate',
      connect: 'Connect',
      disconnect: 'Disconnect',
      connecting: 'Connecting…',
      connected: 'Connected',
      reconnecting: 'Reconnecting…',
      flashing: 'Flashing',
      resuming: 'Resuming',
      externalSessionAttached: 'AI/external session attached.',
      externalSessionHint: 'Human view is live; pause, filters and Copy AI summary remain available.',
      approvalHeading: 'Human approval required',
      approvalAction: 'Action: {action}',
      approvalReason: 'Reason: {reason}',
      approvalApproveOnce: 'Approve once',
      approvalReject: 'Reject',
      approvalExpiresIn: 'Expires in {seconds}s',
      approvalExpired: 'Approval expired',
      approvalFailed: 'Approval failed: ',
      approvalResolving: 'Submitting…',
      flashHint: 'AI is flashing through this serial session. Flashing output is live; the serial port is temporarily suspended, not disconnected.',
      resumeFlashHint: 'Flashing finished. Restoring the serial session; human observation remains active.',
      humanObservationActive: 'Human observation active · session {session}',
      sessionId: 'Session {id}',
      flashSource: 'flash',
      agentSource: 'AI',
      humanSource: 'Human',
      reconnectHint: 'The device disconnected. Waiting for it to come back…',
      disconnecting: 'Disconnecting…',
      disconnected: 'Disconnected',
      connectionIdle: 'Not connected',
      connectionError: 'Connection error',
      connectionFailed: 'Could not open the session.',
      errorPortBusyTitle: 'Serial port is busy',
      errorPortBusyBody: 'Another program is using this COM port. Close that program (serial assistant, flashing tool, or IDE), then retry.',
      errorPortNotFoundTitle: 'Serial port is gone',
      errorPortNotFoundBody: 'The port has been removed from this computer. Reconnect the board or refresh the port list and select it again.',
      errorDriverMissingTitle: 'Serial driver missing',
      errorDriverMissingBody: 'The device exists but its CP210x/CH340 driver is not ready. Install the matching driver, then refresh the ports.',
      errorUnsupportedTitle: 'Unsupported serial device',
      errorUnsupportedBody: 'This device does not expose a usable COM/CDC interface and cannot be opened as a serial port; choose another port.',
      errorOpenFailedTitle: 'Could not open the session',
      errorOpenFailedBody: 'Opening the session failed. Check the raw error details below and retry.',
      errorCloseFailedTitle: 'Could not close the session',
      errorCloseFailedBody: 'The session did not close cleanly and the port or remote side may still be held. Retry or check the state.',
      errorStreamTitle: 'Log stream error',
      errorStreamBody: 'The connection or log stream reported an error; existing log lines are kept.',
      errorSessionClosedTitle: 'Session closed',
      errorSessionClosedBody: 'The session has ended. Reconnect to continue viewing logs.',
      errorOverflowTitle: 'Log data was dropped',
      errorOverflowBody: 'The client could not keep up and some log data was dropped; existing log lines are kept.',
      errorReconnectTimeoutTitle: 'Reconnect timed out',
      errorReconnectTimeoutBody: 'The device did not reconnect within the timeout. Check the connection and retry.',
      baudIgnored: 'USB CDC, baud rate is ignored.',
      logHeading: 'Live log',
      logEmpty: 'Connect to start viewing logs.',
      logWaiting: 'Waiting for log data…',
      linesCount: 'Lines: {count}',
      pause: 'Pause',
      resume: 'Resume',
      clear: 'Clear',
      save: 'Save',
      autoScroll: 'Auto-scroll',
      settingsHeading: 'Settings',
      settingsHint: 'Settings are stored on this computer only. Log contents are never uploaded.',
      settingsDefaultBaud: 'Default baud rate',
      settingsMaxLines: 'Max log lines',
      settingsMaxBytes: 'Max log bytes',
      settingsAutoReconnect: 'Auto-reconnect',
      settingsDefaultRawMode: 'Default raw mode',
      settingsSave: 'Save settings',
      settingsSaved: 'Settings saved.',
      settingsSaveFailed: 'Could not save settings.',
      settingsLoadWarning: '{count} stored setting(s) were invalid and reset to defaults.',
      settingsBytesHint: '1 MiB–256 MiB (bytes)',
      settingsLinesHint: '1,000–1,000,000 lines',
      settingsValidationHint: 'Baud rate must be a positive integer; line and byte limits must stay in range.',
      filtersHeading: 'Filters & search',
      levelFilter: 'Levels',
      levelInfo: 'Info',
      levelWarn: 'Warn',
      levelError: 'Error',
      levelDebug: 'Debug',
      levelVerbose: 'Verbose',
      tagFilter: 'TAG filter',
      tagPlaceholder: 'e.g. wifi or HTTP',
      tagMode: 'Match',
      tagPrefix: 'Prefix',
      tagExact: 'Exact',
      tagFilterHint: 'TAG matching is case-insensitive; prefix compares the beginning only.',
      includeFilter: 'Include keywords',
      includePlaceholder: 'Comma-separated keywords',
      excludeFilter: 'Exclude keywords',
      excludePlaceholder: 'Any match excludes the line',
      search: 'Search',
      searchPlaceholder: 'Search visible log lines',
      clearSearch: 'Clear search',
      rawMode: 'Raw',
      parsedMode: 'Parsed',
      copy: 'Copy',
      copyAiSummary: 'Copy AI summary',
      copyAiSummaryCopied: 'AI summary copied.',
      copySucceeded: 'Copied.',
      copyFailed: 'Could not copy.',
      shortcutsHint: 'Shortcuts: Ctrl/Cmd+K Search · Ctrl/Cmd+Shift+P Pause/Resume · Ctrl/Cmd+Shift+L Clear · Ctrl/Cmd+S Save · Ctrl/Cmd+Enter Connect/Disconnect',
      shortcutSearch: 'Search (Ctrl/Cmd+K)',
      shortcutPause: 'Pause (Ctrl/Cmd+Shift+P)',
      shortcutResume: 'Resume (Ctrl/Cmd+Shift+P)',
      shortcutClear: 'Clear (Ctrl/Cmd+Shift+L)',
      shortcutSave: 'Save (Ctrl/Cmd+S)',
      shortcutConnect: 'Connect (Ctrl/Cmd+Enter)',
      shortcutDisconnect: 'Disconnect (Ctrl/Cmd+Enter)',
      selectedCount: 'Selected: {count}',
      noFilteredLines: 'No lines match the current filters.',
      paused: 'Paused',
      pausedPending: 'Paused · {count} new lines',
      statsBytes: 'Bytes/s: {value}',
      statsLines: 'Lines/s: {value}',
      droppedLines: 'Dropped {count} lines',
      timeUnavailable: '--:--:--.---',
      disconnectToSwitch: 'Disconnect before switching ports.',
      sessionsHeading: 'Sessions',
      sessionCount: '{count} sessions',
      newSession: 'New session',
      newTerminal: 'New terminal',
      hostSharedReadonly: 'Host shared · read-only',
      portLabel: 'Port',
      sshLogin: 'SSH login',
      sshLoginHeading: 'SSH remote login',
      sshHost: 'Host',
      sshUser: 'User',
      sshPort: 'Port',
      sshIdentityFile: 'Identity file',
      sshIdentityFileOptional: 'Identity file (optional)',
      sshIdentityPlaceholder: 'e.g. ~/.ssh/id_ed25519',
      sshConnect: 'Log in',
      sshConnecting: 'Logging in…',
      sshCancel: 'Cancel',
      sshCloseForm: 'Close SSH login',
      sshLoginHint: 'SSH input is shown as ordinary transcript lines and never starts a local shell.',
      sshRequired: 'Host and user are required.',
      sshPortInvalid: 'The SSH port must be an integer from 1 to 65535.',
      sshInvalidTitle: 'Incomplete SSH login details',
      sshInvalidBody: 'Provide a host and user; the port must be from 1 to 65535.',
      sshUnavailableTitle: 'SSH login is unavailable',
      sshUnavailableBody: 'The Host does not expose the SSH login endpoint yet; update the Host plugin and retry.',
      sshOpenFailedTitle: 'SSH login failed',
      sshOpenFailedBody: 'Could not establish the SSH session; check the host, user, port and identity file.',
      sshSession: 'SSH session',
      sshSessionFallback: 'SSH remote',
      sshNotSet: 'Not set (SSH default keys)',
      sshNoIdentity: 'Not set',
      sshTransport: 'SSH',
      sshCliPlaceholder: 'Type an SSH command, then press Enter (CRLF)',
      dataBits: 'Data bits',
      parity: 'Parity',
      stopBits: 'Stop bits',
      flowControl: 'Flow control',
      parityNone: 'None',
      parityEven: 'Even',
      parityOdd: 'Odd',
      stopOne: '1 stop bit',
      stopTwo: '2 stop bits',
      flowNone: 'None',
      flowRtsCts: 'RTS/CTS',
      rts: 'RTS',
      dtr: 'DTR',
      autoReconnect: 'Auto-reconnect',
      stateIdle: 'Idle',
      stateConnected: 'Connected',
      stateConnecting: 'Connecting',
      stateReconnecting: 'Reconnecting',
      stateDisconnecting: 'Disconnecting',
      stateDisconnected: 'Disconnected',
      stateError: 'Error',
      stateExternal: 'External',
      stateFlashing: 'Flashing',
      stateResuming: 'Resuming',
      stateWaitingDevice: 'Waiting for device',
      stateAmbiguous: 'Ambiguous device',
      stateRestored: 'Restored',
      presencePolicy: 'Presence policy',
      presenceStrict: 'Strict',
      presenceIntermittent: 'Intermittent',
      presenceIntermittentHint: 'Intermittent device · stable ID',
      presencePolicyHint: 'Going offline while asleep is normal for intermittent devices. Logs and filters stay; the device is matched by stable ID and the session recovers.',
      presenceStableId: 'Stable ID',
      presenceStableIdPlaceholder: 'Serial number or PnP ID',
      presenceStableIdAuto: 'Stable ID was read from the port; manual entry is not required.',
      presenceStableIdRequired: 'Intermittent mode requires a stable ID; choose a port with a serial number or enter one.',
      presenceAbsenceTimeout: 'Offline wait',
      presenceAbsenceInfinite: 'Wait forever',
      presenceAbsenceMinutes: '{minutes} min',
      presenceReconnectBackoff: 'Reconnect backoff: 250ms → 500ms → 1s → 2s → 5s → 10s',
      presenceOfflineExpected: 'Device offline (expected)',
      deviceOfflineEvent: 'Device offline; waiting for it to reappear',
      presenceReconnecting: 'Reconnecting',
      presenceLastSeen: 'Last seen {time}',
      presenceLastSeenUnknown: 'Last seen time unknown',
      presenceOfflineFor: 'Offline for {duration}',
      presenceReconnectAttempt: 'Reconnect attempt {count}',
      presenceRestoredPlain: 'Device connection restored.',
      presenceRestoredPath: 'Restored · {from} → {to}',
      presenceAmbiguousHint: 'Several devices match the same stable ID. Refresh ports and choose manually; the panel never guesses.',
      presenceOfflineBlocked: 'Device offline; wait for it to wake before sending or flashing.',
      presenceAmbiguousBlocked: 'The device match is ambiguous. Refresh ports and choose one before sending.',
      offlineActionBlocked: 'Device offline; wait for it to wake before {action}.',
      offlineActionSend: 'sending',
      offlineActionFlash: 'flashing',
      durationUnderSecond: 'less than 1s',
      durationSeconds: '{seconds}s',
      durationMinutes: '{minutes}m {seconds}s',
      durationHours: '{hours}h {minutes}m',
      errorDeviceOfflineTitle: 'Device offline',
      errorDeviceOfflineBody: 'The device is not online right now. Wait for it to wake and retry, or use the intermittent policy for this port to keep the session.',
      errorDeviceTimeoutTitle: 'Waiting for device timed out',
      errorDeviceTimeoutBody: 'The device did not wake within the allowed time. Check power and cabling, then retry.',
      errorAmbiguousTitle: 'Ambiguous device',
      errorAmbiguousBody: 'Several devices match the same stable ID. The panel will not pick one; refresh ports and confirm manually.',
      errorStableIdTitle: 'Intermittent mode needs a stable ID',
      errorStableIdBody: 'Intermittent sessions must bind to a stable device identity; choose a port with a serial number or PnP ID.',
      layoutSingle: 'Single',
      layoutSplitV: 'Side by side',
      layoutSplitH: 'Stacked',
      sendModeLabel: 'Send mode',
      sendComposer: 'Composer',
      sendCli: 'Command line',
      layoutLabel: 'Terminal layout',
      rxRate: 'RX {value}',
      rowsCount: '{count} rows',
      rowsUnit: 'rows',
      noSessions: 'No sessions yet',
      noSessionsBody: 'Connect a board and refresh ports, or use SSH login; then pick a port or session.',
      selectSessionHint: 'Choose a session on the left or create a terminal.',
      emptyTerminalTitle: 'No terminal session yet',
      emptyTerminalHint: 'You can also connect a remote host with "SSH login".',
      refreshSessions: 'Refresh sessions',
      copyVisible: 'Copy log',
      aiSummary: 'AI summary',
      saveSession: 'Save {path}',
      copiedSession: 'Log copied.',
      savedSession: 'Log saved.',
      sessionOpenFailed: 'Could not open the session',
      sessionCloseFailed: 'Could not close the session',
      sessionWriteFailed: 'Send failed',
      sessionWriteUnavailable: 'Sending is not available in this build.',
      invalidHex: 'Invalid HEX payload.',
      writeSent: 'Sent {bytes} bytes.',
      sendPlaceholder: 'Type what to send…',
      cliPlaceholder: 'Type a command, then press Enter',
      send: 'Send',
      textMode: 'Text',
      hexMode: 'HEX',
      lineEnding: 'Line ending',
      crlf: 'CRLF',
      lf: 'LF',
      cr: 'CR',
      noLineEnding: 'None',
      encoding: 'Encoding',
      encodingUtf8: 'UTF-8',
      encodingAscii: 'ASCII',
      encodingGbk: 'GBK',
      nonAsciiPayload: 'ASCII mode only sends 7-bit ASCII characters.',
      emptyPayload: 'There is nothing to send.',
      settingsOpen: 'Open settings',
      closeSettings: 'Close settings',
      filterButton: 'Filter',
      filterOpen: 'Filter {path}',
      filterClose: 'Close filters',
      filterReset: 'Reset',
      refreshShort: 'Refresh {name}',
      sessionNameFallback: 'Serial',
      closeTab: 'Close terminal and disconnect {path}',
      connectHint: 'Connect {path}',
      disconnectHint: 'Disconnect {path}',
      collapseRail: 'Collapse session list',
      expandRail: 'Expand session list',
      noPortYet: 'No serial port has been selected.',
    };

    const FALLBACK_TRANSLATE = (key, params) => {
      const template = en[key] ?? key;
      if (!params) return template;
      return template.replace(/\{(\w+)\}/g, (match, name) =>
        Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match);
    };

    const KIND_LABEL_KEY = {
      native: 'kindNative',
      bridge: 'kindBridge',
      ssh: 'sshSession',
      unknown: 'kindUnknown',
    };
    const SSH_DEFAULT_PORT = 22;
    const SSH_PORT_MIN = 1;
    const SSH_PORT_MAX = 65535;
    const SSH_LOGIN_DRAFT = Object.freeze({
      host: '',
      user: '',
      port: String(SSH_DEFAULT_PORT),
      identityFile: '',
    });
    const DEFAULT_BAUD_RATE = 115200;
    const BAUD_RATES = Object.freeze([9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600]);
    const MAX_LOG_LINES = 2000;
    const SETTINGS_STORAGE_KEY = 'dsh.serial-log.settings.v1';
    const SETTINGS_DEFAULTS = Object.freeze({
      defaultBaudRate: DEFAULT_BAUD_RATE,
      maxLines: 100000,
      maxBytes: 33554432,
      autoReconnect: true,
      defaultRawMode: false,
      autoScroll: true,
      sendMode: 'composer',
      lastPortStableId: null,
      lastBaudRate: null,
    });
    const SETTINGS_KEYS = Object.freeze([
      'defaultBaudRate',
      'maxLines',
      'maxBytes',
      'autoReconnect',
      'defaultRawMode',
      'autoScroll',
      'sendMode',
      'lastPortStableId',
      'lastBaudRate',
    ]);
    const EMPTY_LINES = Object.freeze([]);

    const CONNECTION_ERROR_INFO = Object.freeze({
      'port/busy': { title: 'errorPortBusyTitle', body: 'errorPortBusyBody', action: 'retry' },
      'port/not-found': { title: 'errorPortNotFoundTitle', body: 'errorPortNotFoundBody', action: 'refresh' },
      'port/driver-missing': { title: 'errorDriverMissingTitle', body: 'errorDriverMissingBody', action: 'refresh' },
      'port/unsupported': { title: 'errorUnsupportedTitle', body: 'errorUnsupportedBody', action: 'retry' },
      'port/open-failed': { title: 'errorOpenFailedTitle', body: 'errorOpenFailedBody', action: 'retry' },
      'session/open-failed': { title: 'errorOpenFailedTitle', body: 'errorOpenFailedBody', action: 'retry' },
      'serialLog/session-open-failed': { title: 'errorOpenFailedTitle', body: 'errorOpenFailedBody', action: 'retry' },
      'session/close-failed': { title: 'errorCloseFailedTitle', body: 'errorCloseFailedBody', action: 'retry' },
      'serialLog/session-close-failed': { title: 'errorCloseFailedTitle', body: 'errorCloseFailedBody', action: 'retry' },
      'serialLog/stream-error': { title: 'errorStreamTitle', body: 'errorStreamBody', action: 'retry' },
      'session/closed': { title: 'errorSessionClosedTitle', body: 'errorSessionClosedBody', action: 'retry' },
      'stream/overflow': { title: 'errorOverflowTitle', body: 'errorOverflowBody', action: 'retry' },
      'reconnect/timeout': { title: 'errorReconnectTimeoutTitle', body: 'errorReconnectTimeoutBody', action: 'retry' },
      'device/offline': { title: 'errorDeviceOfflineTitle', body: 'errorDeviceOfflineBody', action: 'retry' },
      'device/timeout': { title: 'errorDeviceTimeoutTitle', body: 'errorDeviceTimeoutBody', action: 'retry' },
      'device/ambiguous': { title: 'errorAmbiguousTitle', body: 'errorAmbiguousBody', action: 'refresh' },
      'device/stable-id-required': { title: 'errorStableIdTitle', body: 'errorStableIdBody', action: 'refresh' },
      'ssh/validation-failed': { title: 'sshInvalidTitle', body: 'sshInvalidBody', action: 'retry' },
      'serialLog/ssh-invalid': { title: 'sshInvalidTitle', body: 'sshInvalidBody', action: 'retry' },
      'ssh/open-failed': { title: 'sshOpenFailedTitle', body: 'sshOpenFailedBody', action: 'retry' },
      'serialLog/ssh-open-failed': { title: 'sshOpenFailedTitle', body: 'sshOpenFailedBody', action: 'retry' },
      'serialLog/ssh-unavailable': { title: 'sshUnavailableTitle', body: 'sshUnavailableBody', action: 'retry' },
    });

    const DEFAULT_CONNECTION_ERROR = Object.freeze({
      title: 'connectionError',
      body: 'connectionFailed',
      action: 'retry',
    });

    const EMPTY_SNAPSHOT = Object.freeze({
      status: 'idle',
      ports: Object.freeze([]),
      error: null,
      selectedStableId: null,
      lastUpdated: null,
    });

    const NO_MODEL_SNAPSHOT = Object.freeze({ ...EMPTY_SNAPSHOT, status: 'ready' });

    const NO_MODEL = Object.freeze({
      subscribe: () => () => {},
      getSnapshot: () => NO_MODEL_SNAPSHOT,
      select: () => {},
      refresh: () => Promise.resolve(),
      dispose: () => {},
    });

    const EMPTY_SERIAL_SNAPSHOT = Object.freeze({
      status: 'idle',
      session: null,
      selectedPort: null,
      baudRate: DEFAULT_BAUD_RATE,
      lines: EMPTY_LINES,
      visibleLines: EMPTY_LINES,
      filteredCount: 0,
      lineCount: 0,
      pendingLines: 0,
      paused: false,
      autoScroll: true,
      droppedLines: 0,
      bytesPerSecond: 0,
      linesPerSecond: 0,
      rawMode: false,
      parsedMode: true,
      levelFilter: EMPTY_LINES,
      levels: EMPTY_LINES,
      tagFilter: '',
      tagMode: 'prefix',
      includeFilter: '',
      excludeFilter: '',
      search: '',
      selectedLineIds: EMPTY_LINES,
      selectedCount: 0,
      copyStatus: '',
      externalSessionAttached: false,
      pendingApproval: null,
      approvalError: '',
      approvalResolving: false,
      approvalSecondsRemaining: null,
      approvalExpired: false,
      settings: SETTINGS_DEFAULTS,
      settingsDraft: SETTINGS_DEFAULTS,
      settingsStatus: Object.freeze({ type: 'idle', message: '' }),
      settingsError: '',
      settingsLoadErrors: EMPTY_LINES,
      autoReconnect: true,
      maxLines: 100000,
      maxBytes: 33554432,
      error: null,
      statusMessage: '',
      presencePolicy: 'strict',
      stableId: '',
      lastSeen: null,
      offlineSince: null,
      reconnectAttempt: null,
      offlineDurationMs: 0,
      restoredAt: null,
      restoredFromPath: '',
      offlineExpected: false,
      sendDisabled: false,
      flashDisabled: false,
      transport: 'serial',
      host: '',
      user: '',
      port: 0,
      label: '',
      identityFile: '',
      sshFormOpen: false,
      sshForm: SSH_LOGIN_DRAFT,
      sshStatus: 'idle',
      sshError: null,
      sshAvailable: null,
    });

    const NO_LOG_MODEL = Object.freeze({
      subscribe: () => () => {},
      getSnapshot: () => EMPTY_SERIAL_SNAPSHOT,
      connect: () => Promise.resolve(),
      disconnect: () => Promise.resolve(),
      setBaudRate: () => {},
      pause: () => {},
      resume: () => {},
      clear: () => {},
      setAutoScroll: () => {},
      exportText: () => '',
      setRawMode: () => {},
      setParsedMode: () => {},
      setLevels: () => {},
      setLevelFilter: () => {},
      toggleLevel: () => {},
      setTagFilter: () => {},
      setTagMode: () => {},
      setIncludeFilter: () => {},
      setExcludeFilter: () => {},
      setSearch: () => {},
      clearSearch: () => {},
      clearFilters: () => {},
      toggleLine: () => {},
      selectLine: () => {},
      clearSelection: () => {},
      selectedText: () => '',
      copySelectedText: () => '',
      copyText: () => '',
      attachSession: () => false,
      setPendingApproval: () => {},
      getCurrentSession: () => Promise.resolve(null),
      pollCurrentSession: () => Promise.resolve(null),
      resolveApproval: () => ({ ok: false, error: { code: 'serialLog/no-model', message: 'approval model unavailable' } }),
      getAiSummary: () => [
        'IO Workbench AI Summary',
        'session: none',
        'noActiveSession: true',
        'message: No active session (无活动会话). 请先在 IO 工作台连接串口或使用 SSH 登录 / Connect a serial port or use SSH login in the IO Workbench first.',
        'visibleLines: 0',
        'storedLines: 0',
        'droppedLines: 0',
        'bytesPerSecond: 0',
        'linesPerSecond: 0',
        'truncated: false',
      ].join('\n'),
      setCopyStatus: () => {},
      getSettings: () => SETTINGS_DEFAULTS,
      updateSettingsDraft: () => {},
      saveSettings: () => ({ ok: false, error: { code: 'serialLog/no-model', message: 'settings model unavailable' } }),
      dispose: () => {},
    });

    function textValue(value) {
      if (typeof value === 'string') return value.trim();
      if (value === null || value === undefined) return '';
      return String(value).trim();
    }

    function isAsciiText(value) {
      const text = typeof value === 'string' ? value : String(value ?? '');
      for (let index = 0; index < text.length; index += 1) {
        if (text.charCodeAt(index) > 0x7F) return false;
      }
      return true;
    }

    function normalizePort(port) {
      if (port === null || typeof port !== 'object') return null;
      const path = textValue(port.path);
      if (path === '') return null;
      const serialNumber = textValue(port.serialNumber);
      const pnpId = textValue(port.pnpId);
      const stableId = textValue(port.stableId) || serialNumber || pnpId || path;
      return Object.freeze({
        path,
        name: textValue(port.name) || path,
        manufacturer: textValue(port.manufacturer),
        serialNumber,
        pnpId,
        vendorId: textValue(port.vendorId),
        productId: textValue(port.productId),
        kind: port.kind === 'native' || port.kind === 'bridge' ? port.kind : 'unknown',
        chip: textValue(port.chip),
        stableId,
      });
    }

    function normalizePorts(value) {
      if (value === null || typeof value !== 'object' || !Array.isArray(value.ports)) return null;
      const ports = [];
      for (const port of value.ports) {
        const normalized = normalizePort(port);
        if (normalized) ports.push(normalized);
      }
      return Object.freeze(ports);
    }

    function normalizeError(value, fallbackCode) {
      const source = value !== null && typeof value === 'object' ? value : {};
      return Object.freeze({
        code: typeof source.code === 'string' && source.code !== '' ? source.code : fallbackCode,
        message: typeof source.message === 'string' ? source.message : '',
        details: source.details !== null && typeof source.details === 'object' ? source.details : {},
      });
    }

    function errorFromResult(result, fallbackCode = 'port/list-failed') {
      if (result !== null && typeof result === 'object' && result.ok === false) {
        return normalizeError(result.error, fallbackCode);
      }
      return normalizeError({}, fallbackCode);
    }

    function errorFromThrow(error) {
      const message = error !== null && typeof error === 'object' && typeof error.message === 'string'
        ? error.message
        : String(error);
      return normalizeError({ code: 'connection/rpc-failed', message }, 'connection/rpc-failed');
    }

    function normalizeSession(value) {
      if (value === null || typeof value !== 'object') return null;
      const id = textValue(value.id);
      if (id === '') return null;
      const kind = value.kind === 'native' || value.kind === 'bridge' ? value.kind : 'unknown';
      return Object.freeze({
        id,
        path: textValue(value.path),
        baudRate: typeof value.baudRate === 'number' && Number.isFinite(value.baudRate)
          ? value.baudRate
          : DEFAULT_BAUD_RATE,
        kind,
      });
    }

    function normalizeApproval(value) {
      if (value === null || typeof value !== 'object') return null;
      const token = textValue(value.token);
      if (token === '') return null;
      return Object.freeze({
        token,
        action: textValue(value.action),
        reason: textValue(value.reason),
        expiresAt: value.expiresAt === undefined ? null : value.expiresAt,
      });
    }

    function approvalExpiryMs(value) {
      if (typeof value === 'number' && Number.isFinite(value)) return value;
      if (value && typeof value === 'object' && typeof value.getTime === 'function') {
        const time = value.getTime();
        return Number.isFinite(time) ? time : null;
      }
      if (typeof value === 'string') {
        const trimmed = value.trim();
        if (trimmed === '') return null;
        if (/^\d+$/.test(trimmed)) return Number(trimmed);
        const parsed = Date.parse(trimmed);
        return Number.isNaN(parsed) ? null : parsed;
      }
      return null;
    }

    function normalizeSource(value) {
      if (value === 'flash' || value === 'agent' || value === 'human' || value === 'device') return value;
      if (value === 'user') return 'human';
      return null;
    }

    function normalizeLine(value) {
      if (value === null || typeof value !== 'object') return null;
      const line = {
        text: typeof value.text === 'string' ? value.text : String(value.text ?? ''),
        hostTime: value.hostTime === undefined ? null : value.hostTime,
      };
      if (value.direction === 'tx' || value.direction === 'rx') {
        Object.defineProperty(line, 'direction', {
          value: value.direction,
          enumerable: true,
          configurable: false,
          writable: false,
        });
      }
      if (typeof value.kind === 'string' && value.kind !== '') {
        Object.defineProperty(line, 'kind', {
          value: value.kind,
          enumerable: true,
          configurable: false,
          writable: false,
        });
      }
      for (const key of ['event', 'fromPath', 'toPath']) {
        if (typeof value[key] === 'string' && value[key] !== '') line[key] = value[key];
      }
      const source = normalizeSource(value.source)
        || normalizeSource(value.kind)
        || (value.direction === 'tx' ? 'human' : null);
      if (source !== null) {
        Object.defineProperty(line, 'source', {
          value: source,
          enumerable: false,
          configurable: false,
          writable: false,
        });
      }
      return Object.freeze(line);
    }

    function normalizeLines(value) {
      if (!Array.isArray(value)) return EMPTY_LINES;
      const lines = [];
      for (const line of value) {
        const normalized = normalizeLine(line);
        if (normalized) lines.push(normalized);
      }
      return Object.freeze(lines);
    }

    function capLines(lines) {
      if (lines.length <= MAX_LOG_LINES) return lines;
      return lines.slice(lines.length - MAX_LOG_LINES);
    }

    function hostTimeDate(value) {
      if (typeof value === 'number' && Number.isFinite(value)) return new Date(value);
      if (typeof value === 'string') {
        const text = value.trim();
        if (text === '') return null;
        if (/^\d+$/.test(text)) return new Date(Number(text));
        const date = new Date(text);
        return Number.isNaN(date.getTime()) ? null : date;
      }
      return null;
    }

    function formatHostTime(value, fallback) {
      const date = hostTimeDate(value);
      if (date === null || Number.isNaN(date.getTime())) return fallback;
      const pad = (number, length = 2) => String(number).padStart(length, '0');
      return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`;
    }

    function parseAnsiSegments(text) {
      const source = typeof text === 'string' ? text : String(text ?? '');
      const segments = [];
      const pattern = /\x1b\[([0-9;]*)([A-Za-z])/g;
      let color = null;
      let lastIndex = 0;
      let match;
      while ((match = pattern.exec(source)) !== null) {
        if (match.index > lastIndex) {
          segments.push({ text: source.slice(lastIndex, match.index), color });
        }
        if (match[2] === 'm') {
          const rawCodes = match[1];
          const codes = rawCodes === '' ? [0] : rawCodes.split(';').map(code => code === '' ? 0 : Number(code));
          for (const code of codes) {
            if (!Number.isInteger(code)) continue;
            if (code === 0 || code === 39) color = null;
            else if ((code >= 30 && code <= 37) || (code >= 90 && code <= 97)) color = code;
          }
        }
        lastIndex = match.index + match[0].length;
      }
      if (lastIndex < source.length) segments.push({ text: source.slice(lastIndex), color });
      return segments.filter(segment => segment.text.length > 0);
    }

    const ESP_LEVELS = Object.freeze(['I', 'W', 'E', 'D', 'V']);
    const ESP_LEVEL_NAME = Object.freeze({
      info: 'I',
      warn: 'W',
      warning: 'W',
      error: 'E',
      debug: 'D',
      verbose: 'V',
    });
    const ESP_LEVEL_LABEL_KEY = Object.freeze({
      I: 'levelInfo',
      W: 'levelWarn',
      E: 'levelError',
      D: 'levelDebug',
      V: 'levelVerbose',
    });
    const ESP_LOG_PATTERN = /^[^\r\n]*?([IWEDV])\s*\(\s*(\d+)\s*\)\s*([^:\r\n]+?)\s*:\s*([\s\S]*)$/;

    function plainText(value) {
      if (typeof value !== 'string') return '';
      return parseAnsiSegments(value).map(segment => segment.text).join('');
    }

    function parseEspLogLine(text) {
      const raw = typeof text === 'string' ? text : String(text ?? '');
      const match = ESP_LOG_PATTERN.exec(raw);
      if (match === null) {
        return Object.freeze({
          level: null,
          deviceTime: null,
          tag: null,
          message: raw,
          parsed: false,
        });
      }
      const tag = plainText(match[3]).trim();
      if (tag === '' || /^(boot|bootloader|panic)$/i.test(tag)) {
        return Object.freeze({
          level: null,
          deviceTime: null,
          tag: null,
          message: raw,
          parsed: false,
        });
      }
      return Object.freeze({
        level: match[1],
        deviceTime: Number(match[2]),
        tag,
        message: match[4],
        parsed: true,
      });
    }

    function parseEspLog(lines) {
      if (typeof lines === 'string') return [parseEspLogLine(lines)];
      if (!Array.isArray(lines)) return [];
      return lines.map(line => {
        if (typeof line === 'string') return parseEspLogLine(line);
        const text = line !== null && typeof line === 'object' ? line.text : undefined;
        return parseEspLogLine(text);
      });
    }

    function normalizeLevel(value) {
      if (typeof value !== 'string') return null;
      const text = value.trim();
      if (text === '') return null;
      const upper = text.toUpperCase();
      if (ESP_LEVELS.includes(upper)) return upper;
      return ESP_LEVEL_NAME[text.toLowerCase()] ?? null;
    }

    function splitFilterTerms(value) {
      if (typeof value !== 'string') return [];
      return value.split(',')
        .map(term => term.trim().toLowerCase())
        .filter(term => term.length > 0);
    }

    function splitSearchText(text, search) {
      const source = typeof text === 'string' ? text : String(text ?? '');
      const term = typeof search === 'string' ? search.trim() : '';
      if (term === '') return [{ text: source, hit: false }];
      const lowerSource = source.toLowerCase();
      const lowerTerm = term.toLowerCase();
      const parts = [];
      let start = 0;
      let index = lowerSource.indexOf(lowerTerm);
      while (index >= 0) {
        if (index > start) parts.push({ text: source.slice(start, index), hit: false });
        parts.push({ text: source.slice(index, index + term.length), hit: true });
        start = index + term.length;
        index = lowerSource.indexOf(lowerTerm, start);
      }
      if (start < source.length) parts.push({ text: source.slice(start), hit: false });
      return parts;
    }

    function filterLogLines(lines, options = {}) {
      if (!Array.isArray(lines)) return [];
      const levels = new Set(
        (Array.isArray(options.levelFilter) ? options.levelFilter : [])
          .map(normalizeLevel)
          .filter(level => level !== null),
      );
      const levelActive = levels.size > 0 && levels.size < ESP_LEVELS.length;
      const tagFilter = typeof options.tagFilter === 'string' ? options.tagFilter.trim().toLowerCase() : '';
      const tagMode = options.tagMode === 'exact' ? 'exact' : 'prefix';
      const includeTerms = splitFilterTerms(options.includeFilter);
      const excludeTerms = splitFilterTerms(options.excludeFilter);
      const needsText = includeTerms.length > 0 || excludeTerms.length > 0;

      return lines.filter(line => {
        const raw = typeof line?.text === 'string' ? line.text : String(line?.text ?? '');
        if (needsText) {
          const lower = plainText(raw).toLowerCase();
          if (includeTerms.some(term => !lower.includes(term))) return false;
          if (excludeTerms.some(term => lower.includes(term))) return false;
        }
        if (!levelActive && tagFilter === '') return true;
        const parsed = parseEspLogLine(raw);
        if (!parsed.parsed) return false;
        if (levelActive && !levels.has(parsed.level)) return false;
        if (tagFilter !== '') {
          const candidate = parsed.tag.toLowerCase();
          if (tagMode === 'exact' ? candidate !== tagFilter : !candidate.startsWith(tagFilter)) return false;
        }
        return true;
      });
    }

    function errorMessage(error) {
      if (error && typeof error === 'object' && typeof error.message === 'string') return error.message;
      return String(error ?? 'unknown error');
    }

    function defaultSettingsStorage() {
      try {
        return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
      } catch {
        return null;
      }
    }

    function settingsFieldError(field, message, value) {
      const error = { field, message };
      if (arguments.length >= 3) error.value = value;
      return Object.freeze(error);
    }

    function settingsFailure(code, message, fields) {
      const error = { code, message };
      if (Array.isArray(fields) && fields.length > 0) error.fields = Object.freeze(fields);
      return { ok: false, error };
    }

    function settingsFieldErrorReason(key, value) {
      switch (key) {
        case 'defaultBaudRate':
          return Number.isInteger(value) && value > 0 ? null : 'must be a positive integer';
        case 'maxLines':
          return Number.isInteger(value) && value >= 1000 && value <= 1000000
            ? null
            : 'must be an integer between 1000 and 1000000';
        case 'maxBytes':
          return Number.isInteger(value) && value >= 1048576 && value <= 268435456
            ? null
            : 'must be an integer between 1048576 and 268435456 bytes';
        case 'autoReconnect':
        case 'defaultRawMode':
        case 'autoScroll':
          return typeof value === 'boolean' ? null : 'must be a boolean';
        case 'sendMode':
          return value === 'composer' || value === 'cli'
            ? null
            : 'must be composer or cli';
        case 'lastPortStableId':
          return value === null || (typeof value === 'string' && value.trim() !== '')
            ? null
            : 'must be a non-empty string or null';
        case 'lastBaudRate':
          return value === null || (Number.isInteger(value) && value > 0)
            ? null
            : 'must be a positive integer or null';
        default:
          return null;
      }
    }

    function normalizeSettingsValue(key, value) {
      if (key === 'lastPortStableId') {
        if (typeof value !== 'string') return value;
        const trimmed = value.trim();
        return trimmed === '' ? null : trimmed;
      }
      return value;
    }

    /** Pure persisted settings store; injectable storage keeps it testable. */
    class SerialLogSettingsStore {
      #storage;
      #settings = SETTINGS_DEFAULTS;
      #errors = EMPTY_LINES;

      constructor(storage = defaultSettingsStorage()) {
        this.#storage = storage ?? null;
      }

      get = () => this.#settings;

      getSettings = () => this.#settings;

      getErrors = () => this.#errors;

      get errors() {
        return this.#errors;
      }

      loadSettings = () => this.load();

      #commit(settings, errors) {
        const value = { ...settings };
        Object.defineProperty(value, 'errors', {
          value: Object.freeze([...errors]),
          enumerable: false,
          configurable: false,
        });
        this.#settings = Object.freeze(value);
        this.#errors = Object.freeze([...errors]);
        return this.#settings;
      }

      load = () => {
        const defaults = { ...SETTINGS_DEFAULTS };
        const errors = [];
        const storage = this.#storage;
        if (storage === null || typeof storage.getItem !== 'function') {
          return this.#commit(defaults, errors);
        }

        let raw;
        try {
          raw = storage.getItem(SETTINGS_STORAGE_KEY);
        } catch (error) {
          errors.push(settingsFieldError('storage', errorMessage(error)));
          return this.#commit(defaults, errors);
        }
        if (raw === null || raw === undefined || raw === '') {
          return this.#commit(defaults, errors);
        }

        let parsed;
        try {
          parsed = JSON.parse(raw);
        } catch (error) {
          errors.push(settingsFieldError('root', `stored JSON could not be parsed: ${errorMessage(error)}`));
          return this.#commit(defaults, errors);
        }
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
          errors.push(settingsFieldError('root', 'stored settings must be a JSON object'));
          return this.#commit(defaults, errors);
        }

        const next = { ...SETTINGS_DEFAULTS };
        for (const key of SETTINGS_KEYS) {
          if (!Object.prototype.hasOwnProperty.call(parsed, key)) continue;
          const value = parsed[key];
          const reason = settingsFieldErrorReason(key, value);
          if (reason !== null) {
            errors.push(settingsFieldError(key, reason, value));
            continue;
          }
          next[key] = normalizeSettingsValue(key, value);
        }
        return this.#commit(next, errors);
      };

      save = (patch) => {
        if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) {
          return settingsFailure('serialLog/settings-invalid', 'settings patch must be an object');
        }
        const next = { ...this.#settings };
        const errors = [];
        for (const key of SETTINGS_KEYS) {
          if (!Object.prototype.hasOwnProperty.call(patch, key)) continue;
          const value = patch[key];
          const reason = settingsFieldErrorReason(key, value);
          if (reason !== null) {
            errors.push(settingsFieldError(key, reason, value));
            continue;
          }
          next[key] = normalizeSettingsValue(key, value);
        }
        if (errors.length > 0) {
          return settingsFailure(
            'serialLog/settings-invalid',
            `Invalid settings: ${errors.map(error => `${error.field}: ${error.message}`).join('; ')}`,
            errors,
          );
        }
        const storage = this.#storage;
        if (storage === null || typeof storage.setItem !== 'function') {
          return settingsFailure('serialLog/settings-storage-unavailable', 'localStorage is unavailable');
        }
        try {
          storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
        } catch (error) {
          return settingsFailure('serialLog/settings-write-failed', errorMessage(error));
        }
        this.#settings = Object.freeze(next);
        this.#errors = EMPTY_LINES;
        return { ok: true, value: this.#commit(next, []) };
      };

      saveSettings = (patch) => this.save(patch);
    }

    SerialLogSettingsStore.KEY = SETTINGS_STORAGE_KEY;
    SerialLogSettingsStore.STORAGE_KEY = SETTINGS_STORAGE_KEY;
    SerialLogSettingsStore.DEFAULTS = SETTINGS_DEFAULTS;
    SerialLogSettingsStore.DEFAULT_SETTINGS = SETTINGS_DEFAULTS;

    /** Pure port-list state store; the panel owns one instance. */
    class PortListModel {
      #request = null;
      #controller = null;
      #requestId = 0;
      #disposed = false;
      #listeners = new Set();
      #snapshot = EMPTY_SNAPSHOT;
      #loadPorts;
      #now;

      constructor(loadPorts, now = () => Date.now()) {
        if (typeof loadPorts !== 'function') throw new TypeError('PortListModel needs a load function');
        this.#loadPorts = loadPorts;
        this.#now = now;
      }

      getSnapshot = () => this.#snapshot;

      subscribe = (listener) => {
        if (this.#disposed || typeof listener !== 'function') return () => {};
        this.#listeners.add(listener);
        if (this.#snapshot.status === 'idle') void this.refresh();
        return () => {
          this.#listeners.delete(listener);
        };
      };

      refresh = () => {
        if (this.#disposed) return Promise.resolve();
        if (this.#request !== null) return this.#request;

        const requestId = this.#requestId + 1;
        this.#requestId = requestId;
        const controller = new AbortController();
        this.#controller = controller;

        let resolveRequest;
        let rejectRequest;
        const request = new Promise((resolve, reject) => {
          resolveRequest = resolve;
          rejectRequest = reject;
        });
        this.#request = request;
        request.then(
          () => {
            if (this.#request === request && this.#requestId === requestId) {
              this.#request = null;
              this.#controller = null;
            }
          },
          () => {
            if (this.#request === request && this.#requestId === requestId) {
              this.#request = null;
              this.#controller = null;
            }
          },
        );

        this.#publish({ ...this.#snapshot, status: 'loading', error: null });
        this.#load(requestId, controller).then(resolveRequest, rejectRequest);
        return request;
      };

      select = (stableId) => {
        if (this.#disposed) return;
        let next = null;
        if (typeof stableId === 'string' && stableId !== '') {
          next = this.#snapshot.ports.some(port => port.stableId === stableId)
            ? stableId
            : this.#snapshot.selectedStableId;
        }
        if (next === this.#snapshot.selectedStableId) return;
        this.#publish({ ...this.#snapshot, selectedStableId: next });
      };

      dispose = () => {
        if (this.#disposed) return;
        this.#disposed = true;
        this.#requestId += 1;
        this.#controller?.abort();
        this.#controller = null;
        this.#request = null;
        this.#listeners.clear();
      };

      async #load(requestId, controller) {
        try {
          const result = await this.#loadPorts(controller.signal);
          if (this.#disposed || requestId !== this.#requestId) return;
          if (result === null || typeof result !== 'object' || result.ok !== true) {
            this.#publish({ ...this.#snapshot, status: 'error', error: errorFromResult(result) });
            return;
          }
          const ports = normalizePorts(result.value);
          if (ports === null) {
            this.#publish({
              ...this.#snapshot,
              status: 'error',
              error: normalizeError({ code: 'serialLog/invalid-response' }, 'serialLog/invalid-response'),
            });
            return;
          }
          const selectedStableId = this.#snapshot.selectedStableId !== null
            && ports.some(port => port.stableId === this.#snapshot.selectedStableId)
            ? this.#snapshot.selectedStableId
            : null;
          this.#publish({
            status: 'ready',
            ports,
            error: null,
            selectedStableId,
            lastUpdated: this.#now(),
          });
        } catch (error) {
          if (this.#disposed || requestId !== this.#requestId || controller.signal.aborted) return;
          this.#publish({ ...this.#snapshot, status: 'error', error: errorFromThrow(error) });
        }
      }

      #publish(snapshot) {
        if (this.#disposed) return;
        this.#snapshot = Object.freeze(snapshot);
        for (const listener of [...this.#listeners]) {
          try {
            listener();
          } catch {
            // A bad subscriber must not break the next refresh.
          }
        }
      }
    }


const LAYOUTS = Object.freeze(['single', 'split-v', 'split-h']);
    const SEND_MODES = Object.freeze(['composer', 'cli']);
    const SESSION_STATES = Object.freeze([
      'idle',
      'connecting',
      'connected',
      'reconnecting',
      'waiting-device',
      'ambiguous',
      'flashing',
      'resuming',
      'disconnecting',
      'disconnected',
      'error',
    ]);
    const SESSION_STATE_SET = new Set(SESSION_STATES);
    // Offline-but-alive states are non-terminal: the Host keeps the session, so
    // the tab, pane, logs, filters and selection must survive them.
    const ACTIVE_SESSION_STATES = new Set([
      'connecting',
      'connected',
      'reconnecting',
      'waiting-device',
      'ambiguous',
      'flashing',
      'resuming',
      'disconnecting',
    ]);
    const PRESENCE_POLICIES = Object.freeze(['strict', 'intermittent']);
    const DEFAULT_PRESENCE_POLICY = 'strict';
    const PRESENCE_STATES = Object.freeze(['waiting-device', 'ambiguous']);
    const PRESENCE_STATE_SET = new Set(PRESENCE_STATES);
    const DEFAULT_RECONNECT_DELAYS_MS = Object.freeze([250, 500, 1000, 2000, 5000, 10000]);
    const ABSENCE_TIMEOUT_CHOICES_MS = Object.freeze([0, 300000, 1800000]);
    const PRESENCE_RESTORED_BADGE_MS = 120000;
    const DRAFT_CARD_PREFIX = 'port:';
    const SSH_DRAFT_CARD_ID = 'ssh-draft';
    const DEFAULT_CHARSET = 'UTF-8';
    const LINE_ENDINGS = Object.freeze({ CRLF: '\r\n', LF: '\n', CR: '\r', none: '' });
    const COPY_TTL_MS = 2500;

    function normalizeSessionState(value) {
      if (typeof value !== 'string') return null;
      const state = value.trim();
      if (state === 'open' || state === 'ready') return 'connected';
      if (state === 'closed') return 'disconnected';
      if (state === 'failed') return 'error';
      return SESSION_STATE_SET.has(state) ? state : null;
    }

    function normalizePresencePolicy(value) {
      if (value === 'intermittent') return 'intermittent';
      if (value === 'strict') return 'strict';
      return null;
    }

    function presenceTimestamp(value) {
      const date = hostTimeDate(value);
      return date === null ? null : date.getTime();
    }

    function presenceAttempt(value) {
      if (value === null || value === undefined || value === '') return null;
      const number = Number(value);
      if (!Number.isFinite(number) || number < 0) return null;
      return Math.floor(number);
    }

    function isPresenceState(state) {
      return PRESENCE_STATE_SET.has(state);
    }

    function isWriteBlockedState(state) {
      return isPresenceState(state) || state === 'reconnecting';
    }

    function normalizeSessionInfo(value) {
      if (value === null || typeof value !== 'object') return null;
      const id = textValue(value.id);
      if (id === '') return null;
      if (value.transport === 'ssh') {
        const host = textValue(value.host);
        const user = textValue(value.user);
        if (host === '' || user === '') return null;
        const port = Number.isInteger(value.port) && value.port >= 1 && value.port <= 65535
          ? value.port
          : 22;
        return Object.freeze({
          transport: 'ssh',
          id,
          host,
          user,
          port,
          label: textValue(value.label) || `${user}@${host}`,
          identityFile: textValue(value.identityFile),
          state: normalizeSessionState(value.state),
        });
      }
      const baudRate = Number.isInteger(value.baudRate) && value.baudRate > 0
        ? value.baudRate
        : DEFAULT_BAUD_RATE;
      return Object.freeze({
        transport: 'serial',
        id,
        path: textValue(value.path),
        baudRate,
        kind: value.kind === 'native' || value.kind === 'bridge' ? value.kind : 'unknown',
        stableId: textValue(value.stableId),
        presencePolicy: normalizePresencePolicy(value.presencePolicy),
        lastSeen: presenceTimestamp(value.lastSeen),
        offlineSince: presenceTimestamp(value.offlineSince),
        reconnectAttempt: presenceAttempt(value.reconnectAttempt),
        state: normalizeSessionState(value.state),
        external: value.external === true,
      });
    }

    function sessionInfoOf(record) {
      if (record === null || record === undefined) return null;
      if (record.transport === 'ssh') {
        return Object.freeze({
          transport: 'ssh',
          id: record.id,
          host: record.host,
          user: record.user,
          port: record.port,
          label: record.label,
          state: record.state,
        });
      }
      return Object.freeze({
        transport: 'serial',
        id: record.id,
        path: record.path,
        baudRate: record.baudRate,
        kind: record.kind,
        stableId: record.stableId,
        presencePolicy: record.presencePolicy ?? DEFAULT_PRESENCE_POLICY,
        lastSeen: record.lastSeen ?? null,
        offlineSince: record.offlineSince ?? null,
        reconnectAttempt: record.reconnectAttempt ?? null,
        state: record.state,
      });
    }

    function draftSendState() {
      return Object.freeze({
        text: '',
        mode: 'text',
        lineEnding: 'CRLF',
        encoding: DEFAULT_CHARSET,
        charset: DEFAULT_CHARSET,
        status: '',
        error: '',
        bytesWritten: null,
      });
    }

    function sessionFilterCount(record) {
      if (record === null || record === undefined) return 0;
      let count = 0;
      if (record.levelFilter.size > 0 && record.levelFilter.size < ESP_LEVELS.length) count += 1;
      if (record.tagFilter !== '') count += 1;
      if (splitFilterTerms(record.includeFilter).length > 0) count += 1;
      if (splitFilterTerms(record.excludeFilter).length > 0) count += 1;
      return count;
    }

    function approvalCountdown(value) {
      const expiry = approvalExpiryMs(value);
      if (expiry === null) return { seconds: null, expired: false };
      const remaining = expiry - Date.now();
      return { seconds: Math.max(0, Math.ceil(remaining / 1000)), expired: remaining <= 0 };
    }

    function tagKeyForState(state) {
      switch (state) {
        case 'connected':
          return 'stateConnected';
        case 'connecting':
          return 'stateConnecting';
        case 'reconnecting':
          return 'stateReconnecting';
        case 'waiting-device':
          return 'stateWaitingDevice';
        case 'ambiguous':
          return 'stateAmbiguous';
        case 'flashing':
          return 'stateFlashing';
        case 'resuming':
          return 'stateResuming';
        case 'disconnecting':
          return 'stateDisconnecting';
        case 'disconnected':
          return 'stateDisconnected';
        case 'error':
          return 'stateError';
        default:
          return 'stateIdle';
      }
    }

    /** Multi-session serial workbench store; every pane owns its own view state. */
    class SerialLogModel {
      #portModel;
      #openSession;
      #closeSession;
      #writeSession = null;
      #sshOpen = null;
      #openWebSocket;
      #listSessions = null;
      #getCurrentSession = null;
      #resolveApprovalRpc = null;
      #settingsStore;
      #settings = SETTINGS_DEFAULTS;
      #settingsDraft = SETTINGS_DEFAULTS;
      #settingsStatus = Object.freeze({ type: 'idle', message: '' });
      #settingsError = '';
      #settingsLoadErrors = EMPTY_LINES;
      #disposed = false;
      #listeners = new Set();
      #snapshot = EMPTY_SERIAL_SNAPSHOT;
      #portUnsubscribe = null;
      #listRequest = null;
      #listController = null;
      #sessions = new Map();
      #drafts = new Map();
      #draftStates = new Map();
      #opening = new Map();
      #closing = new Map();
      #openControllers = new Map();
      #closeControllers = new Map();
      #tabs = [];
      #closedTabIds = new Set();
      #activeSessionId = null;
      #activeCardId = null;
      #expandedCardId = null;
      #expandedTouched = false;
      #layout = 'single';
      #splitSessionId = null;
      #sendMode = 'composer';
      #railCollapsed = false;
      #settingsOpen = false;
      #filterSessionId = null;
      #sessionListAvailable = null;
      #sshFormOpen = false;
      #sshForm = SSH_LOGIN_DRAFT;
      #sshStatus = 'idle';
      #sshError = null;
      #sshAvailable = null;
      #sshController = null;
      #lineSeq = 1_000_000;
      #pollTimer = null;
      #presenceTimer = null;
      #now;

      constructor(options = {}) {
        const portModel = options.portModel;
        if (!portModel
          || typeof portModel.getSnapshot !== 'function'
          || typeof portModel.subscribe !== 'function') {
          throw new TypeError('SerialLogModel needs a port model');
        }
        if (typeof options.openSession !== 'function'
          || typeof options.closeSession !== 'function'
          || typeof options.openWebSocket !== 'function') {
          throw new TypeError('SerialLogModel needs session and stream callbacks');
        }
        this.#portModel = portModel;
        this.#openSession = options.openSession;
        this.#closeSession = options.closeSession;
        this.#openWebSocket = options.openWebSocket;
        this.#writeSession = typeof options.writeSession === 'function' ? options.writeSession : null;
        this.#sshOpen = typeof options.sshOpen === 'function'
          ? options.sshOpen
          : (typeof options.openSsh === 'function' ? options.openSsh : null);
        this.#listSessions = typeof options.listSessions === 'function' ? options.listSessions : null;
        this.#getCurrentSession = typeof options.getCurrentSession === 'function' ? options.getCurrentSession : null;
        this.#resolveApprovalRpc = typeof options.resolveApproval === 'function' ? options.resolveApproval : null;
        this.#now = typeof options.now === 'function' ? options.now : Date.now;
        this.#settingsStore = options.settingsStore ?? new SerialLogSettingsStore(null);
        if (!this.#settingsStore || typeof this.#settingsStore.get !== 'function') {
          throw new TypeError('SerialLogModel needs a settings store');
        }
        if (typeof this.#settingsStore.load === 'function') this.#settingsStore.load();
        const stored = this.#settingsStore.get() || {};
        const settings = Object.freeze({
          ...SETTINGS_DEFAULTS,
          ...stored,
          sendMode: stored.sendMode === 'cli' ? 'cli' : 'composer',
          autoScroll: stored.autoScroll !== false,
        });
        this.#settings = settings;
        this.#settingsDraft = Object.freeze({ ...settings });
        const loadErrors = typeof this.#settingsStore.getErrors === 'function'
          ? this.#settingsStore.getErrors()
          : EMPTY_LINES;
        this.#settingsLoadErrors = Array.isArray(loadErrors) ? loadErrors : EMPTY_LINES;
        this.#sendMode = settings.sendMode;
        this.#snapshot = Object.freeze(this.#buildSnapshot());
      }

      getSnapshot = () => this.#snapshot;

      subscribe = (listener) => {
        if (this.#disposed || typeof listener !== 'function') return () => {};
        const first = this.#listeners.size === 0;
        this.#listeners.add(listener);
        if (first) {
          this.#portUnsubscribe = this.#portModel.subscribe(() => {
            this.#syncPortDrafts();
            this.#ensureExpanded();
            this.#publish();
          });
          this.#syncPortDrafts();
          this.#ensureExpanded();
          if (this.#portModel.getSnapshot().status === 'idle') void this.#portModel.refresh();
          if (this.#listSessions !== null || this.#getCurrentSession !== null) void this.refreshSessions();
          this.#startSessionPolling();
          this.#startPresenceTicker();
          this.#publish();
        }
        return () => {
          this.#listeners.delete(listener);
          if (this.#listeners.size === 0) {
            this.#stopSessionPolling();
            this.#stopPresenceTicker();
            if (this.#portUnsubscribe !== null) {
              this.#portUnsubscribe();
              this.#portUnsubscribe = null;
            }
          }
        };
      };

      refreshPorts = async () => {
        if (this.#disposed) return;
        await this.#portModel.refresh();
        if (this.#disposed) return;
        this.#syncPortDrafts();
        this.#ensureExpanded();
        this.#publish();
      };

      refreshSessions = () => {
        if (this.#disposed) return Promise.resolve(null);
        if (this.#listRequest !== null) return this.#listRequest;
        if (this.#listSessions === null && this.#getCurrentSession === null) {
          return Promise.resolve(null);
        }
        this.#syncPortDrafts();
        this.#ensureExpanded();
        const controller = new AbortController();
        this.#listController = controller;
        const request = (async () => {
          try {
            let result = null;
            if (this.#listSessions !== null) {
              try {
                result = await Promise.resolve().then(() => this.#listSessions(controller.signal));
              } catch (error) {
                result = { ok: false, error: errorFromThrow(error) };
              }
            }
            if (result !== null && result.ok === true) {
              this.#sessionListAvailable = true;
              const value = result.value ?? {};
              const sessions = Array.isArray(value.sessions)
                ? value.sessions
                : (value.session === null || value.session === undefined ? [] : [value.session]);
              let adopted = false;
              const serverIds = new Set();
              for (const raw of sessions) {
                if (raw !== null && typeof raw === 'object' && raw.transport === 'ssh') {
                  this.#sshAvailable = true;
                }
                const info = normalizeSessionInfo(raw);
                if (info !== null) serverIds.add(info.id);
                if (this.#adopt(raw, { external: true, activateOnFirst: true }) !== null) adopted = true;
              }
              // session/list is authoritative. Remove records that the Host no
              // longer reports, otherwise AI-closed / externally-closed
              // sessions and repeated opens of the same COM port accumulate in
              // the rail and tab strip for the life of the panel.
              this.#reconcileSessions(serverIds);
              if (adopted) this.#ensureExpanded();
              this.#publish();
              return result;
            }

            const code = result && result.error && typeof result.error.code === 'string'
              ? result.error.code
              : '';
            if (this.#listSessions !== null
              && (code === '' || /unknown|unsupported|not-impl|unavailable|not-found/i.test(code))) {
              this.#sessionListAvailable = false;
            }
            let currentResult = null;
            if (this.#getCurrentSession !== null) {
              try {
                currentResult = await Promise.resolve().then(() => this.#getCurrentSession(controller.signal));
              } catch (error) {
                currentResult = { ok: false, error: errorFromThrow(error) };
              }
            }
            if (currentResult !== null && currentResult.ok === true) {
              const value = currentResult.value ?? {};
              const raw = value.session === undefined ? value.activeSession : value.session;
              if (raw !== null && raw !== undefined) {
                this.#adopt(raw, { external: true, activateOnFirst: true });
                this.#ensureExpanded();
              }
              this.#publish();
              return currentResult;
            }
            this.#publish();
            return result ?? currentResult;
          } finally {
            if (this.#listController === controller) this.#listController = null;
            if (this.#listRequest === request) this.#listRequest = null;
          }
        })();
        this.#listRequest = request;
        return request;
      };

      getCurrentSession = (signal) => (this.#getCurrentSession === null
        ? Promise.resolve(null)
        : this.#getCurrentSession(signal));

      attachSession = (info) => {
        if (this.#disposed) return false;
        const raw = info && typeof info === 'object'
          ? (Object.prototype.hasOwnProperty.call(info, 'session')
            ? info.session
            : (Object.prototype.hasOwnProperty.call(info, 'activeSession') ? info.activeSession : info))
          : info;
        const normalized = normalizeSessionInfo(raw);
        if (normalized === null) return false;
        const record = this.#adopt({ ...normalized, external: true }, {
          external: true,
          tab: true,
          activate: true,
        });
        if (record === null) return false;
        if (info && typeof info === 'object'
          && Object.prototype.hasOwnProperty.call(info, 'pendingApproval')) {
          this.#setPendingApproval(record, info.pendingApproval);
        }
        this.#publish();
        return true;
      };

      pollCurrentSession = () => this.refreshSessions();

      #startSessionPolling() {
        if (this.#disposed || typeof setInterval !== 'function') return;
        if (this.#listSessions === null && this.#getCurrentSession === null) return;
        if (this.#pollTimer !== null) return;
        this.#pollTimer = setInterval(() => {
          if (this.#disposed || this.#listeners.size === 0) return;
          void this.refreshSessions();
        }, 2000);
        this.#pollTimer.unref?.();
      }

      #stopSessionPolling() {
        if (this.#pollTimer !== null && typeof clearInterval === 'function') {
          clearInterval(this.#pollTimer);
        }
        this.#pollTimer = null;
      }

      #startPresenceTicker() {
        if (this.#disposed || typeof setInterval !== 'function') return;
        if (this.#presenceTimer !== null) return;
        this.#presenceTimer = setInterval(() => {
          if (this.#disposed || this.#listeners.size === 0) return;
          let offline = false;
          for (const record of this.#sessions.values()) {
            if (isPresenceState(record.state) || record.state === 'reconnecting') {
              offline = true;
              break;
            }
          }
          if (offline) this.#publish();
        }, 1000);
        this.#presenceTimer.unref?.();
      }

      #stopPresenceTicker() {
        if (this.#presenceTimer !== null && typeof clearInterval === 'function') {
          clearInterval(this.#presenceTimer);
        }
        this.#presenceTimer = null;
      }

      #reconcileSessions(serverIds) {
        if (!(serverIds instanceof Set)) return;
        for (const record of [...this.#sessions.values()]) {
          if (serverIds.has(record.id)) continue;
          // A local open RPC can be in flight while the list poll runs; keep
          // its transient record until the next authoritative list.
          if (record.state === 'connecting') continue;
          this.#removeSession(record);
        }
      }

      #adopt(raw, options = {}) {
        const info = normalizeSessionInfo(raw);
        if (info === null) return null;
        const external = options.external === true;
        let record = this.#sessions.get(info.id) ?? null;
        if (record === null) {
          record = this.#createRecord(info, external);
          this.#sessions.set(record.id, record);
        } else {
          this.#mergeRecordInfo(record, info);
        }
        if (options.tab !== false
          && !this.#tabs.includes(record.id)
          && !this.#closedTabIds.has(record.id)) {
          this.#tabs.push(record.id);
        }
        if (options.activate === true
          || (options.activateOnFirst === true && this.#activeSessionId === null)) {
          this.#activeSessionId = record.id;
          this.#activeCardId = record.id;
          this.#expandedCardId = record.id;
          this.#expandedTouched = true;
        }
        if (this.#expandedCardId === null) this.#expandedCardId = record.id;
        this.#recomputeSplit();
        if (record.socket === null) this.#openSocket(record);
        return record;
      }

      #createRecord(info, external) {
        const maxLines = Number.isInteger(this.#settings.maxLines)
          ? this.#settings.maxLines
          : SETTINGS_DEFAULTS.maxLines;
        const transport = info.transport === 'ssh' ? 'ssh' : 'serial';
        const state = info.state ?? 'connected';
        return {
          id: info.id,
          transport,
          path: transport === 'ssh' ? '' : info.path,
          baudRate: info.baudRate,
          kind: transport === 'ssh' ? 'ssh' : info.kind,
          stableId: transport === 'ssh' ? '' : info.stableId,
          host: transport === 'ssh' ? info.host : '',
          user: transport === 'ssh' ? info.user : '',
          port: transport === 'ssh' ? info.port : 0,
          label: transport === 'ssh' ? info.label : '',
          identityFile: transport === 'ssh' ? info.identityFile ?? '' : '',
          presencePolicy: info.presencePolicy ?? DEFAULT_PRESENCE_POLICY,
          lastSeen: info.lastSeen ?? null,
          offlineSince: info.offlineSince ?? (isPresenceState(state) ? this.#now() : null),
          reconnectAttempt: info.reconnectAttempt ?? null,
          restoredAt: null,
          restoredFromPath: '',
          state,
          statusMessage: '',
          error: null,
          external,
          socket: null,
          lines: EMPTY_LINES,
          pendingLineCount: 0,
          paused: false,
          autoScroll: this.#settings.autoScroll !== false,
          droppedLines: 0,
          bytesPerSecond: 0,
          linesPerSecond: 0,
          rawMode: this.#settings.defaultRawMode === true,
          levelFilter: new Set(),
          tagFilter: '',
          tagMode: 'prefix',
          includeFilter: '',
          excludeFilter: '',
          search: '',
          selected: new Set(),
          copyStatus: '',
          copyTimer: null,
          pendingApproval: null,
          approvalError: '',
          approvalResolving: false,
          approvalExpired: false,
          approvalSecondsRemaining: null,
          approvalTimer: null,
          approvalController: null,
          sendDraft: draftSendState(),
          sendStatus: '',
          sendError: '',
          searchOpen: false,
          filtersOpen: false,
          dataBits: 8,
          parity: 'none',
          stopBits: 1,
          flow: 'none',
          rts: false,
          dtr: false,
          autoReconnect: this.#settings.autoReconnect !== false,
          maxLines,
        };
      }

      #mergeRecordInfo(record, info) {
        if (info.transport === 'ssh' && record.transport === 'ssh') {
          if (info.host !== '') record.host = info.host;
          if (info.user !== '') record.user = info.user;
          if (Number.isInteger(info.port) && info.port > 0) record.port = info.port;
          if (info.label !== '') record.label = info.label;
          if (info.identityFile !== '') record.identityFile = info.identityFile;
          if (info.state !== null) record.state = info.state;
          return;
        }
        if (record.transport === 'ssh') return;
        const previousState = record.state;
        const previousPath = record.path;
        if (info.path !== '') record.path = info.path;
        if (Number.isInteger(info.baudRate) && info.baudRate > 0) record.baudRate = info.baudRate;
        if (info.kind !== 'unknown') record.kind = info.kind;
        if (info.stableId !== '') record.stableId = info.stableId;
        // Presence fields are only replaced when the Host actually reports them,
        // so a sparse session/list poll never erases a reconnect attempt, the
        // offline window or the policy chosen when the session was opened.
        if (info.presencePolicy !== null) record.presencePolicy = info.presencePolicy;
        if (info.lastSeen !== null) {
          record.lastSeen = record.lastSeen === null ? info.lastSeen : Math.max(record.lastSeen, info.lastSeen);
        }
        if (info.offlineSince !== null) {
          record.offlineSince = record.offlineSince === null
            ? info.offlineSince
            : Math.min(record.offlineSince, info.offlineSince);
        }
        if (info.reconnectAttempt !== null) {
          // Live stream frames can be ahead of a poll; never roll the attempt
          // counter back while the device is still expected to be offline.
          record.reconnectAttempt = isPresenceState(record.state) && record.reconnectAttempt !== null
            ? Math.max(record.reconnectAttempt, info.reconnectAttempt)
            : info.reconnectAttempt;
        }
        if (info.state !== null) {
          record.state = info.state;
          if (isPresenceState(info.state)) {
            if (record.offlineSince === null) record.offlineSince = this.#now();
            if (!isPresenceState(previousState)) record.error = null;
          } else if (info.state === 'connected') {
            record.offlineSince = null;
            if (isPresenceState(previousState)) {
              record.restoredAt = this.#now();
              record.restoredFromPath = previousPath;
              record.reconnectAttempt = 0;
            }
          }
        }
      }

      #openSocket(record) {
        if (this.#disposed || record === null || record.socket !== null) return;
        let socket;
        try {
          socket = this.#openWebSocket('/serialLog/stream?sessionId=' + encodeURIComponent(record.id));
        } catch (error) {
          record.error = normalizeError({
            code: 'serialLog/stream-open-failed',
            message: errorMessage(error),
          }, 'serialLog/stream-open-failed');
          record.state = 'error';
          return;
        }
        if (!socket
          || typeof socket.addEventListener !== 'function'
          || typeof socket.close !== 'function') {
          record.error = normalizeError({ code: 'serialLog/stream-invalid' }, 'serialLog/stream-invalid');
          record.state = 'error';
          return;
        }
        record.socket = socket;
        socket.addEventListener('open', () => {
          if (this.#disposed || record.socket !== socket) return;
          if (record.state === 'connecting' || record.state === 'idle' || record.state === 'disconnected') {
            record.state = 'connected';
          }
          record.error = null;
          this.#publish();
        });
        socket.addEventListener('message', (event) => {
          if (this.#disposed || record.socket !== socket) return;
          const data = event !== null && typeof event === 'object' ? event.data : event;
          this.#handleFrame(record, socket, data);
        });
        socket.addEventListener('error', () => {
          if (this.#disposed || record.socket !== socket) return;
          record.socket = null;
          try { socket.close(); } catch { /* the carrier may already be closed */ }
          // An intermittent device's stream can fail while it is expected to be
          // asleep; that is not a connection failure, so keep the offline state.
          if (!isPresenceState(record.state)) {
            record.state = 'error';
            record.error = normalizeError({ code: 'serialLog/stream-error' }, 'serialLog/stream-error');
          }
          this.#publish();
        });
        socket.addEventListener('close', () => {
          if (this.#disposed || record.socket !== socket) return;
          record.socket = null;
          if (record.state !== 'disconnecting' && record.state !== 'error' && !isPresenceState(record.state)) {
            record.state = 'disconnected';
            record.statusMessage = '';
            record.error = null;
          }
          this.#publish();
        });
      }

      #handleFrame(record, socket, data) {
        if (this.#disposed || record.socket !== socket) return;
        let frame = data;
        if (typeof data === 'string') {
          try {
            frame = JSON.parse(data);
          } catch {
            record.error = normalizeError({ code: 'serialLog/invalid-frame' }, 'serialLog/invalid-frame');
            this.#publish();
            return;
          }
        }
        if (frame === null || typeof frame !== 'object' || typeof frame.type !== 'string') return;

        if (frame.type === 'snapshot') {
          const info = normalizeSessionInfo(frame.session);
          const previousState = record.state;
          const previousPath = record.path;
          if (info !== null) {
            if (info.transport === 'ssh') {
              record.transport = 'ssh';
              record.host = info.host === '' ? record.host : info.host;
              record.user = info.user === '' ? record.user : info.user;
              record.port = Number.isInteger(info.port) && info.port > 0 ? info.port : record.port;
              record.label = info.label === '' ? record.label : info.label;
              if (info.identityFile !== '') record.identityFile = info.identityFile;
              record.state = info.state ?? record.state;
            } else {
              record.path = info.path === '' ? record.path : info.path;
              record.baudRate = info.baudRate;
              record.kind = info.kind === 'unknown' ? record.kind : info.kind;
              record.stableId = info.stableId === '' ? record.stableId : info.stableId;
              if (info.presencePolicy !== null) record.presencePolicy = info.presencePolicy;
              if (info.lastSeen !== null) record.lastSeen = info.lastSeen;
              if (info.offlineSince !== null) record.offlineSince = info.offlineSince;
              if (info.reconnectAttempt !== null) record.reconnectAttempt = info.reconnectAttempt;
              if (info.state !== null) record.state = info.state;
              if (isPresenceState(record.state)) {
                if (record.offlineSince === null) record.offlineSince = this.#now();
                record.error = null;
              } else if (record.state === 'connected' && isPresenceState(previousState)) {
                record.restoredAt = this.#now();
                record.restoredFromPath = previousPath;
                record.reconnectAttempt = 0;
                record.offlineSince = null;
                record.error = null;
              }
            }
          }
          record.lines = this.#adoptLines(record, normalizeLines(frame.lines), record.selected);
          record.pendingLineCount = record.paused ? record.lines.length : 0;
          const dropped = Number(frame.droppedLines);
          if (Number.isFinite(dropped)) record.droppedLines = Math.max(0, Math.round(dropped));
          if (Object.prototype.hasOwnProperty.call(frame, 'pendingApproval')) {
            this.#setPendingApproval(record, frame.pendingApproval);
          }
          record.error = null;
          this.#publish();
          return;
        }

        if (frame.type === 'data') {
          const incoming = this.#adoptLines(record, normalizeLines(frame.lines));
          if (incoming.length === 0) return;
          record.lines = Object.freeze(capLines([...record.lines, ...incoming]));
          if (record.paused) record.pendingLineCount += incoming.length;
          if (record.state === 'connecting' || record.state === 'idle') record.state = 'connected';
          record.error = null;
          this.#publish();
          return;
        }

        if (frame.type === 'dropped') {
          const count = Number(frame.count);
          const total = Number(frame.total);
          record.droppedLines = Number.isFinite(total)
            ? Math.max(0, Math.round(total))
            : record.droppedLines + (Number.isFinite(count) ? Math.max(0, Math.round(count)) : 0);
          this.#publish();
          return;
        }

        if (frame.type === 'stats') {
          const bytesPerSecond = Number(frame.bytesPerSecond);
          const linesPerSecond = Number(frame.linesPerSecond);
          const droppedLines = Number(frame.droppedLines);
          if (Number.isFinite(bytesPerSecond)) record.bytesPerSecond = Math.max(0, bytesPerSecond);
          if (Number.isFinite(linesPerSecond)) record.linesPerSecond = Math.max(0, linesPerSecond);
          if (Number.isFinite(droppedLines)) record.droppedLines = Math.max(0, Math.round(droppedLines));
          this.#publish();
          return;
        }

        if (frame.type === 'approval') {
          const approval = normalizeApproval(frame);
          if (approval !== null) this.#setPendingApproval(record, approval);
          this.#publish();
          return;
        }

        if (frame.type === 'approval-resolved') {
          const token = textValue(frame.token);
          if (record.pendingApproval !== null
            && (token === '' || record.pendingApproval.token === token)) {
            this.#setPendingApproval(record, null);
            this.#publish();
          }
          return;
        }

        if (frame.type === 'state') {
          const state = normalizeSessionState(frame.state);
          if (state !== null) {
            const previousState = record.state;
            const previousPath = record.path;
            record.state = state;
            record.statusMessage = typeof frame.message === 'string' ? frame.message : '';
            if (typeof frame.path === 'string' && frame.path.trim() !== '') {
              record.path = frame.path.trim();
            }
            const policy = normalizePresencePolicy(frame.presencePolicy);
            if (policy !== null) record.presencePolicy = policy;
            const lastSeen = presenceTimestamp(frame.lastSeen);
            if (lastSeen !== null) record.lastSeen = lastSeen;
            const offlineSince = presenceTimestamp(frame.offlineSince);
            if (offlineSince !== null) record.offlineSince = offlineSince;
            const attempt = presenceAttempt(frame.reconnectAttempt);
            if (attempt !== null) record.reconnectAttempt = attempt;
            if (isPresenceState(state)) {
              if (record.offlineSince === null) record.offlineSince = this.#now();
              record.error = null;
            } else if (state === 'connected' && isPresenceState(previousState)) {
              record.restoredAt = this.#now();
              record.restoredFromPath = previousPath;
              record.reconnectAttempt = 0;
              record.offlineSince = null;
              record.error = null;
            }
            if (state === 'connected' || state === 'connecting') record.error = null;
            if (state === 'error') {
              const code = typeof frame.code === 'string' && frame.code !== ''
                ? frame.code
                : 'serialLog/stream-error';
              record.error = normalizeError({
                code,
                message: typeof frame.message === 'string' ? frame.message : '',
              }, code);
            }
            if (state === 'disconnected') {
              record.pendingLineCount = 0;
              record.error = null;
            }
            this.#publish();
          }
          return;
        }

        if (frame.type === 'event') {
          const event = textValue(frame.event) || textValue(frame.code);
          const line = normalizeLine({
            text: typeof frame.text === 'string' ? frame.text : '',
            hostTime: frame.hostTime === undefined ? this.#now() : frame.hostTime,
            kind: typeof frame.kind === 'string' && frame.kind !== '' ? frame.kind : 'event',
            source: frame.source === 'device' ? 'device' : undefined,
            event,
            fromPath: textValue(frame.fromPath) || textValue(frame.previousPath),
            toPath: textValue(frame.toPath) || textValue(frame.path),
          });
          if (line !== null) {
            record.lines = Object.freeze(capLines([...record.lines, ...this.#adoptLines(record, [line])]));
            if (record.paused) record.pendingLineCount += 1;
            this.#publish();
          }
          return;
        }

        if (frame.type === 'error') {
          const raw = frame.error !== null && typeof frame.error === 'object'
            ? frame.error
            : { code: frame.code, message: frame.message };
          const error = normalizeError(raw, 'serialLog/stream-error');
          if (error.code === 'device/ambiguous') {
            record.state = 'ambiguous';
            record.error = null;
            record.statusMessage = error.message;
            record.reconnectAttempt = record.reconnectAttempt ?? 0;
            if (record.offlineSince === null) record.offlineSince = this.#now();
          } else if (error.code === 'device/offline'
            && (isPresenceState(record.state)
              || (record.presencePolicy === 'intermittent' && record.state !== 'error'))) {
            // Expected absence for an intermittent device: keep (or enter) the
            // non-terminal waiting state and surface only the Host message,
            // never a "connection failed" banner.
            record.statusMessage = error.message;
            record.error = null;
            if (!isPresenceState(record.state)) {
              record.state = 'waiting-device';
              if (record.offlineSince === null) record.offlineSince = this.#now();
            }
          } else {
            record.error = error;
            record.state = 'error';
          }
          this.#publish();
        }
      }

      #adoptLines(record, lines, selected = null) {
        if (!Array.isArray(lines) || lines.length === 0) {
          if (selected !== null) selected.clear();
          return EMPTY_LINES;
        }
        const selectedSignatures = new Set();
        if (selected !== null && selected.size > 0) {
          for (const line of record.lines) {
            if (selected.has(line.id)) selectedSignatures.add(`${line.hostTime}|${line.text}`);
          }
        }
        const adopted = lines.map((line) => {
          const next = { ...line };
          if (line.source === 'flash' || line.source === 'agent' || line.source === 'human' || line.source === 'device') {
            Object.defineProperty(next, 'source', {
              value: line.source,
              enumerable: false,
              configurable: false,
              writable: false,
            });
          }
          Object.defineProperty(next, 'id', {
            value: this.#lineSeq++,
            enumerable: false,
            configurable: false,
            writable: false,
          });
          return Object.freeze(next);
        });
        if (selected !== null) {
          // A reconnect snapshot must not drop the human's row selection.
          selected.clear();
          for (const line of adopted) {
            if (selectedSignatures.has(`${line.hostTime}|${line.text}`)) selected.add(line.id);
          }
        }
        return Object.freeze(adopted);
      }

      openDraft = (cardId) => {
        if (this.#disposed) return Promise.resolve(null);
        const found = this.#findDraftForCard(cardId);
        if (found === null) return Promise.resolve(null);
        return this.#startOpen(found.cardId, found.draft);
      };

      openPort = (portRequest) => {
        if (this.#disposed || portRequest === null || typeof portRequest !== 'object') {
          return Promise.resolve(null);
        }
        const path = textValue(portRequest.path);
        if (path === '') return Promise.resolve(null);
        const requestedStableId = textValue(portRequest.stableId);
        const stableId = requestedStableId || path;
        let draft = this.#drafts.get(stableId) ?? null;
        if (draft === null) {
          draft = this.#makeDraftFromPort(portRequest, stableId);
          this.#drafts.set(stableId, draft);
        }
        const policy = normalizePresencePolicy(portRequest.presencePolicy);
        if (policy !== null) draft.presencePolicy = policy;
        if (policy === 'intermittent'
          && Object.prototype.hasOwnProperty.call(portRequest, 'stableId')
          && requestedStableId === '') {
          // An explicit empty stable ID must fail rather than silently binding
          // an intermittent session to a COM path.
          draft.stableId = '';
        }
        const absence = Number(portRequest.absenceTimeoutMs);
        if (Number.isInteger(absence) && absence >= 0) draft.absenceTimeoutMs = absence;
        const waitForDevice = Number(portRequest.waitForDeviceMs);
        if (Number.isInteger(waitForDevice) && waitForDevice >= 0) draft.waitForDeviceMs = waitForDevice;
        if (Array.isArray(portRequest.reconnectDelaysMs)) {
          const delays = portRequest.reconnectDelaysMs
            .map(value => Number(value))
            .filter(value => Number.isInteger(value) && value > 0);
          if (delays.length > 0) draft.reconnectDelaysMs = delays;
        }
        return this.#startOpen(DRAFT_CARD_PREFIX + stableId, draft);
      };

      openSshLogin = () => {
        if (this.#disposed) return null;
        if (!this.#sshFormOpen) {
          this.#sshStatus = 'idle';
          this.#sshError = null;
        }
        this.#sshFormOpen = true;
        this.#expandedCardId = SSH_DRAFT_CARD_ID;
        this.#expandedTouched = true;
        this.#publish();
        return this.#sshForm;
      };

      closeSshLogin = () => {
        if (this.#disposed) return;
        if (this.#sshController !== null) {
          this.#sshController.abort();
          this.#sshController = null;
        }
        this.#sshFormOpen = false;
        this.#sshStatus = 'idle';
        if (this.#expandedCardId === SSH_DRAFT_CARD_ID) {
          this.#expandedCardId = this.#activeSessionId ?? this.#firstCardId();
          this.#expandedTouched = this.#expandedCardId !== null;
        }
        this.#publish();
      };

      toggleSshLogin = () => {
        if (this.#sshFormOpen && this.#expandedCardId === SSH_DRAFT_CARD_ID) {
          this.closeSshLogin();
          return;
        }
        if (this.#sshFormOpen) {
          this.#expandedCardId = SSH_DRAFT_CARD_ID;
          this.#expandedTouched = true;
          this.#publish();
        } else {
          this.openSshLogin();
        }
      };

      updateSshForm = (patch) => {
        if (this.#disposed || patch === null || typeof patch !== 'object') return;
        const next = { ...this.#sshForm };
        for (const key of ['host', 'user', 'port', 'identityFile']) {
          if (Object.prototype.hasOwnProperty.call(patch, key)) {
            next[key] = typeof patch[key] === 'string' ? patch[key] : String(patch[key] ?? '');
          }
        }
        this.#sshForm = Object.freeze(next);
        if (this.#sshStatus === 'error') {
          this.#sshStatus = 'idle';
          this.#sshError = null;
        }
        this.#publish();
      };

      submitSshLogin = () => {
        if (this.#disposed) {
          return Promise.resolve({ ok: false, error: { code: 'serialLog/disposed', message: 'model is disposed' } });
        }
        const host = textValue(this.#sshForm.host);
        const user = textValue(this.#sshForm.user);
        const rawPort = textValue(this.#sshForm.port);
        const port = rawPort === '' ? NaN : Number(rawPort);
        if (host === '' || user === '') {
          return this.#failSshValidation('host and user are required');
        }
        if (host.length > 255 || host.startsWith('-') || host.includes('@')
          || !/^[A-Za-z0-9._:[\]-]+$/.test(host)) {
          return this.#failSshValidation('invalid host');
        }
        if (user.length > 128 || user.startsWith('-') || !/^[A-Za-z0-9._-]+$/.test(user)) {
          return this.#failSshValidation('invalid user');
        }
        if (!Number.isInteger(port) || port < SSH_PORT_MIN || port > SSH_PORT_MAX) {
          return this.#failSshValidation(`port must be an integer between ${SSH_PORT_MIN} and ${SSH_PORT_MAX}`);
        }
        if (this.#sshOpen === null) {
          const error = normalizeError({
            code: 'serialLog/ssh-unavailable',
            message: 'SSH login endpoint is unavailable',
          }, 'serialLog/ssh-unavailable');
          this.#sshAvailable = false;
          this.#sshStatus = 'error';
          this.#sshError = error;
          this.#expandedCardId = SSH_DRAFT_CARD_ID;
          this.#expandedTouched = true;
          this.#publish();
          return Promise.resolve({ ok: false, error });
        }
        const identityFile = textValue(this.#sshForm.identityFile);
        const payload = { host, user, port };
        if (identityFile !== '') payload.identityFile = identityFile;
        return this.#startSshOpen(payload);
      };

      #failSshValidation(message) {
        const error = normalizeError({ code: 'serialLog/ssh-invalid', message }, 'serialLog/ssh-invalid');
        this.#sshStatus = 'error';
        this.#sshError = error;
        this.#expandedCardId = SSH_DRAFT_CARD_ID;
        this.#expandedTouched = true;
        this.#publish();
        return Promise.resolve({ ok: false, error });
      }

      #normalizeSshError(error) {
        const code = typeof error?.code === 'string' ? error.code : '';
        const message = typeof error?.message === 'string' ? error.message : '';
        if (/^(?:ssh\/validation-failed|serialLog\/ssh-invalid)$/.test(code)) {
          return normalizeError({ code: 'serialLog/ssh-invalid', message }, 'serialLog/ssh-invalid');
        }
        if (/unknown|unsupported|not-impl|unavailable|no-route|method-not-found/i.test(code)) {
          return normalizeError({ code: 'serialLog/ssh-unavailable', message }, 'serialLog/ssh-unavailable');
        }
        return normalizeError({ code: 'serialLog/ssh-open-failed', message }, 'serialLog/ssh-open-failed');
      }

      #startSshOpen(options) {
        if (this.#sshOpen === null) {
          const error = normalizeError({
            code: 'serialLog/ssh-unavailable',
            message: 'SSH login endpoint is unavailable',
          }, 'serialLog/ssh-unavailable');
          this.#sshAvailable = false;
          this.#sshStatus = 'error';
          this.#sshError = error;
          this.#expandedCardId = SSH_DRAFT_CARD_ID;
          this.#expandedTouched = true;
          this.#publish();
          return Promise.resolve({ ok: false, error });
        }
        const controller = new AbortController();
        this.#sshController = controller;
        this.#sshStatus = 'connecting';
        this.#sshError = null;
        this.#expandedCardId = SSH_DRAFT_CARD_ID;
        this.#expandedTouched = true;
        this.#publish();
        const promise = (async () => {
          try {
            const result = await Promise.resolve().then(() => this.#sshOpen(options, controller.signal));
            if (this.#disposed || controller.signal.aborted) return null;
            if (result === null || typeof result !== 'object' || result.ok !== true) {
              const error = this.#normalizeSshError(errorFromResult(result, 'serialLog/ssh-open-failed'));
              this.#sshStatus = 'error';
              this.#sshError = error;
              if (error.code === 'serialLog/ssh-unavailable') this.#sshAvailable = false;
              this.#publish();
              return { ok: false, error };
            }
            const value = result.value ?? {};
            const raw = value.session ?? value;
            const info = normalizeSessionInfo(raw);
            if (info === null || info.transport !== 'ssh') {
              const error = normalizeError({
                code: 'serialLog/ssh-open-failed',
                message: 'ssh/open returned an invalid session',
              }, 'serialLog/ssh-open-failed');
              this.#sshStatus = 'error';
              this.#sshError = error;
              this.#publish();
              return { ok: false, error };
            }
            const record = this.#adopt({
              ...info,
              identityFile: info.identityFile || options.identityFile || '',
              state: 'connected',
            }, { external: false, tab: true, activate: true });
            if (record !== null) {
              record.identityFile = info.identityFile || options.identityFile || '';
              record.state = 'connected';
              record.error = null;
              this.#expandedCardId = record.id;
              this.#expandedTouched = true;
              this.#activeCardId = record.id;
            }
            this.#sshAvailable = true;
            this.#sshStatus = 'idle';
            this.#sshError = null;
            this.#sshFormOpen = false;
            this.#publish();
            return result;
          } catch (error) {
            if (this.#disposed || controller.signal.aborted) return null;
            const normalized = this.#normalizeSshError(errorFromThrow(error));
            this.#sshStatus = 'error';
            this.#sshError = normalized;
            this.#publish();
            return { ok: false, error: normalized };
          } finally {
            if (this.#sshController === controller) this.#sshController = null;
            if (this.#sshStatus === 'connecting') {
              this.#sshStatus = 'idle';
              this.#publish();
            }
          }
        })();
        return promise;
      }

      connectCard = (cardId) => {
        if (this.#disposed) return Promise.resolve(null);
        const id = typeof cardId === 'string' && cardId !== ''
          ? cardId
          : (this.#activeCardId ?? this.#expandedCardId);
        if (id === null) return Promise.resolve(null);
        if (this.#sessions.has(id)) {
          this.activateSession(id);
          return Promise.resolve({ ok: true, value: { session: sessionInfoOf(this.#sessions.get(id)) } });
        }
        return this.openDraft(id);
      };

      connect = (target) => {
        if (this.#disposed) return Promise.resolve();
        const cardId = typeof target === 'string' && target !== ''
          ? target
          : (this.#activeCardId ?? this.#expandedCardId);
        if (cardId === null) {
          this.#publish();
          return Promise.resolve();
        }
        if (this.#sessions.has(cardId)) {
          this.activateSession(cardId);
          return Promise.resolve();
        }
        return this.openDraft(cardId);
      };

      #findDraftForCard(cardId) {
        if (typeof cardId !== 'string' || cardId === '') return null;
        if (cardId.startsWith(DRAFT_CARD_PREFIX)) {
          const stableId = cardId.slice(DRAFT_CARD_PREFIX.length);
          const draft = this.#drafts.get(stableId);
          return draft === undefined ? null : { cardId, draft };
        }
        if (this.#drafts.has(cardId)) {
          return { cardId: DRAFT_CARD_PREFIX + cardId, draft: this.#drafts.get(cardId) };
        }
        for (const draft of this.#drafts.values()) {
          if (draft.path === cardId) {
            return { cardId: DRAFT_CARD_PREFIX + draft.stableId, draft };
          }
        }
        return null;
      }

      #startOpen(cardId, draft) {
        if (this.#opening.has(cardId)) return this.#opening.get(cardId);
        const presencePolicy = normalizePresencePolicy(draft.presencePolicy) ?? DEFAULT_PRESENCE_POLICY;
        if (presencePolicy === 'intermittent' && textValue(draft.stableId) === '') {
          const error = normalizeError({
            code: 'device/stable-id-required',
            message: 'intermittent presence requires a stableId',
          }, 'device/stable-id-required');
          this.#draftStates.set(cardId, { state: 'error', error });
          this.#expandedCardId = cardId;
          this.#expandedTouched = true;
          this.#activeCardId = cardId;
          this.#publish();
          return Promise.resolve({ ok: false, error });
        }
        const controller = new AbortController();
        this.#openControllers.set(cardId, controller);
        this.#draftStates.set(cardId, { state: 'connecting', error: null });
        this.#expandedCardId = cardId;
        this.#expandedTouched = true;
        this.#activeCardId = cardId;
        this.#publish();
        const absenceTimeoutMs = Number.isInteger(draft.absenceTimeoutMs) && draft.absenceTimeoutMs >= 0
          ? draft.absenceTimeoutMs
          : 0;
        const reconnectDelaysMs = Array.isArray(draft.reconnectDelaysMs) && draft.reconnectDelaysMs.length > 0
          ? [...draft.reconnectDelaysMs]
          : [...DEFAULT_RECONNECT_DELAYS_MS];
        const waitForDeviceMs = Number.isInteger(draft.waitForDeviceMs) && draft.waitForDeviceMs >= 0
          ? draft.waitForDeviceMs
          : 0;
        const request = {
          path: draft.path,
          baudRate: draft.baudRate,
          kind: draft.kind,
          stableId: draft.stableId,
          presencePolicy,
          ...presencePolicy === 'intermittent'
            ? {
              absenceTimeoutMs,
              reconnectDelaysMs,
              waitForDeviceMs,
            }
            : {},
          autoReconnect: draft.autoReconnect === true,
          maxLines: this.#settings.maxLines ?? SETTINGS_DEFAULTS.maxLines,
          maxBytes: this.#settings.maxBytes ?? SETTINGS_DEFAULTS.maxBytes,
          dataBits: draft.dataBits,
          parity: draft.parity,
          stopBits: draft.stopBits,
          flow: draft.flow,
          rts: draft.rts === true,
          dtr: draft.dtr === true,
        };
        const promise = (async () => {
          try {
            const result = await Promise.resolve().then(() => this.#openSession(request, controller.signal));
            if (this.#disposed || controller.signal.aborted) return null;
            if (result === null || typeof result !== 'object' || result.ok !== true) {
              const error = errorFromResult(result, 'serialLog/session-open-failed');
              this.#draftStates.set(cardId, { state: 'error', error });
              this.#publish();
              return result ?? { ok: false, error };
            }
            const value = result.value ?? {};
            const raw = value.session ?? value.activeSession ?? value;
            const info = normalizeSessionInfo(raw);
            if (info === null) {
              const error = normalizeError({ code: 'serialLog/invalid-open-response' }, 'serialLog/invalid-open-response');
              this.#draftStates.set(cardId, { state: 'error', error });
              this.#publish();
              return { ok: false, error };
            }
            const adoptedState = info.state ?? 'connected';
            const record = this.#adopt({
              ...info,
              path: info.path === '' ? draft.path : info.path,
              baudRate: Number.isInteger(info.baudRate) ? info.baudRate : draft.baudRate,
              stableId: info.stableId === '' ? draft.stableId : info.stableId,
              presencePolicy,
              state: adoptedState,
            }, { external: false, tab: true, activate: true });
            if (record !== null) {
              record.dataBits = draft.dataBits;
              record.parity = draft.parity;
              record.stopBits = draft.stopBits;
              record.flow = draft.flow;
              record.rts = draft.rts === true;
              record.dtr = draft.dtr === true;
              record.autoReconnect = draft.autoReconnect === true;
              record.presencePolicy = presencePolicy;
              record.absenceTimeoutMs = absenceTimeoutMs;
              record.reconnectDelaysMs = reconnectDelaysMs;
              record.waitForDeviceMs = waitForDeviceMs;
              record.state = adoptedState;
              record.lastSeen = info.lastSeen ?? record.lastSeen ?? null;
              record.offlineSince = info.offlineSince
                ?? (isPresenceState(adoptedState) ? this.#now() : null);
              record.reconnectAttempt = info.reconnectAttempt ?? record.reconnectAttempt ?? null;
              record.error = null;
              this.#draftStates.delete(cardId);
              this.#expandedCardId = record.id;
              this.#expandedTouched = true;
              this.#activeCardId = record.id;
            }
            this.#persistPreference({ lastPortStableId: draft.stableId, lastBaudRate: draft.baudRate });
            this.#publish();
            return result;
          } catch (error) {
            if (this.#disposed || controller.signal.aborted) return null;
            const normalized = errorFromThrow(error);
            this.#draftStates.set(cardId, { state: 'error', error: normalized });
            this.#publish();
            return { ok: false, error: normalized };
          } finally {
            if (this.#openControllers.get(cardId) === controller) this.#openControllers.delete(cardId);
            if (this.#opening.get(cardId) === promise) this.#opening.delete(cardId);
          }
        })();
        this.#opening.set(cardId, promise);
        return promise;
      }

      closeSession = (sessionId) => {
        if (this.#disposed) return Promise.resolve(null);
        const id = typeof sessionId === 'string' && sessionId !== ''
          ? sessionId
          : this.#activeSessionId;
        const record = id === null ? null : this.#sessions.get(id) ?? null;
        if (record === null) {
          return Promise.resolve({
            ok: false,
            error: { code: 'session/not-found', message: 'No active session' },
          });
        }
        if (this.#closing.has(record.id)) return this.#closing.get(record.id);
        const controller = new AbortController();
        this.#closeControllers.set(record.id, controller);
        record.state = 'disconnecting';
        record.error = null;
        this.#publish();
        const promise = (async () => {
          try {
            const result = await Promise.resolve().then(() =>
              this.#closeSession({ sessionId: record.id }, controller.signal));
            if (this.#disposed || controller.signal.aborted) return null;
            const notFound = result && result.ok === false
              && result.error && result.error.code === 'session/not-found';
            if (result !== null && typeof result === 'object' && result.ok === true) {
              this.#removeSession(record);
              return result;
            }
            if (notFound) {
              this.#removeSession(record);
              return { ok: true, value: { closed: true } };
            }
            record.state = 'error';
            record.error = errorFromResult(result, 'serialLog/session-close-failed');
            this.#publish();
            return result ?? { ok: false, error: record.error };
          } catch (error) {
            if (this.#disposed || controller.signal.aborted) return null;
            record.state = 'error';
            record.error = errorFromThrow(error);
            this.#publish();
            return { ok: false, error: record.error };
          } finally {
            if (this.#closeControllers.get(record.id) === controller) this.#closeControllers.delete(record.id);
            if (this.#closing.get(record.id) === promise) this.#closing.delete(record.id);
          }
        })();
        this.#closing.set(record.id, promise);
        return promise;
      };

      disconnect = (sessionId) => {
        if (this.#disposed) return Promise.resolve();
        const id = typeof sessionId === 'string' && sessionId !== ''
          ? sessionId
          : this.#activeSessionId;
        if (id === null) {
          this.#publish();
          return Promise.resolve();
        }
        if (!this.#sessions.has(id)) return Promise.resolve();
        return this.closeSession(id);
      };

      toggleSessionConnection = (cardId) => {
        if (this.#disposed) return Promise.resolve(null);
        const id = typeof cardId === 'string' && cardId !== '' ? cardId : this.#activeCardId;
        if (id === null) return Promise.resolve(null);
        const record = this.#sessions.get(id);
        if (record !== undefined && record !== null) {
          if (record.state === 'connected'
            || record.state === 'connecting'
            || record.state === 'reconnecting'
            || record.state === 'waiting-device'
            || record.state === 'ambiguous'
            || record.state === 'flashing'
            || record.state === 'resuming') {
            return this.closeSession(record.id);
          }
          if (record.state === 'disconnected' || record.state === 'error') {
            return this.retrySession(record.id);
          }
          return Promise.resolve(null);
        }
        return this.openDraft(id);
      };

      retrySession = async (sessionId) => {
        if (this.#disposed) return null;
        const record = this.#target(sessionId);
        if (record === null) return null;
        if (record.transport === 'ssh') {
          const options = {
            host: record.host,
            user: record.user,
            port: record.port,
          };
          if (record.identityFile !== '') options.identityFile = record.identityFile;
          const closed = await this.closeSession(record.id);
          if (!closed || closed.ok !== true) return closed;
          return this.#startSshOpen(options);
        }
        const payload = {
          path: record.path,
          baudRate: record.baudRate,
          kind: record.kind,
          stableId: record.stableId,
          presencePolicy: record.presencePolicy ?? DEFAULT_PRESENCE_POLICY,
        };
        if (record.presencePolicy === 'intermittent') {
          payload.absenceTimeoutMs = Number.isInteger(record.absenceTimeoutMs) ? record.absenceTimeoutMs : 0;
          payload.reconnectDelaysMs = Array.isArray(record.reconnectDelaysMs)
            ? [...record.reconnectDelaysMs]
            : [...DEFAULT_RECONNECT_DELAYS_MS];
          payload.waitForDeviceMs = Number.isInteger(record.waitForDeviceMs) ? record.waitForDeviceMs : 0;
        }
        const closed = await this.closeSession(record.id);
        if (!closed || closed.ok !== true) return closed;
        return this.openPort(payload);
      };

      #removeSession(record) {
        if (record === null) return;
        this.#closeSocket(record);
        this.#stopApprovalTimer(record);
        if (record.copyTimer !== null && typeof clearTimeout === 'function') {
          clearTimeout(record.copyTimer);
          record.copyTimer = null;
        }
        if (record.approvalController !== null) {
          record.approvalController.abort();
          record.approvalController = null;
        }
        this.#sessions.delete(record.id);
        this.#closedTabIds.delete(record.id);
        const tabIndex = this.#tabs.indexOf(record.id);
        if (tabIndex >= 0) this.#tabs.splice(tabIndex, 1);
        if (this.#activeSessionId === record.id) {
          const next = this.#tabs[Math.min(tabIndex, this.#tabs.length - 1)] ?? null;
          this.#activeSessionId = next;
          this.#activeCardId = next;
          if (next !== null) this.#expandedCardId = next;
        }
        if (this.#expandedCardId === record.id) {
          const draftCard = this.#draftCardFor(record.stableId || record.path);
          this.#expandedCardId = this.#activeSessionId ?? draftCard ?? this.#firstCardId();
        }
        if (this.#filterSessionId === record.id) this.#filterSessionId = null;
        this.#recomputeSplit();
        this.#publish();
      }

      #closeSocket(record) {
        if (record === null) return;
        const socket = record.socket;
        record.socket = null;
        if (socket !== null) {
          try { socket.close(); } catch { /* the carrier may already be closed */ }
        }
      }

      #draftCardFor(value) {
        if (typeof value !== 'string' || value === '') return null;
        if (this.#drafts.has(value)) return DRAFT_CARD_PREFIX + value;
        for (const draft of this.#drafts.values()) {
          if (draft.path === value) return DRAFT_CARD_PREFIX + draft.stableId;
        }
        return null;
      }

      #firstCardId() {
        const firstSession = this.#sessions.keys().next();
        if (!firstSession.done) return firstSession.value;
        const firstDraft = this.#drafts.keys().next();
        if (!firstDraft.done) return DRAFT_CARD_PREFIX + firstDraft.value;
        return null;
      }

      #makeDraftFromPort(port, stableId) {
        return {
          key: stableId,
          stableId,
          presencePolicy: normalizePresencePolicy(port.presencePolicy) ?? DEFAULT_PRESENCE_POLICY,
          absenceTimeoutMs: 0,
          reconnectDelaysMs: [...DEFAULT_RECONNECT_DELAYS_MS],
          waitForDeviceMs: 0,
          path: textValue(port.path),
          name: textValue(port.name) || textValue(port.path),
          kind: port.kind === 'native' || port.kind === 'bridge' ? port.kind : 'unknown',
          baudRate: port.kind === 'native'
            ? DEFAULT_BAUD_RATE
            : this.#settings.defaultBaudRate ?? DEFAULT_BAUD_RATE,
          dataBits: 8,
          parity: 'none',
          stopBits: 1,
          flow: 'none',
          rts: false,
          dtr: false,
          autoReconnect: port.kind === 'native'
            ? this.#settings.autoReconnect !== false
            : false,
        };
      }

      #syncPortDrafts() {
        if (this.#disposed) return;
        const portsSnapshot = this.#portModel.getSnapshot();
        const ports = Array.isArray(portsSnapshot.ports) ? portsSnapshot.ports : [];
        const seen = new Set();
        for (const port of ports) {
          const stableId = textValue(port.stableId) || textValue(port.path);
          if (stableId === '') continue;
          seen.add(stableId);
          const current = this.#drafts.get(stableId);
          if (current === undefined) {
            const draft = this.#makeDraftFromPort(port, stableId);
            const savedBaud = this.#settings.lastBaudRate;
            if (Number.isInteger(savedBaud) && savedBaud > 0 && port.kind !== 'native'
              && stableId === this.#settings.lastPortStableId) {
              draft.baudRate = savedBaud;
            }
            this.#drafts.set(stableId, draft);
          } else {
            current.path = textValue(port.path) || current.path;
            current.name = textValue(port.name) || current.name;
            current.kind = port.kind === 'native' || port.kind === 'bridge' ? port.kind : current.kind;
            if (current.kind === 'native') current.baudRate = DEFAULT_BAUD_RATE;
          }
        }
        for (const stableId of [...this.#drafts.keys()]) {
          if (!seen.has(stableId) && !this.#opening.has(DRAFT_CARD_PREFIX + stableId)) {
            this.#drafts.delete(stableId);
            this.#draftStates.delete(DRAFT_CARD_PREFIX + stableId);
          }
        }
        for (const record of this.#sessions.values()) {
          if (record.transport === 'ssh') continue;
          if (record.stableId !== '') continue;
          const match = ports.find(port => port.path === record.path);
          if (match !== undefined) record.stableId = textValue(match.stableId) || match.path;
        }
        const lastPort = textValue(this.#settings.lastPortStableId);
        if (this.#activeSessionId === null && this.#activeCardId === null
          && lastPort !== '' && this.#drafts.has(lastPort)) {
          const draft = this.#drafts.get(lastPort);
          const savedBaud = this.#settings.lastBaudRate;
          if (draft.kind !== 'native' && Number.isInteger(savedBaud) && savedBaud > 0) {
            draft.baudRate = savedBaud;
          }
          this.#activeCardId = DRAFT_CARD_PREFIX + lastPort;
          if (!this.#expandedTouched) this.#expandedCardId = this.#activeCardId;
          if (typeof this.#portModel.select === 'function') this.#portModel.select(lastPort);
        }
      }

      #ensureExpanded() {
        const cardIds = this.#cards().map(card => card.cardId);
        if (this.#expandedCardId !== null && cardIds.includes(this.#expandedCardId)) {
          if (this.#activeCardId === null) this.#activeCardId = this.#expandedCardId;
          return;
        }
        if (this.#expandedTouched && this.#expandedCardId === null && this.#activeSessionId === null) {
          this.#activeCardId = cardIds[0] ?? null;
          return;
        }
        const next = this.#activeSessionId
          ?? (this.#activeCardId !== null && cardIds.includes(this.#activeCardId) ? this.#activeCardId : null)
          ?? cardIds[0]
          ?? null;
        this.#expandedCardId = next;
        if (this.#activeCardId === null) this.#activeCardId = next;
      }

      #cards() {
        const cards = [];
        const matchedStableIds = new Set();
        const matchedPaths = new Set();
        for (const record of this.#sessions.values()) {
          if (record.stableId !== '') matchedStableIds.add(record.stableId);
          if (record.path !== '') matchedPaths.add(record.path);
          cards.push(this.#cardForSession(record));
        }
        for (const draft of this.#drafts.values()) {
          if (draft.stableId !== '' && matchedStableIds.has(draft.stableId)) continue;
          if (draft.path !== '' && matchedPaths.has(draft.path)) continue;
          cards.push(this.#cardForDraft(draft));
        }
        if (this.#sshFormOpen) cards.push(this.#cardForSshDraft());
        return cards;
      }

      #cardForSshDraft() {
        const form = this.#sshForm;
        const host = textValue(form.host);
        const user = textValue(form.user);
        const rawPort = textValue(form.port);
        const port = Number(rawPort);
        const state = this.#sshStatus === 'connecting'
          ? 'connecting'
          : (this.#sshStatus === 'error' ? 'error' : 'idle');
        return {
          cardId: SSH_DRAFT_CARD_ID,
          sessionId: null,
          transport: 'ssh',
          draft: true,
          host,
          user,
          port: Number.isInteger(port) ? port : 0,
          label: host === '' && user === '' ? '' : `${user}@${host}`,
          identityFile: textValue(form.identityFile),
          path: '',
          name: '',
          kind: 'ssh',
          state,
          external: false,
          expanded: this.#expandedCardId === SSH_DRAFT_CARD_ID,
          active: this.#activeCardId === SSH_DRAFT_CARD_ID,
          error: this.#sshError,
        };
      }

      #offlineDurationMs(record) {
        if (record === null || record === undefined) return 0;
        if (!isPresenceState(record.state) && record.state !== 'reconnecting') return 0;
        if (record.offlineSince === null || record.offlineSince === undefined) return 0;
        return Math.max(0, this.#now() - record.offlineSince);
      }

      #cardForSession(record) {
        if (record.transport === 'ssh') {
          return {
            cardId: record.id,
            sessionId: record.id,
            transport: 'ssh',
            host: record.host,
            user: record.user,
            port: record.port,
            label: record.label,
            identityFile: record.identityFile,
            path: record.label,
            name: record.label,
            kind: 'ssh',
            state: record.state,
            external: record.external,
            expanded: this.#expandedCardId === record.id,
            active: this.#activeSessionId === record.id,
            error: record.error,
          };
        }
        const port = this.#portFor(record);
        return {
          cardId: record.id,
          sessionId: record.id,
          transport: 'serial',
          portId: record.stableId,
          path: record.path,
          name: port?.name || record.path,
          baudRate: record.baudRate,
          kind: record.kind,
          stableId: record.stableId,
          presencePolicy: record.presencePolicy ?? DEFAULT_PRESENCE_POLICY,
          absenceTimeoutMs: Number.isInteger(record.absenceTimeoutMs) ? record.absenceTimeoutMs : 0,
          reconnectDelaysMs: Array.isArray(record.reconnectDelaysMs)
            ? Object.freeze([...record.reconnectDelaysMs])
            : DEFAULT_RECONNECT_DELAYS_MS,
          lastSeen: record.lastSeen ?? null,
          offlineSince: record.offlineSince ?? null,
          reconnectAttempt: record.reconnectAttempt ?? null,
          offlineDurationMs: this.#offlineDurationMs(record),
          restoredAt: record.restoredAt ?? null,
          restoredFromPath: record.restoredFromPath ?? '',
          state: record.state,
          external: record.external,
          expanded: this.#expandedCardId === record.id,
          active: this.#activeSessionId === record.id,
          dataBits: record.dataBits,
          parity: record.parity,
          stopBits: record.stopBits,
          flow: record.flow,
          rts: record.rts,
          dtr: record.dtr,
          autoReconnect: record.autoReconnect,
          error: record.error,
        };
      }

      #cardForDraft(draft) {
        const cardId = DRAFT_CARD_PREFIX + (draft.key ?? draft.stableId);
        const status = this.#draftStates.get(cardId) ?? null;
        const state = status?.state ?? 'idle';
        return {
          cardId,
          sessionId: null,
          portId: draft.stableId,
          path: draft.path,
          name: draft.name || draft.path,
          baudRate: draft.baudRate,
          kind: draft.kind,
          stableId: draft.stableId,
          presencePolicy: draft.presencePolicy ?? DEFAULT_PRESENCE_POLICY,
          absenceTimeoutMs: draft.absenceTimeoutMs ?? 0,
          reconnectDelaysMs: draft.reconnectDelaysMs ?? DEFAULT_RECONNECT_DELAYS_MS,
          lastSeen: null,
          offlineSince: null,
          reconnectAttempt: null,
          offlineDurationMs: 0,
          state,
          external: false,
          expanded: this.#expandedCardId === cardId,
          active: this.#activeCardId === cardId,
          dataBits: draft.dataBits,
          parity: draft.parity,
          stopBits: draft.stopBits,
          flow: draft.flow,
          rts: draft.rts,
          dtr: draft.dtr,
          autoReconnect: draft.autoReconnect,
          error: status?.error ?? null,
        };
      }

      #portFor(record) {
        if (record === null || record.transport === 'ssh') return null;
        const portsSnapshot = this.#portModel.getSnapshot();
        const ports = Array.isArray(portsSnapshot.ports) ? portsSnapshot.ports : [];
        return ports.find(port =>
          (record.stableId !== '' && port.stableId === record.stableId)
          || (record.path !== '' && port.path === record.path)) ?? null;
      }

      #portForCard(cardId) {
        if (typeof cardId !== 'string' || cardId === '') return null;
        if (this.#sessions.has(cardId)) return this.#portFor(this.#sessions.get(cardId));
        const stableId = cardId.startsWith(DRAFT_CARD_PREFIX)
          ? cardId.slice(DRAFT_CARD_PREFIX.length)
          : cardId;
        const draft = this.#drafts.get(stableId);
        if (draft === undefined) return null;
        const port = this.#portFor({
          stableId: draft.stableId,
          path: draft.path,
        });
        if (port !== null) return port;
        return Object.freeze({
          path: draft.path,
          name: draft.name || draft.path,
          manufacturer: '',
          serialNumber: '',
          pnpId: '',
          vendorId: '',
          productId: '',
          kind: draft.kind,
          chip: '',
          stableId: draft.stableId,
        });
      }
toggleSession = (cardId) => {
        if (this.#disposed) return;
        const card = this.#cards().find(item => item.cardId === cardId);
        if (card === undefined) return;
        this.#expandedTouched = true;
        if (card.expanded) {
          this.#expandedCardId = null;
          this.#activeCardId = this.#activeSessionId;
          this.#publish();
          return;
        }
        this.#expandedCardId = card.cardId;
        this.#activeCardId = card.cardId;
        if (card.sessionId !== null) {
          this.activateSession(card.sessionId, { publish: false });
        }
        this.#publish();
      };

      setActiveCard = (cardId) => {
        if (this.#disposed) return;
        if (this.#sessions.has(cardId)) {
          this.activateSession(cardId);
          return;
        }
        if (!this.#drafts.has(cardId.startsWith(DRAFT_CARD_PREFIX)
          ? cardId.slice(DRAFT_CARD_PREFIX.length)
          : cardId)) return;
        this.#activeCardId = cardId;
        this.#expandedCardId = cardId;
        this.#expandedTouched = true;
        this.#publish();
      };

      activateSession = (sessionId, options = {}) => {
        if (this.#disposed || typeof sessionId !== 'string') return false;
        const record = this.#sessions.get(sessionId);
        if (record === undefined) return false;
        if (options.ensureTab !== false) {
          this.#closedTabIds.delete(sessionId);
          if (!this.#tabs.includes(sessionId)) this.#tabs.push(sessionId);
        }
        this.#activeSessionId = sessionId;
        this.#activeCardId = sessionId;
        this.#expandedCardId = sessionId;
        this.#expandedTouched = true;
        this.#recomputeSplit();
        if (options.publish !== false) this.#publish();
        return true;
      };

      openTab = (sessionId) => {
        if (this.#disposed) return false;
        const record = this.#sessions.get(sessionId);
        if (record === undefined) return false;
        this.#closedTabIds.delete(sessionId);
        if (!this.#tabs.includes(sessionId)) this.#tabs.push(sessionId);
        this.#activeSessionId = sessionId;
        this.#activeCardId = sessionId;
        this.#expandedCardId = sessionId;
        this.#expandedTouched = true;
        this.#recomputeSplit();
        this.#publish();
        return true;
      };

      closeTab = (sessionId) => {
        if (this.#disposed) return Promise.resolve(null);
        const id = typeof sessionId === 'string' && sessionId !== ''
          ? sessionId
          : this.#activeSessionId;
        if (id === null || !this.#sessions.has(id)) {
          return Promise.resolve({
            ok: false,
            error: { code: 'session/not-found', message: 'No active session' },
          });
        }
        // Closing a terminal closes its Host session/port. The tab stays if the RPC fails.
        return this.closeSession(id);
      };

      newTerminal = () => {
        if (this.#disposed) return null;
        const candidate = this.#activeSessionId
          ?? this.#tabs[0]
          ?? this.#sessions.keys().next().value
          ?? null;
        if (candidate !== null) {
          this.#closedTabIds.delete(candidate);
          if (!this.#tabs.includes(candidate)) this.#tabs.push(candidate);
          this.#activeSessionId = candidate;
          this.#activeCardId = candidate;
          this.#expandedCardId = candidate;
          this.#expandedTouched = true;
          this.#recomputeSplit();
          this.#publish();
          return candidate;
        }
        const draft = this.#firstDraftCard();
        if (draft !== null) {
          this.#activeCardId = draft;
          this.#expandedCardId = draft;
          this.#expandedTouched = true;
          this.#publish();
          return draft;
        }
        void this.refreshPorts();
        return null;
      };

      newSession = () => {
        if (this.#disposed) return null;
        const draft = this.#firstDraftCard();
        if (draft !== null) {
          this.#activeCardId = draft;
          this.#expandedCardId = draft;
          this.#expandedTouched = true;
          this.#publish();
          return draft;
        }
        void this.refreshPorts();
        return null;
      };

      #firstDraftCard() {
        for (const card of this.#cards()) {
          if (card.sessionId !== null) continue;
          if (card.state === 'connecting') continue;
          return card.cardId;
        }
        return null;
      }

      setRailCollapsed = (value) => {
        if (this.#disposed) return;
        const collapsed = Boolean(value);
        if (collapsed === this.#railCollapsed) return;
        this.#railCollapsed = collapsed;
        this.#publish();
      };

      toggleRail = () => {
        this.setRailCollapsed(!this.#railCollapsed);
      };

      setLayout = (value) => {
        if (this.#disposed) return;
        const layout = LAYOUTS.includes(value) ? value : 'single';
        if (layout === this.#layout) return;
        this.#layout = layout;
        this.#recomputeSplit();
        this.#publish();
      };

      setSplitSession = (sessionId) => {
        if (this.#disposed) return;
        if (sessionId !== null && !this.#tabs.includes(sessionId)) return;
        this.#splitSessionId = sessionId === null ? null : sessionId;
        this.#recomputeSplit();
        this.#publish();
      };

      #recomputeSplit() {
        if (this.#layout === 'single') {
          this.#splitSessionId = null;
          return;
        }
        if (this.#activeSessionId === null && this.#tabs.length > 0) {
          this.#activeSessionId = this.#tabs[0];
        }
        const candidates = this.#tabs.filter(id => id !== this.#activeSessionId);
        if (this.#splitSessionId === this.#activeSessionId
          || this.#splitSessionId === null
          || !candidates.includes(this.#splitSessionId)) {
          this.#splitSessionId = candidates[0] ?? null;
        }
      }

      setSendMode = (value) => {
        if (this.#disposed) return;
        const mode = SEND_MODES.includes(value) ? value : 'composer';
        if (mode === this.#sendMode) return;
        this.#sendMode = mode;
        this.#persistPreference({ sendMode: mode });
        this.#publish();
      };

      toggleSendMode = () => {
        this.setSendMode(this.#sendMode === 'composer' ? 'cli' : 'composer');
      };

      setSettingsOpen = (value) => {
        if (this.#disposed) return;
        const open = Boolean(value);
        if (open === this.#settingsOpen) return;
        this.#settingsOpen = open;
        this.#publish();
      };

      toggleSettings = () => {
        this.setSettingsOpen(!this.#settingsOpen);
      };

      toggleFilters = (sessionId) => {
        if (this.#disposed) return;
        const record = this.#target(sessionId);
        if (record === null) return;
        if (this.#filterSessionId === record.id && record.filtersOpen) {
          record.filtersOpen = false;
          this.#filterSessionId = null;
        } else {
          for (const other of this.#sessions.values()) other.filtersOpen = false;
          record.filtersOpen = true;
          this.#filterSessionId = record.id;
        }
        this.#publish();
      };

      openFilters = (sessionId) => {
        if (this.#disposed) return;
        const record = this.#target(sessionId);
        if (record === null) return;
        for (const other of this.#sessions.values()) other.filtersOpen = false;
        record.filtersOpen = true;
        this.#filterSessionId = record.id;
        this.#publish();
      };

      closeFilters = () => {
        if (this.#disposed || this.#filterSessionId === null) return;
        const record = this.#sessions.get(this.#filterSessionId);
        if (record !== undefined) record.filtersOpen = false;
        this.#filterSessionId = null;
        this.#publish();
      };

      updateSessionDraft = (cardId, patch) => {
        if (this.#disposed || patch === null || typeof patch !== 'object') return;
        const found = this.#findDraftForCard(cardId);
        if (found === null) return;
        const draft = found.draft;
        if (Object.prototype.hasOwnProperty.call(patch, 'path')
          || Object.prototype.hasOwnProperty.call(patch, 'portId')) {
          const wanted = textValue(patch.portId) || textValue(patch.path);
          const portsSnapshot = this.#portModel.getSnapshot();
          const ports = Array.isArray(portsSnapshot.ports) ? portsSnapshot.ports : [];
          const port = ports.find(item => item.stableId === wanted || item.path === wanted) ?? null;
          if (port !== null) {
            draft.stableId = textValue(port.stableId) || port.path;
            draft.path = textValue(port.path);
            draft.name = textValue(port.name) || port.path;
            draft.kind = port.kind === 'native' || port.kind === 'bridge' ? port.kind : 'unknown';
            if (draft.kind === 'native') draft.baudRate = DEFAULT_BAUD_RATE;
          } else if (wanted !== '') {
            draft.path = wanted;
          }
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'baudRate')) {
          const baud = Number(patch.baudRate);
          if (Number.isInteger(baud) && baud > 0) draft.baudRate = baud;
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'dataBits')) {
          const bits = Number(patch.dataBits);
          if (bits === 5 || bits === 6 || bits === 7 || bits === 8) draft.dataBits = bits;
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'parity')) {
          if (patch.parity === 'none' || patch.parity === 'even' || patch.parity === 'odd') {
            draft.parity = patch.parity;
          }
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'stopBits')) {
          const stop = Number(patch.stopBits);
          if (stop === 1 || stop === 2) draft.stopBits = stop;
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'flow')
          && (patch.flow === 'none' || patch.flow === 'rtscts')) {
          draft.flow = patch.flow;
        }
        for (const key of ['rts', 'dtr', 'autoReconnect']) {
          if (Object.prototype.hasOwnProperty.call(patch, key)) draft[key] = patch[key] === true;
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'presencePolicy')) {
          const policy = normalizePresencePolicy(patch.presencePolicy);
          if (policy !== null) draft.presencePolicy = policy;
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'stableId')) {
          // The card identity stays keyed to the original port identity
          // (draft.key), so the stable ID can be edited or cleared freely.
          draft.stableId = textValue(patch.stableId);
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'absenceTimeoutMs')) {
          const absence = Number(patch.absenceTimeoutMs);
          if (Number.isInteger(absence) && absence >= 0) draft.absenceTimeoutMs = absence;
        }
        if (Array.isArray(patch.reconnectDelaysMs)) {
          const delays = patch.reconnectDelaysMs
            .map(value => Number(value))
            .filter(value => Number.isInteger(value) && value > 0);
          if (delays.length > 0) draft.reconnectDelaysMs = delays;
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'waitForDeviceMs')) {
          const wait = Number(patch.waitForDeviceMs);
          if (Number.isInteger(wait) && wait >= 0) draft.waitForDeviceMs = wait;
        }
        this.#publish();
      };

      setBaudRate = (value, sessionId) => {
        if (this.#disposed) return;
        const target = typeof sessionId === 'string' && sessionId !== ''
          ? sessionId
          : this.#activeCardId;
        if (target !== null) this.updateSessionDraft(target, { baudRate: value });
      };

      selectPort = (stableId) => {
        if (this.#disposed) return;
        const cardId = DRAFT_CARD_PREFIX + stableId;
        if (this.#drafts.has(stableId)) {
          this.setActiveCard(cardId);
        }
        if (typeof this.#portModel.select === 'function') this.#portModel.select(stableId);
      };

      #target(sessionId) {
        const id = typeof sessionId === 'string' && sessionId !== ''
          ? sessionId
          : this.#activeSessionId;
        if (id === null) return null;
        return this.#sessions.get(id) ?? null;
      }

      pause = (sessionId) => {
        if (this.#disposed) return;
        const record = this.#target(sessionId);
        if (record === null || record.paused) return;
        record.paused = true;
        record.pendingLineCount = 0;
        this.#publish();
      };

      resume = (sessionId) => {
        if (this.#disposed) return;
        const record = this.#target(sessionId);
        if (record === null || !record.paused) return;
        record.paused = false;
        record.pendingLineCount = 0;
        this.#publish();
      };

      togglePause = (sessionId) => {
        const record = this.#target(sessionId);
        if (record === null) return;
        if (record.paused) this.resume(record.id);
        else this.pause(record.id);
      };

      clear = (sessionId) => {
        if (this.#disposed) return;
        const record = this.#target(sessionId);
        if (record === null) return;
        record.lines = EMPTY_LINES;
        record.pendingLineCount = 0;
        record.selected.clear();
        record.copyStatus = '';
        this.#publish();
      };

      setAutoScroll = (value, sessionId) => {
        if (this.#disposed) return;
        const record = this.#target(sessionId);
        if (record === null) return;
        const autoScroll = Boolean(value);
        if (autoScroll === record.autoScroll) return;
        record.autoScroll = autoScroll;
        this.#persistPreference({ autoScroll });
        this.#publish();
      };

      exportText = (sessionId) => {
        const record = this.#target(sessionId);
        if (record === null) return '';
        return record.lines.map(line => line.text).join('\n');
      };

      exportVisibleText = (sessionId) => {
        const record = this.#target(sessionId);
        if (record === null) return '';
        return this.#visibleLines(record).map(line => plainText(line.text)).join('\n');
      };

      setRawMode = (value, sessionId) => {
        if (this.#disposed) return;
        const record = this.#target(sessionId);
        if (record === null) return;
        const rawMode = Boolean(value);
        if (rawMode === record.rawMode) return;
        record.rawMode = rawMode;
        this.#persistPreference({ defaultRawMode: rawMode });
        this.#publish();
      };

      setParsedMode = (value, sessionId) => {
        this.setRawMode(!Boolean(value), sessionId);
      };

      setLevels = (levels, sessionId) => {
        if (this.#disposed) return;
        const record = this.#target(sessionId);
        if (record === null) return;
        const source = typeof levels === 'string'
          ? [levels]
          : Array.isArray(levels)
            ? levels
            : (levels && typeof levels[Symbol.iterator] === 'function' ? [...levels] : []);
        const normalized = [...new Set(source.map(normalizeLevel).filter(level => level !== null))];
        if (normalized.length === 0 || normalized.length === ESP_LEVELS.length) {
          record.levelFilter.clear();
        } else {
          record.levelFilter = new Set(normalized);
        }
        this.#publish();
      };

      setLevelFilter = (levels, sessionId) => {
        this.setLevels(levels, sessionId);
      };

      toggleLevel = (value, sessionId) => {
        if (this.#disposed) return;
        const record = this.#target(sessionId);
        if (record === null) return;
        const level = normalizeLevel(value);
        if (level === null) return;
        const active = record.levelFilter.size === 0
          ? new Set(ESP_LEVELS)
          : new Set(record.levelFilter);
        if (active.has(level)) active.delete(level);
        else active.add(level);
        if (active.size === 0 || active.size === ESP_LEVELS.length) record.levelFilter.clear();
        else record.levelFilter = active;
        this.#publish();
      };

      setTagFilter = (value, mode, sessionId) => {
        if (this.#disposed) return;
        const record = this.#target(sessionId);
        if (record === null) return;
        const tagFilter = typeof value === 'string' ? value : '';
        const tagMode = mode === 'exact' || mode === 'prefix' ? mode : record.tagMode;
        if (tagFilter === record.tagFilter && tagMode === record.tagMode) return;
        record.tagFilter = tagFilter;
        record.tagMode = tagMode;
        this.#publish();
      };

      setTagMode = (value, sessionId) => {
        if (this.#disposed) return;
        const record = this.#target(sessionId);
        if (record === null) return;
        const tagMode = value === 'exact' ? 'exact' : 'prefix';
        if (tagMode === record.tagMode) return;
        record.tagMode = tagMode;
        this.#publish();
      };

      setIncludeFilter = (value, sessionId) => {
        if (this.#disposed) return;
        const record = this.#target(sessionId);
        if (record === null) return;
        const includeFilter = typeof value === 'string' ? value : '';
        if (includeFilter === record.includeFilter) return;
        record.includeFilter = includeFilter;
        this.#publish();
      };

      setExcludeFilter = (value, sessionId) => {
        if (this.#disposed) return;
        const record = this.#target(sessionId);
        if (record === null) return;
        const excludeFilter = typeof value === 'string' ? value : '';
        if (excludeFilter === record.excludeFilter) return;
        record.excludeFilter = excludeFilter;
        this.#publish();
      };

      setInclude = (value, sessionId) => {
        this.setIncludeFilter(value, sessionId);
      };

      setExclude = (value, sessionId) => {
        this.setExcludeFilter(value, sessionId);
      };

      setSearch = (value, sessionId) => {
        if (this.#disposed) return;
        const record = this.#target(sessionId);
        if (record === null) return;
        const search = typeof value === 'string' ? value : '';
        if (search === record.search) return;
        record.search = search;
        this.#publish();
      };

      clearSearch = (sessionId) => {
        this.setSearch('', sessionId);
      };

      clearFilters = (sessionId) => {
        if (this.#disposed) return;
        const record = this.#target(sessionId);
        if (record === null) return;
        record.levelFilter.clear();
        record.tagFilter = '';
        record.tagMode = 'prefix';
        record.includeFilter = '';
        record.excludeFilter = '';
        record.search = '';
        this.#publish();
      };

      toggleLine = (target, sessionId) => {
        if (this.#disposed) return;
        const record = this.#target(sessionId);
        if (record === null) return;
        const id = this.#lineId(record, target);
        if (id === null) return;
        if (record.selected.has(id)) record.selected.delete(id);
        else record.selected.add(id);
        this.#publish();
      };

      selectLine = (target, sessionId) => {
        if (this.#disposed) return;
        const record = this.#target(sessionId);
        if (record === null) return;
        const id = this.#lineId(record, target);
        if (id === null || record.selected.has(id)) return;
        record.selected.add(id);
        this.#publish();
      };

      clearSelection = (sessionId) => {
        if (this.#disposed) return;
        const record = this.#target(sessionId);
        if (record === null || record.selected.size === 0) return;
        record.selected.clear();
        this.#publish();
      };

      selectedText = (sessionId) => {
        const record = this.#target(sessionId);
        if (record === null) return '';
        return record.lines
          .filter(line => record.selected.has(line.id))
          .map(line => plainText(line.text))
          .join('\n');
      };

      copySelectedText = (sessionId) => this.copyText(sessionId);

      copyText = (sessionId) => {
        const record = this.#target(sessionId);
        if (record === null) return '';
        if (record.selected.size > 0) return this.selectedText(record.id);
        return this.#visibleLines(record).map(line => plainText(line.text)).join('\n');
      };

      getAiSummary = (options = {}, sessionId) => {
        const record = this.#target(sessionId);
        const requested = options && Object.prototype.hasOwnProperty.call(options, 'limit')
          ? Number(options.limit)
          : 100;
        const limit = Number.isFinite(requested) && requested > 0
          ? Math.min(500, Math.max(1, Math.floor(requested)))
          : 100;
        const isSshSession = record !== null && record.transport === 'ssh';
        const isoOrNone = value => {
          const date = hostTimeDate(value);
          return date === null ? 'none' : date.toISOString();
        };
        const presencePolicyLabel = record === null
          ? 'none'
          : (isSshSession ? 'n/a' : record.presencePolicy ?? DEFAULT_PRESENCE_POLICY);
        const presenceStableId = record === null
          ? 'none'
          : (isSshSession ? 'n/a' : (record.stableId || 'none'));
        const presenceState = record === null ? 'none' : (record.state || 'unknown');
        const presenceLastSeen = record === null || isSshSession ? null : record.lastSeen ?? null;
        const presenceOfflineSince = record === null || isSshSession ? null : record.offlineSince ?? null;
        const presenceReconnectAttempt = record === null || isSshSession
          ? null
          : record.reconnectAttempt ?? null;
        const header = [
          'IO Workbench AI Summary',
          `status: ${record === null ? 'no-session' : record.state || 'unknown'}`,
          `session: ${record === null ? 'none' : (record.transport === 'ssh' ? record.label : record.path) || record.id}`,
          `port: ${record === null ? 'none' : (record.transport === 'ssh' ? `${record.host}:${record.port}` : record.path) || 'none'}`,
          `path: ${record === null ? 'none' : (record.transport === 'ssh' ? record.label : record.path) || 'none'}`,
          `baudRate: ${record === null ? 'none' : (record.transport === 'ssh' ? 'n/a' : record.baudRate)}`,
          `kind: ${record === null ? 'none' : (record.transport === 'ssh' ? 'ssh' : record.kind)}`,
          'visibleLines: 0',
          'storedLines: 0',
          'totalMatches: 0',
          'flashLines: 0',
          'agentLines: 0',
          'humanLines: 0',
          'droppedLines: 0',
          'bytesPerSecond: 0',
          'linesPerSecond: 0',
          'truncated: false',
          `windowLimit: ${limit}`,
          'includedLines: 0',
          'omittedLines: 0',
          'timeRange: none - none',
          'ansi: preserved',
          `presencePolicy: ${presencePolicyLabel}`,
          `stableId: ${presenceStableId}`,
          `state: ${presenceState}`,
          `lastSeen: ${presenceLastSeen === null ? 'none' : presenceLastSeen}`,
          `lastSeenAt: ${isoOrNone(presenceLastSeen)}`,
          `offlineSince: ${presenceOfflineSince === null ? 'none' : presenceOfflineSince}`,
          `offlineSinceAt: ${isoOrNone(presenceOfflineSince)}`,
          `reconnectAttempt: ${presenceReconnectAttempt === null ? 'none' : presenceReconnectAttempt}`,
          `offlineForMs: ${record === null || isSshSession ? 0 : this.#offlineDurationMs(record)}`,
        ];
        if (record === null) {
          header.push('noActiveSession: true');
          header.push('message: No active session (无活动会话). 请先在 IO 工作台连接串口或使用 SSH 登录 / Connect a serial port or use SSH login in the IO Workbench first.');
          return header.join('\n');
        }
        const lines = this.#visibleLines(record);
        const totalLines = lines.length;
        const included = totalLines > limit ? lines.slice(totalLines - limit) : lines;
        const truncated = totalLines > limit;
        const formatNumber = value => {
          const number = Number(value);
          return Number.isFinite(number) ? String(number) : '0';
        };
        const firstTime = included.length > 0
          ? formatHostTime(included[0].hostTime, '--:--:--.---')
          : 'none';
        const lastTime = included.length > 0
          ? formatHostTime(included[included.length - 1].hostTime, '--:--:--.---')
          : 'none';
        header[7] = `visibleLines: ${totalLines}`;
        header[8] = `storedLines: ${record.lines.length}`;
        header[9] = `totalMatches: ${totalLines}`;
        header[10] = `flashLines: ${lines.filter(line => line.source === 'flash').length}`;
        header[11] = `agentLines: ${lines.filter(line => line.source === 'agent').length}`;
        header[12] = `humanLines: ${lines.filter(line => line.source === 'human' || line.direction === 'tx').length}`;
        header[13] = `droppedLines: ${formatNumber(record.droppedLines)}`;
        header[14] = `bytesPerSecond: ${formatNumber(record.bytesPerSecond)}`;
        header[15] = `linesPerSecond: ${formatNumber(record.linesPerSecond)}`;
        header[16] = `truncated: ${truncated}`;
        header[18] = `includedLines: ${included.length}`;
        header[19] = `omittedLines: ${Math.max(0, totalLines - included.length)}`;
        header[20] = `timeRange: ${firstTime} - ${lastTime}`;
        if (included.length === 0) return header.join('\n');
        return `${header.join('\n')}\n----\n${included.map(line => {
          const source = line.source === 'flash'
            ? '[flash] '
            : (line.source === 'agent'
              ? '[AI] '
              : (line.source === 'human' || line.direction === 'tx' ? '[human] ' : ''));
          return `[${formatHostTime(line.hostTime, '--:--:--.---')}] ${source}${line.text}`;
        }).join('\n')}`;
      };

      setCopyStatus = (status, sessionId) => {
        if (this.#disposed) return;
        const record = this.#target(sessionId);
        if (record === null) return;
        const next = status === 'copied' || status === 'ai-copied' || status === 'saved' || status === 'failed'
          ? status
          : '';
        if (record.copyTimer !== null && typeof clearTimeout === 'function') {
          clearTimeout(record.copyTimer);
        }
        record.copyTimer = null;
        record.copyStatus = next;
        if (next !== '' && typeof setTimeout === 'function') {
          record.copyTimer = setTimeout(() => {
            record.copyTimer = null;
            if (this.#disposed) return;
            record.copyStatus = '';
            this.#publish();
          }, COPY_TTL_MS);
        }
        this.#publish();
      };

      markSaved = (sessionId) => {
        this.setCopyStatus('saved', sessionId);
      };

      resolveApproval = async (decision, sessionId) => {
        if (this.#disposed) {
          return { ok: false, error: { code: 'serialLog/disposed', message: 'model is disposed' } };
        }
        if (decision !== 'allow-once' && decision !== 'reject') {
          return { ok: false, error: { code: 'serialLog/invalid-decision', message: 'decision must be allow-once or reject' } };
        }
        const record = this.#target(sessionId);
        if (record === null) {
          return { ok: false, error: { code: 'serialLog/no-session', message: 'no active session' } };
        }
        if (isWriteBlockedState(record.state)) {
          return {
            ok: false,
            error: {
              code: record.state === 'ambiguous' ? 'device/ambiguous' : 'device/offline',
              message: 'device is offline; wait for it to wake before flashing',
            },
          };
        }
        const pending = record.pendingApproval;
        if (pending === null) {
          return { ok: false, error: { code: 'serialLog/no-approval', message: 'no pending approval' } };
        }
        if (record.approvalResolving) {
          return { ok: false, error: { code: 'serialLog/approval-busy', message: 'approval is already being submitted' } };
        }
        if (this.#resolveApprovalRpc === null) {
          record.approvalError = 'approval service is unavailable';
          this.#publish();
          return { ok: false, error: { code: 'serialLog/approval-unavailable', message: record.approvalError } };
        }
        const controller = new AbortController();
        record.approvalController = controller;
        record.approvalResolving = true;
        record.approvalError = '';
        this.#publish();
        try {
          const result = await Promise.resolve().then(() => this.#resolveApprovalRpc(
            { token: pending.token, decision },
            controller.signal,
          ));
          if (this.#disposed || controller.signal.aborted) {
            return { ok: false, error: { code: 'serialLog/approval-cancelled', message: 'approval request was cancelled' } };
          }
          if (result !== null && typeof result === 'object' && result.ok === true) {
            this.#setPendingApproval(record, null);
            record.approvalResolving = false;
            record.approvalError = '';
            this.#publish();
            return result;
          }
          const message = result && result.error && result.error.message
            ? result.error.message
            : 'approval request failed';
          record.approvalResolving = false;
          record.approvalError = message;
          this.#publish();
          return result && typeof result === 'object'
            ? result
            : { ok: false, error: { code: 'serialLog/approval-failed', message } };
        } catch (error) {
          if (this.#disposed || controller.signal.aborted) {
            return { ok: false, error: { code: 'serialLog/approval-cancelled', message: 'approval request was cancelled' } };
          }
          record.approvalResolving = false;
          record.approvalError = errorMessage(error);
          this.#publish();
          return { ok: false, error: { code: 'serialLog/approval-failed', message: record.approvalError } };
        } finally {
          if (record.approvalController === controller) record.approvalController = null;
          if (record.approvalResolving) {
            record.approvalResolving = false;
            this.#publish();
          }
        }
      };

      setPendingApproval = (value, sessionId) => {
        if (this.#disposed) return;
        const record = this.#target(sessionId);
        if (record === null) return;
        this.#setPendingApproval(record, value);
        this.#publish();
      };

      #setPendingApproval(record, value) {
        const approval = normalizeApproval(value);
        record.pendingApproval = approval;
        record.approvalError = '';
        record.approvalResolving = false;
        this.#stopApprovalTimer(record);
        if (approval !== null) this.#startApprovalTimer(record);
      }

      #startApprovalTimer(record) {
        if (record.pendingApproval === null || record.pendingApproval.expiresAt === null) return;
        if (typeof setInterval !== 'function') return;
        record.approvalTimer = setInterval(() => {
          if (this.#disposed || record.pendingApproval === null) return;
          this.#publish();
        }, 1000);
        record.approvalTimer.unref?.();
      }

      #stopApprovalTimer(record) {
        if (record !== null && record.approvalTimer !== null && typeof clearInterval === 'function') {
          clearInterval(record.approvalTimer);
        }
        if (record !== null) record.approvalTimer = null;
      }

      updateSendDraft = (sessionId, patch) => {
        if (this.#disposed || patch === null || typeof patch !== 'object') return;
        const record = this.#target(sessionId);
        if (record === null) return;
        const next = { ...record.sendDraft };
        if (Object.prototype.hasOwnProperty.call(patch, 'text')) {
          next.text = typeof patch.text === 'string' ? patch.text : '';
        }
        if (patch.mode === 'text' || patch.mode === 'hex') next.mode = patch.mode;
        if (patch.lineEnding === 'CRLF' || patch.lineEnding === 'LF'
          || patch.lineEnding === 'CR' || patch.lineEnding === 'none') {
          next.lineEnding = patch.lineEnding;
        }
        const requestedEncoding = patch.encoding ?? patch.charset;
        if (requestedEncoding === 'UTF-8' || requestedEncoding === 'ASCII') {
          next.encoding = requestedEncoding;
          next.charset = requestedEncoding;
        }
        record.sendDraft = Object.freeze(next);
        record.sendStatus = '';
        record.sendError = '';
        this.#publish();
      };

      setSessionDraft = (sessionId, patch) => {
        this.updateSendDraft(sessionId, patch);
      };

      send = (sessionId, override) => this.writeSession(sessionId, override);

      writeSession = async (sessionId, override = {}) => {
        if (this.#disposed) {
          return { ok: false, error: { code: 'serialLog/disposed', message: 'model is disposed' } };
        }
        const record = this.#target(sessionId);
        if (record === null) {
          return { ok: false, error: { code: 'serialLog/no-session', message: 'no active session' } };
        }
        if (isWriteBlockedState(record.state)) {
          const code = record.state === 'ambiguous' ? 'device/ambiguous' : 'device/offline';
          record.sendStatus = 'error';
          record.sendError = code;
          this.#publish();
          return {
            ok: false,
            error: {
              code,
              message: record.state === 'ambiguous'
                ? 'multiple devices match; choose one before writing'
                : 'device is offline; waiting for it to wake',
            },
          };
        }
        if (this.#writeSession === null) {
          record.sendStatus = 'error';
          record.sendError = 'serialLog/write-unavailable';
          this.#publish();
          return { ok: false, error: { code: 'serialLog/write-unavailable', message: 'session/write is unavailable' } };
        }
        const draft = record.sendDraft;
        const options = override !== null && typeof override === 'object' ? override : {};
        let data;
        let encoding;
        if (record.transport === 'ssh') {
          const source = typeof options.text === 'string' ? options.text : draft.text;
          const ending = Object.prototype.hasOwnProperty.call(LINE_ENDINGS, options.lineEnding)
            ? options.lineEnding
            : 'CRLF';
          data = source + LINE_ENDINGS[ending];
          encoding = 'utf8';
        } else if (typeof options.data === 'string' && typeof options.encoding === 'string') {
          data = options.data;
          encoding = options.encoding;
          if (encoding !== 'utf8' && encoding !== 'hex' && encoding !== 'base64') {
            return { ok: false, error: { code: 'serialLog/invalid-encoding', message: 'encoding must be utf8, hex, or base64' } };
          }
        } else {
          const source = typeof options.text === 'string' ? options.text : draft.text;
          const mode = options.mode === 'hex' || options.mode === 'text' ? options.mode : draft.mode;
          if (mode === 'hex') {
            const hex = source.replace(/\s+/g, '');
            if (hex === '' || !/^[0-9a-f]+$/i.test(hex) || hex.length % 2 !== 0) {
              record.sendStatus = 'error';
              record.sendError = 'serialLog/invalid-hex';
              this.#publish();
              return { ok: false, error: { code: 'serialLog/invalid-hex', message: 'invalid HEX payload' } };
            }
            data = hex;
            encoding = 'hex';
          } else {
            const ending = options.lineEnding ?? draft.lineEnding;
            const suffix = Object.prototype.hasOwnProperty.call(LINE_ENDINGS, ending)
              ? LINE_ENDINGS[ending]
              : '';
            data = source + suffix;
            const charset = options.charset === 'ASCII' || options.charset === 'UTF-8'
              ? options.charset
              : (draft.encoding ?? draft.charset);
            if (charset === 'ASCII' && !isAsciiText(data)) {
              record.sendStatus = 'error';
              record.sendError = 'serialLog/non-ascii';
              this.#publish();
              return {
                ok: false,
                error: {
                  code: 'serialLog/non-ascii',
                  message: 'ASCII mode only sends 7-bit ASCII characters',
                },
              };
            }
            encoding = 'utf8';
          }
        }
        if (data === '') {
          record.sendStatus = 'error';
          record.sendError = 'serialLog/empty-payload';
          this.#publish();
          return { ok: false, error: { code: 'serialLog/empty-payload', message: 'payload is empty' } };
        }
        const controller = new AbortController();
        record.sendStatus = 'sending';
        record.sendError = '';
        this.#publish();
        try {
          const result = await Promise.resolve().then(() => this.#writeSession(
            { sessionId: record.id, data, encoding },
            controller.signal,
          ));
          if (this.#disposed || controller.signal.aborted) {
            return { ok: false, error: { code: 'serialLog/write-cancelled', message: 'write was cancelled' } };
          }
          if (result !== null && typeof result === 'object' && result.ok === true) {
            const bytes = Number(result.value && result.value.bytesWritten);
            record.sendStatus = 'sent';
            record.sendError = '';
            record.sendDraft = Object.freeze({ ...record.sendDraft, text: '' });
            record.lastBytesWritten = Number.isFinite(bytes) ? Math.max(0, bytes) : null;
            this.#publish();
            return result;
          }
          const message = result && result.error && result.error.message
            ? result.error.message
            : 'write failed';
          record.sendStatus = 'error';
          record.sendError = message;
          this.#publish();
          return result && typeof result === 'object'
            ? result
            : { ok: false, error: { code: 'serialLog/write-failed', message } };
        } catch (error) {
          if (this.#disposed || controller.signal.aborted) {
            return { ok: false, error: { code: 'serialLog/write-cancelled', message: 'write was cancelled' } };
          }
          record.sendStatus = 'error';
          record.sendError = errorMessage(error);
          this.#publish();
          return { ok: false, error: { code: 'serialLog/write-failed', message: record.sendError } };
        }
      };

      getSettings = () => this.#settings;

      getSettingsDraft = () => this.#settingsDraft;

      updateSettingsDraft = (patch) => {
        if (this.#disposed || patch === null || typeof patch !== 'object') return;
        const next = { ...this.#settingsDraft };
        for (const key of SETTINGS_KEYS) {
          if (Object.prototype.hasOwnProperty.call(patch, key)) next[key] = patch[key];
        }
        this.#settingsDraft = Object.freeze(next);
        this.#settingsStatus = Object.freeze({ type: 'idle', message: '' });
        this.#settingsError = '';
        this.#publish();
      };

      saveSettings = () => {
        if (this.#disposed) return { ok: false, error: { code: 'serialLog/disposed', message: 'model is disposed' } };
        const draft = this.#settingsDraft;
        const numberOrValue = value => {
          if (typeof value !== 'string') return value;
          const trimmed = value.trim();
          return trimmed === '' ? value : Number(trimmed);
        };
        const booleanValue = value => value === true || value === 'true'
          ? true
          : (value === false || value === 'false' ? false : Boolean(value));
        const patch = {
          defaultBaudRate: numberOrValue(draft.defaultBaudRate),
          maxLines: numberOrValue(draft.maxLines),
          maxBytes: numberOrValue(draft.maxBytes),
          autoReconnect: booleanValue(draft.autoReconnect),
          defaultRawMode: booleanValue(draft.defaultRawMode),
          sendMode: draft.sendMode === 'cli' ? 'cli' : 'composer',
        };
        const result = typeof this.#settingsStore.save === 'function'
          ? this.#settingsStore.save(patch)
          : { ok: false, error: { code: 'serialLog/settings-storage-unavailable', message: 'settings storage is unavailable' } };
        if (!result || result.ok !== true) {
          const message = result && result.error && result.error.message
            ? result.error.message
            : 'settings could not be saved';
          this.#settingsStatus = Object.freeze({ type: 'error', message });
          this.#settingsError = message;
          this.#publish();
          return result;
        }
        this.#settings = result.value ?? (typeof this.#settingsStore.get === 'function' ? this.#settingsStore.get() : this.#settings);
        this.#settingsDraft = Object.freeze({ ...this.#settings });
        this.#settingsStatus = Object.freeze({ type: 'saved', message: '' });
        this.#settingsError = '';
        this.#settingsLoadErrors = EMPTY_LINES;
        this.#sendMode = this.#settings.sendMode === 'cli' ? 'cli' : 'composer';
        this.#publish();
        return result;
      };

      #persistPreference(patch) {
        if (this.#disposed) return { ok: false, error: { code: 'serialLog/disposed', message: 'model is disposed' } };
        const result = typeof this.#settingsStore.save === 'function'
          ? this.#settingsStore.save(patch)
          : { ok: false, error: { code: 'serialLog/settings-storage-unavailable', message: 'settings storage is unavailable' } };
        if (!result || result.ok !== true) {
          const message = result && result.error && result.error.message
            ? result.error.message
            : 'settings could not be saved';
          this.#settingsStatus = Object.freeze({ type: 'error', message });
          this.#settingsError = message;
          return result;
        }
        this.#settings = result.value ?? (typeof this.#settingsStore.get === 'function' ? this.#settingsStore.get() : this.#settings);
        this.#settingsDraft = Object.freeze({ ...this.#settings });
        this.#settingsStatus = Object.freeze({ type: 'idle', message: '' });
        this.#settingsError = '';
        this.#settingsLoadErrors = EMPTY_LINES;
        return result;
      }

      dispose = () => {
        if (this.#disposed) return;
        this.#disposed = true;
        this.#stopSessionPolling();
        this.#stopPresenceTicker();
        this.#listController?.abort();
        this.#listController = null;
        this.#listRequest = null;
        this.#sshController?.abort();
        this.#sshController = null;
        this.#sshStatus = 'idle';
        for (const controller of this.#openControllers.values()) controller.abort();
        for (const controller of this.#closeControllers.values()) controller.abort();
        this.#openControllers.clear();
        this.#closeControllers.clear();
        for (const record of this.#sessions.values()) {
          this.#closeSocket(record);
          this.#stopApprovalTimer(record);
          record.approvalController?.abort();
          record.approvalController = null;
          if (record.copyTimer !== null && typeof clearTimeout === 'function') {
            clearTimeout(record.copyTimer);
            record.copyTimer = null;
          }
        }
        this.#sessions.clear();
        this.#drafts.clear();
        this.#draftStates.clear();
        this.#opening.clear();
        this.#closing.clear();
        this.#tabs = [];
        this.#closedTabIds.clear();
        if (this.#portUnsubscribe !== null) {
          this.#portUnsubscribe();
          this.#portUnsubscribe = null;
        }
        this.#listeners.clear();
      };

      #visibleLines(record) {
        const visibleRaw = record.paused
          ? record.lines.slice(0, Math.max(0, record.lines.length - record.pendingLineCount))
          : record.lines;
        return Object.freeze(filterLogLines(visibleRaw, {
          levelFilter: [...record.levelFilter],
          tagFilter: record.tagFilter,
          tagMode: record.tagMode,
          includeFilter: record.includeFilter,
          excludeFilter: record.excludeFilter,
        }));
      }

      #lineId(record, target) {
        if (typeof target === 'number') {
          const byId = record.lines.find(line => line.id === target);
          if (byId !== undefined) return byId.id;
          const byIndex = record.lines[target];
          return byIndex === undefined ? null : byIndex.id;
        }
        if (target !== null && typeof target === 'object') {
          if (Number.isInteger(target.id) && record.lines.some(line => line.id === target.id)) return target.id;
          const byIndex = record.lines.indexOf(target);
          if (byIndex >= 0) return record.lines[byIndex].id;
          if (typeof target.text === 'string') {
            const byShape = record.lines.find(line => line.text === target.text && line.hostTime === target.hostTime);
            if (byShape !== undefined) return byShape.id;
          }
          return null;
        }
        return null;
      }

      #buildSessionView(record) {
        const isSsh = record.transport === 'ssh';
        const visibleLines = this.#visibleLines(record);
        const existingIds = new Set(record.lines.map(line => line.id));
        for (const id of record.selected) {
          if (!existingIds.has(id)) record.selected.delete(id);
        }
        const selectedLineIds = Object.freeze(record.lines
          .filter(line => record.selected.has(line.id))
          .map(line => line.id));
        const approval = record.pendingApproval;
        const countdown = approval === null
          ? { seconds: null, expired: false }
          : approvalCountdown(approval.expiresAt);
        record.approvalSecondsRemaining = countdown.seconds;
        record.approvalExpired = countdown.expired;
        return Object.freeze({
          id: record.id,
          transport: isSsh ? 'ssh' : 'serial',
          path: isSsh ? record.label : record.path,
          name: isSsh ? '' : (this.#portFor(record)?.name || ''),
          baudRate: isSsh ? 0 : record.baudRate,
          kind: isSsh ? 'ssh' : record.kind,
          stableId: record.stableId,
          presencePolicy: record.presencePolicy ?? DEFAULT_PRESENCE_POLICY,
          absenceTimeoutMs: Number.isInteger(record.absenceTimeoutMs) ? record.absenceTimeoutMs : 0,
          reconnectDelaysMs: Array.isArray(record.reconnectDelaysMs)
            ? Object.freeze([...record.reconnectDelaysMs])
            : DEFAULT_RECONNECT_DELAYS_MS,
          lastSeen: record.lastSeen ?? null,
          offlineSince: record.offlineSince ?? null,
          reconnectAttempt: record.reconnectAttempt ?? null,
          offlineDurationMs: isSsh ? 0 : this.#offlineDurationMs(record),
          restoredAt: record.restoredAt ?? null,
          restoredFromPath: record.restoredFromPath ?? '',
          offlineExpected: isSsh ? false : isPresenceState(record.state),
          sendDisabled: isSsh ? false : isWriteBlockedState(record.state),
          flashDisabled: isSsh ? false : isWriteBlockedState(record.state),
          host: isSsh ? record.host : '',
          user: isSsh ? record.user : '',
          port: isSsh ? record.port : 0,
          label: isSsh ? record.label : '',
          identityFile: isSsh ? record.identityFile : '',
          state: record.state,
          status: record.state,
          statusMessage: record.statusMessage,
          error: record.error,
          external: record.external,
          socketOpen: record.socket !== null,
          lines: record.paused
            ? Object.freeze(record.lines.slice(0, Math.max(0, record.lines.length - record.pendingLineCount)))
            : record.lines,
          visibleLines,
          filteredCount: visibleLines.length,
          lineCount: record.lines.length,
          pendingLines: record.paused ? record.pendingLineCount : 0,
          paused: record.paused,
          autoScroll: record.autoScroll,
          droppedLines: record.droppedLines,
          bytesPerSecond: record.bytesPerSecond,
          linesPerSecond: record.linesPerSecond,
          rawMode: record.rawMode,
          parsedMode: !record.rawMode,
          levelFilter: Object.freeze([...record.levelFilter]),
          levels: Object.freeze([...record.levelFilter]),
          tagFilter: record.tagFilter,
          tagMode: record.tagMode,
          includeFilter: record.includeFilter,
          excludeFilter: record.excludeFilter,
          search: record.search,
          selectedLineIds,
          selectedCount: selectedLineIds.length,
          copyStatus: record.copyStatus,
          externalSessionAttached: record.external,
          pendingApproval: approval,
          approvalError: record.approvalError,
          approvalResolving: record.approvalResolving,
          approvalSecondsRemaining: record.approvalSecondsRemaining,
          approvalExpired: record.approvalExpired,
          filterCount: sessionFilterCount(record),
          filtersOpen: record.filtersOpen,
          searchOpen: record.searchOpen,
          sendDraft: Object.freeze({ ...record.sendDraft }),
          sendStatus: record.sendStatus,
          sendError: record.sendError,
          lastBytesWritten: record.lastBytesWritten,
          dataBits: record.dataBits,
          parity: record.parity,
          stopBits: record.stopBits,
          flow: record.flow,
          rts: record.rts,
          dtr: record.dtr,
          autoReconnect: record.autoReconnect,
          maxLines: record.maxLines,
        });
      }

      #buildSnapshot() {
        this.#ensureExpanded();
        const cards = this.#cards();
        const sessions = [];
        const views = new Map();
        for (const record of this.#sessions.values()) {
          const view = this.#buildSessionView(record);
          sessions.push(view);
          views.set(record.id, view);
        }
        const activeRecord = this.#activeSessionId === null
          ? null
          : this.#sessions.get(this.#activeSessionId) ?? null;
        const activeView = activeRecord === null ? null : views.get(activeRecord.id);
        const filterRecord = this.#filterSessionId === null
          ? null
          : this.#sessions.get(this.#filterSessionId) ?? null;
        const portsSnapshot = this.#portModel.getSnapshot();
        const selectedPort = activeRecord === null
          ? this.#portForCard(this.#activeCardId)
          : this.#portFor(activeRecord);
        const selectedDraft = this.#activeCardId !== null && this.#activeCardId.startsWith(DRAFT_CARD_PREFIX)
          ? this.#drafts.get(this.#activeCardId.slice(DRAFT_CARD_PREFIX.length)) ?? null
          : null;
        const panes = this.#layout === 'single'
          ? (activeRecord === null ? [] : [activeRecord.id])
          : [activeRecord?.id, this.#splitSessionId]
            .filter(id => typeof id === 'string' && id !== '');
        const mirror = activeView === null
          ? {}
          : {
            transport: activeView.transport,
            host: activeView.host,
            user: activeView.user,
            port: activeView.port,
            label: activeView.label,
            identityFile: activeView.identityFile,
            lines: activeView.lines,
            visibleLines: activeView.visibleLines,
            filteredCount: activeView.filteredCount,
            lineCount: activeView.lineCount,
            pendingLines: activeView.pendingLines,
            paused: activeView.paused,
            autoScroll: activeView.autoScroll,
            droppedLines: activeView.droppedLines,
            bytesPerSecond: activeView.bytesPerSecond,
            linesPerSecond: activeView.linesPerSecond,
            rawMode: activeView.rawMode,
            parsedMode: activeView.parsedMode,
            levelFilter: activeView.levelFilter,
            levels: activeView.levels,
            tagFilter: activeView.tagFilter,
            tagMode: activeView.tagMode,
            includeFilter: activeView.includeFilter,
            excludeFilter: activeView.excludeFilter,
            search: activeView.search,
            selectedLineIds: activeView?.selectedLineIds,
            selectedCount: activeView?.selectedCount,
            copyStatus: activeView?.copyStatus,
            externalSessionAttached: activeView?.external,
            pendingApproval: activeView?.pendingApproval,
            approvalError: activeView?.approvalError,
            approvalResolving: activeView?.approvalResolving,
            approvalSecondsRemaining: activeView?.approvalSecondsRemaining,
            approvalExpired: activeView?.approvalExpired,
            statusMessage: activeView?.statusMessage,
            error: activeView?.error,
            presencePolicy: activeView?.presencePolicy ?? DEFAULT_PRESENCE_POLICY,
            stableId: activeView?.stableId ?? '',
            lastSeen: activeView?.lastSeen ?? null,
            offlineSince: activeView?.offlineSince ?? null,
            reconnectAttempt: activeView?.reconnectAttempt ?? null,
            offlineDurationMs: activeView?.offlineDurationMs ?? 0,
            restoredAt: activeView?.restoredAt ?? null,
            restoredFromPath: activeView?.restoredFromPath ?? '',
            offlineExpected: activeView?.offlineExpected ?? false,
            sendDisabled: activeView?.sendDisabled ?? false,
            flashDisabled: activeView?.flashDisabled ?? false,
          };
        return {
          ...EMPTY_SERIAL_SNAPSHOT,
          ...mirror,
          status: activeRecord?.state ?? 'idle',
          session: sessionInfoOf(activeRecord),
          selectedPort,
          baudRate: activeRecord?.baudRate
            ?? selectedDraft?.baudRate
            ?? this.#settings.defaultBaudRate,
          sessions: Object.freeze(sessions),
          sessionCards: Object.freeze(cards),
          activeSessionId: this.#activeSessionId,
          activeCardId: this.#activeCardId,
          tabs: Object.freeze([...this.#tabs]),
          panes: Object.freeze(panes),
          layout: this.#layout,
          splitSessionId: this.#splitSessionId,
          sendMode: this.#sendMode,
          railCollapsed: this.#railCollapsed,
          settingsOpen: this.#settingsOpen,
          filterSessionId: this.#filterSessionId,
          filtersOpen: filterRecord !== null,
          filterSession: filterRecord === null ? null : views.get(filterRecord.id) ?? null,
          ports: Array.isArray(portsSnapshot.ports) ? portsSnapshot.ports : EMPTY_LINES,
          portsStatus: portsSnapshot.status,
          portsError: portsSnapshot.error,
          sessionListAvailable: this.#sessionListAvailable,
          sshFormOpen: this.#sshFormOpen,
          sshForm: this.#sshForm,
          sshStatus: this.#sshStatus,
          sshError: this.#sshError,
          sshAvailable: this.#sshAvailable,
          settings: this.#settings,
          settingsDraft: this.#settingsDraft,
          settingsStatus: this.#settingsStatus,
          settingsError: this.#settingsError,
          settingsLoadErrors: Object.freeze([...(Array.isArray(this.#settingsLoadErrors) ? this.#settingsLoadErrors : EMPTY_LINES)]),
          autoReconnect: activeRecord?.autoReconnect ?? this.#settings.autoReconnect !== false,
          maxLines: this.#settings.maxLines ?? SETTINGS_DEFAULTS.maxLines,
          maxBytes: this.#settings.maxBytes ?? SETTINGS_DEFAULTS.maxBytes,
        };
      }

      #publish() {
        if (this.#disposed) return;
        this.#snapshot = Object.freeze(this.#buildSnapshot());
        for (const listener of [...this.#listeners]) {
          try {
            listener();
          } catch {
            // A bad subscriber must not break the next frame.
          }
        }
      }
    }
const PANEL_CSS = `.dsl-panel {
  --dsl-bg: var(--dsw-alias-bg-base);
  --dsl-surface: var(--dsw-alias-bg-primary);
  --dsl-surface-muted: var(--dsw-alias-bg-layer-1);
  --dsl-text: var(--dsw-alias-label-primary);
  --dsl-muted: var(--dsw-alias-label-secondary);
  --dsl-faint: var(--dsw-alias-label-tertiary);
  --dsl-line: var(--dsw-alias-border-l1);
  --dsl-line-strong: var(--dsw-alias-border-l2);
  --dsl-primary: var(--dsw-alias-state-business-primary);
  --dsl-primary-hover: var(--dsw-alias-button-primary-hover);
  --dsl-on-primary: var(--dsw-alias-label-on-color);
  --dsl-accent: var(--dsw-alias-state-success-primary);
  --dsl-accent-ink: color-mix(in srgb, var(--dsw-alias-state-success-primary) 68%, var(--dsw-alias-label-primary));
  --dsl-accent-soft: color-mix(in srgb, var(--dsw-alias-state-success-primary) 12%, transparent);
  --dsl-success: var(--dsw-alias-state-success-primary);
  --dsl-success-ink: color-mix(in srgb, var(--dsw-alias-state-success-primary) 68%, var(--dsw-alias-label-primary));
  --dsl-success-soft: color-mix(in srgb, var(--dsw-alias-state-success-primary) 12%, transparent);
  --dsl-warn: var(--dsw-alias-state-warn-primary);
  --dsl-warn-soft: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 12%, transparent);
  --dsl-danger: var(--dsw-alias-state-error-primary);
  --dsl-danger-soft: color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent);
  --dsl-ai: var(--dsw-alias-json-tree-keyword);
  --dsl-ai-ink: color-mix(in srgb, var(--dsw-alias-json-tree-keyword) 78%, var(--dsw-alias-label-primary));
  --dsl-ai-soft: color-mix(in srgb, var(--dsw-alias-json-tree-keyword) 7%, var(--dsw-alias-bg-primary));
  --dsl-shadow: 0 1px 3px color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent);
  --dsl-font-ui: "PingFang SC", "HarmonyOS Sans SC", "Microsoft YaHei", "Inter", system-ui, sans-serif;
  --dsl-font-mono: ui-monospace, "Cascadia Code", "SFMono-Regular", "JetBrains Mono", Consolas, monospace;
  box-sizing: border-box;
  position: relative;
  display: flex;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: auto;
  color: var(--dsl-text);
  background: var(--dsl-bg);
  font-family: var(--dsl-font-ui);
  font-size: 13px;
  line-height: 1.45;
  container-type: inline-size;
  container-name: dsl;
}
.dsl-panel *,
.dsl-panel *::before,
.dsl-panel *::after { box-sizing: border-box; }
.dsl-panel button,
.dsl-panel input,
.dsl-panel select,
.dsl-panel textarea { font: inherit; }
.dsl-panel button { cursor: pointer; }
.dsl-panel :focus-visible {
  outline: 2px solid color-mix(in srgb, var(--dsl-primary) 60%, transparent);
  outline-offset: 1px;
}
.dsl-app {
  display: flex;
  flex-direction: column;
  gap: 10px;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 460px;
  padding: 12px 14px 8px;
  background: var(--dsl-bg);
  color: var(--dsl-text);
}
.dsl-appbar {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
  min-height: 44px;
  padding: 0 2px;
  flex: none;
}
.dsl-icon-btn {
  display: inline-grid;
  place-items: center;
  width: 30px;
  height: 30px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  color: var(--dsl-muted);
  flex: none;
}
.dsl-icon-btn:hover { background: var(--dsl-surface-muted); color: var(--dsl-text); }
.dsl-icon-btn svg { width: 17px; height: 17px; }
.dsl-sidebar-toggle svg { transition: transform .18s ease; }
.dsl-sidebar-collapsed .dsl-sidebar-toggle svg { transform: rotate(180deg); }
.dsl-brand { display: flex; align-items: center; gap: 9px; flex: none; min-width: 0; }
.dsl-brand-mark {
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border-radius: 8px;
  background: var(--dsl-primary);
  color: var(--dsl-on-primary);
  box-shadow: var(--dsl-shadow);
  flex: none;
}
.dsl-brand-mark svg { width: 18px; height: 18px; }
.dsl-brand-name {
  font-size: 15px;
  font-weight: 600;
  letter-spacing: -.1px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dsl-appbar-spacer { flex: 1; min-width: 4px; }
.dsl-status-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 10px;
  border: 1px solid var(--dsl-line);
  border-radius: 999px;
  background: var(--dsl-surface);
  color: var(--dsl-muted);
  font-size: 12px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 48%;
  min-width: 0;
  flex: 0 1 auto;
}
.dsl-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--dsl-success); flex: none; }
.dsl-dot-amber { background: var(--dsl-warn); }
.dsl-dot-blue { background: var(--dsl-primary); }
.dsl-dot-red { background: var(--dsl-danger); }
.dsl-dot-gray { background: var(--dsl-line-strong); }
.dsl-workspace {
  display: grid;
  grid-template-columns: 302px minmax(0, 1fr);
  gap: 10px;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  transition: grid-template-columns .18s ease;
}
.dsl-sidebar-collapsed .dsl-workspace { grid-template-columns: 0 minmax(0, 1fr); }
.dsl-sidebar-collapsed .dsl-rail { visibility: hidden; opacity: 0; overflow: hidden; padding: 0; }
.dsl-rail {
  min-width: 0;
  min-height: 0;
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-right: 2px;
  scrollbar-width: thin;
  transition: opacity .16s ease;
}
.dsl-rail-head {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  min-height: 30px;
  padding: 0 2px 2px;
  flex: none;
}
.dsl-rail-title { font-size: 12px; font-weight: 600; white-space: nowrap; }
.dsl-rail-count { color: var(--dsl-muted); font-size: 12px; white-space: nowrap; }
.dsl-rail-head .dsl-spacer { flex: 1; }
.dsl-tag {
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 6px;
  border-radius: 4px;
  background: var(--dsl-accent-soft);
  color: var(--dsl-accent-ink);
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
}
.dsl-tag-blue { background: color-mix(in srgb, var(--dsl-primary) 10%, transparent); color: var(--dsl-primary); }
.dsl-tag-gray { background: var(--dsl-surface-muted); color: var(--dsl-muted); }
.dsl-tag-green { background: var(--dsl-success-soft); color: var(--dsl-success-ink); }
.dsl-tag-orange { background: var(--dsl-warn-soft); color: var(--dsl-warn); }
.dsl-tag-red { background: var(--dsl-danger-soft); color: var(--dsl-danger); }
.dsl-tag-ai { background: var(--dsl-ai-soft); color: var(--dsl-ai-ink); }
.dsl-session-list { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.dsl-session {
  min-width: 0;
  border: 1px solid var(--dsl-line);
  border-radius: 8px;
  background: var(--dsl-surface);
  box-shadow: var(--dsl-shadow);
  overflow: hidden;
}
.dsl-session.dsl-expanded { border-color: color-mix(in srgb, var(--dsl-primary) 35%, var(--dsl-line)); }
.dsl-session.dsl-active-session .dsl-session-summary { box-shadow: inset 2px 0 0 var(--dsl-primary); }
.dsl-session.dsl-session-error { border-color: color-mix(in srgb, var(--dsl-danger) 40%, var(--dsl-line)); }
.dsl-session-summary {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 44px;
  padding: 0 10px;
  border: 0;
  background: transparent;
  color: var(--dsl-text);
  text-align: left;
  user-select: none;
}
.dsl-session-summary:hover { background: var(--dsl-surface-muted); }
.dsl-session-summary:focus-visible { outline-offset: -2px; }
.dsl-session-main { display: flex; flex-direction: column; min-width: 0; gap: 1px; flex: 1; }
.dsl-session-main b {
  font: 600 12.5px/1.35 var(--dsl-font-mono);
  color: var(--dsl-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dsl-session-main span {
  color: var(--dsl-muted);
  font-size: 12px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dsl-session-aside { margin-left: auto; display: flex; align-items: center; gap: 6px; flex: none; }
.dsl-session-rate { color: var(--dsl-muted); font: 12px/1 var(--dsl-font-mono); font-variant-numeric: tabular-nums; }
.dsl-session-chevron { width: 14px; height: 14px; color: var(--dsl-muted); transition: transform .16s ease; flex: none; }
.dsl-expanded .dsl-session-chevron { transform: rotate(180deg); }
.dsl-session-body {
  padding: 7px 10px 10px;
  border-top: 1px solid var(--dsl-line);
  background: var(--dsl-surface);
}
.dsl-presence-summary {
  display: flex;
  flex-direction: column;
  gap: 1px;
  margin: 0 0 6px;
  padding: 6px 8px;
  border: 1px solid var(--dsl-line);
  border-radius: 6px;
  background: var(--dsl-surface-muted);
  color: var(--dsl-muted);
  font-size: 12px;
  line-height: 1.45;
}
.dsl-presence-summary b { color: var(--dsl-text); font-size: 12px; }
.dsl-presence-summary.dsl-presence-offline {
  border-color: color-mix(in srgb, var(--dsl-warn) 35%, var(--dsl-line));
  background: var(--dsl-warn-soft);
}
.dsl-presence-summary.dsl-presence-offline b { color: var(--dsl-warn); }
.dsl-presence-summary.dsl-presence-ambiguous {
  border-color: color-mix(in srgb, var(--dsl-danger) 35%, var(--dsl-line));
  background: var(--dsl-danger-soft);
}
.dsl-presence-summary.dsl-presence-ambiguous b { color: var(--dsl-danger); }
.dsl-presence-summary.dsl-presence-reconnecting {
  border-color: color-mix(in srgb, var(--dsl-primary) 30%, var(--dsl-line));
  background: color-mix(in srgb, var(--dsl-primary) 8%, var(--dsl-surface));
}
.dsl-presence-summary.dsl-presence-reconnecting b { color: var(--dsl-primary); }
.dsl-presence-summary.dsl-presence-restored {
  border-color: color-mix(in srgb, var(--dsl-success) 35%, var(--dsl-line));
  background: var(--dsl-success-soft);
}
.dsl-presence-summary.dsl-presence-restored b { color: var(--dsl-success-ink); }
.dsl-presence-hint {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 6px;
  margin: 2px 0 6px;
  color: var(--dsl-muted);
  font-size: 11px;
  line-height: 1.45;
}
.dsl-presence-hint-text { flex: 1 1 100%; }
.dsl-presence-error { flex: 1 1 100%; color: var(--dsl-danger); }
.dsl-field {
  display: grid;
  grid-template-columns: 58px minmax(0, 1fr);
  align-items: center;
  gap: 8px;
  min-height: 29px;
  margin-bottom: 4px;
}
.dsl-field:last-child { margin-bottom: 0; }
.dsl-field > label {
  color: var(--dsl-muted);
  font-size: 12px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dsl-input,
.dsl-select {
  width: 100%;
  height: 29px;
  min-width: 0;
  padding: 0 8px;
  border: 1px solid var(--dsl-line);
  border-radius: 6px;
  background: var(--dsl-surface-muted);
  color: var(--dsl-text);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.dsl-input:hover,
.dsl-select:hover { border-color: var(--dsl-line-strong); }
.dsl-select {
  appearance: none;
  padding-right: 24px;
  background-image: linear-gradient(45deg, transparent 50%, var(--dsl-muted) 50%), linear-gradient(135deg, var(--dsl-muted) 50%, transparent 50%);
  background-position: calc(100% - 11px) 13px, calc(100% - 7px) 13px;
  background-size: 4px 4px, 4px 4px;
  background-repeat: no-repeat;
}
.dsl-select:disabled,
.dsl-input:disabled { color: var(--dsl-faint); opacity: .75; cursor: default; }
.dsl-port-row { display: flex; gap: 6px; min-width: 0; }
.dsl-port-row .dsl-icon-btn { width: 29px; height: 29px; border-color: var(--dsl-line); background: var(--dsl-surface); }
.dsl-checks {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  padding: 2px 0 7px;
}
.dsl-check {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 28px;
  color: var(--dsl-muted);
  font-size: 12px;
  white-space: nowrap;
}
.dsl-check input { width: 24px; height: 24px; margin: 0; accent-color: var(--dsl-primary); }
.dsl-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  width: 100%;
  height: 30px;
  padding: 0 10px;
  border: 1px solid var(--dsl-line);
  border-radius: 6px;
  background: var(--dsl-surface);
  color: var(--dsl-text);
  font-size: 12px;
  white-space: nowrap;
}
.dsl-btn:hover { background: var(--dsl-surface-muted); border-color: var(--dsl-line-strong); }
.dsl-btn.dsl-primary { border-color: var(--dsl-primary); background: var(--dsl-primary); color: var(--dsl-on-primary); }
.dsl-btn.dsl-primary:hover { background: var(--dsl-primary-hover); border-color: var(--dsl-primary-hover); }
.dsl-btn.dsl-small { height: 28px; width: auto; padding: 0 10px; }
.dsl-btn svg { width: 14px; height: 14px; }
.dsl-btn:disabled { opacity: .6; cursor: default; }
.dsl-session-empty {
  margin: 2px 0 6px;
  padding: 9px 10px;
  border: 1px dashed var(--dsl-line-strong);
  border-radius: 8px;
  background: var(--dsl-surface);
  color: var(--dsl-muted);
  font-size: 12px;
  line-height: 1.55;
}
.dsl-session-empty b { display: block; color: var(--dsl-text); font-size: 12px; margin-bottom: 2px; }
.dsl-error {
  margin: 2px 0 6px;
  padding: 7px 8px;
  border: 1px solid color-mix(in srgb, var(--dsl-danger) 35%, var(--dsl-line));
  border-radius: 6px;
  background: var(--dsl-danger-soft);
  color: var(--dsl-danger);
  font-size: 12px;
  line-height: 1.5;
}
.dsl-error b { display: block; color: var(--dsl-danger); font-size: 12px; }
.dsl-error code { font-family: var(--dsl-font-mono); font-size: 11px; color: var(--dsl-muted); overflow-wrap: anywhere; }
.dsl-terminal-card {
  position: relative;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  height: 100%;
  border: 1px solid var(--dsl-line);
  border-radius: 8px;
  background: var(--dsl-surface);
  box-shadow: var(--dsl-shadow);
  overflow: hidden;
  container-type: inline-size;
  container-name: dsl-terminal;
}
.dsl-terminal-tabs {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 40px;
  padding: 5px 8px;
  border-bottom: 1px solid var(--dsl-line);
  flex: none;
  min-width: 0;
}
.dsl-tab-scroll {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  flex: 1 1 auto;
  overflow-x: auto;
  scrollbar-width: thin;
}
.dsl-term-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 6px 0 10px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--dsl-muted);
  font-size: 12px;
  white-space: nowrap;
  flex: none;
}
.dsl-term-tab:hover { background: var(--dsl-surface-muted); color: var(--dsl-text); }
.dsl-term-tab .dsl-tab-port { font-family: var(--dsl-font-mono); font-size: 12px; }
.dsl-term-tab .dsl-tab-name { color: var(--dsl-muted); }
.dsl-term-tab.dsl-term-tab-active {
  border-color: color-mix(in srgb, var(--dsl-primary) 35%, var(--dsl-line));
  background: color-mix(in srgb, var(--dsl-primary) 10%, var(--dsl-surface));
  color: var(--dsl-primary);
  box-shadow: inset 0 -2px 0 var(--dsl-primary);
  font-weight: 600;
}
.dsl-term-tab.dsl-term-tab-active .dsl-tab-name { color: var(--dsl-primary); }
.dsl-term-tab.dsl-term-tab-split {
  border-color: color-mix(in srgb, var(--dsl-accent) 38%, var(--dsl-line));
  background: color-mix(in srgb, var(--dsl-accent) 10%, var(--dsl-surface));
  color: var(--dsl-accent-ink);
  box-shadow: inset 0 -2px 0 var(--dsl-accent);
}
.dsl-term-tab.dsl-term-tab-split .dsl-tab-name { color: var(--dsl-accent-ink); }
.dsl-term-tab.dsl-term-tab-active .dsl-tab-close { color: var(--dsl-primary); }
.dsl-tab-close {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--dsl-muted);
  flex: none;
}
.dsl-tab-close:hover { background: var(--dsl-line); color: var(--dsl-text); }
.dsl-tab-close svg { width: 11px; height: 11px; }
.dsl-tab-new {
  display: inline-grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border: 1px dashed var(--dsl-line-strong);
  border-radius: 6px;
  background: transparent;
  color: var(--dsl-muted);
  flex: none;
}
.dsl-tab-new:hover { border-color: var(--dsl-primary); color: var(--dsl-primary); }
.dsl-tab-new svg { width: 14px; height: 14px; }
.dsl-tabs-spacer { flex: 1; min-width: 8px; }
.dsl-send-mode,
.dsl-layout-switch {
  display: inline-flex;
  gap: 2px;
  padding: 2px;
  border: 1px solid var(--dsl-line);
  border-radius: 6px;
  background: var(--dsl-surface-muted);
  flex: none;
}
.dsl-send-mode button {
  height: 24px;
  padding: 0 8px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--dsl-muted);
  font-size: 12px;
  white-space: nowrap;
}
.dsl-send-mode button.dsl-on {
  background: var(--dsl-surface);
  color: var(--dsl-text);
  box-shadow: var(--dsl-shadow);
  font-weight: 500;
}
.dsl-layout-switch .dsl-icon-btn { width: 26px; height: 26px; border-radius: 4px; }
.dsl-layout-switch .dsl-icon-btn.dsl-on { background: var(--dsl-surface); color: var(--dsl-primary); box-shadow: var(--dsl-shadow); }
.dsl-terminal-subbar {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  min-height: 40px;
  padding: 0 10px;
  border-bottom: 1px solid var(--dsl-line);
  flex: none;
  flex-wrap: wrap;
  row-gap: 5px;
}
.dsl-search { position: relative; flex: 1 1 auto; min-width: 100px; max-width: 380px; }
.dsl-search svg {
  position: absolute;
  left: 8px;
  top: 8px;
  width: 14px;
  height: 14px;
  color: var(--dsl-muted);
  pointer-events: none;
}
.dsl-search input {
  width: 100%;
  height: 30px;
  padding: 0 54px 0 28px;
  border: 1px solid var(--dsl-line);
  border-radius: 6px;
  background: var(--dsl-surface-muted);
  color: var(--dsl-text);
  font-size: 12px;
}
.dsl-search input::placeholder { color: var(--dsl-faint); }
.dsl-search kbd {
  position: absolute;
  right: 6px;
  top: 6px;
  height: 18px;
  padding: 0 5px;
  border: 1px solid var(--dsl-line);
  border-radius: 4px;
  background: var(--dsl-surface);
  color: var(--dsl-muted);
  font: 12px/17px var(--dsl-font-ui);
}
.dsl-filter-summary {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 8px;
  border: 1px solid var(--dsl-line);
  border-radius: 6px;
  background: var(--dsl-surface);
  color: var(--dsl-muted);
  font-size: 12px;
  white-space: nowrap;
  flex: none;
}
.dsl-filter-summary b { color: var(--dsl-text); font-weight: 500; }
.dsl-filter-summary svg { width: 13px; height: 13px; }
.dsl-subbar-spacer { flex: 1; }
.dsl-line-count { color: var(--dsl-muted); font-size: 12px; white-space: nowrap; font-variant-numeric: tabular-nums; }
.dsl-mini-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 8px;
  border: 1px solid var(--dsl-line);
  border-radius: 6px;
  background: var(--dsl-surface);
  color: var(--dsl-muted);
  font-size: 12px;
  white-space: nowrap;
  flex: none;
}
.dsl-mini-btn svg { width: 13px; height: 13px; color: var(--dsl-ai); }
.dsl-mini-btn:hover { background: var(--dsl-surface-muted); border-color: var(--dsl-line-strong); }
.dsl-copy-status { color: var(--dsl-success-ink); font-size: 12px; white-space: nowrap; }
.dsl-copy-status.dsl-send-error { color: var(--dsl-danger); }
.dsl-split-area {
  display: grid;
  min-height: 0;
  gap: 6px;
  padding: 0;
  background: var(--dsl-surface-muted);
  flex: 1 1 auto;
}
.dsl-split-area[data-layout="split-v"] {
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  padding: 6px;
}
.dsl-split-area[data-layout="split-h"] {
  grid-template-rows: minmax(0, 1fr) minmax(0, 1fr);
  padding: 6px;
}
.dsl-pane {
  position: relative;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  border: 1px solid var(--dsl-line);
  border-radius: 6px;
  background: var(--dsl-surface);
  container-type: inline-size;
  container-name: dsl-pane;
}
.dsl-split-area[data-layout="single"] .dsl-pane { border: 0; border-radius: 0; }
.dsl-pane.dsl-pane-active { border-color: var(--dsl-primary); box-shadow: inset 2px 0 0 var(--dsl-primary); }
.dsl-pane.dsl-pane-secondary-split {
  border-color: color-mix(in srgb, var(--dsl-accent) 45%, var(--dsl-line));
  box-shadow: inset 2px 0 0 var(--dsl-accent);
}
.dsl-pane.dsl-pane-active.dsl-pane-secondary-split { box-shadow: inset 2px 0 0 var(--dsl-accent); }
.dsl-pane-actions {
  display: flex;
  align-items: center;
  gap: 3px;
  min-width: 0;
  min-height: 34px;
  height: 34px;
  padding: 0 6px;
  border-top: 1px solid var(--dsl-line);
  background: var(--dsl-surface-muted);
  color: var(--dsl-muted);
  font-size: 12px;
  position: static;
  flex: none;
  overflow: hidden;
}
.dsl-pane-actions .dsl-spacer { flex: 1; }
.dsl-pane-actions .dsl-icon-btn { width: 25px; height: 25px; }
.dsl-pane-actions .dsl-icon-btn svg { width: 14px; height: 14px; }
.dsl-pane-actions .dsl-filter-summary { height: 25px; padding: 0 6px; font-size: 12px; }
.dsl-pane-actions .dsl-filter-summary svg { width: 12px; height: 12px; }
.dsl-pane-metric { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; font-size: 12px; }
.dsl-pane-metric b { color: var(--dsl-text); font: 600 12px/1 var(--dsl-font-mono); font-variant-numeric: tabular-nums; }
.dsl-log {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  font-family: var(--dsl-font-mono);
  font-size: 12px;
  line-height: 1.65;
  scrollbar-width: thin;
  background: var(--dsl-surface);
}
.dsl-log-empty {
  padding: 28px 16px;
  text-align: center;
  color: var(--dsl-muted);
  font: 12px/1.6 var(--dsl-font-ui);
}
.dsl-log-row {
  display: grid;
  grid-template-columns: 96px 42px 42px minmax(0, 1fr);
  align-items: start;
  min-height: 27px;
  padding: 3px 10px;
  border-bottom: 1px solid var(--dsl-surface-muted);
  border-left: 2px solid transparent;
  font-variant-numeric: tabular-nums;
  cursor: default;
}
.dsl-log-row:hover { background: var(--dsl-surface-muted); }
.dsl-log-row.dsl-selected {
  background: color-mix(in srgb, var(--dsl-primary) 8%, var(--dsl-surface));
  box-shadow: inset 2px 0 0 var(--dsl-primary);
}
.dsl-log-row.dsl-source-agent { box-shadow: inset 2px 0 0 var(--dsl-ai); }
.dsl-log-row.dsl-source-flash { box-shadow: inset 2px 0 0 var(--dsl-accent); }
.dsl-log-row.dsl-log-line-human { border-left-color: var(--dsl-warn); }
.dsl-log-row.dsl-log-event {
  background: var(--dsl-success-soft);
  box-shadow: inset 2px 0 0 var(--dsl-success);
}
.dsl-log-row.dsl-log-event .dsl-log-msg { color: var(--dsl-success-ink); }
.dsl-log-time { color: var(--dsl-muted); padding-top: 1px; white-space: nowrap; }
.dsl-log-dir { color: var(--dsl-muted); padding-top: 1px; font-size: 12px; white-space: nowrap; }
.dsl-log-dir.dsl-rx { color: var(--dsl-accent-ink); }
.dsl-log-dir.dsl-tx { color: var(--dsl-primary); }
.dsl-log-dir.dsl-sys { color: var(--dsl-muted); }
.dsl-log-level {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 18px;
  width: 18px;
  margin-top: 1px;
  padding: 0 3px;
  border-radius: 3px;
  background: var(--dsl-surface-muted);
  color: var(--dsl-muted);
  font: 600 12px/18px var(--dsl-font-ui);
}
.dsl-lv-i { color: var(--dsl-primary); background: color-mix(in srgb, var(--dsl-primary) 10%, transparent); }
.dsl-lv-w { color: var(--dsl-warn); background: var(--dsl-warn-soft); }
.dsl-lv-e { color: var(--dsl-danger); background: var(--dsl-danger-soft); }
.dsl-lv-d { color: var(--dsl-muted); background: var(--dsl-surface-muted); }
.dsl-lv-v { color: var(--dsl-ai-ink); background: var(--dsl-ai-soft); }
.dsl-log-msg {
  min-width: 0;
  color: var(--dsl-text);
  padding-top: 1px;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
.dsl-log-msg .dsl-tag {
  height: 18px;
  padding: 0 4px;
  margin-right: 5px;
  vertical-align: 1px;
  font: 600 12px/18px var(--dsl-font-mono);
  background: var(--dsl-surface-muted);
  color: var(--dsl-text);
}
.dsl-log-msg .dsl-tag-ai { background: var(--dsl-ai-soft); color: var(--dsl-ai-ink); }
.dsl-log-msg .dsl-tag-flash { background: var(--dsl-accent-soft); color: var(--dsl-accent-ink); }
.dsl-log-msg .dsl-tag-human { background: var(--dsl-warn-soft); color: var(--dsl-warn); }
.dsl-log-msg .dsl-num { color: var(--dsl-accent); }
.dsl-log-msg .dsl-muted { color: var(--dsl-faint); }
.dsl-log-msg .dsl-err { color: var(--dsl-danger); }
.dsl-hit { background: color-mix(in srgb, var(--dsl-warn) 24%, transparent); color: var(--dsl-text); border-radius: 2px; }
.dsl-ansi-30, .dsl-ansi-90 { color: var(--dsl-faint); }
.dsl-ansi-31, .dsl-ansi-91, .dsl-ansi-37, .dsl-ansi-97 { color: var(--dsl-danger); }
.dsl-ansi-32, .dsl-ansi-92 { color: var(--dsl-success); }
.dsl-ansi-33, .dsl-ansi-93 { color: var(--dsl-warn); }
.dsl-ansi-34, .dsl-ansi-94, .dsl-ansi-35, .dsl-ansi-95, .dsl-ansi-36, .dsl-ansi-96 { color: var(--dsl-primary); }
.dsl-term-composer {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  min-height: 36px;
  padding: 4px 6px;
  border-top: 1px solid var(--dsl-line);
  background: var(--dsl-surface);
  position: static;
  flex: none;
}
.dsl-term-composer .dsl-tc-input {
  flex: 1 1 90px;
  min-width: 60px;
  height: 28px;
  padding: 0 7px;
  border: 1px solid var(--dsl-line);
  border-radius: 5px;
  background: var(--dsl-surface-muted);
  color: var(--dsl-text);
  font: 12px/1.2 var(--dsl-font-mono);
}
.dsl-term-composer .dsl-tc-input::placeholder { color: var(--dsl-faint); }
.dsl-term-composer .dsl-tc-input:focus { outline: 1px solid var(--dsl-primary); outline-offset: -1px; }
.dsl-tc-seg {
  display: inline-flex;
  gap: 1px;
  padding: 1px;
  border: 1px solid var(--dsl-line);
  border-radius: 5px;
  background: var(--dsl-surface-muted);
  flex: none;
}
.dsl-tc-seg button {
  height: 24px;
  padding: 0 5px;
  border: 0;
  border-radius: 3px;
  background: transparent;
  color: var(--dsl-muted);
  font-size: 12px;
}
.dsl-tc-seg button.dsl-on { background: var(--dsl-surface); color: var(--dsl-text); box-shadow: var(--dsl-shadow); }
.dsl-tc-select {
  width: 62px;
  height: 28px;
  padding: 0 4px;
  border: 1px solid var(--dsl-line);
  border-radius: 5px;
  background: var(--dsl-surface-muted);
  color: var(--dsl-text);
  font-size: 12px;
  flex: none;
}
.dsl-tc-send {
  height: 28px;
  padding: 0 8px;
  border: 1px solid var(--dsl-primary);
  border-radius: 5px;
  background: var(--dsl-primary);
  color: var(--dsl-on-primary);
  font-size: 12px;
  flex: none;
}
.dsl-tc-send:hover { background: var(--dsl-primary-hover); }
.dsl-tc-send:disabled { opacity: .55; cursor: default; }
.dsl-term-input-line {
  display: none;
  align-items: center;
  gap: 6px;
  min-height: 28px;
  padding: 3px 8px 3px 4px;
  border-top: 1px solid var(--dsl-surface-muted);
  background: var(--dsl-surface);
  font: 12px/1.4 var(--dsl-font-mono);
  position: sticky;
  bottom: 0;
  margin-top: auto;
  z-index: 1;
}
.dsl-send-cli .dsl-term-input-line { display: flex; }
.dsl-send-cli .dsl-term-composer { display: none; }
.dsl-term-prompt { color: var(--dsl-primary); font-weight: 600; flex: none; }
.dsl-term-entry {
  flex: 1 1 auto;
  min-width: 1px;
  height: 24px;
  padding: 0;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--dsl-text);
  font: 12px/1.4 var(--dsl-font-mono);
  caret-color: var(--dsl-primary);
}
.dsl-term-entry::placeholder { color: var(--dsl-faint); }
.dsl-term-entry:focus { outline: 0; }
.dsl-pane-send-status {
  padding: 0 8px;
  color: var(--dsl-muted);
  font-size: 12px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dsl-pane-send-status.dsl-send-error { color: var(--dsl-danger); }
.dsl-approval {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 7px 9px;
  border-bottom: 1px solid color-mix(in srgb, var(--dsl-warn) 35%, var(--dsl-line));
  background: var(--dsl-warn-soft);
  color: var(--dsl-warn);
  flex: none;
}
.dsl-approval svg { width: 15px; height: 15px; margin-top: 1px; flex: none; }
.dsl-approval-main { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 1px; }
.dsl-approval-main b { font-size: 12px; color: var(--dsl-text); }
.dsl-approval-main span { font-size: 12px; color: var(--dsl-muted); overflow-wrap: anywhere; }
.dsl-approval-actions { display: flex; align-items: center; gap: 5px; flex: none; }
.dsl-approval-actions .dsl-btn { width: auto; height: 26px; padding: 0 8px; font-size: 11px; }
.dsl-presence {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  padding: 6px 9px;
  border-bottom: 1px solid var(--dsl-line);
  background: var(--dsl-surface-muted);
  color: var(--dsl-text);
  font-size: 12px;
  line-height: 1.45;
  flex: none;
}
.dsl-presence .dsl-dot { margin-top: 5px; }
.dsl-presence-main { display: flex; flex-direction: column; gap: 1px; flex: 1; min-width: 0; }
.dsl-presence-main b { font-size: 12px; }
.dsl-presence-sub { color: var(--dsl-muted); }
.dsl-presence-bit { color: var(--dsl-muted); font-variant-numeric: tabular-nums; }
.dsl-presence-offline {
  border-bottom-color: color-mix(in srgb, var(--dsl-warn) 35%, var(--dsl-line));
  background: var(--dsl-warn-soft);
}
.dsl-presence-offline b { color: var(--dsl-warn); }
.dsl-presence-ambiguous {
  border-bottom-color: color-mix(in srgb, var(--dsl-danger) 35%, var(--dsl-line));
  background: var(--dsl-danger-soft);
}
.dsl-presence-ambiguous b { color: var(--dsl-danger); }
.dsl-presence-reconnecting {
  border-bottom-color: color-mix(in srgb, var(--dsl-primary) 30%, var(--dsl-line));
  background: color-mix(in srgb, var(--dsl-primary) 8%, var(--dsl-surface));
}
.dsl-presence-reconnecting b { color: var(--dsl-primary); }
.dsl-presence-restored {
  border-bottom-color: color-mix(in srgb, var(--dsl-success) 35%, var(--dsl-line));
  background: var(--dsl-success-soft);
}
.dsl-presence-restored b { color: var(--dsl-success-ink); }
.dsl-presence .dsl-btn { width: auto; flex: none; align-self: center; }
.dsl-term-composer.dsl-offline .dsl-tc-input,
.dsl-term-input-line.dsl-offline .dsl-term-entry { opacity: .7; }
.dsl-term-composer.dsl-offline .dsl-tc-input:disabled { cursor: not-allowed; }
.dsl-pane-error {
  padding: 6px 9px;
  border-bottom: 1px solid color-mix(in srgb, var(--dsl-danger) 30%, var(--dsl-line));
  background: var(--dsl-danger-soft);
  color: var(--dsl-danger);
  font-size: 12px;
  line-height: 1.45;
  flex: none;
}
.dsl-pane-error b { display: block; font-size: 12px; }
.dsl-pane-error code { font-family: var(--dsl-font-mono); color: var(--dsl-muted); font-size: 11px; overflow-wrap: anywhere; }
.dsl-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 30px 18px;
  text-align: center;
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
}
.dsl-empty-art { display: grid; place-items: center; width: 46px; height: 46px; border-radius: 12px; background: var(--dsl-accent-soft); color: var(--dsl-accent); }
.dsl-empty-title { margin: 2px 0 0; font-size: 14px; font-weight: 600; }
.dsl-empty-body { margin: 0; color: var(--dsl-muted); font-size: 12px; max-width: 52ch; }
.dsl-empty-steps { margin: 1px 0 0; padding-left: 18px; text-align: left; color: var(--dsl-muted); font-size: 12px; line-height: 1.8; max-width: 58ch; }
.dsl-empty-actions { display: flex; align-items: center; gap: 8px; margin-top: 4px; }
.dsl-empty-actions .dsl-btn { width: auto; }
.dsl-scrim {
  position: absolute;
  inset: 0;
  z-index: 20;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding: 28px 16px;
  overflow: auto;
  background: color-mix(in srgb, var(--dsl-bg) 72%, transparent);
  backdrop-filter: blur(2px);
}
.dsl-sheet {
  width: min(560px, 100%);
  border: 1px solid var(--dsl-line);
  border-radius: 12px;
  background: var(--dsl-surface);
  box-shadow: 0 18px 50px color-mix(in srgb, var(--dsl-text) 18%, transparent);
  padding: 14px;
  color: var(--dsl-text);
  margin: auto;
}
.dsl-sheet.dsl-sheet-wide { width: min(640px, 100%); }
.dsl-sheet-head { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; }
.dsl-sheet-title { font-size: 13.5px; font-weight: 600; }
.dsl-sheet-subtitle { color: var(--dsl-muted); font-size: 12px; }
.dsl-sheet-head .dsl-spacer { flex: 1; }
.dsl-sheet-body { display: flex; flex-direction: column; gap: 6px; }
.dsl-sheet .dsl-field { grid-template-columns: 156px minmax(0, 1fr); }
.dsl-sheet-hint { color: var(--dsl-muted); font-size: 12px; line-height: 1.6; }
.dsl-sheet-status { color: var(--dsl-success); font-size: 12px; }
.dsl-sheet-status.dsl-sheet-error { color: var(--dsl-danger); }
.dsl-sheet-actions { display: flex; align-items: center; gap: 8px; margin-top: 10px; }
.dsl-sheet-actions .dsl-spacer { flex: 1; }
.dsl-sheet-actions .dsl-btn { width: auto; }
.dsl-level-row { display: flex; gap: 12px; flex-wrap: wrap; }
.dsl-level-check { display: inline-flex; align-items: center; gap: 5px; color: var(--dsl-muted); font-size: 12px; }
.dsl-level-check input { accent-color: var(--dsl-primary); }
.dsl-source-agent { color: var(--dsw-alias-json-tree-keyword); }
.dsl-source-human { color: var(--dsw-alias-state-warn-primary); }
.dsl-rail-action {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  padding: 0 7px;
  border: 1px solid var(--dsl-line);
  border-radius: 6px;
  background: var(--dsl-surface-muted);
  color: var(--dsl-muted);
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
  flex: none;
}
.dsl-rail-action:hover { color: var(--dsl-text); border-color: var(--dsl-line-strong); }
.dsl-rail-action.dsl-on {
  border-color: var(--dsl-primary);
  color: var(--dsl-primary);
  background: color-mix(in srgb, var(--dsl-primary) 10%, transparent);
}
.dsl-rail-head .dsl-tag {
  max-width: 96px;
  overflow: hidden;
  text-overflow: ellipsis;
  flex: 0 1 auto;
}
.dsl-ssh-form {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 9px;
  border: 1px solid var(--dsl-line);
  border-radius: 8px;
  background: var(--dsl-surface);
}
.dsl-ssh-form-head { display: flex; align-items: center; gap: 6px; }
.dsl-ssh-form-title { font-size: 12px; font-weight: 600; white-space: nowrap; }
.dsl-ssh-form-head .dsl-spacer { flex: 1; }
.dsl-ssh-form .dsl-field { grid-template-columns: 64px minmax(0, 1fr); margin-bottom: 2px; }
.dsl-ssh-form-actions { display: flex; align-items: center; justify-content: flex-end; gap: 6px; }
.dsl-ssh-draft-body { display: flex; flex-direction: column; gap: 6px; padding: 9px 10px 10px; }
.dsl-ssh-draft-body .dsl-field { grid-template-columns: 96px minmax(0, 1fr); margin-bottom: 2px; }
.dsl-ssh-draft-body .dsl-ssh-form-actions { margin-top: 2px; }
.dsl-ssh-draft-body .dsl-btn { width: auto; }
.dsl-ssh-form-actions .dsl-btn { width: auto; }
.dsl-ssh-note { color: var(--dsl-muted); font-size: 11px; line-height: 1.45; }
.dsl-ssh-error { color: var(--dsl-danger); font-size: 11px; line-height: 1.45; }
.dsl-ssh-error code { color: var(--dsl-muted); font-size: 10.5px; }
.dsl-field code,
.dsl-ssh-body code {
  display: block;
  min-width: 0;
  padding: 3px 7px;
  border: 1px solid var(--dsl-line);
  border-radius: 5px;
  background: var(--dsl-surface-muted);
  color: var(--dsl-text);
  font: 11.5px/1.45 var(--dsl-font-mono);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
@container dsl (max-width: 720px) {
  .dsl-app { min-height: 0; padding: 8px; gap: 8px; }
  .dsl-workspace {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto minmax(0, 1fr);
    overflow: auto;
    gap: 8px;
  }
  .dsl-rail { max-height: 42vh; padding-right: 0; }
  .dsl-terminal-card { min-height: 430px; }
  .dsl-brand-name { font-size: 14px; }
  .dsl-status-pill { max-width: 44%; padding: 0 8px; }
  .dsl-sidebar-collapsed .dsl-workspace { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); }
  .dsl-sidebar-collapsed .dsl-terminal-card { min-height: 0; }
}
@container dsl (max-width: 560px) {
  .dsl-appbar { gap: 8px; }
  .dsl-brand { gap: 6px; }
  .dsl-brand-mark { width: 26px; height: 26px; }
  .dsl-brand-name { font-size: 13px; }
  .dsl-status-pill { max-width: 46%; }
  .dsl-rail-title, .dsl-rail-count { font-size: 12px; }
  .dsl-scrim { padding: 12px 8px; }
}
@container dsl-terminal (max-width: 560px) {
  .dsl-terminal-tabs { flex-wrap: wrap; min-height: 0; row-gap: 5px; }
  .dsl-tab-scroll { flex-basis: 100%; order: 1; }
  .dsl-send-mode { order: 2; }
  .dsl-layout-switch { order: 3; margin-left: auto; }
  .dsl-terminal-subbar { flex-wrap: wrap; padding: 6px 8px; row-gap: 5px; }
  .dsl-search { max-width: none; flex-basis: 100%; }
  .dsl-line-count { display: none; }
  .dsl-log-row { grid-template-columns: 90px 30px 30px minmax(0, 1fr); padding: 3px 6px; }
  .dsl-pane-actions { gap: 1px; padding: 0 4px; }
  .dsl-pane-actions .dsl-icon-btn { width: 24px; height: 24px; }
  .dsl-pane-metric.dsl-pane-metric-rate { display: none; }
  .dsl-term-composer { gap: 4px; padding: 4px; }
  .dsl-tc-select { width: 58px; }
  .dsl-tc-seg button { padding: 0 4px; }
}
@container dsl-pane (max-width: 320px) {
  .dsl-pane-actions .dsl-pane-metric-rate { display: none; }
  .dsl-pane-actions .dsl-filter-summary { padding: 0 4px; }
  .dsl-pane-actions .dsl-spacer { min-width: 0; }
  .dsl-term-composer { flex-wrap: wrap; gap: 3px; padding: 3px; }
  .dsl-term-composer .dsl-tc-input { flex: 1 1 100%; min-width: 0; }
  .dsl-tc-select { width: 48px; }
  .dsl-tc-seg button { padding: 0 3px; }
  .dsl-tc-send { padding: 0 6px; }
}
@media (prefers-reduced-motion: reduce) {
  .dsl-panel *,
  .dsl-panel *::before,
  .dsl-panel *::after {
    animation-duration: .001ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: .001ms !important;
  }
}
`;
const useRefSafe = typeof React.useRef === 'function' ? React.useRef : () => ({ current: null });
    const useEffectSafe = typeof React.useEffect === 'function' ? React.useEffect : () => {};

    function SerialLogIcon({ size = 16, active = false } = {}) {
      return h('svg', {
        viewBox: '0 0 24 24',
        width: size,
        height: size,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        focusable: false,
        style: { display: 'block', flex: '0 0 auto', opacity: active ? 1 : 0.85 },
      },
        h('rect', { x: 2.75, y: 4, width: 11.5, height: 9, rx: 2 }),
        h('path', { d: 'm6 7 2 2-2 2' }),
        h('path', { d: 'M10 11h2' }),
        h('path', { d: 'M16.5 7.5c2 1.2 3.2 3.2 3.2 5.5s-1.2 4.3-3.2 5.5' }),
        h('path', { d: 'M18.5 10.2c.8.8 1.2 1.7 1.2 2.8s-.4 2-1.2 2.8' }),
      );
    }

    function WarningGlyph() {
      return h('svg', {
        viewBox: '0 0 16 16',
        width: 15,
        height: 15,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.5,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        focusable: false,
        className: 'dsl-note-glyph',
      },
        h('path', { d: 'M8 2.2 14 13H2L8 2.2Z' }),
        h('path', { d: 'M8 6v3.2' }),
        h('circle', { cx: 8, cy: 11.2, r: 0.7, fill: 'currentColor', stroke: 'none' }),
      );
    }

    function ToolGlyph({ size = 15, children, viewBox = '0 0 24 24' } = {}, fallbackChildren) {
      return h('svg', {
        viewBox,
        width: size,
        height: size,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        focusable: false,
        style: { display: 'block', flex: '0 0 auto' },
      }, children ?? fallbackChildren);
    }

    function SearchGlyph({ size = 15 } = {}) {
      return ToolGlyph({ size }, [
        h('circle', { cx: 10.5, cy: 10.5, r: 5.75, key: 'circle' }),
        h('path', { d: 'm15 15 4.2 4.2', key: 'line' }),
      ]);
    }

    function PauseGlyph({ size = 15 } = {}) {
      return ToolGlyph({ size }, [
        h('rect', { x: 6.5, y: 5, width: 3, height: 14, rx: 1, key: 'left' }),
        h('rect', { x: 14.5, y: 5, width: 3, height: 14, rx: 1, key: 'right' }),
      ]);
    }

    function PlayGlyph({ size = 15 } = {}) {
      return ToolGlyph({ size }, [h('path', { d: 'm8 5 10 7-10 7V5Z', key: 'play' })]);
    }

    function ClearGlyph({ size = 15 } = {}) {
      return ToolGlyph({ size }, [
        h('path', { d: 'M5 7h14M9 7V5.5h6V7m-8 0 .8 12h8.4L17 7', key: 'body' }),
        h('path', { d: 'M10 10.5v5M14 10.5v5', key: 'lines' }),
      ]);
    }

    function SaveGlyph({ size = 15 } = {}) {
      return ToolGlyph({ size }, [
        h('path', { d: 'M5 4h11l3 3v13H5V4Z', key: 'outline' }),
        h('path', { d: 'M8 4v6h8V4M8 20v-6h8v6', key: 'detail' }),
      ]);
    }

    function CopyGlyph({ size = 15 } = {}) {
      return ToolGlyph({ size }, [
        h('rect', { x: 8, y: 8, width: 11, height: 11, rx: 2, key: 'back' }),
        h('path', { d: 'M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3', key: 'front' }),
      ]);
    }

    function RefreshGlyph({ size = 15 } = {}) {
      return ToolGlyph({ size }, [
        h('path', { d: 'M20 11a8 8 0 0 0-14.9-4L3 10', key: 'left' }),
        h('path', { d: 'M3 5v5h5', key: 'left-head' }),
        h('path', { d: 'M4 13a8 8 0 0 0 14.9 4L21 14', key: 'right' }),
        h('path', { d: 'M21 19v-5h-5', key: 'right-head' }),
      ]);
    }

    function FilterGlyph({ size = 15 } = {}) {
      return ToolGlyph({ size }, [
        h('path', { d: 'M4 5h16l-6.5 7.5V19l-3 1v-7.5L4 5Z', key: 'funnel' }),
      ]);
    }

    function SettingsGlyph({ size = 15 } = {}) {
      return ToolGlyph({ size }, [
        h('path', { d: 'M4 7h16M4 17h16', key: 'rails' }),
        h('circle', { cx: 9, cy: 7, r: 2, key: 'top' }),
        h('circle', { cx: 15, cy: 17, r: 2, key: 'bottom' }),
      ]);
    }

    function TerminalGlyph({ size = 16 } = {}) {
      return ToolGlyph({ size }, [
        h('rect', { x: 3, y: 4, width: 18, height: 16, rx: 2, key: 'frame' }),
        h('path', { d: 'm7 9 3 3-3 3M12 15h5', key: 'prompt' }),
      ]);
    }

    function PlusGlyph({ size = 15 } = {}) {
      return ToolGlyph({ size }, [h('path', { d: 'M12 5v14M5 12h14', key: 'plus' })]);
    }

    function CloseGlyph({ size = 12 } = {}) {
      return ToolGlyph({ size }, [h('path', { d: 'm6 6 12 12M18 6 6 18', key: 'close' })]);
    }

    function ChevronGlyph({ size = 14 } = {}) {
      return ToolGlyph({ size }, [h('path', { d: 'm6 9 6 6 6-6', key: 'chevron' })]);
    }

    function PanelChevronGlyph({ size = 17 } = {}) {
      return ToolGlyph({ size }, [
        h('path', { d: 'M14 6 8 12l6 6', key: 'arrow' }),
        h('path', { d: 'M20 4v16', key: 'edge' }),
      ]);
    }

    function SparkleGlyph({ size = 15 } = {}) {
      return ToolGlyph({ size }, [
        h('path', { d: 'M12 3 13.4 8.6 19 10l-5.6 1.4L12 17l-1.4-5.6L5 10l5.6-1.4L12 3Z', key: 'big' }),
        h('path', { d: 'M5 16l.7 2.3L8 19l-2.3.7L5 22l-.7-2.3L2 19l2.3-.7L5 16Z', key: 'small' }),
      ]);
    }

    function SendGlyph({ size = 14 } = {}) {
      return ToolGlyph({ size }, [
        h('path', { d: 'M10 14 21 3', key: 'top' }),
        h('path', { d: 'M21 3 14 21l-4-7-7-4 18-7Z', key: 'plane' }),
      ]);
    }

    function LayoutGlyph({ mode = 'single', size = 15 } = {}) {
      if (mode === 'split-v') {
        return ToolGlyph({ size }, [
          h('rect', { x: 4, y: 4, width: 7, height: 16, rx: 1.5, key: 'left' }),
          h('rect', { x: 13, y: 4, width: 7, height: 16, rx: 1.5, key: 'right' }),
        ]);
      }
      if (mode === 'split-h') {
        return ToolGlyph({ size }, [
          h('rect', { x: 4, y: 4, width: 16, height: 7, rx: 1.5, key: 'top' }),
          h('rect', { x: 4, y: 13, width: 16, height: 7, rx: 1.5, key: 'bottom' }),
        ]);
      }
      return ToolGlyph({ size }, [
        h('rect', { x: 4, y: 4, width: 16, height: 16, rx: 1.5, key: 'single' }),
      ]);
    }

    function leafText(node) {
      if (node === null || node === undefined || node === false || node === true) return '';
      if (typeof node === 'string' || typeof node === 'number') return String(node);
      if (Array.isArray(node)) return node.map(leafText).join(' ');
      if (typeof node === 'object') {
        if (node.type === 'style') return '';
        return leafText(node.props?.children ?? []);
      }
      return '';
    }

    function sanitizeId(value) {
      return String(value ?? '').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'session';
    }

    function kindLabel(t, kind) {
      return t(KIND_LABEL_KEY[kind] ?? 'kindUnknown');
    }

    function tagClassForState(state) {
      switch (state) {
        case 'connected':
          return 'dsl-tag dsl-tag-green';
        case 'connecting':
        case 'reconnecting':
          return 'dsl-tag dsl-tag-blue';
        case 'waiting-device':
          return 'dsl-tag dsl-tag-orange';
        case 'ambiguous':
          return 'dsl-tag dsl-tag-red';
        case 'flashing':
        case 'resuming':
        case 'disconnecting':
          return 'dsl-tag dsl-tag-orange';
        case 'error':
          return 'dsl-tag dsl-tag-red';
        case 'disconnected':
          return 'dsl-tag dsl-tag-gray';
        default:
          return 'dsl-tag dsl-tag-gray';
      }
    }

    function dotClassForState(state) {
      switch (state) {
        case 'connected':
          return 'dsl-dot';
        case 'connecting':
        case 'reconnecting':
        case 'flashing':
        case 'resuming':
        case 'disconnecting':
          return 'dsl-dot dsl-dot-blue';
        case 'ambiguous':
          return 'dsl-dot dsl-dot-red';
        case 'error':
          return 'dsl-dot dsl-dot-red';
        case 'disconnected':
          return 'dsl-dot dsl-dot-gray';
        default:
          return 'dsl-dot dsl-dot-amber';
      }
    }

    function formatRate(value) {
      const number = Number(value);
      if (!Number.isFinite(number) || number <= 0) return '0 B/s';
      if (number >= 1024 * 1024) return `${(number / (1024 * 1024)).toFixed(1)} MB/s`;
      if (number >= 1024) return `${(number / 1024).toFixed(1)} KB/s`;
      return `${Math.round(number)} B/s`;
    }

    function formatCount(value) {
      const number = Number(value);
      if (!Number.isFinite(number)) return '0';
      const rounded = Math.max(0, Math.round(number));
      return String(rounded).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    }

    function formatPresenceClock(value, fallback) {
      const date = hostTimeDate(value);
      if (date === null || Number.isNaN(date.getTime())) return fallback;
      const pad = (number, length = 2) => String(number).padStart(length, '0');
      return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
    }

    function formatPresenceDuration(value, t) {
      const number = Number(value);
      const totalSeconds = Number.isFinite(number) && number > 0 ? Math.floor(number / 1000) : 0;
      if (totalSeconds < 1) return t('durationUnderSecond');
      if (totalSeconds < 60) return t('durationSeconds', { seconds: totalSeconds });
      const minutes = Math.floor(totalSeconds / 60);
      const seconds = totalSeconds % 60;
      if (minutes < 60) return t('durationMinutes', { minutes, seconds });
      const hours = Math.floor(minutes / 60);
      return t('durationHours', { hours, minutes: minutes % 60 });
    }

    function presenceStatusBits(t, source) {
      const bits = [];
      if (source === null || source === undefined) return bits;
      if (source.lastSeen === null || source.lastSeen === undefined) {
        bits.push(t('presenceLastSeenUnknown'));
      } else {
        bits.push(t('presenceLastSeen', {
          time: formatPresenceClock(source.lastSeen, t('notAvailable')),
        }));
      }
      if (source.offlineSince !== null && source.offlineSince !== undefined) {
        bits.push(t('presenceOfflineFor', {
          duration: formatPresenceDuration(source.offlineDurationMs, t),
        }));
      }
      if (Number.isInteger(source.reconnectAttempt) && source.reconnectAttempt > 0) {
        bits.push(t('presenceReconnectAttempt', { count: source.reconnectAttempt }));
      }
      return bits;
    }

    function isPresenceEventLine(line) {
      if (line === null || typeof line !== 'object') return false;
      if (line.direction === 'tx') return false;
      const kind = typeof line.kind === 'string' ? line.kind : '';
      // The Host writes presence/offline workflow events with source 'agent';
      // they still belong to the device transcript, not to the AI output.
      if (kind === 'presence' || kind === 'offline' || kind === 'workflow') return true;
      if (typeof line.event === 'string' && line.event !== '') return true;
      if (kind !== 'event') return false;
      const source = normalizeSource(line.source);
      return source !== 'agent' && source !== 'flash' && source !== 'human';
    }

    function presenceEventInfo(t, line) {
      if (!isPresenceEventLine(line)) return null;
      const code = typeof line.event === 'string' ? line.event : '';
      const normalized = code.toLowerCase();
      const kind = typeof line.kind === 'string' ? line.kind : '';
      const raw = typeof line.text === 'string' ? line.text : '';
      let from = typeof line.fromPath === 'string' ? line.fromPath : '';
      let to = typeof line.toPath === 'string' ? line.toPath : '';
      if (from === '' && to === '') {
        const parsed = /(?:路径|path)[^0-9A-Za-z]*([^\s→]+)\s*→\s*([^\s]+)/i.exec(raw);
        if (parsed !== null) {
          from = parsed[1];
          to = parsed[2];
        }
      }
      const restoredRaw = /重新上线|已恢复|恢复连接|restored|reconnected|device (?:is )?online|reappear/i.test(raw);
      const offlineRaw = /设备离线|等待重新出现|offline|waiting for .*device/i.test(raw);
      if (/ambiguous/.test(normalized)
        || /歧义|多个串口匹配|多个设备匹配|multiple devices? match/i.test(raw)) {
        return { tag: t('stateAmbiguous'), text: t('presenceAmbiguousHint'), event: 'ambiguous' };
      }
      if (kind === 'offline') {
        return {
          tag: t('presenceOfflineExpected'),
          text: t('deviceOfflineEvent'),
          event: 'offline',
        };
      }
      if (/offline|lost|absent|sleep/.test(normalized) || offlineRaw) {
        return {
          tag: t('presenceOfflineExpected'),
          text: raw === '' || offlineRaw ? t('deviceOfflineEvent') : raw,
          event: code || 'offline',
        };
      }
      if (kind === 'presence' || restoredRaw || /restor|reconnect|online|ready|wake/.test(normalized)) {
        const text = from !== '' && to !== '' && from !== to
          ? t('presenceRestoredPath', { from, to })
          : (raw !== '' ? raw : t('presenceRestoredPlain'));
        return { tag: t('stateRestored'), text, event: code || 'restored' };
      }
      if (kind === 'workflow') {
        return { tag: null, text: raw, event: code || kind };
      }
      if (/waiting/.test(normalized)) {
        return { tag: t('stateWaitingDevice'), text: raw, event: code || 'waiting' };
      }
      if (/ambiguous/.test(normalized)) {
        return { tag: t('stateAmbiguous'), text: raw, event: code || 'ambiguous' };
      }
      return { tag: null, text: raw, event: code };
    }

    function presenceEventClass(event) {
      if (/restor|reconnect|online|ready|wake/.test(event)) return 'dsl-tag dsl-tag-green';
      if (/ambiguous/.test(event)) return 'dsl-tag dsl-tag-red';
      return 'dsl-tag dsl-tag-orange';
    }

    function renderPresenceEventLine(t, session, line, index) {
      const info = presenceEventInfo(t, line);
      if (info === null) return null;
      const lineKey = Number.isInteger(line.id) ? line.id : index;
      const pieces = [];
      if (info.tag !== null) {
        pieces.push(h('span', { className: presenceEventClass(info.event), key: 'event-tag' }, info.tag));
      }
      if (info.text !== '') pieces.push(info.text);
      return h('div', {
        className: 'dsl-log-row dsl-log-event',
        key: lineKey,
        'data-dsl-line': lineKey,
        'data-dsl-direction': 'sys',
        'data-dsl-source': 'device',
        'data-dsl-event': info.event,
        title: line.text,
        onClick: () => {},
      },
        h('span', { className: 'dsl-log-time' }, formatHostTime(line.hostTime, t('timeUnavailable'))),
        h('span', { className: 'dsl-log-dir dsl-sys' }, 'SYS'),
        h('span', { className: 'dsl-log-level' }, '·'),
        h('span', { className: 'dsl-log-msg' }, pieces),
      );
    }

    function downloadLogText(text, filename) {
      if (typeof document === 'undefined'
        || typeof Blob === 'undefined'
        || typeof URL === 'undefined'
        || typeof URL.createObjectURL !== 'function'
        || typeof document.createElement !== 'function') return false;
      const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      anchor.rel = 'noopener';
      anchor.click();
      if (typeof URL.revokeObjectURL === 'function') {
        if (typeof setTimeout === 'function') setTimeout(() => URL.revokeObjectURL(url), 0);
        else URL.revokeObjectURL(url);
      }
      return true;
    }

    function copyLogText(text) {
      if (typeof navigator === 'undefined'
        || !navigator.clipboard
        || typeof navigator.clipboard.writeText !== 'function') return false;
      try {
        const result = navigator.clipboard.writeText(String(text ?? ''));
        if (result && typeof result.catch === 'function') result.catch(() => {});
        return true;
      } catch {
        return false;
      }
    }

    function shortcutTargetIsEditable(target) {
      if (target === null || typeof target !== 'object') return false;
      const tagName = typeof target.tagName === 'string' ? target.tagName.toLowerCase() : '';
      if (tagName === 'input' || tagName === 'textarea' || tagName === 'select') return true;
      if (target.isContentEditable === true) return true;
      return typeof target.getAttribute === 'function' && target.getAttribute('contenteditable') === 'true';
    }

    function sendErrorLabel(t, session) {
      const value = session.sendError ?? '';
      if (value === '') return '';
      if (value === 'device/offline') return t('presenceOfflineBlocked');
      if (value === 'device/ambiguous') return t('presenceAmbiguousBlocked');
      if (value === 'serialLog/invalid-hex') return t('invalidHex');
      if (value === 'serialLog/non-ascii') return t('nonAsciiPayload');
      if (value === 'serialLog/empty-payload') return t('emptyPayload');
      if (value === 'serialLog/write-unavailable') return t('sessionWriteUnavailable');
      if (value === 'serialLog/write-failed' || value === 'serialLog/invalid-encoding'
        || value === 'serialLog/write-cancelled') {
        return t('sessionWriteFailed');
      }
      if (value.startsWith('serialLog/')) return t('sessionWriteFailed');
      return value;
    }

    function copyStatusLabel(t, session) {
      if (session.copyStatus === 'copied') return t('copySucceeded');
      if (session.copyStatus === 'ai-copied') return t('copyAiSummaryCopied');
      if (session.copyStatus === 'saved') return t('savedSession');
      if (session.copyStatus === 'failed') return t('copyFailed');
      return '';
    }

    function connectionErrorInfo(t, code) {
      const info = CONNECTION_ERROR_INFO[code] ?? DEFAULT_CONNECTION_ERROR;
      return {
        title: t(info.title),
        body: t(info.body),
        action: info.action,
      };
    }

    function renderHighlightedText(text, search, keyPrefix = 'h') {
      return splitSearchText(text, search).map((part, index) => (part.hit
        ? h('mark', { className: 'dsl-hit', key: `${keyPrefix}-hit-${index}` }, part.text)
        : part.text));
    }

    function renderAnsiText(text, search, keyPrefix = 'ansi') {
      const segments = parseAnsiSegments(text);
      if (segments.length === 0) return [text];
      return segments.map((segment, index) => {
        const content = renderHighlightedText(segment.text, search, `${keyPrefix}-${index}`);
        if (segment.color === null) return h('span', { key: `${keyPrefix}-${index}` }, content);
        return h('span', { className: `dsl-ansi-${segment.color}`, key: `${keyPrefix}-${index}` }, content);
      });
    }

    function renderLogLine(t, logModel, session, line, index) {
      if (isPresenceEventLine(line)) {
        return renderPresenceEventLine(t, session, line, index);
      }
      const parsed = session.rawMode ? null : parseEspLogLine(line.text);
      const isTx = line.direction === 'tx' || line.kind === 'tx';
      const source = normalizeSource(line.source) || (isTx ? 'human' : null);
      const direction = isTx ? 'tx' : (source === 'agent' || source === 'flash' ? 'sys' : 'rx');
      const level = parsed !== null && parsed.parsed
        ? parsed.level
        : (source === 'agent' || source === 'flash' ? 'V' : (source === 'human' ? 'W' : ''));
      const selected = session.selectedLineIds.includes(line.id);
      const classes = ['dsl-log-row'];
      if (selected) classes.push('dsl-selected');
      if (source === 'agent') classes.push('dsl-source-agent');
      if (source === 'flash') classes.push('dsl-source-flash');
      if (source === 'human') classes.push('dsl-source-human', 'dsl-log-line-human');
      const pieces = [];
      if (source === 'agent') pieces.push(h('span', { className: 'dsl-tag dsl-tag-ai', key: 'source' }, t('agentSource')));
      else if (source === 'flash') pieces.push(h('span', { className: 'dsl-tag dsl-tag-flash', key: 'source' }, t('flashSource')));
      else if (source === 'human') pieces.push(h('span', { className: 'dsl-tag dsl-tag-human', key: 'source' }, t('humanSource')));
      if (parsed !== null && parsed.parsed) {
        pieces.push(h('span', { className: 'dsl-tag', key: 'time-tag' }, `(${parsed.deviceTime})`));
        pieces.push(h('span', { className: 'dsl-log-tag-name', key: 'tag-name' },
          ...renderHighlightedText(`${parsed.tag}: `, session.search, 'tag')));
        pieces.push(...renderAnsiText(parsed.message, session.search, 'msg'));
      } else {
        pieces.push(...renderAnsiText(line.text, session.search, session.rawMode ? 'raw' : 'text'));
      }
      const lineKey = Number.isInteger(line.id) ? line.id : index;
      return h('div', {
        className: classes.join(' '),
        key: lineKey,
        'data-dsl-line': lineKey,
        'data-dsl-direction': direction,
        'data-dsl-source': source ?? 'device',
        title: line.text,
        onClick: () => logModel.toggleLine(line, session.id),
      },
        h('span', { className: 'dsl-log-time' }, formatHostTime(line.hostTime, t('timeUnavailable'))),
        h('span', { className: `dsl-log-dir dsl-${direction}` }, direction.toUpperCase()),
        h('span', { className: `dsl-log-level${level ? ` dsl-lv-${level.toLowerCase()}` : ''}` }, level || '·'),
        h('span', { className: 'dsl-log-msg' }, pieces),
      );
    }

function renderLogViewport({ t, logModel, session, emptyNode, children, logRefs }) {
      const lineCount = session.visibleLines.length;
      const attachLog = element => {
        if (!(logRefs instanceof Map)) return;
        if (element) logRefs.set(session.id, element);
        else logRefs.delete(session.id);
      };
      return h('div', {
        className: 'dsl-log',
        role: 'log',
        'aria-label': `${session.path} ${t('logHeading')}`,
        'data-dsl-log-session': session.id,
        ref: attachLog,
      },
        lineCount === 0
          ? emptyNode
          : session.visibleLines.map((line, index) => renderLogLine(t, logModel, session, line, index)),
        children,
      );
    }

    function renderTerminalPane({
      t,
      logModel,
      session,
      active,
      secondary,
      sendMode,
      focusSearch,
      logRefs,
      cliRefs,
      composerRefs,
    }) {
      const activate = () => {
        if (!active) logModel.activateSession(session.id);
      };
      const isSsh = session.transport === 'ssh';
      const paneSendMode = isSsh ? 'cli' : sendMode;
      const sendError = sendErrorLabel(t, session);
      const sendBlocked = session.sendDisabled === true;
      const flashBlocked = session.flashDisabled === true;
      const blockedTitle = action => (session.state === 'ambiguous'
        ? t('presenceAmbiguousBlocked')
        : t('offlineActionBlocked', { action }));
      const sendBlockedTitle = sendBlocked ? blockedTitle(t('offlineActionSend')) : '';
      const flashBlockedTitle = flashBlocked ? blockedTitle(t('offlineActionFlash')) : '';
      const focusCli = () => {
        const element = cliRefs instanceof Map ? cliRefs.get(session.id) : null;
        if (element && typeof element.focus === 'function') element.focus();
      };
      const onPointerDown = (event) => {
        const target = event !== null && typeof event === 'object' ? event.target : null;
        const closest = typeof target?.closest === 'function' ? target.closest('button') : null;
        if (closest !== null) return;
        activate();
        if (paneSendMode === 'cli') setTimeout(focusCli, 0);
      };
      const submitSend = () => {
        void logModel.writeSession(session.id);
      };
      const onSendKeyDown = (event) => {
        if (event && event.key === 'Enter' && event.shiftKey !== true) {
          if (typeof event.preventDefault === 'function') event.preventDefault();
          submitSend();
        }
      };
      const actionButton = (action, label, icon, options = {}) => h('button', {
        type: 'button',
        className: 'dsl-icon-btn',
        title: label,
        'aria-label': label,
        'aria-pressed': options.pressed === undefined ? undefined : options.pressed,
        disabled: options.disabled === true,
        'data-dsl-action': action,
        'data-dsl-session-id': session.id,
        onClick: options.onClick,
      }, icon);
      let emptyText = t('logEmpty');
      if (session.paused && session.pendingLines > 0) {
        emptyText = t('pausedPending', { count: session.pendingLines });
      } else if (session.lineCount > 0 && session.visibleLines.length === 0) {
        emptyText = t('noFilteredLines');
      } else if (session.state === 'waiting-device') {
        emptyText = t('stateWaitingDevice');
      } else if (session.state === 'ambiguous') {
        emptyText = t('stateAmbiguous');
      } else if (session.state === 'connected') {
        emptyText = t('logWaiting');
      }
      const emptyNode = h('div', { className: 'dsl-log-empty' }, emptyText);
      const approval = session.pendingApproval;
      const approvalNode = approval === null ? null : h('div', { className: 'dsl-approval', role: 'alert' },
        h(WarningGlyph, null),
        h('div', { className: 'dsl-approval-main' },
          h('b', null, t('approvalHeading')),
          h('span', null, t('approvalAction', { action: approval.action || t('flashSource') })),
          approval.reason === '' ? null : h('span', null, t('approvalReason', { reason: approval.reason })),
          h('span', null, session.approvalExpired
            ? t('approvalExpired')
            : (session.approvalSecondsRemaining === null
              ? ''
              : t('approvalExpiresIn', { seconds: session.approvalSecondsRemaining }))),
          session.approvalError === '' ? null : h('span', null, `${t('approvalFailed')}${session.approvalError}`),
        ),
        h('div', { className: 'dsl-approval-actions' },
          h('button', {
            type: 'button',
            className: 'dsl-btn dsl-primary',
            disabled: session.approvalResolving || session.approvalExpired || flashBlocked,
            title: flashBlocked ? flashBlockedTitle : undefined,
            'data-dsl-action': 'approval-allow',
            'data-dsl-session-id': session.id,
            onClick: () => { void logModel.resolveApproval('allow-once', session.id); },
          }, session.approvalResolving ? t('approvalResolving') : t('approvalApproveOnce')),
          h('button', {
            type: 'button',
            className: 'dsl-btn',
            disabled: session.approvalResolving || flashBlocked,
            title: flashBlocked ? flashBlockedTitle : undefined,
            'data-dsl-action': 'approval-reject',
            'data-dsl-session-id': session.id,
            onClick: () => { void logModel.resolveApproval('reject', session.id); },
          }, t('approvalReject')),
        ),
      );
      const errorInfo = session.error === null ? null : connectionErrorInfo(t, session.error.code);
      const errorNode = errorInfo === null ? null : h('div', { className: 'dsl-pane-error', role: 'alert' },
        h('b', null, errorInfo.title),
        h('span', null, ` ${errorInfo.body}`),
        h('code', null, ` ${session.error.code}${session.error.message ? ` · ${session.error.message}` : ''}`),
        h('button', {
          type: 'button',
          className: 'dsl-btn dsl-small',
          'data-dsl-action': 'retry',
          'data-dsl-session-id': session.id,
          onClick: () => { void logModel.retrySession(session.id); },
        }, t('retry')),
      );
      const presenceBits = presenceStatusBits(t, session);
      const presenceNode = (() => {
        if (isSsh) return null;
        if (session.state === 'waiting-device') {
          return h('div', {
            className: 'dsl-presence dsl-presence-offline',
            role: 'status',
            'data-dsl-presence': 'waiting-device',
            'data-dsl-session-id': session.id,
          },
            h('span', { className: 'dsl-dot dsl-dot-amber' }),
            h('div', { className: 'dsl-presence-main' },
              h('b', null, t('stateWaitingDevice')),
              h('span', { className: 'dsl-presence-sub' }, t('presenceOfflineExpected')),
              presenceBits.map((bit, index) => h('span', { className: 'dsl-presence-bit', key: index }, bit)),
            ),
          );
        }
        if (session.state === 'ambiguous') {
          return h('div', {
            className: 'dsl-presence dsl-presence-ambiguous',
            role: 'alert',
            'data-dsl-presence': 'ambiguous',
            'data-dsl-session-id': session.id,
          },
            h('span', { className: 'dsl-dot dsl-dot-red' }),
            h('div', { className: 'dsl-presence-main' },
              h('b', null, t('stateAmbiguous')),
              h('span', { className: 'dsl-presence-sub' }, t('presenceAmbiguousHint')),
              presenceBits.map((bit, index) => h('span', { className: 'dsl-presence-bit', key: index }, bit)),
            ),
            h('button', {
              type: 'button',
              className: 'dsl-btn dsl-small',
              'data-dsl-action': 'refresh-ports',
              'data-dsl-session-id': session.id,
              onClick: () => { void logModel.refreshPorts(); },
            }, RefreshGlyph({ size: 13 }), ' ', t('refreshPorts')),
          );
        }
        if (session.state === 'reconnecting') {
          return h('div', {
            className: 'dsl-presence dsl-presence-reconnecting',
            role: 'status',
            'data-dsl-presence': 'reconnecting',
            'data-dsl-session-id': session.id,
          },
            h('span', { className: 'dsl-dot dsl-dot-blue' }),
            h('div', { className: 'dsl-presence-main' },
              h('b', null, t('presenceReconnecting')),
              presenceBits.map((bit, index) => h('span', { className: 'dsl-presence-bit', key: index }, bit)),
            ),
          );
        }
        if (session.state === 'connected' && session.restoredAt !== null && session.restoredAt !== undefined) {
          const restoredText = session.restoredFromPath !== '' && session.restoredFromPath !== session.path
            ? t('presenceRestoredPath', { from: session.restoredFromPath, to: session.path })
            : t('presenceRestoredPlain');
          return h('div', {
            className: 'dsl-presence dsl-presence-restored',
            role: 'status',
            'data-dsl-presence': 'restored',
            'data-dsl-session-id': session.id,
          },
            h('span', { className: 'dsl-dot' }),
            h('div', { className: 'dsl-presence-main' },
              h('b', null, t('stateRestored')),
              h('span', { className: 'dsl-presence-sub' }, restoredText),
            ),
          );
        }
        return null;
      })();
      const attachComposer = element => {
        if (!(composerRefs instanceof Map)) return;
        if (element) composerRefs.set(session.id, element);
        else composerRefs.delete(session.id);
      };
      const attachCli = element => {
        if (!(cliRefs instanceof Map)) return;
        if (element) cliRefs.set(session.id, element);
        else cliRefs.delete(session.id);
      };
      const composerNode = paneSendMode === 'composer' ? h('div', {
        className: `dsl-term-composer${sendBlocked ? ' dsl-offline' : ''}`,
        'data-dsl-session-id': session.id,
      },
        h('input', {
          className: 'dsl-tc-input',
          type: 'text',
          ref: attachComposer,
          value: session.sendDraft.text,
          placeholder: t('sendPlaceholder'),
          'aria-label': `${session.path} ${t('sendPlaceholder')}`,
          title: sendBlocked ? sendBlockedTitle : undefined,
          disabled: sendBlocked,
          spellCheck: false,
          onKeyDown: onSendKeyDown,
          onChange: event => logModel.updateSendDraft(session.id, { text: event.target.value }),
        }),
        h('span', { className: 'dsl-tc-seg', role: 'group', 'aria-label': t('send') },
          h('button', {
            type: 'button',
            className: session.sendDraft.mode === 'text' ? 'dsl-on' : '',
            'data-dsl-send-format': 'text',
            disabled: sendBlocked,
            title: sendBlocked ? sendBlockedTitle : undefined,
            onClick: () => logModel.updateSendDraft(session.id, { mode: 'text' }),
          }, t('textMode')),
          h('button', {
            type: 'button',
            className: session.sendDraft.mode === 'hex' ? 'dsl-on' : '',
            'data-dsl-send-format': 'hex',
            disabled: sendBlocked,
            title: sendBlocked ? sendBlockedTitle : undefined,
            onClick: () => logModel.updateSendDraft(session.id, { mode: 'hex' }),
          }, t('hexMode')),
        ),
        h('select', {
          className: 'dsl-tc-select',
          'aria-label': t('lineEnding'),
          title: t('lineEnding'),
          value: session.sendDraft.lineEnding,
          disabled: session.sendDraft.mode === 'hex' || sendBlocked,
          title: sendBlocked ? sendBlockedTitle : undefined,
          onChange: event => logModel.updateSendDraft(session.id, { lineEnding: event.target.value }),
        },
          h('option', { value: 'CRLF' }, t('crlf')),
          h('option', { value: 'LF' }, t('lf')),
          h('option', { value: 'CR' }, t('cr')),
          h('option', { value: 'none' }, t('noLineEnding')),
        ),
        h('select', {
          className: 'dsl-tc-select',
          'aria-label': t('encoding'),
          title: t('encoding'),
          value: session.sendDraft.encoding,
          disabled: session.sendDraft.mode === 'hex' || sendBlocked,
          title: sendBlocked ? sendBlockedTitle : undefined,
          onChange: event => logModel.updateSendDraft(session.id, { encoding: event.target.value }),
        },
          h('option', { value: 'UTF-8' }, t('encodingUtf8')),
          h('option', { value: 'ASCII' }, t('encodingAscii')),
        ),
        h('button', {
          type: 'button',
          className: 'dsl-tc-send',
          disabled: session.sendStatus === 'sending' || sendBlocked,
          title: sendBlocked ? sendBlockedTitle : (sendError === '' ? t('send') : sendError),
          'data-dsl-action': 'send',
          'data-dsl-session-id': session.id,
          onClick: submitSend,
        }, t('send')),
      ) : null;
      const cliPlaceholder = isSsh ? t('sshCliPlaceholder') : t('cliPlaceholder');
      const cliNode = paneSendMode === 'cli' ? h('div', {
        className: `dsl-term-input-line${sendBlocked ? ' dsl-offline' : ''}`,
      },
        h('span', { className: 'dsl-term-prompt', 'aria-hidden': true }, '❯'),
        h('input', {
          className: 'dsl-term-entry',
          type: 'text',
          ref: attachCli,
          value: session.sendDraft.text,
          placeholder: cliPlaceholder,
          'aria-label': `${session.path} ${cliPlaceholder}`,
          title: sendBlocked ? sendBlockedTitle : undefined,
          disabled: sendBlocked,
          spellCheck: false,
          'data-dsl-cli-input': session.id,
          onKeyDown: onSendKeyDown,
          onChange: event => logModel.updateSendDraft(session.id, { text: event.target.value }),
        }),
      ) : null;
      const classes = ['dsl-pane'];
      if (active) classes.push('dsl-pane-active');
      if (secondary) classes.push('dsl-pane-secondary-split');
      return h('div', {
        className: classes.join(' '),
        key: session.id,
        'data-dsl-pane': session.id,
        'data-dsl-transport': isSsh ? 'ssh' : 'serial',
        'data-dsl-active': active ? 'true' : 'false',
        'data-dsl-presence': session.offlineExpected ? session.state : (session.restoredAt !== null ? 'restored' : 'online'),
        onPointerDown,
      },
        presenceNode,
        approvalNode,
        errorNode,
        renderLogViewport({ t, logModel, session, emptyNode, children: cliNode, logRefs }),
        h('div', {
          className: 'dsl-pane-actions',
          'data-dsl-pane-actions': session.id,
        },
          h('span', { className: 'dsl-pane-metric dsl-pane-metric-rate' },
            'RX ', h('b', null, formatRate(session.bytesPerSecond))),
          h('span', { className: 'dsl-pane-metric' },
            h('b', null, formatCount(session.lineCount)), ' ', t('rowsUnit')),
          copyStatusLabel(t, session) === ''
            ? null
            : h('span', { className: 'dsl-copy-status', 'aria-live': 'polite' }, copyStatusLabel(t, session)),
          sendError === ''
            ? null
            : h('span', {
              className: 'dsl-copy-status dsl-send-error',
              title: session.sendError,
              'aria-live': 'polite',
              'data-dsl-send-error': session.id,
            }, sendError),
          h('span', { className: 'dsl-spacer' }),
          actionButton('search', `${t('search')} ${session.path}`, h(SearchGlyph, { size: 14 }), {
            onClick: () => {
              logModel.activateSession(session.id);
              if (typeof focusSearch === 'function') focusSearch();
            },
          }),
          h('button', {
            type: 'button',
            className: 'dsl-filter-summary',
            title: t('filterOpen', { path: session.path }),
            'aria-label': t('filterOpen', { path: session.path }),
            'data-dsl-action': 'filter',
            'data-dsl-session-id': session.id,
            onClick: () => logModel.toggleFilters(session.id),
          }, h(FilterGlyph, { size: 12 }), t('filterButton'), ' ',
            h('b', null, session.filterCount)),
          actionButton(
            'pause',
            `${session.paused ? t('resume') : t('pause')} ${session.path}`,
            session.paused ? h(PlayGlyph, { size: 14 }) : h(PauseGlyph, { size: 14 }),
            { onClick: () => logModel.togglePause(session.id), pressed: session.paused },
          ),
          actionButton('clear', `${t('clear')} ${session.path}`, h(ClearGlyph, { size: 14 }), {
            onClick: () => logModel.clear(session.id),
          }),
          actionButton('save', t('saveSession', { path: session.path }), h(SaveGlyph, { size: 14 }), {
            onClick: () => {
              const saved = downloadLogText(logModel.exportText(session.id), `serial-log-${session.path || 'session'}.txt`);
              if (saved) logModel.markSaved(session.id);
            },
          }),
          actionButton('ai-summary', `${t('aiSummary')} ${session.path}`, h(SparkleGlyph, { size: 14 }), {
            onClick: () => {
              const copied = copyLogText(logModel.getAiSummary({ limit: 200 }, session.id));
              logModel.setCopyStatus(copied ? 'ai-copied' : 'failed', session.id);
            },
          }),
        ),
        composerNode,
      );
    }

    function renderSettingsSheet(t, snapshot, logModel) {
      if (snapshot.settingsOpen !== true) return null;
      const draft = snapshot.settingsDraft ?? SETTINGS_DEFAULTS;
      const status = snapshot.settingsStatus ?? { type: 'idle', message: '' };
      const loadErrors = Array.isArray(snapshot.settingsLoadErrors) ? snapshot.settingsLoadErrors : [];
      const close = () => logModel.setSettingsOpen(false);
      const update = patch => logModel.updateSettingsDraft(patch);
      return h('div', {
        className: 'dsl-scrim',
        onClick: close,
        'data-dsl-settings-scrim': 'true',
      },
        h('div', {
          className: 'dsl-sheet',
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': t('settingsHeading'),
          'data-dsl-settings': 'true',
          onClick: event => event.stopPropagation(),
        },
          h('div', { className: 'dsl-sheet-head' },
            h(SettingsGlyph, { size: 16 }),
            h('span', { className: 'dsl-sheet-title' }, t('settingsHeading')),
            h('span', { className: 'dsl-spacer' }),
            h('button', {
              type: 'button',
              className: 'dsl-icon-btn',
              title: t('closeSettings'),
              'aria-label': t('closeSettings'),
              onClick: close,
            }, h(CloseGlyph, { size: 13 })),
          ),
          h('div', { className: 'dsl-sheet-body' },
            h('div', { className: 'dsl-field' },
              h('label', { htmlFor: 'dsl-settings-baud' }, t('settingsDefaultBaud')),
              h('input', {
                id: 'dsl-settings-baud',
                className: 'dsl-input',
                type: 'number',
                min: 1,
                value: draft.defaultBaudRate,
                onChange: event => update({ defaultBaudRate: event.target.value }),
              }),
            ),
            h('div', { className: 'dsl-field' },
              h('label', { htmlFor: 'dsl-settings-lines' }, t('settingsMaxLines')),
              h('input', {
                id: 'dsl-settings-lines',
                className: 'dsl-input',
                type: 'number',
                min: 1000,
                max: 1000000,
                value: draft.maxLines,
                onChange: event => update({ maxLines: event.target.value }),
              }),
            ),
            h('div', { className: 'dsl-field' },
              h('label', { htmlFor: 'dsl-settings-bytes' }, t('settingsMaxBytes')),
              h('input', {
                id: 'dsl-settings-bytes',
                className: 'dsl-input',
                type: 'number',
                min: 1048576,
                max: 268435456,
                value: draft.maxBytes,
                onChange: event => update({ maxBytes: event.target.value }),
              }),
            ),
            h('div', { className: 'dsl-field' },
              h('label', { htmlFor: 'dsl-settings-autoreconnect' }, t('settingsAutoReconnect')),
              h('input', {
                id: 'dsl-settings-autoreconnect',
                type: 'checkbox',
                checked: draft.autoReconnect === true,
                onChange: event => update({ autoReconnect: event.target.checked }),
              }),
            ),
            h('div', { className: 'dsl-field' },
              h('label', { htmlFor: 'dsl-settings-raw' }, t('settingsDefaultRawMode')),
              h('input', {
                id: 'dsl-settings-raw',
                type: 'checkbox',
                checked: draft.defaultRawMode === true,
                onChange: event => update({ defaultRawMode: event.target.checked }),
              }),
            ),
            h('p', { className: 'dsl-sheet-hint' }, t('settingsHint')),
            h('p', { className: 'dsl-sheet-hint' }, `${t('settingsLinesHint')} · ${t('settingsBytesHint')}`),
            h('p', { className: 'dsl-sheet-hint' }, t('settingsValidationHint')),
            loadErrors.length === 0 ? null : h('p', { className: 'dsl-sheet-status dsl-sheet-error' }, t('settingsLoadWarning', { count: loadErrors.length })),
            status.type === 'error'
              ? h('p', { className: 'dsl-sheet-status dsl-sheet-error' }, `${t('settingsSaveFailed')} ${status.message ?? ''}`)
              : null,
            status.type === 'saved'
              ? h('p', { className: 'dsl-sheet-status' }, t('settingsSaved'))
              : null,
          ),
          h('div', { className: 'dsl-sheet-actions' },
            h('span', { className: 'dsl-spacer' }),
            h('button', { type: 'button', className: 'dsl-btn', onClick: close }, t('closeSettings')),
            h('button', {
              type: 'button',
              className: 'dsl-btn dsl-primary',
              'data-dsl-action': 'settings-save',
              onClick: () => logModel.saveSettings(),
            }, t('settingsSave')),
          ),
        ),
      );
    }

    function renderFilterSheet(t, snapshot, logModel) {
      const session = snapshot.filterSession;
      if (snapshot.filtersOpen !== true || session === null) return null;
      const close = () => logModel.closeFilters();
      const levels = [
        ['I', 'levelInfo'],
        ['W', 'levelWarn'],
        ['E', 'levelError'],
        ['D', 'levelDebug'],
        ['V', 'levelVerbose'],
      ];
      const levelChecked = level => session.levelFilter.length === 0 || session.levelFilter.includes(level);
      return h('div', { className: 'dsl-scrim', onClick: close, 'data-dsl-filters-scrim': 'true' },
        h('div', {
          className: 'dsl-sheet dsl-sheet-wide',
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': t('filtersHeading'),
          'data-dsl-filters': session.id,
          onClick: event => event.stopPropagation(),
        },
          h('div', { className: 'dsl-sheet-head' },
            h(FilterGlyph, { size: 16 }),
            h('span', { className: 'dsl-sheet-title' }, t('filtersHeading')),
            h('span', { className: 'dsl-sheet-subtitle' }, session.path),
            h('span', { className: 'dsl-spacer' }),
            h('button', {
              type: 'button',
              className: 'dsl-icon-btn',
              title: t('filterClose'),
              'aria-label': t('filterClose'),
              onClick: close,
            }, h(CloseGlyph, { size: 13 })),
          ),
          h('div', { className: 'dsl-sheet-body' },
            h('div', { className: 'dsl-field' },
              h('label', null, t('levelFilter')),
              h('div', { className: 'dsl-level-row' },
                levels.map(([level, key]) => h('label', { className: 'dsl-level-check', key: level },
                  h('input', {
                    type: 'checkbox',
                    checked: levelChecked(level),
                    'data-dsl-level': level,
                    onChange: () => logModel.toggleLevel(level, session.id),
                  }),
                  t(key),
                )),
              ),
            ),
            h('div', { className: 'dsl-field' },
              h('label', { htmlFor: 'dsl-filter-tag' }, t('tagFilter')),
              h('input', {
                id: 'dsl-filter-tag',
                className: 'dsl-input',
                type: 'text',
                value: session.tagFilter,
                placeholder: t('tagPlaceholder'),
                onChange: event => logModel.setTagFilter(event.target.value, undefined, session.id),
              }),
            ),
            h('div', { className: 'dsl-field' },
              h('label', { htmlFor: 'dsl-filter-tag-mode' }, t('tagMode')),
              h('select', {
                id: 'dsl-filter-tag-mode',
                className: 'dsl-select',
                value: session.tagMode,
                onChange: event => logModel.setTagMode(event.target.value, session.id),
              },
                h('option', { value: 'prefix' }, t('tagPrefix')),
                h('option', { value: 'exact' }, t('tagExact')),
              ),
            ),
            h('div', { className: 'dsl-field' },
              h('label', { htmlFor: 'dsl-filter-include' }, t('includeFilter')),
              h('input', {
                id: 'dsl-filter-include',
                className: 'dsl-input',
                type: 'text',
                value: session.includeFilter,
                placeholder: t('includePlaceholder'),
                onChange: event => logModel.setIncludeFilter(event.target.value, session.id),
              }),
            ),
            h('div', { className: 'dsl-field' },
              h('label', { htmlFor: 'dsl-filter-exclude' }, t('excludeFilter')),
              h('input', {
                id: 'dsl-filter-exclude',
                className: 'dsl-input',
                type: 'text',
                value: session.excludeFilter,
                placeholder: t('excludePlaceholder'),
                onChange: event => logModel.setExcludeFilter(event.target.value, session.id),
              }),
            ),
            h('div', { className: 'dsl-field' },
              h('label', { htmlFor: 'dsl-filter-search' }, t('search')),
              h('input', {
                id: 'dsl-filter-search',
                className: 'dsl-input',
                type: 'search',
                value: session.search,
                placeholder: t('searchPlaceholder'),
                onChange: event => logModel.setSearch(event.target.value, session.id),
              }),
            ),
            h('p', { className: 'dsl-sheet-hint' }, t('tagFilterHint')),
          ),
          h('div', { className: 'dsl-sheet-actions' },
            h('button', {
              type: 'button',
              className: 'dsl-btn',
              'data-dsl-action': 'filters-reset',
              onClick: () => logModel.clearFilters(session.id),
            }, t('filterReset')),
            h('span', { className: 'dsl-spacer' }),
            h('button', { type: 'button', className: 'dsl-btn', onClick: close }, t('filterClose')),
          ),
        ),
      );
    }
const NO_WORKBENCH_SNAPSHOT = Object.freeze({
      ...EMPTY_SERIAL_SNAPSHOT,
      sessions: EMPTY_LINES,
      sessionCards: EMPTY_LINES,
      activeSessionId: null,
      activeCardId: null,
      tabs: EMPTY_LINES,
      panes: EMPTY_LINES,
      layout: 'single',
      splitSessionId: null,
      sendMode: 'composer',
      railCollapsed: false,
      settingsOpen: false,
      filterSessionId: null,
      filtersOpen: false,
      filterSession: null,
      ports: EMPTY_LINES,
      portsStatus: 'idle',
      portsError: null,
      sessionListAvailable: null,
    });

    const NO_WORKBENCH_MODEL = Object.freeze({
      subscribe: () => () => {},
      getSnapshot: () => NO_WORKBENCH_SNAPSHOT,
      refreshPorts: () => Promise.resolve(),
      refreshSessions: () => Promise.resolve(null),
      pollCurrentSession: () => Promise.resolve(null),
      connect: () => Promise.resolve(),
      connectCard: () => Promise.resolve(null),
      openDraft: () => Promise.resolve(null),
      openPort: () => Promise.resolve(null),
      openSshLogin: () => null,
      closeSshLogin: () => {},
      toggleSshLogin: () => {},
      updateSshForm: () => {},
      submitSshLogin: () => Promise.resolve({ ok: false, error: { code: 'serialLog/no-model', message: 'model unavailable' } }),
      closeSession: () => Promise.resolve(null),
      disconnect: () => Promise.resolve(),
      toggleSessionConnection: () => Promise.resolve(null),
      retrySession: () => Promise.resolve(null),
      writeSession: () => Promise.resolve({ ok: false, error: { code: 'serialLog/no-model', message: 'model unavailable' } }),
      send: () => Promise.resolve({ ok: false, error: { code: 'serialLog/no-model', message: 'model unavailable' } }),
      toggleSession: () => {},
      setActiveCard: () => {},
      activateSession: () => false,
      openTab: () => false,
      closeTab: () => false,
      newTerminal: () => null,
      newSession: () => null,
      setRailCollapsed: () => {},
      toggleRail: () => {},
      setLayout: () => {},
      setSendMode: () => {},
      toggleSendMode: () => {},
      setSettingsOpen: () => {},
      toggleSettings: () => {},
      toggleFilters: () => {},
      openFilters: () => {},
      closeFilters: () => {},
      updateSessionDraft: () => {},
      setBaudRate: () => {},
      selectPort: () => {},
      pause: () => {},
      resume: () => {},
      togglePause: () => {},
      clear: () => {},
      setAutoScroll: () => {},
      exportText: () => '',
      exportVisibleText: () => '',
      setRawMode: () => {},
      setParsedMode: () => {},
      setLevels: () => {},
      setLevelFilter: () => {},
      toggleLevel: () => {},
      setTagFilter: () => {},
      setTagMode: () => {},
      setIncludeFilter: () => {},
      setExcludeFilter: () => {},
      setInclude: () => {},
      setExclude: () => {},
      setSearch: () => {},
      clearSearch: () => {},
      clearFilters: () => {},
      toggleLine: () => {},
      selectLine: () => {},
      clearSelection: () => {},
      selectedText: () => '',
      copySelectedText: () => '',
      copyText: () => '',
      getAiSummary: () => [
        'IO Workbench AI Summary',
        'status: no-session',
        'noActiveSession: true',
      ].join('\n'),
      setCopyStatus: () => {},
      markSaved: () => {},
      resolveApproval: () => ({
        ok: false,
        error: { code: 'serialLog/no-model', message: 'approval model unavailable' },
      }),
      setPendingApproval: () => {},
      updateSendDraft: () => {},
      setSessionDraft: () => {},
      getSettings: () => SETTINGS_DEFAULTS,
      getSettingsDraft: () => SETTINGS_DEFAULTS,
      updateSettingsDraft: () => {},
      saveSettings: () => ({ ok: false, error: { code: 'serialLog/no-model', message: 'settings unavailable' } }),
      attachSession: () => false,
      getCurrentSession: () => Promise.resolve(null),
      dispose: () => {},
    });

    let activeSearchInput = null;

    function renderAppbar(t, snapshot, logModel) {
      const activeSession = snapshot.sessions.find(item => item.id === snapshot.activeSessionId) ?? null;
      const activeCard = snapshot.sessionCards.find(item => item.cardId === snapshot.activeCardId) ?? null;
      const state = activeSession?.state ?? activeCard?.state ?? 'idle';
      const path = activeSession?.path ?? activeCard?.path ?? '';
      let statusText = t('connectionIdle');
      if (activeSession !== null) {
        const tag = t(tagKeyForState(activeSession.state));
        if (activeSession.transport === 'ssh') {
          statusText = `${tag} · ${activeSession.label || activeSession.path}:${activeSession.port} · ${t('sshTransport')}`;
        } else {
          statusText = activeSession.state === 'connected'
            ? `${tag} · ${path} · ${activeSession.baudRate}`
            : `${tag} · ${path}`;
        }
      } else if (activeCard !== null) {
        statusText = activeCard.transport === 'ssh'
          ? t('sshLoginHeading')
          : `${t('connectionIdle')} · ${path}`;
      }
      const collapsed = snapshot.railCollapsed === true;
      return h('header', { className: 'dsl-appbar' },
        h('button', {
          type: 'button',
          className: 'dsl-icon-btn dsl-sidebar-toggle',
          title: collapsed ? t('expandRail') : t('collapseRail'),
          'aria-label': collapsed ? t('expandRail') : t('collapseRail'),
          'aria-expanded': collapsed ? 'false' : 'true',
          'data-dsl-action': 'toggle-rail',
          onClick: () => logModel.toggleRail(),
        }, PanelChevronGlyph()),
        h('div', { className: 'dsl-brand' },
          h('span', { className: 'dsl-brand-mark', 'aria-hidden': true }, SerialLogIcon({ size: 18, active: true })),
          h('span', { className: 'dsl-brand-name' }, t('title')),
        ),
        h('span', { className: 'dsl-status-pill', role: 'status', 'data-dsl-status': state },
          h('span', { className: `dsl-dot ${dotClassForState(state)}` }),
          h('span', null, statusText),
        ),
        h('span', { className: 'dsl-appbar-spacer' }),
        h('button', {
          type: 'button',
          className: 'dsl-icon-btn dsl-settings-button',
          title: snapshot.settingsOpen ? t('closeSettings') : t('settingsOpen'),
          'aria-label': snapshot.settingsOpen ? t('closeSettings') : t('settingsOpen'),
          'aria-expanded': snapshot.settingsOpen ? 'true' : 'false',
          'data-dsl-action': 'toggle-settings',
          onClick: () => logModel.toggleSettings(),
        }, SettingsGlyph({ size: 17 })),
      );
    }

    function renderSshSessionCard(t, logModel, card) {
      const idBase = `dsl-${sanitizeId(card.cardId)}`;
      const draft = card.draft === true;
      const connecting = card.state === 'connecting';
      const disconnecting = card.state === 'disconnecting';
      const online = !draft && (card.state === 'connected' || connecting || disconnecting);
      const stateLabel = t(tagKeyForState(card.state));
      const errorInfo = card.error === null || card.error === undefined
        ? null
        : connectionErrorInfo(t, card.error.code);
      const connectLabel = connecting
        ? t('sshConnecting')
        : (disconnecting
          ? t('disconnecting')
          : (online ? t('disconnect') : t('sshConnect')));
      const connectAction = online ? 'ssh-disconnect' : 'ssh-connect';
      const fallbackLabel = card.label || (card.user !== '' || card.host !== ''
        ? `${card.user}@${card.host}`
        : t('sshSessionFallback'));
      const subtitle = draft
        ? `${t('sshLoginHeading')} · ${t('sshTransport')}`
        : `${card.user}@${card.host} · ${t('sshPort')} ${card.port} · ${t('sshTransport')}`;
      const classes = ['dsl-session', 'dsl-ssh-session'];
      if (draft) classes.push('dsl-ssh-draft');
      if (card.expanded) classes.push('dsl-expanded');
      if (card.active) classes.push('dsl-active-session');
      if (card.error !== null) classes.push('dsl-session-error');
      const submit = () => { void logModel.submitSshLogin(); };
      const onKeyDown = (event) => {
        if (event && event.key === 'Enter' && event.shiftKey !== true) {
          if (typeof event.preventDefault === 'function') event.preventDefault();
          submit();
        }
      };
      const draftField = (name, label, type, placeholder, options = {}) => h('div', { className: 'dsl-field' },
        h('label', { htmlFor: `${idBase}-ssh-${name}` }, label),
        h('input', {
          id: `${idBase}-ssh-${name}`,
          className: 'dsl-input',
          type,
          value: card[name] === undefined || card[name] === null ? '' : String(card[name]),
          placeholder,
          min: options.min,
          max: options.max,
          inputMode: options.inputMode,
          autoComplete: 'off',
          spellCheck: false,
          disabled: connecting,
          'data-dsl-ssh-field': name,
          onKeyDown,
          onChange: event => logModel.updateSshForm({ [name]: event.target.value }),
        }),
      );
      const actualField = (name, label, value) => h('div', { className: 'dsl-field' },
        h('label', { htmlFor: `${idBase}-ssh-${name}` }, label),
        h('code', { id: `${idBase}-ssh-${name}`, 'data-dsl-ssh-field': name }, value),
      );
      const errorNode = errorInfo === null ? null : h('div', {
        className: draft ? 'dsl-ssh-error' : 'dsl-error',
        role: 'alert',
        'data-dsl-ssh-error': draft ? 'true' : undefined,
      },
        h('b', null, errorInfo.title),
        h('span', null, ` ${errorInfo.body}`),
        h('code', null, ` ${card.error.code}${card.error.message ? ` · ${card.error.message}` : ''}`),
      );
      let body = null;
      if (draft) {
        body = h('div', {
          className: 'dsl-session-body dsl-ssh-body dsl-ssh-draft-body',
          id: `${idBase}-body`,
          'data-dsl-ssh-form': 'true',
        },
          draftField('host', t('sshHost'), 'text', t('sshHost')),
          draftField('user', t('sshUser'), 'text', t('sshUser')),
          draftField('port', t('sshPort'), 'number', String(SSH_DEFAULT_PORT), {
            min: SSH_PORT_MIN,
            max: SSH_PORT_MAX,
            inputMode: 'numeric',
          }),
          draftField('identityFile', t('sshIdentityFileOptional'), 'text', t('sshIdentityPlaceholder')),
          h('p', { className: 'dsl-ssh-note' }, t('sshLoginHint')),
          errorNode,
          h('div', { className: 'dsl-ssh-form-actions' },
            h('button', {
              type: 'button',
              className: 'dsl-btn',
              'data-dsl-action': 'ssh-login-cancel',
              onClick: () => logModel.closeSshLogin(),
            }, t('sshCancel')),
            h('button', {
              type: 'button',
              className: 'dsl-btn dsl-primary',
              disabled: connecting,
              'data-dsl-action': 'ssh-login-submit',
              onClick: submit,
            }, connecting ? t('sshConnecting') : t('sshConnect')),
          ),
        );
      } else if (card.expanded) {
        body = h('div', {
          className: 'dsl-session-body dsl-ssh-body',
          id: `${idBase}-body`,
        },
          actualField('host', t('sshHost'), card.host),
          actualField('user', t('sshUser'), card.user),
          actualField('port', t('sshPort'), String(card.port)),
          actualField('identityFile', t('sshIdentityFile'), card.identityFile || t('sshNoIdentity')),
          errorNode,
          h('button', {
            type: 'button',
            className: online ? 'dsl-btn dsl-primary' : 'dsl-btn',
            disabled: connecting || disconnecting,
            'data-dsl-action': connectAction,
            'data-dsl-session-id': card.sessionId ?? card.cardId,
            onClick: () => { void logModel.toggleSessionConnection(card.cardId); },
          },
            SendGlyph({ size: 14 }),
            ' ',
            connectLabel,
          ),
        );
      }
      return h('div', {
        className: classes.join(' '),
        key: card.cardId,
        'data-dsl-card': card.cardId,
        'data-dsl-transport': 'ssh',
        'data-dsl-ssh-draft': draft ? 'true' : undefined,
        'data-dsl-session-id': card.sessionId ?? card.cardId,
        'data-dsl-connected': card.sessionId !== null ? 'true' : 'false',
      },
        h('button', {
          type: 'button',
          className: 'dsl-session-summary',
          'aria-expanded': card.expanded ? 'true' : 'false',
          'aria-controls': `${idBase}-body`,
          'data-dsl-action': 'toggle-session',
          'data-dsl-session-card': card.cardId,
          onClick: () => logModel.toggleSession(card.cardId),
        },
          h('span', { className: `dsl-dot ${dotClassForState(card.state)}` }),
          h('span', { className: 'dsl-session-main' },
            h('b', null, fallbackLabel),
            h('span', null, subtitle),
          ),
          h('span', { className: 'dsl-session-aside' },
            h('span', { className: 'dsl-tag dsl-tag-blue' }, t('sshTransport')),
            h('span', { className: tagClassForState(card.state) }, stateLabel),
            ChevronGlyph(),
          ),
        ),
        body,
      );
    }

    function renderSessionCard(t, snapshot, portSnapshot, logModel, card) {
      if (card.transport === 'ssh') return renderSshSessionCard(t, logModel, card);
      const idBase = `dsl-${sanitizeId(card.cardId)}`;
      const sessionCard = card.sessionId !== null;
      const disabled = sessionCard;
      const connecting = card.state === 'connecting';
      const disconnecting = card.state === 'disconnecting';
      const active = card.active;
      const stateLabel = t(tagKeyForState(card.state));
      const kind = kindLabel(t, card.kind);
      const baseName = card.name && card.name !== card.path ? card.name : kind;
      const presencePolicy = normalizePresencePolicy(card.presencePolicy) ?? DEFAULT_PRESENCE_POLICY;
      const intermittent = presencePolicy === 'intermittent';
      const offlineState = card.state === 'waiting-device' || card.state === 'ambiguous';
      const statusBits = presenceStatusBits(t, card);
      const subtitleParts = [baseName];
      if (card.external === true) subtitleParts.push(t('stateExternal'));
      if (offlineState && card.offlineSince !== null && card.offlineSince !== undefined) {
        subtitleParts.push(t('presenceOfflineFor', {
          duration: formatPresenceDuration(card.offlineDurationMs, t),
        }));
      }
      const subtitle = subtitleParts.join(' · ');
      const classes = ['dsl-session'];
      if (card.expanded) classes.push('dsl-expanded');
      if (active) classes.push('dsl-active-session');
      if (card.error !== null) classes.push('dsl-session-error');
      const ports = Array.isArray(portSnapshot.ports) ? portSnapshot.ports : [];
      const portOptions = [];
      for (const port of ports) {
        portOptions.push({ path: port.path, label: `${port.path} · ${port.name || port.path}` });
      }
      if (card.path !== '' && !portOptions.some(option => option.path === card.path)) {
        portOptions.push({ path: card.path, label: card.path });
      }
      const baudRates = BAUD_RATES.includes(card.baudRate)
        ? BAUD_RATES
        : [card.baudRate, ...BAUD_RATES];
      const update = patch => logModel.updateSessionDraft(card.cardId, patch);
      const errorInfo = card.error === null ? null : connectionErrorInfo(t, card.error.code);
      let connectLabel = t('connect');
      let connectClass = 'dsl-btn';
      if (sessionCard) {
        if (connecting) connectLabel = t('connecting');
        else if (disconnecting) connectLabel = t('disconnecting');
        else if (card.state === 'disconnected') connectLabel = t('connect');
        else connectLabel = t('disconnect');
        if (card.state === 'connected' || connecting || disconnecting
          || card.state === 'waiting-device' || card.state === 'ambiguous') {
          connectClass = 'dsl-btn dsl-primary';
        }
      } else if (connecting) {
        connectLabel = t('connecting');
      }
      const connectDisabled = connecting || disconnecting;
      const stableIdText = typeof card.stableId === 'string' ? card.stableId : '';
      const presencePolicyNode = h('div', { className: 'dsl-field' },
        h('label', { htmlFor: `${idBase}-presence` }, t('presencePolicy')),
        sessionCard
          ? h('code', { id: `${idBase}-presence`, 'data-dsl-presence-policy': card.cardId }, t(
            intermittent ? 'presenceIntermittent' : 'presenceStrict',
          ))
          : h('select', {
            id: `${idBase}-presence`,
            className: 'dsl-select',
            value: presencePolicy,
            disabled: connecting,
            'data-dsl-presence-policy': card.cardId,
            onChange: event => update({ presencePolicy: event.target.value }),
          },
            h('option', { value: 'strict' }, t('presenceStrict')),
            h('option', { value: 'intermittent' }, t('presenceIntermittent')),
          ),
      );
      const presenceStableIdNode = !intermittent ? null : h('div', { className: 'dsl-field' },
        h('label', { htmlFor: `${idBase}-stable-id` }, t('presenceStableId')),
        stableIdText !== ''
          ? h('code', {
            id: `${idBase}-stable-id`,
            'data-dsl-stable-id': card.cardId,
            title: stableIdText,
          }, stableIdText)
          : sessionCard
            ? h('code', { id: `${idBase}-stable-id`, 'data-dsl-stable-id': card.cardId }, t('notAvailable'))
            : h('input', {
              id: `${idBase}-stable-id`,
              className: 'dsl-input',
              type: 'text',
              value: stableIdText,
              placeholder: t('presenceStableIdPlaceholder'),
              disabled: connecting,
              'data-dsl-stable-id-input': card.cardId,
              autoComplete: 'off',
              spellCheck: false,
              onChange: event => update({ stableId: event.target.value }),
            }),
      );
      const presenceAbsenceNode = !intermittent || sessionCard ? null : h('div', { className: 'dsl-field' },
        h('label', { htmlFor: `${idBase}-absence` }, t('presenceAbsenceTimeout')),
        h('select', {
          id: `${idBase}-absence`,
          className: 'dsl-select',
          value: Number.isInteger(card.absenceTimeoutMs) ? card.absenceTimeoutMs : 0,
          disabled: connecting,
          'data-dsl-absence-timeout': card.cardId,
          onChange: event => update({ absenceTimeoutMs: Number(event.target.value) }),
        }, ABSENCE_TIMEOUT_CHOICES_MS.map(ms => h('option', { value: ms, key: ms },
          ms === 0 ? t('presenceAbsenceInfinite') : t('presenceAbsenceMinutes', { minutes: ms / 60000 })))),
      );
      const presenceHintNode = !intermittent ? null : h('div', { className: 'dsl-presence-hint' },
        h('span', { className: 'dsl-tag dsl-tag-blue' }, t('presenceIntermittentHint')),
        stableIdText !== '' && !sessionCard
          ? h('span', { className: 'dsl-presence-hint-text' }, t('presenceStableIdAuto'))
          : null,
        stableIdText === ''
          ? h('span', { className: 'dsl-presence-error' }, t('presenceStableIdRequired'))
          : null,
        h('span', { className: 'dsl-presence-hint-text' }, t('presencePolicyHint')),
        h('span', { className: 'dsl-presence-hint-text' }, t('presenceReconnectBackoff')),
      );
      const presenceStatusNode = !sessionCard ? null : (() => {
        if (offlineState) {
          return h('div', {
            className: `dsl-presence-summary${card.state === 'ambiguous' ? ' dsl-presence-ambiguous' : ' dsl-presence-offline'}`,
            role: 'status',
            'data-dsl-presence-status': card.cardId,
          },
            h('b', null, card.state === 'ambiguous' ? t('stateAmbiguous') : t('stateWaitingDevice')),
            h('span', { className: 'dsl-presence-sub' }, card.state === 'ambiguous'
              ? t('presenceAmbiguousHint')
              : t('presenceOfflineExpected')),
            statusBits.map((bit, index) => h('span', { className: 'dsl-presence-bit', key: index }, bit)),
            card.state === 'ambiguous'
              ? h('button', {
                type: 'button',
                className: 'dsl-btn dsl-small',
                'data-dsl-action': 'refresh-ports',
                'data-dsl-session-card': card.cardId,
                onClick: () => { void logModel.refreshPorts(); },
              }, RefreshGlyph({ size: 13 }), ' ', t('refreshPorts'))
              : null,
          );
        }
        if (card.state === 'reconnecting') {
          return h('div', {
            className: 'dsl-presence-summary dsl-presence-reconnecting',
            role: 'status',
            'data-dsl-presence-status': card.cardId,
          },
            h('b', null, t('presenceReconnecting')),
            statusBits.map((bit, index) => h('span', { className: 'dsl-presence-bit', key: index }, bit)),
          );
        }
        if (card.state === 'connected' && card.restoredAt !== null && card.restoredAt !== undefined) {
          const restoredText = card.restoredFromPath !== '' && card.restoredFromPath !== card.path
            ? t('presenceRestoredPath', { from: card.restoredFromPath, to: card.path })
            : t('presenceRestoredPlain');
          return h('div', {
            className: 'dsl-presence-summary dsl-presence-restored',
            role: 'status',
            'data-dsl-presence-status': card.cardId,
          },
            h('b', null, t('stateRestored')),
            h('span', { className: 'dsl-presence-sub' }, restoredText),
          );
        }
        return null;
      })();
      return h('div', {
        className: classes.join(' '),
        key: card.cardId,
        'data-dsl-card': card.cardId,
        'data-dsl-port': card.path,
        'data-dsl-connected': sessionCard ? 'true' : 'false',
        'data-dsl-presence': card.state === 'waiting-device' || card.state === 'ambiguous'
          ? card.state
          : (card.restoredAt !== null && card.restoredAt !== undefined ? 'restored' : undefined),
      },
        h('button', {
          type: 'button',
          className: 'dsl-session-summary',
          'aria-expanded': card.expanded ? 'true' : 'false',
          'aria-controls': `${idBase}-body`,
          'data-dsl-action': 'toggle-session',
          'data-dsl-session-card': card.cardId,
          onClick: () => logModel.toggleSession(card.cardId),
        },
          h('span', { className: `dsl-dot ${dotClassForState(card.state)}` }),
          h('span', { className: 'dsl-session-main' },
            h('b', null, card.path || t('sessionNameFallback')),
            h('span', null, subtitle),
          ),
          h('span', { className: 'dsl-session-aside' },
            h('span', { className: 'dsl-session-rate' }, String(card.baudRate)),
            h('span', { className: tagClassForState(card.state) }, stateLabel),
            ChevronGlyph(),
          ),
        ),
        card.expanded ? h('div', {
          className: 'dsl-session-body',
          id: `${idBase}-body`,
        },
          h('div', { className: 'dsl-field' },
            h('label', { htmlFor: `${idBase}-port` }, t('portLabel')),
            h('div', { className: 'dsl-port-row' },
              h('select', {
                id: `${idBase}-port`,
                className: 'dsl-select',
                value: card.path,
                disabled,
                'aria-label': t('portLabel'),
                onChange: event => update({ path: event.target.value }),
              }, portOptions.map(option =>
                h('option', { value: option.path, key: option.path }, option.label))),
              h('button', {
                type: 'button',
                className: 'dsl-icon-btn',
                title: t('refreshShort', { name: card.path }),
                'aria-label': t('refreshPorts'),
                onClick: () => { void logModel.refreshPorts(); },
              }, RefreshGlyph({ size: 14 })),
            ),
          ),
          presenceStatusNode,
          presencePolicyNode,
          presenceStableIdNode,
          presenceAbsenceNode,
          presenceHintNode,
          h('div', { className: 'dsl-field' },
            h('label', { htmlFor: `${idBase}-baud` }, t('baudRate')),
            h('select', {
              id: `${idBase}-baud`,
              className: 'dsl-select',
              value: card.baudRate,
              disabled,
              onChange: event => update({ baudRate: Number(event.target.value) }),
            }, baudRates.map(rate =>
              h('option', { value: rate, key: rate }, String(rate)))),
          ),
          h('div', { className: 'dsl-field' },
            h('label', { htmlFor: `${idBase}-data` }, t('dataBits')),
            h('select', {
              id: `${idBase}-data`,
              className: 'dsl-select',
              value: card.dataBits,
              disabled,
              onChange: event => update({ dataBits: Number(event.target.value) }),
            }, [8, 7, 6, 5].map(bits =>
              h('option', { value: bits, key: bits }, String(bits)))),
          ),
          h('div', { className: 'dsl-field' },
            h('label', { htmlFor: `${idBase}-parity` }, t('parity')),
            h('select', {
              id: `${idBase}-parity`,
              className: 'dsl-select',
              value: card.parity,
              disabled,
              onChange: event => update({ parity: event.target.value }),
            },
              h('option', { value: 'none' }, t('parityNone')),
              h('option', { value: 'even' }, t('parityEven')),
              h('option', { value: 'odd' }, t('parityOdd')),
            ),
          ),
          h('div', { className: 'dsl-field' },
            h('label', { htmlFor: `${idBase}-stop` }, t('stopBits')),
            h('select', {
              id: `${idBase}-stop`,
              className: 'dsl-select',
              value: card.stopBits,
              disabled,
              onChange: event => update({ stopBits: Number(event.target.value) }),
            },
              h('option', { value: 1 }, t('stopOne')),
              h('option', { value: 2 }, t('stopTwo')),
            ),
          ),
          h('div', { className: 'dsl-field' },
            h('label', { htmlFor: `${idBase}-flow` }, t('flowControl')),
            h('select', {
              id: `${idBase}-flow`,
              className: 'dsl-select',
              value: card.flow,
              disabled,
              onChange: event => update({ flow: event.target.value }),
            },
              h('option', { value: 'none' }, t('flowNone')),
              h('option', { value: 'rtscts' }, t('flowRtsCts')),
            ),
          ),
          h('div', { className: 'dsl-checks' },
            h('label', { className: 'dsl-check' },
              h('input', {
                type: 'checkbox',
                checked: card.rts === true,
                disabled,
                onChange: event => update({ rts: event.target.checked }),
              }),
              t('rts')),
            h('label', { className: 'dsl-check' },
              h('input', {
                type: 'checkbox',
                checked: card.dtr === true,
                disabled,
                onChange: event => update({ dtr: event.target.checked }),
              }),
              t('dtr')),
            h('label', { className: 'dsl-check' },
              h('input', {
                type: 'checkbox',
                checked: card.autoReconnect === true,
                disabled,
                onChange: event => update({ autoReconnect: event.target.checked }),
              }),
              t('autoReconnect')),
          ),
          errorInfo === null ? null : h('div', { className: 'dsl-error', role: 'alert' },
            h('b', null, errorInfo.title),
            h('span', null, ` ${errorInfo.body}`),
            h('code', null, ` ${card.error.code}${card.error.message ? ` · ${card.error.message}` : ''}`),
            errorInfo.action === 'refresh'
              ? h('button', {
                type: 'button',
                className: 'dsl-btn dsl-small',
                'data-dsl-action': 'refresh-ports',
                'data-dsl-session-card': card.cardId,
                onClick: () => { void logModel.refreshPorts(); },
              }, RefreshGlyph({ size: 13 }), ' ', t('refreshPorts'))
              : null,
          ),
          h('button', {
            type: 'button',
            className: connectClass,
            disabled: connectDisabled,
            'data-dsl-action': 'session-connect',
            'data-dsl-session-card': card.cardId,
            onClick: () => { void logModel.toggleSessionConnection(card.cardId); },
          },
            SendGlyph({ size: 14 }),
            ' ',
            connectLabel,
          ),
        ) : null,
      );
    }

    function renderRail(t, snapshot, portSnapshot, logModel) {
      const cards = snapshot.sessionCards;
      const portsStatus = portSnapshot.status;
      return h('aside', { className: 'dsl-rail', 'aria-label': t('sessionsHeading') },
        h('div', { className: 'dsl-rail-head' },
          h('span', { className: 'dsl-rail-title' }, t('sessionsHeading')),
          h('span', { className: 'dsl-rail-count' }, String(cards.length)),
          h('span', { className: 'dsl-spacer' }),
          h('button', {
            type: 'button',
            className: `dsl-rail-action${snapshot.sshFormOpen === true ? ' dsl-on' : ''}`,
            title: t('sshLogin'),
            'aria-label': t('sshLogin'),
            'aria-expanded': snapshot.sshFormOpen === true ? 'true' : 'false',
            'data-dsl-action': 'ssh-login',
            onClick: () => logModel.openSshLogin(),
          }, TerminalGlyph({ size: 12 }), t('sshLogin')),
          h('span', { className: 'dsl-tag dsl-tag-ai', title: t('hostSharedReadonly') }, t('hostSharedReadonly')),
          h('button', {
            type: 'button',
            className: 'dsl-tab-new',
            title: t('newSession'),
            'aria-label': t('newSession'),
            'data-dsl-action': 'new-session',
            onClick: () => logModel.newSession(),
          }, PlusGlyph()),
        ),
        cards.length > 0 && portSnapshot.error !== null
          ? h('div', { className: 'dsl-error', role: 'status' },
            h('b', null, t('loadFailed')),
            h('span', null, ` ${portSnapshot.error.message || portSnapshot.error.code}`),
            h('button', {
              type: 'button',
              className: 'dsl-btn dsl-small',
              'data-dsl-action': 'refresh-ports',
              onClick: () => { void logModel.refreshPorts(); },
            }, t('retry')),
          )
          : null,
        h('div', { className: 'dsl-session-list' },
          cards.length === 0
            ? h('div', { className: portsStatus === 'error' || portSnapshot.error !== null ? 'dsl-error' : 'dsl-session-empty' },
              h('b', null, portsStatus === 'loading' ? t('loadingHint') : t('noSessions')),
              h('span', null, portsStatus === 'loading'
                ? ''
                : (portSnapshot.error !== null
                  ? `${t('loadFailed')} · ${portSnapshot.error.message || portSnapshot.error.code}`
                  : t('noSessionsBody'))),
              portsStatus === 'error'
                ? h('button', {
                  type: 'button',
                  className: 'dsl-btn dsl-small',
                  'data-dsl-action': 'refresh-ports',
                  onClick: () => { void logModel.refreshPorts(); },
                }, t('retry'))
                : null,
            )
            : cards.map(card => renderSessionCard(t, snapshot, portSnapshot, logModel, card)),
        ),
      );
    }

    function renderTabs(t, snapshot, logModel) {
      const sessions = snapshot.sessions;
      const tabs = snapshot.tabs
        .map(id => sessions.find(session => session.id === id) ?? null)
        .filter(session => session !== null);
      const activeId = snapshot.activeSessionId;
      const splitId = snapshot.layout === 'single' ? null : snapshot.splitSessionId;
      return h('div', { className: 'dsl-terminal-tabs', role: 'tablist', 'aria-label': t('title') },
        h('div', { className: 'dsl-tab-scroll' },
          tabs.map(session => {
            const active = session.id === activeId;
            const split = session.id === splitId;
            const classes = ['dsl-term-tab'];
            if (active) classes.push('dsl-term-tab-active');
            if (split) classes.push('dsl-term-tab-split');
            const name = session.name || kindLabel(t, session.kind);
            return h('div', {
              className: classes.join(' '),
              key: session.id,
              role: 'tab',
              tabIndex: active ? 0 : -1,
              'aria-selected': active ? 'true' : 'false',
              'data-dsl-tab': session.id,
              'data-dsl-transport': session.transport,
              onClick: () => logModel.activateSession(session.id),
              onKeyDown: event => {
                if (event.target !== event.currentTarget) return;
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  logModel.activateSession(session.id);
                }
              },
            },
              h('span', { className: `dsl-dot ${dotClassForState(session.state)}` }),
              h('span', { className: 'dsl-tab-port' }, session.path),
              h('span', { className: 'dsl-tab-name' }, name),
              h('button', {
                type: 'button',
                className: 'dsl-tab-close',
                title: session.error === null
                  ? t('closeTab', { path: session.path })
                  : `${t('closeTab', { path: session.path })} · ${connectionErrorInfo(t, session.error.code).title}`,
                'aria-label': t('closeTab', { path: session.path }),
                disabled: session.state === 'disconnecting',
                'data-dsl-action': 'close-tab',
                'data-dsl-session-id': session.id,
                onClick: event => {
                  event.stopPropagation();
                  void logModel.closeTab(session.id);
                },
              }, CloseGlyph({ size: 11 })),
            );
          }),
          h('button', {
            type: 'button',
            className: 'dsl-tab-new',
            title: t('newTerminal'),
            'aria-label': t('newTerminal'),
            'data-dsl-action': 'new-terminal',
            onClick: () => logModel.newTerminal(),
          }, PlusGlyph()),
        ),
        h('span', { className: 'dsl-send-mode', role: 'group', 'aria-label': t('sendModeLabel') },
          h('button', {
            type: 'button',
            className: snapshot.sendMode === 'composer' ? 'dsl-on' : '',
            'aria-pressed': snapshot.sendMode === 'composer' ? 'true' : 'false',
            'data-dsl-send-mode': 'composer',
            onClick: () => logModel.setSendMode('composer'),
          }, t('sendComposer')),
          h('button', {
            type: 'button',
            className: snapshot.sendMode === 'cli' ? 'dsl-on' : '',
            'aria-pressed': snapshot.sendMode === 'cli' ? 'true' : 'false',
            'data-dsl-send-mode': 'cli',
            onClick: () => logModel.setSendMode('cli'),
          }, t('sendCli')),
        ),
        h('span', { className: 'dsl-layout-switch', role: 'group', 'aria-label': t('layoutLabel') },
          ['single', 'split-v', 'split-h'].map(layout => h('button', {
            type: 'button',
            className: `dsl-icon-btn${snapshot.layout === layout ? ' dsl-on' : ''}`,
            title: t(layout === 'single' ? 'layoutSingle' : (layout === 'split-v' ? 'layoutSplitV' : 'layoutSplitH')),
            'aria-label': t(layout === 'single' ? 'layoutSingle' : (layout === 'split-v' ? 'layoutSplitV' : 'layoutSplitH')),
            'aria-pressed': snapshot.layout === layout ? 'true' : 'false',
            'data-dsl-layout': layout,
            onClick: () => logModel.setLayout(layout),
          }, LayoutGlyph({ mode: layout, size: 15 }))),
        ),
      );
    }

    function renderSubbar(t, snapshot, logModel) {
      const session = snapshot.sessions.find(item => item.id === snapshot.activeSessionId) ?? null;
      if (session === null) return null;
      return h('div', { className: 'dsl-terminal-subbar' },
        h('div', { className: 'dsl-search' },
          SearchGlyph({ size: 14 }),
          h('input', {
            type: 'search',
            ref: element => { if (element) activeSearchInput = element; },
            value: session.search,
            placeholder: t('searchPlaceholder'),
            'aria-label': t('search'),
            'data-dsl-search': 'true',
            onChange: event => logModel.setSearch(event.target.value, session.id),
          }),
          h('kbd', null, 'Ctrl K'),
        ),
        h('button', {
          type: 'button',
          className: 'dsl-filter-summary',
          title: t('filterOpen', { path: session.path }),
          'aria-label': t('filterOpen', { path: session.path }),
          'data-dsl-action': 'filter',
          'data-dsl-session-id': session.id,
          onClick: () => logModel.toggleFilters(session.id),
        }, FilterGlyph({ size: 13 }), t('filterButton'), ' ', h('b', null, session.filterCount)),
        h('button', {
          type: 'button',
          className: 'dsl-mini-btn',
          title: session.rawMode ? t('parsedMode') : t('rawMode'),
          'aria-label': session.rawMode ? t('parsedMode') : t('rawMode'),
          'aria-pressed': session.rawMode ? 'true' : 'false',
          'data-dsl-action': 'toggle-raw',
          'data-dsl-session-id': session.id,
          onClick: () => logModel.setRawMode(!session.rawMode, session.id),
        }, session.rawMode ? t('rawMode') : t('parsedMode')),
        h('button', {
          type: 'button',
          className: 'dsl-mini-btn',
          title: t('autoScroll'),
          'aria-label': t('autoScroll'),
          'aria-pressed': session.autoScroll ? 'true' : 'false',
          'data-dsl-action': 'toggle-autoscroll',
          'data-dsl-session-id': session.id,
          onClick: () => logModel.setAutoScroll(!session.autoScroll, session.id),
        }, session.autoScroll ? '●' : '○', ' ', t('autoScroll')),
        h('span', { className: 'dsl-subbar-spacer' }),
        session.selectedCount > 0
          ? h('span', { className: 'dsl-line-count' }, t('selectedCount', { count: session.selectedCount }))
          : null,
        h('button', {
          type: 'button',
          className: 'dsl-mini-btn',
          title: t('copyVisible'),
          'aria-label': t('copyVisible'),
          'data-dsl-action': 'copy-visible',
          'data-dsl-session-id': session.id,
          onClick: () => {
            const copied = copyLogText(logModel.copyText(session.id));
            logModel.setCopyStatus(copied ? 'copied' : 'failed', session.id);
          },
        }, CopyGlyph({ size: 13 }), t('copyVisible')),
      );
    }

    function renderTerminalEmpty(t, snapshot, portSnapshot, logModel) {
      const cards = snapshot.sessionCards;
      if (cards.length > 0) {
        return h('div', { className: 'dsl-empty' },
          h('span', { className: 'dsl-empty-art', 'aria-hidden': true }, TerminalGlyph({ size: 26 })),
          h('h3', { className: 'dsl-empty-title' }, t('emptyTerminalTitle')),
          h('p', { className: 'dsl-empty-body' }, t('selectSessionHint')),
          h('p', { className: 'dsl-empty-body' }, t('emptyTerminalHint')),
          h('div', { className: 'dsl-empty-actions' },
            h('button', {
              type: 'button',
              className: 'dsl-btn dsl-primary',
              'data-dsl-action': 'new-terminal',
              onClick: () => logModel.newTerminal(),
            }, PlusGlyph({ size: 14 }), ' ', t('newTerminal')),
          ),
        );
      }
      if (portSnapshot.status === 'loading') {
        return h('div', { className: 'dsl-empty' },
          h('span', { className: 'dsl-empty-art', 'aria-hidden': true }, SerialLogIcon({ size: 30 })),
          h('h3', { className: 'dsl-empty-title' }, t('emptyTitle')),
          h('p', { className: 'dsl-empty-body' }, t('loadingHint')),
          h('div', { className: 'dsl-empty-actions' },
            h('button', {
              type: 'button',
              className: 'dsl-btn',
              disabled: true,
              'data-dsl-action': 'refresh-ports',
            }, RefreshGlyph({ size: 14 }), ' ', t('refreshing')),
          ),
        );
      }
      return h('div', { className: 'dsl-empty' },
        h('span', { className: 'dsl-empty-art', 'aria-hidden': true }, SerialLogIcon({ size: 34 })),
        h('h3', { className: 'dsl-empty-title' }, t('emptyTitle')),
        h('p', { className: 'dsl-empty-body' }, t('emptyBody')),
        h('ol', { className: 'dsl-empty-steps' },
          h('li', null, t('step1')),
          h('li', null, t('step2')),
          h('li', null, t('step3')),
        ),
        portSnapshot.error === null ? null : h('p', { className: 'dsl-empty-body' },
          `${t('loadFailed')} · ${portSnapshot.error.message || portSnapshot.error.code}`),
        h('div', { className: 'dsl-empty-actions' },
          h('button', {
            type: 'button',
            className: 'dsl-btn dsl-primary',
            disabled: portSnapshot.status === 'loading',
            'data-dsl-action': 'refresh-ports',
            onClick: () => { void logModel.refreshPorts(); },
          }, RefreshGlyph({ size: 14 }), ' ', t('refreshPorts')),
        ),
      );
    }

    function renderTerminal(t, snapshot, portSnapshot, logModel, focusSearch, refs) {
      const sessions = snapshot.panes
        .map(id => snapshot.sessions.find(session => session.id === id) ?? null)
        .filter(session => session !== null);
      return h('main', { className: 'dsl-terminal-card' },
        renderTabs(t, snapshot, logModel),
        renderSubbar(t, snapshot, logModel),
        sessions.length === 0
          ? renderTerminalEmpty(t, snapshot, portSnapshot, logModel)
          : h('div', {
            className: 'dsl-split-area',
            'data-layout': snapshot.layout,
            'aria-label': t('title'),
          },
            sessions.map(session => renderTerminalPane({
              t,
              logModel,
              session,
              active: session.id === snapshot.activeSessionId,
              secondary: snapshot.layout !== 'single' && session.id === snapshot.splitSessionId,
              sendMode: snapshot.sendMode,
              focusSearch,
              logRefs: refs.logRefs,
              cliRefs: refs.cliRefs,
              composerRefs: refs.composerRefs,
            })),
          ),
      );
    }

    function handlePanelKeyDown(event, t, logModel, snapshot) {
      if (!event || typeof event.key !== 'string') return false;
      if (event.isComposing === true || event.repeat === true) return false;
      if (event.key === 'Escape') {
        if (snapshot.settingsOpen === true) {
          logModel.setSettingsOpen(false);
          if (typeof event.preventDefault === 'function') event.preventDefault();
          return true;
        }
        if (snapshot.filtersOpen === true) {
          logModel.closeFilters();
          if (typeof event.preventDefault === 'function') event.preventDefault();
          return true;
        }
        return false;
      }
      if (!(event.ctrlKey === true || event.metaKey === true)) return false;
      const key = event.key.toLowerCase();
      const prevent = () => {
        if (typeof event.preventDefault === 'function') event.preventDefault();
      };
      const activeId = snapshot.activeSessionId;

      if (key === 's') {
        prevent();
        if (activeId !== null) {
          const session = snapshot.sessions.find(item => item.id === activeId);
          if (session !== undefined
            && downloadLogText(logModel.exportText(activeId), `serial-log-${session.path || 'session'}.txt`)) {
            logModel.markSaved(activeId);
          }
        }
        return true;
      }
      if (shortcutTargetIsEditable(event.target)) return false;

      if (key === 'k') {
        const search = (event.currentTarget && typeof event.currentTarget.querySelector === 'function'
          ? event.currentTarget.querySelector('[data-dsl-search="true"]')
          : null) || activeSearchInput;
        if (!search || typeof search.focus !== 'function') return false;
        prevent();
        search.focus();
        if (typeof search.select === 'function') search.select();
        return true;
      }

      if (key === 'p' && event.shiftKey === true && activeId !== null) {
        prevent();
        logModel.togglePause(activeId);
        return true;
      }

      if (key === 'l' && event.shiftKey === true && activeId !== null) {
        prevent();
        logModel.clear(activeId);
        return true;
      }

      if (key === 'c' && event.shiftKey === true && activeId !== null) {
        prevent();
        const copied = copyLogText(logModel.copyText(activeId));
        logModel.setCopyStatus(copied ? 'copied' : 'failed', activeId);
        return true;
      }

      if (key === 'f' && activeId !== null) {
        prevent();
        logModel.openFilters(activeId);
        return true;
      }

      if (key === 'enter') {
        prevent();
        const cardId = snapshot.activeSessionId ?? snapshot.activeCardId;
        if (cardId !== null) void logModel.toggleSessionConnection(cardId);
        return true;
      }

      return false;
    }

    function SerialLogPanel(props) {
      const t = props && typeof props.t === 'function' ? props.t : FALLBACK_TRANSLATE;
      const portModel = props && props.model
        && typeof props.model.subscribe === 'function'
        && typeof props.model.getSnapshot === 'function'
        ? props.model
        : NO_MODEL;
      const logModel = props && props.logModel
        && typeof props.logModel.subscribe === 'function'
        && typeof props.logModel.getSnapshot === 'function'
        && typeof props.logModel.toggleSession === 'function'
        ? props.logModel
        : NO_WORKBENCH_MODEL;
      const useSync = typeof React.useSyncExternalStore === 'function'
        ? React.useSyncExternalStore
        : null;
      const portSnapshot = useSync !== null ? useSync(portModel.subscribe, portModel.getSnapshot) : portModel.getSnapshot();
      const logSnapshot = useSync !== null ? useSync(logModel.subscribe, logModel.getSnapshot) : logModel.getSnapshot();
      const logRefs = useRefSafe(null);
      const cliRefs = useRefSafe(null);
      const composerRefs = useRefSafe(null);
      if (!(logRefs.current instanceof Map)) logRefs.current = new Map();
      if (!(cliRefs.current instanceof Map)) cliRefs.current = new Map();
      if (!(composerRefs.current instanceof Map)) composerRefs.current = new Map();
      useEffectSafe(() => {
        for (const session of logSnapshot.sessions) {
          if (!session.autoScroll || session.paused) continue;
          const element = logRefs.current.get(session.id);
          if (element) element.scrollTop = element.scrollHeight;
        }
        return undefined;
      }, [logSnapshot.sessions, logSnapshot.panes, logSnapshot.activeSessionId]);
      useEffectSafe(() => {
        const id = logSnapshot.activeSessionId;
        if (id === null) return undefined;
        const activeSession = logSnapshot.sessions.find(item => item.id === id) ?? null;
        const wantsCli = logSnapshot.sendMode === 'cli' || activeSession?.transport === 'ssh';
        const map = wantsCli ? cliRefs.current : composerRefs.current;
        const timer = setTimeout(() => {
          const element = map.get(id);
          if (element && typeof element.focus === 'function') element.focus();
        }, 0);
        return () => clearTimeout(timer);
      }, [logSnapshot.sendMode, logSnapshot.activeSessionId]);
      const focusSearch = () => {
        setTimeout(() => {
          const element = activeSearchInput;
          if (element && typeof element.focus === 'function') {
            element.focus();
            if (typeof element.select === 'function') element.select();
          }
        }, 0);
      };
      const appClasses = ['dsl-app'];
      if (logSnapshot.railCollapsed === true) appClasses.push('dsl-sidebar-collapsed');
      if (logSnapshot.sendMode === 'cli') appClasses.push('dsl-send-cli');
      return h('section', {
        className: 'dsl-panel',
        'aria-label': t('title'),
        'data-dsl-send-mode': logSnapshot.sendMode,
        onKeyDown: event => handlePanelKeyDown(event, t, logModel, logSnapshot),
      },
        h('style', null, PANEL_CSS),
        h('div', { className: appClasses.join(' ') },
          renderAppbar(t, logSnapshot, logModel),
          h('div', { className: 'dsl-workspace' },
            renderRail(t, logSnapshot, portSnapshot, logModel),
            renderTerminal(t, logSnapshot, portSnapshot, logModel, focusSearch, {
              logRefs: logRefs.current,
              cliRefs: cliRefs.current,
              composerRefs: composerRefs.current,
            }),
          ),
          renderSettingsSheet(t, logSnapshot, logModel),
          renderFilterSheet(t, logSnapshot, logModel),
        ),
      );
    }

    const HEADER_CSS = `
.dsl-header-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
}
.dsl-header-button:hover {
  background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-primary);
}
.dsl-header-button:focus-visible {
  outline: 2px solid var(--dsw-alias-state-business-primary);
  outline-offset: 2px;
}
`;

    return {
      inject: ['slots', 'locale', 'connection', 'sidebarRight', 'sidebarRightTabs'],
      SerialLogSettingsStore,
      parseEspLogLine,
      parseEspLog,
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'serial-log: locale dictionaries');
        const t = ctx.locale.bind(NS);
        const settingsStore = new SerialLogSettingsStore();
        const portModel = new PortListModel(
          signal => ctx.connection.rpc.call('/api', 'serialLog/ports/list', {}, signal),
        );
        const logModel = new SerialLogModel({
          portModel,
          settingsStore,
          listSessions: signal => ctx.connection.rpc.call('/api', 'serialLog/session/list', {}, signal),
          getCurrentSession: signal => ctx.connection.rpc.call('/api', 'serialLog/session/current', {}, signal),
          resolveApproval: (request, signal) => ctx.connection.rpc.call('/api', 'serialLog/flash/approval', request, signal),
          openSession: (request, signal) => ctx.connection.rpc.call('/api', 'serialLog/session/open', request, signal),
          openSsh: (request, signal) => ctx.connection.rpc.call('/api', 'serialLog/ssh/open', request, signal),
          closeSession: (request, signal) => ctx.connection.rpc.call('/api', 'serialLog/session/close', request, signal),
          writeSession: (request, signal) => ctx.connection.rpc.call('/api', 'serialLog/session/write', request, signal),
          openWebSocket: path => ctx.connection.openWebSocket(path),
        });
        ctx.effect(() => () => {
          logModel.dispose();
          portModel.dispose();
        }, 'serial-log: state models');

        const HeaderButton = ({ t: translate }) => h('button', {
          type: 'button',
          className: 'dsl-header-button',
          title: translate('panel'),
          'aria-label': translate('panel'),
          'data-dsh-serial-log-header': 'true',
          onClick: () => ctx.sidebarRight.openTab(KIND),
        },
          h('style', null, HEADER_CSS),
          SerialLogIcon({ size: 18, active: true }),
        );

        ctx.effect(() => ctx.sidebarRightTabs.register({
          id: TAB_ID,
          kind: KIND,
          title: () => t('panel'),
          keepMounted: true,
        }), 'serial-log: sidebar-right tab type');
        ctx.effect(() => ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: 'serial-log',
          locale: NS,
          inject: () => ({ model: portModel, logModel }),
        }, SerialLogPanel)), 'serial-log: global panel');
        ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
          name: 'sidebar.right.pane.tab',
          key: TAB_ID,
          locale: NS,
          inject: () => ({ model: portModel, logModel, t }),
        }, SerialLogPanel)), 'serial-log: sidebar-right tab body');
        ctx.effect(() => ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({
          name: 'conversation.session.header.utilities',
          id: 'serial-log',
          order: 20,
          locale: NS,
          inject: (sessionId) => ({ t }),
        }, HeaderButton)), 'serial-log: header button');
      },
    };
  },
});