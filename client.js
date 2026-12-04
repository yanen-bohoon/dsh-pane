window.__ModuleLoader__.load({
  id: '@local/dsh-serial-log',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    const NS = 'serialLog';
    const TAB_ID = '@local/dsh-serial-log/serial-log';
    const KIND = 'serial-log';

    const zh = {
      panel: '串口日志',
      title: '串口日志',
      description: '在 DSH 内连接串口并查看 ESP32 的实时日志。',
      emptyTitle: '还没有可用的串口',
      emptyBody: '用 USB 连接开发板后，点击「刷新端口」查看设备列表。',
      step1: '用 USB 线连接开发板。',
      step2: '确认 Windows 设备管理器中出现了新的 COM 口。',
      step3: '在下方端口表中选择该端口，然后点击「连接」。',
      status: '本机串口 · 单会话',
      limitation: '当前版本支持单个串口会话和原始日志流；过滤、搜索与保存尚未启用。',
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
      connectionFailed: '无法打开串口。',
      errorPortBusyTitle: '串口被占用',
      errorPortBusyBody: '串口正被其他程序占用。请关闭占用该 COM 口的程序（如串口助手、烧录工具或其他 IDE），然后重试。',
      errorPortNotFoundTitle: '串口已不存在',
      errorPortNotFoundBody: '该端口已从系统中移除。请重新插拔开发板，或刷新端口列表后重新选择。',
      errorDriverMissingTitle: '串口驱动缺失',
      errorDriverMissingBody: '设备存在，但 CP210x/CH340 驱动尚未就绪。请安装对应驱动后刷新端口。',
      errorUnsupportedTitle: '不支持的串口设备',
      errorUnsupportedBody: '该设备没有提供可用的 COM/CDC 接口，无法作为串口打开；请选择其他端口。',
      errorOpenFailedTitle: '无法打开串口',
      errorOpenFailedBody: '串口打开失败；请查看下面的原始错误信息并重试。',
      errorCloseFailedTitle: '无法关闭串口',
      errorCloseFailedBody: '会话关闭失败，端口可能仍被占用；请重试或检查设备状态。',
      errorStreamTitle: '串口流错误',
      errorStreamBody: '连接中断或日志流报告错误；已有日志会保留。',
      errorSessionClosedTitle: '会话已关闭',
      errorSessionClosedBody: '串口会话已经结束；请重新连接以继续查看日志。',
      errorOverflowTitle: '日志数据被丢弃',
      errorOverflowBody: '客户端消费过慢，部分日志数据已丢弃；已有日志会保留。',
      errorReconnectTimeoutTitle: '重连超时',
      errorReconnectTimeoutBody: '在超时时间内未能重新连接设备；请检查连接后重试。',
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
    };

    const en = {
      panel: 'Serial Log',
      title: 'Serial Log',
      description: 'Connect a serial port and watch ESP32 logs live inside DSH.',
      emptyTitle: 'No serial port available yet',
      emptyBody: 'Connect a development board, then choose Refresh ports to list it.',
      step1: 'Connect the development board with a USB cable.',
      step2: 'Confirm that Windows Device Manager lists a new COM port.',
      step3: 'Select that port row below, then choose Connect.',
      status: 'Local serial · one session',
      limitation: 'This version supports one serial session and raw log streaming; filters, search, and saving are not enabled yet.',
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
      connectionFailed: 'Could not open the serial port.',
      errorPortBusyTitle: 'Serial port is busy',
      errorPortBusyBody: 'Another program is using this COM port. Close that program (serial assistant, flashing tool, or IDE), then retry.',
      errorPortNotFoundTitle: 'Serial port is gone',
      errorPortNotFoundBody: 'The port has been removed from this computer. Reconnect the board or refresh the port list and select it again.',
      errorDriverMissingTitle: 'Serial driver missing',
      errorDriverMissingBody: 'The device exists but its CP210x/CH340 driver is not ready. Install the matching driver, then refresh the ports.',
      errorUnsupportedTitle: 'Unsupported serial device',
      errorUnsupportedBody: 'This device does not expose a usable COM/CDC interface and cannot be opened as a serial port; choose another port.',
      errorOpenFailedTitle: 'Could not open the serial port',
      errorOpenFailedBody: 'Opening the port failed. Check the raw error details below and retry.',
      errorCloseFailedTitle: 'Could not close the serial port',
      errorCloseFailedBody: 'The session did not close cleanly and the port may still be held. Retry or check the device state.',
      errorStreamTitle: 'Serial stream error',
      errorStreamBody: 'The connection or log stream reported an error; existing log lines are kept.',
      errorSessionClosedTitle: 'Session closed',
      errorSessionClosedBody: 'The serial session has ended. Reconnect to continue viewing logs.',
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
      unknown: 'kindUnknown',
    };
    const KIND_CLASS = {
      native: 'dsl-badge-native',
      bridge: 'dsl-badge-bridge',
      unknown: 'dsl-badge-unknown',
    };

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
      'lastPortStableId',
      'lastBaudRate',
    ]);
    const EMPTY_LINES = Object.freeze([]);
    const CONNECTION_STATUS_KEY = {
      idle: 'connectionIdle',
      connecting: 'connecting',
      connected: 'connected',
      reconnecting: 'reconnecting',
      disconnecting: 'disconnecting',
      flashing: 'flashing',
      resuming: 'resuming',
      disconnected: 'disconnected',
      error: 'connectionError',
    };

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
        'Serial Log AI Summary',
        'session: none',
        'noActiveSession: true',
        'message: No active session (无活动会话). 请先在 Serial Log 面板连接设备 / Connect a device in the Serial Log panel first.',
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
      if (value === 'flash' || value === 'agent' || value === 'human') return value;
      if (value === 'user') return 'human';
      return null;
    }

    function normalizeLine(value) {
      if (value === null || typeof value !== 'object') return null;
      const line = {
        text: typeof value.text === 'string' ? value.text : String(value.text ?? ''),
        hostTime: value.hostTime === undefined ? null : value.hostTime,
      };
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

    /** Pure connection and log state store; the panel owns one instance. */
    class SerialLogModel {
      #portModel;
      #openSession;
      #closeSession;
      #openWebSocket;
      #getCurrentSession = null;
      #resolveApprovalRpc = null;
      #disposed = false;
      #listeners = new Set();
      #snapshot = EMPTY_SERIAL_SNAPSHOT;
      #portUnsubscribe = null;
      #pollTimer = null;
      #polling = false;
      #pollController = null;
      #ignoredSessionId = null;
      #externalSessionAttached = false;
      #pendingApproval = null;
      #approvalError = '';
      #approvalResolving = false;
      #approvalSecondsRemaining = null;
      #approvalExpired = false;
      #approvalTimer = null;
      #approvalController = null;
      #generation = 0;
      #openController = null;
      #closeController = null;
      #socket = null;
      #baudByPort = new Map();
      #lines = EMPTY_LINES;
      #pendingLineCount = 0;
      #paused = false;
      #autoScroll = true;
      #droppedLines = 0;
      #bytesPerSecond = 0;
      #linesPerSecond = 0;
      #lineSeq = 1_000_000;
      #rawMode = false;
      #levelFilter = new Set();
      #tagFilter = '';
      #tagMode = 'prefix';
      #includeFilter = '';
      #excludeFilter = '';
      #search = '';
      #selected = new Set();
      #copyStatus = '';
      #copyStatusTimer = null;
      #settingsStore;
      #settings = SETTINGS_DEFAULTS;
      #settingsDraft = SETTINGS_DEFAULTS;
      #settingsStatus = Object.freeze({ type: 'idle', message: '' });
      #settingsError = '';
      #settingsLoadErrors = EMPTY_LINES;
      #restorePortId = null;
      #restoreBaud = null;
      #restoringBaud = null;

      constructor(options = {}) {
        const portModel = options.portModel;
        if (!portModel || typeof portModel.getSnapshot !== 'function' || typeof portModel.subscribe !== 'function') {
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
        this.#getCurrentSession = typeof options.getCurrentSession === 'function' ? options.getCurrentSession : null;
        this.#resolveApprovalRpc = typeof options.resolveApproval === 'function' ? options.resolveApproval : null;
        this.#settingsStore = options.settingsStore ?? new SerialLogSettingsStore(null);
        if (!this.#settingsStore || typeof this.#settingsStore.get !== 'function') {
          throw new TypeError('SerialLogModel needs a settings store');
        }
        if (typeof this.#settingsStore.load === 'function') this.#settingsStore.load();
        const settings = Object.freeze({
          ...SETTINGS_DEFAULTS,
          ...(this.#settingsStore.get() || {}),
        });
        this.#settings = settings;
        this.#settingsDraft = Object.freeze({ ...settings });
        const loadErrors = typeof this.#settingsStore.getErrors === 'function'
          ? this.#settingsStore.getErrors()
          : EMPTY_LINES;
        this.#settingsLoadErrors = Array.isArray(loadErrors) ? loadErrors : EMPTY_LINES;
        this.#rawMode = settings.defaultRawMode === true;
        this.#autoScroll = settings.autoScroll !== false;
        this.#restorePortId = settings.lastPortStableId;
        this.#restoreBaud = settings.lastBaudRate;
        this.#snapshot = Object.freeze({
          ...EMPTY_SERIAL_SNAPSHOT,
          baudRate: settings.defaultBaudRate,
          rawMode: this.#rawMode,
          parsedMode: !this.#rawMode,
          autoScroll: this.#autoScroll,
          settings: this.#settings,
          settingsDraft: this.#settingsDraft,
          settingsStatus: this.#settingsStatus,
          settingsError: '',
          settingsLoadErrors: Object.freeze([...this.#settingsLoadErrors]),
          autoReconnect: this.#settings.autoReconnect !== false,
          maxLines: this.#settings.maxLines ?? SETTINGS_DEFAULTS.maxLines,
          maxBytes: this.#settings.maxBytes ?? SETTINGS_DEFAULTS.maxBytes,
        });
      }

      getSnapshot = () => this.#snapshot;

      attachSession = (info) => {
        if (this.#disposed) return false;
        const raw = info && typeof info === 'object'
          ? (Object.prototype.hasOwnProperty.call(info, 'session')
            ? info.session
            : (Object.prototype.hasOwnProperty.call(info, 'activeSession') ? info.activeSession : info))
          : info;
        const session = normalizeSession(raw);
        if (session === null) return false;
        const existing = this.#snapshot.session;
        if (existing !== null) {
          if (existing.id !== session.id) return false;
          if (this.#socket !== null) return true;
          this.#externalSessionAttached = true;
          this.#publish({ ...this.#snapshot, status: 'connected', session, error: null });
          this.#openSocket(session);
          return true;
        }
        if (this.#isActive() || this.#openController !== null) return false;

        const stableId = textValue(info?.stableId ?? raw?.stableId);
        const portsSnapshot = this.#portModel.getSnapshot();
        const matchedPort = portsSnapshot.ports.find(port =>
          (stableId !== '' && port.stableId === stableId) || port.path === session.path) || null;
        if (info && typeof info === 'object' && Object.prototype.hasOwnProperty.call(info, 'pendingApproval')) {
          this.#setPendingApproval(info.pendingApproval);
        } else if (raw && typeof raw === 'object' && Object.prototype.hasOwnProperty.call(raw, 'pendingApproval')) {
          this.#setPendingApproval(raw.pendingApproval);
        }
        this.#closeSocket();
        this.#lines = EMPTY_LINES;
        this.#selected.clear();
        this.#pendingLineCount = 0;
        this.#droppedLines = 0;
        this.#bytesPerSecond = 0;
        this.#linesPerSecond = 0;
        this.#externalSessionAttached = true;
        this.#ignoredSessionId = null;
        if (matchedPort !== null) this.#portModel.select(matchedPort.stableId);
        this.#publish({
          ...this.#snapshot,
          status: 'connected',
          session,
          selectedPort: matchedPort,
          baudRate: session.baudRate,
          externalSessionAttached: true,
          error: null,
          statusMessage: '',
        });
        this.#openSocket(session);
        this.#startSessionPolling();
        return true;
      };

      setPendingApproval = (value) => {
        if (this.#disposed) return;
        this.#setPendingApproval(value);
        this.#publish(this.#snapshot);
      };

      getCurrentSession = (signal) => (this.#getCurrentSession === null
        ? Promise.resolve(null)
        : this.#getCurrentSession(signal));

      pollCurrentSession = () => this.#pollCurrentSession(true);

      #startSessionPolling() {
        if (this.#disposed || this.#getCurrentSession === null || this.#listeners.size === 0) return;
        if (this.#pollTimer !== null) return;
        void this.#pollCurrentSession();
        if (typeof setInterval === 'function') {
          this.#pollTimer = setInterval(() => {
            void this.#pollCurrentSession();
          }, 1000);
        }
      }

      #stopSessionPolling() {
        if (this.#pollTimer !== null && typeof clearInterval === 'function') {
          clearInterval(this.#pollTimer);
        }
        this.#pollTimer = null;
        if (this.#pollController !== null) {
          this.#pollController.abort();
          this.#pollController = null;
        }
        this.#polling = false;
      }

      async #pollCurrentSession(force = false) {
        if (this.#disposed
          || (!force && this.#listeners.size === 0)
          || this.#getCurrentSession === null
          || this.#polling
          || this.#snapshot.session !== null) return null;
        const controller = new AbortController();
        this.#polling = true;
        this.#pollController = controller;
        try {
          const result = await this.#getCurrentSession(controller.signal);
          if (this.#disposed || controller.signal.aborted) return null;
          if (result === null || typeof result !== 'object' || result.ok === false) return null;
          const value = result.ok === true ? (result.value ?? result) : result;
          const raw = value && typeof value === 'object'
            ? (Object.prototype.hasOwnProperty.call(value, 'session')
              ? value.session
              : (Object.prototype.hasOwnProperty.call(value, 'activeSession') ? value.activeSession : value))
            : value;
          if (raw === null || raw === undefined) return null;
          const session = normalizeSession(raw);
          if (session === null || session.id === this.#ignoredSessionId) return null;
          const info = { ...raw, stableId: textValue(raw?.stableId) || undefined };
          if (value && typeof value === 'object' && Object.prototype.hasOwnProperty.call(value, 'pendingApproval')) {
            info.pendingApproval = value.pendingApproval;
          }
          return this.attachSession(info);
        } catch {
          return null;
        } finally {
          if (this.#pollController === controller) this.#pollController = null;
          this.#polling = false;
        }
      }

      subscribe = (listener) => {
        if (this.#disposed || typeof listener !== 'function') return () => {};
        const first = this.#listeners.size === 0;
        this.#listeners.add(listener);
        if (first) {
          this.#portUnsubscribe = this.#portModel.subscribe(() => this.#syncPort());
          this.#syncPort();
          if (this.#snapshot.session === null) this.#startSessionPolling();
        }
        return () => {
          this.#listeners.delete(listener);
          if (this.#listeners.size === 0) {
            this.#stopSessionPolling();
            if (this.#portUnsubscribe !== null) {
              this.#portUnsubscribe();
              this.#portUnsubscribe = null;
            }
          }
        };
      };

      setBaudRate = (value) => {
        if (this.#disposed) return;
        this.#syncPort();
        const port = this.#snapshot.selectedPort;
        if (!port || port.kind === 'native' || this.#isActive() || this.#snapshot.session !== null) return;
        const baudRate = typeof value === 'number' ? value : Number(value);
        if (!Number.isInteger(baudRate) || !BAUD_RATES.includes(baudRate)) return;
        if (baudRate === this.#snapshot.baudRate) return;
        this.#publish({ ...this.#snapshot, baudRate });
      };

      pause = () => {
        if (this.#disposed || this.#paused) return;
        this.#paused = true;
        this.#pendingLineCount = 0;
        this.#publish(this.#snapshot);
      };

      resume = () => {
        if (this.#disposed || !this.#paused) return;
        this.#paused = false;
        this.#pendingLineCount = 0;
        this.#publish(this.#snapshot);
      };

      clear = () => {
        if (this.#disposed) return;
        this.#lines = EMPTY_LINES;
        this.#pendingLineCount = 0;
        this.#selected.clear();
        this.#publish(this.#snapshot);
      };

      setAutoScroll = (value) => {
        if (this.#disposed) return;
        const autoScroll = Boolean(value);
        if (autoScroll === this.#autoScroll) return;
        this.#autoScroll = autoScroll;
        this.#persistPreference({ autoScroll });
        this.#publish(this.#snapshot);
      };

      exportText = () => this.#lines.map(line => line.text).join('\n');

      setRawMode = (value) => {
        if (this.#disposed) return;
        const rawMode = Boolean(value);
        if (rawMode === this.#rawMode) return;
        this.#rawMode = rawMode;
        this.#persistPreference({ defaultRawMode: rawMode });
        this.#publish(this.#snapshot);
      };

      setParsedMode = (value) => {
        this.setRawMode(!Boolean(value));
      };

      setLevels = (levels) => {
        if (this.#disposed) return;
        const source = typeof levels === 'string'
          ? [levels]
          : Array.isArray(levels)
            ? levels
            : (levels && typeof levels[Symbol.iterator] === 'function' ? [...levels] : []);
        const normalized = [...new Set(source.map(normalizeLevel).filter(level => level !== null))];
        if (normalized.length === 0 || normalized.length === ESP_LEVELS.length) {
          this.#levelFilter.clear();
        } else {
          this.#levelFilter = new Set(normalized);
        }
        this.#publish(this.#snapshot);
      };

      setLevelFilter = (levels) => {
        this.setLevels(levels);
      };

      toggleLevel = (value) => {
        if (this.#disposed) return;
        const level = normalizeLevel(value);
        if (level === null) return;
        const active = this.#levelFilter.size === 0
          ? new Set(ESP_LEVELS)
          : new Set(this.#levelFilter);
        if (active.has(level)) active.delete(level);
        else active.add(level);
        if (active.size === 0 || active.size === ESP_LEVELS.length) this.#levelFilter.clear();
        else this.#levelFilter = active;
        this.#publish(this.#snapshot);
      };

      setTagFilter = (value, mode) => {
        if (this.#disposed) return;
        const tagFilter = typeof value === 'string' ? value : '';
        const tagMode = mode === 'exact' || mode === 'prefix' ? mode : this.#tagMode;
        if (tagFilter === this.#tagFilter && tagMode === this.#tagMode) return;
        this.#tagFilter = tagFilter;
        this.#tagMode = tagMode;
        this.#publish(this.#snapshot);
      };

      setTagMode = (value) => {
        if (this.#disposed) return;
        const tagMode = value === 'exact' ? 'exact' : 'prefix';
        if (tagMode === this.#tagMode) return;
        this.#tagMode = tagMode;
        this.#publish(this.#snapshot);
      };

      setIncludeFilter = (value) => {
        if (this.#disposed) return;
        const includeFilter = typeof value === 'string' ? value : '';
        if (includeFilter === this.#includeFilter) return;
        this.#includeFilter = includeFilter;
        this.#publish(this.#snapshot);
      };

      setExcludeFilter = (value) => {
        if (this.#disposed) return;
        const excludeFilter = typeof value === 'string' ? value : '';
        if (excludeFilter === this.#excludeFilter) return;
        this.#excludeFilter = excludeFilter;
        this.#publish(this.#snapshot);
      };

      setInclude = (value) => {
        this.setIncludeFilter(value);
      };

      setExclude = (value) => {
        this.setExcludeFilter(value);
      };

      setSearch = (value) => {
        if (this.#disposed) return;
        const search = typeof value === 'string' ? value : '';
        if (search === this.#search) return;
        this.#search = search;
        this.#publish(this.#snapshot);
      };

      clearSearch = () => {
        this.setSearch('');
      };

      clearFilters = () => {
        if (this.#disposed) return;
        this.#levelFilter.clear();
        this.#tagFilter = '';
        this.#tagMode = 'prefix';
        this.#includeFilter = '';
        this.#excludeFilter = '';
        this.#search = '';
        this.#publish(this.#snapshot);
      };

      toggleLine = (target) => {
        if (this.#disposed) return;
        const id = this.#lineId(target);
        if (id === null) return;
        if (this.#selected.has(id)) this.#selected.delete(id);
        else this.#selected.add(id);
        this.#publish(this.#snapshot);
      };

      selectLine = (target) => {
        if (this.#disposed) return;
        const id = this.#lineId(target);
        if (id === null || this.#selected.has(id)) return;
        this.#selected.add(id);
        this.#publish(this.#snapshot);
      };

      clearSelection = () => {
        if (this.#disposed || this.#selected.size === 0) return;
        this.#selected.clear();
        this.#publish(this.#snapshot);
      };

      selectedText = () => this.#lines
        .filter(line => this.#selected.has(line.id))
        .map(line => plainText(line.text))
        .join('\n');

      copySelectedText = () => this.copyText();

      copyText = () => {
        if (this.#selected.size > 0) return this.selectedText();
        const visible = Array.isArray(this.#snapshot.visibleLines) ? this.#snapshot.visibleLines : [];
        return visible.map(line => plainText(line.text)).join('\n');
      };

      getAiSummary = (options = {}) => {
        const requested = options && Object.prototype.hasOwnProperty.call(options, 'limit')
          ? Number(options.limit)
          : 100;
        const limit = Number.isFinite(requested) && requested > 0
          ? Math.min(500, Math.max(1, Math.floor(requested)))
          : 100;
        const snapshot = this.#snapshot;
        const lines = Array.isArray(snapshot.visibleLines) ? snapshot.visibleLines : (snapshot.lines || EMPTY_LINES);
        const totalLines = lines.length;
        const included = totalLines > limit ? lines.slice(totalLines - limit) : lines;
        const truncated = totalLines > limit;
        const storedLines = Number.isFinite(snapshot.lineCount) ? snapshot.lineCount : this.#lines.length;
        const session = snapshot.session;
        const selectedPort = snapshot.selectedPort;
        const active = session !== null;
        const path = session?.path || selectedPort?.path || session?.id || 'none';
        const baudRate = active ? (session?.baudRate ?? snapshot.baudRate ?? 'unknown') : 'none';
        const kind = active ? (session?.kind || selectedPort?.kind || 'unknown') : 'none';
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
        const flashCount = lines.filter(line => line.source === 'flash').length;
        const agentCount = lines.filter(line => line.source === 'agent').length;
        const humanCount = lines.filter(line => line.source === 'human').length;
        const header = [
          'Serial Log AI Summary',
          `status: ${snapshot.status || 'unknown'}`,
          `session: ${session === null ? 'none' : path}`,
          `port: ${path}`,
          `path: ${path}`,
          `baudRate: ${baudRate}`,
          `kind: ${kind}`,
          `visibleLines: ${totalLines}`,
          `storedLines: ${storedLines}`,
          `totalMatches: ${totalLines}`,
          `flashLines: ${flashCount}`,
          `agentLines: ${agentCount}`,
          `humanLines: ${humanCount}`,
          `droppedLines: ${Number.isFinite(snapshot.droppedLines) ? snapshot.droppedLines : 0}`,
          `bytesPerSecond: ${formatNumber(snapshot.bytesPerSecond)}`,
          `linesPerSecond: ${formatNumber(snapshot.linesPerSecond)}`,
          `truncated: ${truncated}`,
          `windowLimit: ${limit}`,
          `includedLines: ${included.length}`,
          `omittedLines: ${Math.max(0, totalLines - included.length)}`,
          `timeRange: ${firstTime} - ${lastTime}`,
          'ansi: preserved',
        ];
        if (session === null) {
          header.push('noActiveSession: true');
          header.push('message: No active session (无活动会话). 请先在 Serial Log 面板连接设备 / Connect a device in the Serial Log panel first.');
        }
        if (included.length === 0) return header.join('\n');
        return `${header.join('\n')}\n----\n${included.map(line => {
          const source = line.source === 'flash' ? '[flash] ' : (line.source === 'agent' ? '[AI] ' : (line.source === 'human' ? '[human] ' : ''));
          return `[${formatHostTime(line.hostTime, '--:--:--.---')}] ${source}${line.text}`;
        }).join('\n')}`;
      };

      setCopyStatus = (status) => {
        if (this.#disposed) return;
        const next = status === 'copied' || status === 'ai-copied' || status === 'failed' ? status : '';
        if (this.#copyStatusTimer !== null && typeof clearTimeout === 'function') {
          clearTimeout(this.#copyStatusTimer);
        }
        this.#copyStatusTimer = null;
        this.#copyStatus = next;
        if (next !== '' && typeof setTimeout === 'function') {
          this.#copyStatusTimer = setTimeout(() => {
            this.#copyStatusTimer = null;
            if (this.#disposed) return;
            this.#copyStatus = '';
            this.#publish(this.#snapshot);
          }, 2500);
        }
        this.#publish(this.#snapshot);
      };

      resolveApproval = async (decision) => {
        if (this.#disposed) {
          return { ok: false, error: { code: 'serialLog/disposed', message: 'model is disposed' } };
        }
        if (decision !== 'allow-once' && decision !== 'reject') {
          return { ok: false, error: { code: 'serialLog/invalid-decision', message: 'decision must be allow-once or reject' } };
        }
        const pending = this.#pendingApproval;
        if (pending === null) {
          return { ok: false, error: { code: 'serialLog/no-approval', message: 'no pending approval' } };
        }
        if (this.#approvalResolving) {
          return { ok: false, error: { code: 'serialLog/approval-busy', message: 'approval is already being submitted' } };
        }
        if (this.#resolveApprovalRpc === null) {
          this.#approvalError = 'approval service is unavailable';
          this.#publish(this.#snapshot);
          return { ok: false, error: { code: 'serialLog/approval-unavailable', message: this.#approvalError } };
        }
        const controller = new AbortController();
        this.#approvalController = controller;
        this.#approvalResolving = true;
        this.#approvalError = '';
        this.#publish(this.#snapshot);
        try {
          const result = await this.#resolveApprovalRpc(
            { token: pending.token, decision },
            controller.signal,
          );
          if (this.#disposed || controller.signal.aborted) {
            return { ok: false, error: { code: 'serialLog/approval-cancelled', message: 'approval request was cancelled' } };
          }
          if (result !== null && typeof result === 'object' && result.ok === true) {
            this.#setPendingApproval(null);
            this.#approvalResolving = false;
            this.#approvalError = '';
            this.#publish(this.#snapshot);
            return result;
          }
          const message = result && result.error && result.error.message
            ? result.error.message
            : 'approval request failed';
          this.#approvalResolving = false;
          this.#approvalError = message;
          this.#publish(this.#snapshot);
          return result && typeof result === 'object'
            ? result
            : { ok: false, error: { code: 'serialLog/approval-failed', message } };
        } catch (error) {
          if (this.#disposed || controller.signal.aborted) {
            return { ok: false, error: { code: 'serialLog/approval-cancelled', message: 'approval request was cancelled' } };
          }
          this.#approvalResolving = false;
          this.#approvalError = errorMessage(error);
          this.#publish(this.#snapshot);
          return { ok: false, error: { code: 'serialLog/approval-failed', message: this.#approvalError } };
        } finally {
          if (this.#approvalController === controller) this.#approvalController = null;
          if (this.#approvalResolving) {
            this.#approvalResolving = false;
            this.#publish(this.#snapshot);
          }
        }
      };

      #setPendingApproval(value) {
        const approval = normalizeApproval(value);
        this.#pendingApproval = approval;
        this.#approvalError = '';
        this.#approvalResolving = false;
        this.#stopApprovalTimer();
        if (approval !== null) this.#startApprovalTimer();
      }

      #startApprovalTimer() {
        if (this.#pendingApproval === null || this.#pendingApproval.expiresAt === null) return;
        if (typeof setInterval !== 'function') return;
        this.#approvalTimer = setInterval(() => {
          if (this.#disposed || this.#pendingApproval === null) return;
          this.#publish(this.#snapshot);
        }, 1000);
      }

      #stopApprovalTimer() {
        if (this.#approvalTimer !== null && typeof clearInterval === 'function') {
          clearInterval(this.#approvalTimer);
        }
        this.#approvalTimer = null;
      }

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
        this.#publish(this.#snapshot);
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
          this.#publish(this.#snapshot);
          return result;
        }
        this.#settings = result.value ?? (typeof this.#settingsStore.get === 'function' ? this.#settingsStore.get() : this.#settings);
        this.#settingsDraft = Object.freeze({ ...this.#settings });
        this.#settingsStatus = Object.freeze({ type: 'saved', message: '' });
        this.#settingsError = '';
        this.#settingsLoadErrors = EMPTY_LINES;
        this.#rawMode = this.#settings.defaultRawMode === true;
        if (!this.#isActive() && this.#snapshot.session === null) this.#syncPort();
        this.#publish(this.#snapshot);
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

      #lineId(target) {
        if (typeof target === 'number') {
          const byId = this.#lines.find(line => line.id === target);
          if (byId !== undefined) return byId.id;
          const byIndex = this.#lines[target];
          return byIndex === undefined ? null : byIndex.id;
        }
        if (target !== null && typeof target === 'object') {
          if (Number.isInteger(target.id) && this.#lines.some(line => line.id === target.id)) return target.id;
          const byIndex = this.#lines.indexOf(target);
          if (byIndex >= 0) return this.#lines[byIndex].id;
          if (typeof target.text === 'string') {
            const byShape = this.#lines.find(line => line.text === target.text && line.hostTime === target.hostTime);
            if (byShape !== undefined) return byShape.id;
          }
          return null;
        }
        return null;
      }

      #adoptLines(lines) {
        return Object.freeze(lines.map(line => {
          const next = { ...line };
          if (line.source === 'flash' || line.source === 'agent' || line.source === 'human') {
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
        }));
      }

      connect = () => {
        if (this.#disposed) return Promise.resolve();
        if (this.#isActive() || this.#snapshot.session !== null) return Promise.resolve();
        this.#syncPort();
        const port = this.#snapshot.selectedPort;
        if (port === null) {
          this.#publish({
            ...this.#snapshot,
            status: 'error',
            error: normalizeError({ code: 'serialLog/no-port' }, 'serialLog/no-port'),
          });
          return Promise.resolve();
        }
        const baudRate = port.kind === 'native' ? DEFAULT_BAUD_RATE : this.#snapshot.baudRate;
        const generation = ++this.#generation;
        this.#openController?.abort();
        const controller = new AbortController();
        this.#openController = controller;
        this.#closeSocket();
        this.#externalSessionAttached = false;
        this.#ignoredSessionId = null;
        this.#publish({
          ...this.#snapshot,
          status: 'connecting',
          session: null,
          baudRate,
          error: null,
          selectedPort: port,
        });
        return this.#runOpen(generation, controller, port, baudRate);
      };

      disconnect = () => {
        if (this.#disposed) return Promise.resolve();
        if (this.#snapshot.status === 'disconnecting') return Promise.resolve();
        const session = this.#snapshot.session;
        const active = this.#isActive() || this.#socket !== null;
        if (session !== null) this.#ignoredSessionId = session.id;
        if (!active && session === null) {
          if (this.#snapshot.status !== 'disconnected') {
            this.#publish({ ...this.#snapshot, status: 'disconnected', session: null, error: null });
          }
          this.#syncPort();
          return Promise.resolve();
        }
        const generation = ++this.#generation;
        this.#openController?.abort();
        this.#openController = null;
        this.#closeSocket();
        if (session === null) {
          this.#publish({ ...this.#snapshot, status: 'disconnected', session: null, error: null });
          this.#syncPort();
          return Promise.resolve();
        }
        const controller = new AbortController();
        this.#closeController?.abort();
        this.#closeController = controller;
        this.#publish({ ...this.#snapshot, status: 'disconnecting', session, error: null });
        return this.#runClose(generation, controller, session);
      };

      dispose = () => {
        if (this.#disposed) return;
        this.#disposed = true;
        this.#generation += 1;
        this.#openController?.abort();
        this.#closeController?.abort();
        this.#openController = null;
        this.#closeController = null;
        this.#closeSocket();
        this.#stopSessionPolling();
        this.#stopApprovalTimer();
        if (this.#approvalController !== null) {
          this.#approvalController.abort();
          this.#approvalController = null;
        }
        if (this.#copyStatusTimer !== null && typeof clearTimeout === 'function') {
          clearTimeout(this.#copyStatusTimer);
          this.#copyStatusTimer = null;
        }
        if (this.#portUnsubscribe !== null) {
          this.#portUnsubscribe();
          this.#portUnsubscribe = null;
        }
        this.#listeners.clear();
      };

      #isActive() {
        return this.#snapshot.status === 'connecting'
          || this.#snapshot.status === 'connected'
          || this.#snapshot.status === 'reconnecting'
          || this.#snapshot.status === 'flashing'
          || this.#snapshot.status === 'resuming'
          || this.#snapshot.status === 'disconnecting';
      }

      #syncPort() {
        if (this.#disposed) return;
        // While a session is opening or open, the active port owns the displayed baud rate.
        if (this.#isActive() || this.#snapshot.session !== null) return;
        const portsSnapshot = this.#portModel.getSnapshot();
        if (portsSnapshot.status === 'ready'
          && portsSnapshot.selectedStableId === null
          && this.#restorePortId !== null) {
          const restored = portsSnapshot.ports.find(port => port.stableId === this.#restorePortId) || null;
          if (restored !== null) {
            const restoreBaud = this.#restoreBaud;
            this.#restorePortId = null;
            this.#restoreBaud = null;
            this.#restoringBaud = restoreBaud;
            this.#portModel.select(restored.stableId);
            return;
          }
          this.#restorePortId = null;
          this.#restoreBaud = null;
        }
        const selected = portsSnapshot.ports.find(port => port.stableId === portsSnapshot.selectedStableId) || null;
        if (selected !== null && this.#restorePortId !== null && selected.stableId !== this.#restorePortId) {
          this.#restorePortId = null;
          this.#restoreBaud = null;
        }
        const current = this.#snapshot;
        const previous = current.selectedPort;
        const samePort = previous !== null && selected !== null && previous.stableId === selected.stableId;
        const restoreBaud = this.#restoringBaud
          ?? (selected !== null && selected.stableId === this.#restorePortId ? this.#restoreBaud : null);
        if (selected !== null && selected.stableId === this.#restorePortId) {
          this.#restorePortId = null;
          this.#restoreBaud = null;
        }
        this.#restoringBaud = null;
        let baudRate = current.baudRate;
        if (!samePort) {
          baudRate = selected === null
            ? this.#settings.defaultBaudRate
            : selected.kind === 'native'
              ? DEFAULT_BAUD_RATE
              : this.#baudByPort.get(selected.stableId) ?? restoreBaud ?? this.#settings.defaultBaudRate;
        } else if (selected.kind === 'native') {
          baudRate = DEFAULT_BAUD_RATE;
        }
        if ((previous?.stableId ?? null) === (selected?.stableId ?? null)
          && (previous?.kind ?? null) === (selected?.kind ?? null)
          && (previous?.path ?? null) === (selected?.path ?? null)
          && current.baudRate === baudRate) return;
        this.#publish({ ...current, selectedPort: selected, baudRate });
      }

      async #runOpen(generation, controller, port, baudRate) {
        try {
          const result = await this.#openSession({
            path: port.path,
            baudRate,
            kind: port.kind,
            stableId: port.stableId,
            autoReconnect: port.kind === 'native' ? this.#settings.autoReconnect !== false : false,
            maxLines: this.#settings.maxLines ?? SETTINGS_DEFAULTS.maxLines,
            maxBytes: this.#settings.maxBytes ?? SETTINGS_DEFAULTS.maxBytes,
          }, controller.signal);
          if (this.#disposed || generation !== this.#generation || controller.signal.aborted) return;
          if (result === null || typeof result !== 'object' || result.ok !== true) {
            this.#publish({
              ...this.#snapshot,
              status: 'error',
              error: errorFromResult(result, 'serialLog/session-open-failed'),
            });
            return;
          }
          const session = normalizeSession(result.value && result.value.session);
          if (session === null) {
            this.#publish({
              ...this.#snapshot,
              status: 'error',
              error: normalizeError({ code: 'serialLog/invalid-open-response' }, 'serialLog/invalid-open-response'),
            });
            return;
          }
          if (port.kind !== 'native') this.#baudByPort.set(port.stableId, baudRate);
          this.#persistPreference({ lastPortStableId: port.stableId, lastBaudRate: baudRate });
          this.#externalSessionAttached = false;
          this.#ignoredSessionId = null;
          this.#lines = EMPTY_LINES;
          this.#selected.clear();
          this.#pendingLineCount = 0;
          this.#droppedLines = 0;
          this.#bytesPerSecond = 0;
          this.#linesPerSecond = 0;
          this.#publish({
            ...this.#snapshot,
            status: 'connecting',
            session,
            baudRate,
            selectedPort: port,
            error: null,
          });
          this.#openSocket(session);
        } catch (error) {
          if (this.#disposed || generation !== this.#generation || controller.signal.aborted) return;
          this.#publish({ ...this.#snapshot, status: 'error', error: errorFromThrow(error) });
        } finally {
          if (this.#openController === controller) this.#openController = null;
        }
      }

      #openSocket(session) {
        let socket;
        try {
          socket = this.#openWebSocket('/serialLog/stream?sessionId=' + encodeURIComponent(session.id));
        } catch (error) {
          const message = error !== null && typeof error === 'object' && typeof error.message === 'string'
            ? error.message
            : '';
          this.#publish({
            ...this.#snapshot,
            status: 'error',
            error: normalizeError({ code: 'serialLog/stream-open-failed', message }, 'serialLog/stream-open-failed'),
          });
          return;
        }
        if (!socket
          || typeof socket.addEventListener !== 'function'
          || typeof socket.close !== 'function') {
          this.#publish({
            ...this.#snapshot,
            status: 'error',
            error: normalizeError({ code: 'serialLog/stream-invalid' }, 'serialLog/stream-invalid'),
          });
          return;
        }
        this.#socket = socket;
        const onOpen = () => {
          if (this.#socket !== socket) return;
          this.#publish({
            ...this.#snapshot,
            status: this.#snapshot.status === 'flashing' || this.#snapshot.status === 'resuming'
              ? this.#snapshot.status
              : 'connected',
            error: null,
          });
        };
        const onMessage = (event) => {
          if (this.#socket !== socket) return;
          this.#handleFrame(socket, event !== null && typeof event === 'object' ? event.data : event);
        };
        const onError = () => {
          if (this.#socket !== socket) return;
          this.#socket = null;
          try { socket.close(); } catch { /* the carrier may already be closed */ }
          this.#publish({
            ...this.#snapshot,
            status: 'error',
            error: normalizeError({ code: 'serialLog/stream-error' }, 'serialLog/stream-error'),
          });
        };
        const onClose = () => {
          if (this.#socket !== socket) return;
          this.#socket = null;
          this.#publish({ ...this.#snapshot, status: 'disconnected', session: null, error: null });
          this.#syncPort();
        };
        socket.addEventListener('open', onOpen);
        socket.addEventListener('message', onMessage);
        socket.addEventListener('error', onError);
        socket.addEventListener('close', onClose);
      }

      #handleFrame(socket, data) {
        if (this.#socket !== socket || typeof data !== 'string') return;
        let frame;
        try {
          frame = JSON.parse(data);
        } catch {
          this.#publish({
            ...this.#snapshot,
            status: 'error',
            error: normalizeError({ code: 'serialLog/invalid-frame' }, 'serialLog/invalid-frame'),
          });
          return;
        }
        if (frame === null || typeof frame !== 'object' || typeof frame.type !== 'string') return;
        if (frame.type === 'snapshot') {
          const session = normalizeSession(frame.session);
          const lines = this.#adoptLines(capLines(normalizeLines(frame.lines)));
          this.#lines = lines;
          this.#selected.clear();
          this.#pendingLineCount = this.#paused ? lines.length : 0;
          const dropped = Number(frame.droppedLines);
          if (Number.isFinite(dropped)) this.#droppedLines = Math.max(0, Math.round(dropped));
          if (Object.prototype.hasOwnProperty.call(frame, 'pendingApproval')) {
            this.#setPendingApproval(frame.pendingApproval);
          }
          this.#publish({
            ...this.#snapshot,
            status: this.#snapshot.status === 'flashing' || this.#snapshot.status === 'resuming'
              ? this.#snapshot.status
              : 'connected',
            session: session ?? this.#snapshot.session,
            error: null,
          });
          return;
        }
        if (frame.type === 'data') {
          const incoming = this.#adoptLines(normalizeLines(frame.lines));
          if (incoming.length === 0) return;
          this.#lines = Object.freeze(capLines([...this.#lines, ...incoming]));
          if (this.#paused) this.#pendingLineCount += incoming.length;
          this.#publish({
            ...this.#snapshot,
            status: this.#snapshot.status === 'flashing' || this.#snapshot.status === 'resuming'
              ? this.#snapshot.status
              : 'connected',
            error: null,
          });
          return;
        }
        if (frame.type === 'dropped') {
          const count = Number(frame.count);
          const total = Number(frame.total);
          const next = Number.isFinite(total)
            ? total
            : this.#droppedLines + (Number.isFinite(count) ? count : 0);
          this.#droppedLines = Math.max(0, Math.round(next));
          this.#publish(this.#snapshot);
          return;
        }
        if (frame.type === 'stats') {
          const bytesPerSecond = Number(frame.bytesPerSecond);
          const linesPerSecond = Number(frame.linesPerSecond);
          const droppedLines = Number(frame.droppedLines);
          if (Number.isFinite(bytesPerSecond)) this.#bytesPerSecond = Math.max(0, bytesPerSecond);
          if (Number.isFinite(linesPerSecond)) this.#linesPerSecond = Math.max(0, linesPerSecond);
          if (Number.isFinite(droppedLines)) this.#droppedLines = Math.max(0, Math.round(droppedLines));
          this.#publish(this.#snapshot);
          return;
        }
        if (frame.type === 'approval') {
          const approval = normalizeApproval(frame);
          if (approval !== null) {
            this.#setPendingApproval(approval);
            this.#publish(this.#snapshot);
          }
          return;
        }
        if (frame.type === 'approval-resolved') {
          const token = textValue(frame.token);
          if (this.#pendingApproval !== null && (token === '' || this.#pendingApproval.token === token)) {
            this.#setPendingApproval(null);
            this.#publish(this.#snapshot);
          }
          return;
        }
        if (frame.type === 'state') {
          if (frame.state === 'error') {
            this.#publish({
              ...this.#snapshot,
              status: 'error',
              error: normalizeError({
                code: 'serialLog/stream-error',
                message: typeof frame.message === 'string' ? frame.message : '',
              }, 'serialLog/stream-error'),
            });
          } else if (frame.state === 'flashing' || frame.state === 'resuming') {
            this.#publish({
              ...this.#snapshot,
              status: frame.state,
              session: this.#snapshot.session,
              error: null,
              statusMessage: typeof frame.message === 'string' ? frame.message : '',
            });
          } else if (frame.state === 'reconnecting') {
            this.#publish({
              ...this.#snapshot,
              status: 'reconnecting',
              session: this.#snapshot.session,
              error: null,
              statusMessage: typeof frame.message === 'string' ? frame.message : '',
            });
          } else if (frame.state === 'connecting' || frame.state === 'connected' || frame.state === 'disconnected') {
            if (frame.state === 'disconnected') {
              this.#closeSocket();
              this.#externalSessionAttached = false;
            }
            this.#publish({
              ...this.#snapshot,
              status: frame.state,
              session: frame.state === 'disconnected' ? null : this.#snapshot.session,
              error: null,
            });
            if (frame.state === 'disconnected') {
              this.#syncPort();
              this.#startSessionPolling();
            }
          }
          return;
        }
        if (frame.type === 'error') {
          const raw = frame.error !== null && typeof frame.error === 'object'
            ? frame.error
            : { code: frame.code, message: frame.message };
          this.#publish({
            ...this.#snapshot,
            status: 'error',
            error: normalizeError(raw, 'serialLog/stream-error'),
          });
        }
      }

      async #runClose(generation, controller, session) {
        try {
          const result = await this.#closeSession({ sessionId: session.id }, controller.signal);
          if (this.#disposed || generation !== this.#generation || controller.signal.aborted) return;
          if (result === null || typeof result !== 'object' || result.ok !== true) {
            this.#externalSessionAttached = false;
            this.#publish({
              ...this.#snapshot,
              status: 'error',
              session: null,
              error: errorFromResult(result, 'serialLog/session-close-failed'),
            });
            this.#syncPort();
            this.#startSessionPolling();
            return;
          }
          this.#ignoredSessionId = session.id;
          this.#externalSessionAttached = false;
          this.#publish({ ...this.#snapshot, status: 'disconnected', session: null, error: null });
          this.#syncPort();
          this.#startSessionPolling();
        } catch (error) {
          if (this.#disposed || generation !== this.#generation || controller.signal.aborted) return;
          this.#externalSessionAttached = false;
          this.#publish({ ...this.#snapshot, status: 'error', session: null, error: errorFromThrow(error) });
          this.#syncPort();
          this.#startSessionPolling();
        } finally {
          if (this.#closeController === controller) this.#closeController = null;
        }
      }

      #closeSocket() {
        const socket = this.#socket;
        this.#socket = null;
        if (socket !== null) {
          try { socket.close(); } catch { /* the carrier may already be closed */ }
        }
      }

      #publish(snapshot) {
        if (this.#disposed) return;
        const next = (snapshot.status === 'reconnecting' || snapshot.status === 'flashing' || snapshot.status === 'resuming')
          ? snapshot
          : { ...snapshot, statusMessage: '' };
        const approvalExpiry = this.#pendingApproval === null
          ? null
          : approvalExpiryMs(this.#pendingApproval.expiresAt);
        const approvalNow = Date.now();
        this.#approvalExpired = approvalExpiry !== null && approvalExpiry <= approvalNow;
        this.#approvalSecondsRemaining = approvalExpiry === null
          ? null
          : Math.max(0, Math.ceil((approvalExpiry - approvalNow) / 1000));
        const visibleRaw = this.#paused
          ? this.#lines.slice(0, Math.max(0, this.#lines.length - this.#pendingLineCount))
          : this.#lines;
        const levelFilter = Object.freeze([...this.#levelFilter]);
        const filteredLines = Object.freeze(filterLogLines(visibleRaw, {
          levelFilter,
          tagFilter: this.#tagFilter,
          tagMode: this.#tagMode,
          includeFilter: this.#includeFilter,
          excludeFilter: this.#excludeFilter,
        }));
        const existingIds = new Set(this.#lines.map(line => line.id));
        for (const id of this.#selected) {
          if (!existingIds.has(id)) this.#selected.delete(id);
        }
        const selectedLineIds = Object.freeze(this.#lines
          .filter(line => this.#selected.has(line.id))
          .map(line => line.id));
        this.#snapshot = Object.freeze({
          ...next,
          lines: visibleRaw,
          visibleLines: filteredLines,
          filteredCount: filteredLines.length,
          lineCount: this.#lines.length,
          pendingLines: this.#paused ? this.#pendingLineCount : 0,
          paused: this.#paused,
          autoScroll: this.#autoScroll,
          droppedLines: this.#droppedLines,
          bytesPerSecond: this.#bytesPerSecond,
          linesPerSecond: this.#linesPerSecond,
          rawMode: this.#rawMode,
          parsedMode: !this.#rawMode,
          levelFilter,
          levels: levelFilter,
          tagFilter: this.#tagFilter,
          tagMode: this.#tagMode,
          includeFilter: this.#includeFilter,
          excludeFilter: this.#excludeFilter,
          search: this.#search,
          selectedLineIds,
          selectedCount: selectedLineIds.length,
          copyStatus: this.#copyStatus,
          externalSessionAttached: this.#externalSessionAttached,
          pendingApproval: this.#pendingApproval,
          approvalError: this.#approvalError,
          approvalResolving: this.#approvalResolving,
          approvalSecondsRemaining: this.#approvalSecondsRemaining,
          approvalExpired: this.#approvalExpired,
          settings: this.#settings,
          settingsDraft: this.#settingsDraft,
          settingsStatus: this.#settingsStatus,
          settingsError: this.#settingsError,
          settingsLoadErrors: Object.freeze([...(Array.isArray(this.#settingsLoadErrors) ? this.#settingsLoadErrors : EMPTY_LINES)]),
          autoReconnect: this.#settings.autoReconnect !== false,
          maxLines: this.#settings.maxLines ?? SETTINGS_DEFAULTS.maxLines,
          maxBytes: this.#settings.maxBytes ?? SETTINGS_DEFAULTS.maxBytes,
        });
        for (const listener of [...this.#listeners]) {
          try {
            listener();
          } catch {
            // A bad subscriber must not break the next frame.
          }
        }
      }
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

    const PANEL_CSS = `.dsl-panel {
  --dsl-radius-card: 14px;
  --dsl-radius-control: 8px;
  --dsl-space-1: 4px;
  --dsl-space-2: 8px;
  --dsl-space-3: 12px;
  --dsl-space-4: 16px;
  --dsl-font-ui: "Inter", "PingFang SC", "HarmonyOS Sans SC", "Microsoft YaHei", system-ui, sans-serif;
  --dsl-font-mono: ui-monospace, "Cascadia Code", "SFMono-Regular", Consolas, "Liberation Mono", monospace;
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  height: 100%;
  min-height: 0;
  flex: 1 1 auto;
  overflow-y: auto;
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-layer-1);
  font-family: var(--dsl-font-ui);
  font-size: 13px;
  line-height: 1.45;
}
.dsl-page {
  box-sizing: border-box;
  width: 100%;
  max-width: 1180px;
  margin: 0 auto;
  padding: calc(14px + var(--dsh-frame-top-clearance, 0px)) clamp(12px, 2.4vw, 24px) 28px;
  display: flex;
  flex-direction: column;
  gap: var(--dsl-space-3);
  container-type: inline-size;
  container-name: dsl;
}
.dsl-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--dsl-space-3);
  flex-wrap: wrap;
  min-width: 0;
  padding: 10px 12px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsl-radius-card);
  background: var(--dsw-alias-card-fill);
}
.dsl-appbar {
  position: relative;
}
.dsl-appbar-brand {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  flex: 1 1 260px;
}
.dsl-mark {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  width: 38px;
  height: 38px;
  border: 1px solid var(--dsw-alias-state-success-secondary);
  border-radius: 10px;
  background: var(--dsw-alias-state-success-tertiary);
  color: var(--dsw-alias-state-success-primary);
}
.dsl-heading {
  min-width: 0;
}
.dsl-title {
  margin: 0;
  color: var(--dsw-alias-label-primary);
  font-size: 16px;
  font-weight: 650;
  line-height: 20px;
  letter-spacing: -0.01em;
}
.dsl-desc {
  margin: 2px 0 0;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 16px;
}
.dsl-appbar-meta {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
  flex-wrap: wrap;
  min-width: 0;
  margin-left: auto;
}
.dsl-status {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 44px;
  padding: 2px 8px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 16px;
  white-space: nowrap;
}
.dsl-status-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 44px;
  padding: 2px 8px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  font-weight: 600;
  line-height: 16px;
  white-space: nowrap;
}
.dsl-status-dot {
  display: inline-block;
  width: 6px;
  height: 6px;
  flex: 0 0 auto;
  border-radius: 50%;
  background: var(--dsw-alias-label-tertiary);
}
.dsl-status-pill-connected,
.dsl-status-pill-flashing,
.dsl-status-pill-resuming {
  border: 1px solid var(--dsw-alias-state-success-secondary);
  background: var(--dsw-alias-state-success-tertiary);
  color: var(--dsw-alias-state-success-primary);
}
.dsl-status-pill-connected .dsl-status-dot,
.dsl-status-pill-flashing .dsl-status-dot,
.dsl-status-pill-resuming .dsl-status-dot {
  background: var(--dsw-alias-state-success-primary);
}
.dsl-status-pill-connecting,
.dsl-status-pill-reconnecting,
.dsl-status-pill-disconnecting {
  border: 1px solid var(--dsw-alias-state-warn-secondary);
  background: var(--dsw-alias-state-warn-tertiary);
  color: var(--dsw-alias-state-warn-primary);
}
.dsl-status-pill-connecting .dsl-status-dot,
.dsl-status-pill-reconnecting .dsl-status-dot,
.dsl-status-pill-disconnecting .dsl-status-dot {
  background: var(--dsw-alias-state-warn-primary);
}
.dsl-status-pill-error {
  border: 1px solid var(--dsw-alias-state-error-secondary);
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-state-error-primary);
}
.dsl-status-pill-error .dsl-status-dot {
  background: var(--dsw-alias-state-error-primary);
}
.dsl-icon-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  min-width: 44px;
  min-height: 44px;
  padding: 0;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsl-radius-control);
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
}
.dsl-icon-button:hover {
  background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-primary);
}
.dsl-icon-button:focus-visible,
.dsl-button:focus-visible,
.dsl-mode-button:focus-visible,
.dsl-select:focus-visible,
.dsl-input:focus-visible,
.dsl-filter-summary:focus-visible,
.dsl-settings-summary:focus-visible,
.dsl-row:focus-visible,
.dsl-log-line:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary);
  outline-offset: 2px;
}
.dsl-note {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  min-width: 0;
  margin: 0;
  padding: 7px 10px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsl-radius-control);
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 16px;
}
.dsl-note-glyph {
  flex: 0 0 auto;
  margin-top: 1px;
  color: var(--dsw-alias-state-warn-primary);
}
.dsl-note-text {
  min-width: 0;
  margin: 0;
}
.dsl-workspace {
  display: flex;
  flex-wrap: wrap;
  gap: var(--dsl-space-3);
  align-items: flex-start;
  min-width: 0;
}
.dsl-sidebar-column {
  display: flex;
  flex: 1 1 280px;
  flex-direction: column;
  gap: var(--dsl-space-3);
  min-width: 0;
  max-width: 420px;
}
.dsl-terminal {
  flex: 1 1 360px;
}
@container dsl (min-width: 700px) {
  .dsl-workspace {
    align-items: flex-start;
  }
  .dsl-sidebar-column {
    flex: 0 1 350px;
  }
  .dsl-terminal {
    flex: 1 1 0;
  }
}
.dsl-ports[data-dsl-ports-locked="true"] .dsl-table-wrap {
  display: none;
}
.dsl-ports[data-dsl-ports-locked="true"] {
  padding-bottom: 8px;
}
.dsl-ports,
.dsl-connection,
.dsl-terminal,
.dsl-settings {
  box-sizing: border-box;
  min-width: 0;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsl-radius-card);
  background: var(--dsw-alias-card-fill);
}
.dsl-ports {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 11px 12px;
}
.dsl-toolbar {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
.dsl-toolbar-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.dsl-ports-title {
  margin: 0;
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
  font-weight: 650;
  line-height: 18px;
}
.dsl-list-status {
  margin: 0;
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
  line-height: 15px;
}
.dsl-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-height: 44px;
  padding: 4px 9px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsl-radius-control);
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  font-family: var(--dsl-font-ui);
  font-size: 12px;
  font-weight: 600;
  line-height: 16px;
  cursor: pointer;
  transition: background 160ms ease, border-color 160ms ease, color 160ms ease;
}
.dsl-button:hover:not(:disabled) {
  border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-interactive-bg-hover);
}
.dsl-button:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}
.dsl-button-primary {
  border: 1px solid var(--dsw-alias-button-primary-fill);
  background: var(--dsw-alias-button-primary-fill);
  color: var(--dsw-alias-label-on-color);
}
.dsl-button-primary:hover:not(:disabled) {
  border: 1px solid var(--dsw-alias-button-primary-hover);
  background: var(--dsw-alias-button-primary-hover);
}
.dsl-button-ghost {
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary);
}
.dsl-button-label {
  white-space: nowrap;
}
.dsl-loading,
.dsl-error,
.dsl-empty {
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsl-radius-control);
  background: var(--dsw-alias-bg-layer-2);
}
.dsl-loading {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
}
.dsl-spinner {
  width: 14px;
  height: 14px;
  flex: 0 0 auto;
  border: 2px solid var(--dsw-alias-border-l1);
  border-top-color: var(--dsw-alias-brand-primary);
  border-radius: 50%;
  animation: dsl-spin 800ms linear infinite;
}
@keyframes dsl-spin {
  to { transform: rotate(360deg); }
}
.dsl-error {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  padding: 10px;
  border-color: var(--dsw-alias-state-error-secondary);
  background: var(--dsw-alias-bg-layer-2);
}
.dsl-error-copy {
  min-width: 0;
}
.dsl-error-title {
  margin: 0;
  color: var(--dsw-alias-state-error-primary);
  font-size: 12px;
  font-weight: 650;
  line-height: 17px;
}
.dsl-error-body,
.dsl-error-raw,
.dsl-error-code {
  margin: 2px 0 0;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 15px;
  overflow-wrap: anywhere;
}
.dsl-error-code {
  font-family: var(--dsl-font-mono);
  color: var(--dsw-alias-label-tertiary);
}
.dsl-empty {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 7px;
  padding: 14px;
}
.dsl-empty-art {
  display: inline-flex;
  color: var(--dsw-alias-brand-primary);
}
.dsl-empty-title {
  margin: 0;
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
  font-weight: 650;
  line-height: 18px;
}
.dsl-empty-body {
  margin: 0;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 16px;
}
.dsl-steps {
  display: flex;
  flex-direction: column;
  gap: 5px;
  margin: 4px 0 0;
  padding: 0;
  list-style: none;
}
.dsl-step {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 16px;
}
.dsl-step-index {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  width: 16px;
  height: 16px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 50%;
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.dsl-step-text {
  min-width: 0;
}
.dsl-table-wrap {
  max-width: 100%;
  overflow-x: auto;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 9px;
  background: var(--dsw-alias-bg-layer-1);
}
.dsl-table {
  width: 100%;
  min-width: 610px;
  border-collapse: collapse;
  font-size: 12px;
}
.dsl-th {
  padding: 7px 8px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
  font-weight: 650;
  letter-spacing: 0.04em;
  line-height: 14px;
  text-align: left;
  white-space: nowrap;
}
.dsl-row {
  cursor: pointer;
}
.dsl-row:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary);
  outline-offset: -2px;
}
.dsl-row > .dsl-cell {
  padding: 7px 8px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  color: var(--dsw-alias-label-secondary);
  vertical-align: middle;
}
.dsl-row:last-child > .dsl-cell {
  border-bottom-width: 0;
}
.dsl-row:hover > .dsl-cell {
  background: var(--dsw-alias-interactive-bg-hover);
}
.dsl-row-selected > .dsl-cell,
.dsl-row-selected:hover > .dsl-cell {
  background: var(--dsw-alias-state-business-tertiary);
}
.dsl-row-locked {
  cursor: default;
}
.dsl-path {
  color: var(--dsw-alias-label-primary);
  font-family: var(--dsl-font-mono);
  font-size: 12px;
  font-weight: 650;
  white-space: nowrap;
}
.dsl-device {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}
.dsl-device-name {
  overflow: hidden;
  color: var(--dsw-alias-label-secondary);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsl-device-meta {
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
  line-height: 13px;
}
.dsl-badge {
  display: inline-flex;
  align-items: center;
  padding: 1px 5px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 999px;
  font-size: 12px;
  line-height: 14px;
  white-space: nowrap;
}
.dsl-badge-native {
  border-color: var(--dsw-alias-state-success-secondary);
  background: var(--dsw-alias-state-success-tertiary);
  color: var(--dsw-alias-state-success-primary);
}
.dsl-badge-bridge {
  border-color: var(--dsw-alias-state-business-primary);
  background: var(--dsw-alias-state-business-tertiary);
  color: var(--dsw-alias-state-business-primary);
}
.dsl-badge-unknown {
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary);
}
.dsl-chip {
  display: inline-block;
  max-width: 120px;
  overflow: hidden;
  color: var(--dsw-alias-label-tertiary);
  font-family: var(--dsl-font-mono);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsl-identity {
  display: inline-block;
  max-width: 130px;
  overflow: hidden;
  color: var(--dsw-alias-label-tertiary);
  font-family: var(--dsl-font-mono);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsl-select-hint {
  margin: 0;
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
  line-height: 15px;
}
.dsl-connection {
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding: 11px 12px;
}
.dsl-card-eyebrow {
  margin: 0 0 2px;
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
  font-weight: 650;
  letter-spacing: 0.08em;
  line-height: 13px;
  text-transform: uppercase;
}
.dsl-conn-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}
.dsl-conn-copy {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}
.dsl-conn-title {
  margin: 0;
  overflow: hidden;
  color: var(--dsw-alias-label-primary);
  font-family: var(--dsl-font-mono);
  font-size: 14px;
  font-weight: 650;
  line-height: 19px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsl-conn-port {
  margin: 0;
  color: var(--dsw-alias-label-secondary);
  font-family: var(--dsl-font-mono);
  font-size: 12px;
}
.dsl-conn-name {
  margin: 0;
  overflow: hidden;
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
  line-height: 14px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsl-conn-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: 0 0 auto;
  min-height: 22px;
  padding: 1px 7px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  line-height: 16px;
  white-space: nowrap;
}
.dsl-conn-badge::before {
  content: "";
  display: inline-block;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--dsw-alias-label-tertiary);
}
.dsl-conn-connected,
.dsl-conn-flashing,
.dsl-conn-resuming {
  border-color: var(--dsw-alias-state-success-secondary);
  background: var(--dsw-alias-state-success-tertiary);
  color: var(--dsw-alias-state-success-primary);
}
.dsl-conn-connected::before,
.dsl-conn-flashing::before,
.dsl-conn-resuming::before {
  background: var(--dsw-alias-state-success-primary);
}
.dsl-conn-connecting,
.dsl-conn-reconnecting,
.dsl-conn-disconnecting {
  border-color: var(--dsw-alias-state-warn-secondary);
  background: var(--dsw-alias-state-warn-tertiary);
  color: var(--dsw-alias-state-warn-primary);
}
.dsl-conn-connecting::before,
.dsl-conn-reconnecting::before,
.dsl-conn-disconnecting::before {
  background: var(--dsw-alias-state-warn-primary);
}
.dsl-conn-error {
  border-color: var(--dsw-alias-state-error-secondary);
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-state-error-primary);
}
.dsl-conn-error::before {
  background: var(--dsw-alias-state-error-primary);
}
.dsl-conn-disconnected,
.dsl-conn-idle {
  color: var(--dsw-alias-label-secondary);
}
.dsl-conn-controls {
  display: flex;
  align-items: flex-end;
  gap: 7px;
  flex-wrap: wrap;
}
.dsl-conn-baud {
  flex: 1 1 130px;
  min-width: 0;
}
.dsl-field {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}
.dsl-field-label {
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.03em;
  line-height: 13px;
  text-transform: uppercase;
}
.dsl-select,
.dsl-input {
  box-sizing: border-box;
  width: 100%;
  min-height: 44px;
  padding: 4px 7px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsl-radius-control);
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  font-family: var(--dsl-font-ui);
  font-size: 12px;
  line-height: 16px;
}
.dsl-select:disabled {
  color: var(--dsw-alias-label-tertiary);
  cursor: not-allowed;
  opacity: 0.65;
}
.dsl-conn-action {
  flex: 0 0 auto;
  min-height: 44px;
}
.dsl-conn-hint {
  flex: 1 1 100%;
  margin: 0;
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
  line-height: 15px;
}
.dsl-observe {
  margin: 0;
  overflow: hidden;
  color: var(--dsw-alias-state-success-primary);
  font-size: 12px;
  line-height: 15px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsl-conn-kind {
  display: inline-flex;
  align-self: flex-start;
  padding: 1px 6px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 999px;
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
  line-height: 14px;
  text-transform: uppercase;
}
.dsl-flash-note {
  margin: 0;
  padding: 6px 8px;
  border: 1px solid var(--dsw-alias-state-warn-secondary);
  border-left: 3px solid var(--dsw-alias-state-warn-primary);
  border-radius: 7px;
  background: var(--dsw-alias-state-warn-tertiary);
  color: var(--dsw-alias-state-warn-label);
  font-size: 12px;
  line-height: 15px;
}
.dsl-external-session {
  margin: 0;
  padding: 6px 8px;
  border: 1px solid var(--dsw-alias-state-business-primary);
  border-radius: 7px;
  background: var(--dsw-alias-state-business-tertiary);
  color: var(--dsw-alias-state-business-primary);
  font-size: 12px;
  line-height: 15px;
}
.dsl-reconnect {
  margin: 0;
  color: var(--dsw-alias-state-warn-primary);
  font-size: 12px;
  line-height: 15px;
}
.dsl-terminal {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--dsw-alias-bg-layer-1);
}
.dsl-terminal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  padding: 8px 10px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-card-fill);
}
.dsl-log-head {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.dsl-terminal-title {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  color: var(--dsw-alias-label-secondary);
}
.dsl-log-title {
  margin: 0;
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
  font-weight: 650;
  line-height: 18px;
}
.dsl-log-count {
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
  line-height: 15px;
  white-space: nowrap;
}
.dsl-stats {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 4px;
  flex-wrap: wrap;
  min-width: 0;
}
.dsl-stat {
  display: inline-flex;
  align-items: center;
  min-height: 20px;
  padding: 1px 6px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary);
  font-family: var(--dsl-font-mono);
  font-size: 12px;
  line-height: 14px;
  white-space: nowrap;
}
.dsl-dropped {
  border-color: var(--dsw-alias-state-warn-secondary);
  background: var(--dsw-alias-state-warn-tertiary);
  color: var(--dsw-alias-state-warn-primary);
}
.dsl-terminal-toolbar {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  padding: 7px 10px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
}
.dsl-mode-switch {
  display: inline-flex;
  align-items: center;
  gap: 1px;
  padding: 2px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsl-radius-control);
  background: var(--dsw-alias-bg-layer-2);
}
.dsl-toolbar-search {
  flex: 0 0 auto;
}
.dsl-mode-button {
  min-height: 44px;
  padding: 2px 7px;
  border-width: 0;
  border-radius: 6px;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary);
  font-family: var(--dsl-font-ui);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.dsl-mode-button[aria-pressed="true"] {
  background: var(--dsw-alias-card-fill);
  color: var(--dsw-alias-label-primary);
}
.dsl-log-actions {
  display: flex;
  align-items: center;
  gap: 3px;
  flex-wrap: wrap;
  flex: 1 1 auto;
  min-width: 0;
}
.dsl-log-actions .dsl-button {
  min-height: 44px;
  padding: 2px 6px;
  font-size: 12px;
}
.dsl-selected-count {
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
  line-height: 14px;
  white-space: nowrap;
}
.dsl-toggle {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 44px;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  white-space: nowrap;
}
.dsl-toggle input,
.dsl-checkbox input {
  width: 24px;
  height: 24px;
  min-width: 24px;
  min-height: 24px;
  margin: 0;
  accent-color: var(--dsw-alias-brand-primary);
}
.dsl-copy-status {
  display: inline-flex;
  align-items: center;
  min-height: 20px;
  padding: 1px 6px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 999px;
  font-size: 12px;
  line-height: 14px;
}
.dsl-copy-status-success {
  border-color: var(--dsw-alias-state-success-secondary);
  background: var(--dsw-alias-state-success-tertiary);
  color: var(--dsw-alias-state-success-primary);
}
.dsl-copy-status-error {
  border-color: var(--dsw-alias-state-error-secondary);
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-state-error-primary);
}
.dsl-shortcuts {
  margin: 0;
  padding: 0 10px 6px;
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
  line-height: 14px;
}
.dsl-paused-note {
  margin: 0;
  padding: 5px 10px;
  border-top: 1px solid var(--dsw-alias-state-warn-secondary);
  border-bottom: 1px solid var(--dsw-alias-state-warn-secondary);
  background: var(--dsw-alias-state-warn-tertiary);
  color: var(--dsw-alias-state-warn-primary);
  font-size: 12px;
  line-height: 15px;
}
.dsl-filters {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 6px 10px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
}
.dsl-search-row {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}
.dsl-search-icon {
  display: inline-flex;
  flex: 0 0 auto;
  color: var(--dsw-alias-label-tertiary);
}
.dsl-search-field {
  flex: 1 1 auto;
}
.dsl-search-field .dsl-input {
  min-height: 44px;
  padding-left: 7px;
}
.dsl-clear-search {
  flex: 0 0 auto;
  min-height: 44px;
  padding: 2px 6px;
  font-size: 12px;
}
.dsl-filter-details {
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 7px;
  background: var(--dsw-alias-bg-layer-2);
}
.dsl-filter-summary {
  display: flex;
  align-items: center;
  gap: 5px;
  min-height: 44px;
  padding: 2px 7px;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  list-style: none;
}
.dsl-filter-summary::-webkit-details-marker,
.dsl-settings-summary::-webkit-details-marker {
  display: none;
}
.dsl-filter-body {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 0 7px 7px;
  border-top: 1px solid var(--dsw-alias-border-l1);
}
.dsl-filter-details:not([open]) > .dsl-filter-body {
  display: none;
}
.dsl-filter-row {
  display: flex;
  align-items: flex-end;
  gap: 6px;
  flex-wrap: wrap;
  min-width: 0;
}
.dsl-filter-title {
  margin: 0;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  font-weight: 650;
}
.dsl-filter-label {
  flex: 1 1 100%;
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.03em;
  line-height: 13px;
  text-transform: uppercase;
}
.dsl-field-grow {
  flex: 1 1 130px;
}
.dsl-checkbox {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  min-height: 44px;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  white-space: nowrap;
}
.dsl-filter-hint {
  margin: 0;
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
  line-height: 14px;
}
.dsl-log {
  min-width: 0;
  padding: 8px 10px 10px;
  background: var(--dsw-alias-bg-layer-1);
}
.dsl-log-viewport {
  box-sizing: border-box;
  width: 100%;
  height: clamp(280px, 48vh, 640px);
  min-height: 240px;
  overflow: auto;
  padding: 4px 0;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 9px;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-primary);
  font-family: var(--dsl-font-mono);
  font-size: 12px;
  line-height: 17px;
  scrollbar-color: var(--dsw-alias-border-l2) var(--dsw-alias-bg-layer-2);
}
.dsl-log-line {
  display: flex;
  align-items: baseline;
  gap: 7px;
  box-sizing: border-box;
  width: max-content;
  min-width: 100%;
  padding: 1px 8px;
  border-left: 2px solid var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-primary);
  cursor: pointer;
  white-space: pre;
  overflow-wrap: normal;
}
.dsl-log-line:hover {
  background: var(--dsw-alias-interactive-bg-hover);
}
.dsl-log-line-selected {
  border-left-color: var(--dsw-alias-brand-primary);
  background: var(--dsw-alias-state-business-tertiary);
}
.dsl-log-line-flash {
  border-left-color: var(--dsw-alias-state-business-primary);
}
.dsl-log-line-agent {
  border-left-color: var(--dsw-alias-json-tree-keyword);
}
.dsl-log-line-human {
  border-left-color: var(--dsw-alias-state-warn-primary);
}
.dsl-log-time {
  flex: 0 0 auto;
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  line-height: 16px;
}
.dsl-log-text {
  display: inline-flex;
  align-items: baseline;
  gap: 5px;
  min-width: 0;
  flex-wrap: nowrap;
  white-space: pre;
  overflow-wrap: normal;
}
.dsl-log-parsed {
  align-items: baseline;
}
.dsl-level {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  min-width: 15px;
  height: 15px;
  padding: 0 3px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 4px;
  font-size: 12px;
  font-weight: 700;
  line-height: 13px;
}
.dsl-level-I {
  border-color: var(--dsw-alias-state-success-secondary);
  background: var(--dsw-alias-state-success-tertiary);
  color: var(--dsw-alias-state-success-primary);
}
.dsl-level-W {
  border-color: var(--dsw-alias-state-warn-secondary);
  background: var(--dsw-alias-state-warn-tertiary);
  color: var(--dsw-alias-state-warn-primary);
}
.dsl-level-E {
  border-color: var(--dsw-alias-state-error-secondary);
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-state-error-primary);
}
.dsl-level-D {
  border-color: var(--dsw-alias-state-business-primary);
  background: var(--dsw-alias-state-business-tertiary);
  color: var(--dsw-alias-state-business-primary);
}
.dsl-level-V {
  border-color: var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-tertiary);
}
.dsl-device-time {
  flex: 0 0 auto;
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
  line-height: 15px;
}
.dsl-tag {
  flex: 0 0 auto;
  color: var(--dsw-alias-label-secondary);
  font-weight: 650;
}
.dsl-message {
  min-width: 0;
  color: var(--dsw-alias-label-primary);
  white-space: pre;
  overflow-wrap: normal;
}
.dsl-source-marker {
  display: inline-flex;
  align-items: center;
  flex: 0 0 auto;
  padding: 0 4px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 4px;
  font-family: var(--dsl-font-ui);
  font-size: 12px;
  font-weight: 700;
  line-height: 13px;
  letter-spacing: 0.02em;
}
.dsl-source-flash {
  border-color: var(--dsw-alias-state-business-primary);
  background: var(--dsw-alias-state-business-tertiary);
  color: var(--dsw-alias-state-business-primary);
}
.dsl-source-agent {
  border-color: var(--dsw-alias-json-tree-keyword);
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-json-tree-keyword);
}
.dsl-source-human {
  border-color: var(--dsw-alias-state-warn-secondary);
  background: var(--dsw-alias-state-warn-tertiary);
  color: var(--dsw-alias-state-warn-primary);
}
.dsl-log-empty {
  margin: 0;
  padding: 32px 12px;
  color: var(--dsw-alias-label-tertiary);
  font-family: var(--dsl-font-ui);
  font-size: 12px;
  line-height: 17px;
  text-align: center;
}
.dsl-search-hit {
  border-radius: 2px;
  background: var(--dsw-alias-state-warn-tertiary);
  color: var(--dsw-alias-state-warn-primary);
}
.dsl-ansi-30 { color: var(--dsw-alias-label-tertiary); }
.dsl-ansi-31 { color: var(--dsw-alias-state-error-primary); }
.dsl-ansi-32 { color: var(--dsw-alias-state-success-primary); }
.dsl-ansi-33 { color: var(--dsw-alias-state-warn-primary); }
.dsl-ansi-34 { color: var(--dsw-alias-state-business-primary); }
.dsl-ansi-35 { color: var(--dsw-alias-json-tree-keyword); }
.dsl-ansi-36 { color: var(--dsw-alias-json-tree-string); }
.dsl-ansi-37 { color: var(--dsw-alias-label-primary); }
.dsl-ansi-90 { color: var(--dsw-alias-label-dimmed); }
.dsl-ansi-91 { color: var(--dsw-alias-state-error-secondary); }
.dsl-ansi-92 { color: var(--dsw-alias-state-success-secondary); }
.dsl-ansi-93 { color: var(--dsw-alias-state-warn-secondary); }
.dsl-ansi-94 { color: var(--dsw-alias-link); }
.dsl-ansi-95 { color: var(--dsw-alias-markdown-citation); }
.dsl-ansi-96 { color: var(--dsw-alias-markdown-tag); }
.dsl-ansi-97 { color: var(--dsw-alias-label-primary-bluish); }
.dsl-statusbar {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
  min-width: 0;
  padding: 6px 10px;
  border-top: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-card-fill);
  color: var(--dsw-alias-label-tertiary);
  font-family: var(--dsl-font-mono);
  font-size: 12px;
  line-height: 14px;
}
.dsl-statusbar-item {
  white-space: nowrap;
}
.dsl-statusbar-session {
  min-width: 0;
  max-width: 46%;
  margin-left: auto;
  overflow: hidden;
  color: var(--dsw-alias-label-secondary);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsl-settings {
  padding: 0;
  overflow: hidden;
}
.dsl-settings-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 44px;
  padding: 7px 11px;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
  list-style: none;
}
.dsl-settings-summary-title {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.dsl-settings-title {
  margin: 0;
  color: var(--dsw-alias-label-primary);
  font-size: 12px;
  font-weight: 650;
  line-height: 17px;
}
.dsl-settings-hint {
  overflow: hidden;
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
  line-height: 14px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsl-settings-body {
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding: 0 11px 11px;
  border-top: 1px solid var(--dsw-alias-border-l1);
}
.dsl-settings:not([open]) > .dsl-settings-body {
  display: none;
}
.dsl-settings-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  padding-top: 9px;
}
.dsl-settings-checks {
  display: flex;
  flex-direction: column;
  gap: 4px;
  grid-column: 1 / -1;
}
.dsl-settings-unit {
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
  line-height: 13px;
}
.dsl-settings-validation {
  margin: 0;
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
  line-height: 14px;
}
.dsl-settings-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}
.dsl-settings-status {
  margin: 0;
  font-size: 12px;
  line-height: 15px;
}
.dsl-settings-saved {
  color: var(--dsw-alias-state-success-primary);
}
.dsl-settings-error {
  color: var(--dsw-alias-state-error-primary);
}
.dsl-settings-warning {
  color: var(--dsw-alias-state-warn-primary);
}
.dsl-approval {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 10px 12px;
  border: 1px solid var(--dsw-alias-state-warn-secondary);
  border-left: 3px solid var(--dsw-alias-state-warn-primary);
  border-radius: var(--dsl-radius-card);
  background: var(--dsw-alias-state-warn-tertiary);
  color: var(--dsw-alias-state-warn-label);
}
.dsl-approval-head {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.dsl-approval-title {
  margin: 0;
  color: var(--dsw-alias-state-warn-primary);
  font-size: 13px;
  font-weight: 650;
  line-height: 18px;
}
.dsl-approval-subtitle,
.dsl-approval-reason,
.dsl-approval-expiry,
.dsl-approval-status {
  margin: 0;
  font-size: 12px;
  line-height: 15px;
}
.dsl-approval-reason {
  color: var(--dsw-alias-label-primary);
}
.dsl-approval-expiry {
  color: var(--dsw-alias-label-secondary);
}
.dsl-approval-expired,
.dsl-approval-error {
  color: var(--dsw-alias-state-error-primary);
}
.dsl-approval-error {
  margin: 0;
  font-size: 12px;
  line-height: 15px;
}
.dsl-approval-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.dsl-sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border-width: 0;
}
@media (max-width: 520px) {
  .dsl-page {
    padding-left: 8px;
    padding-right: 8px;
  }
  .dsl-appbar {
    padding: 8px 10px;
  }
  .dsl-desc,
  .dsl-status.dsl-scope {
    display: none;
  }
  .dsl-appbar-meta {
    justify-content: flex-end;
    width: auto;
    margin-left: auto;
  }
  .dsl-note {
    padding: 6px 8px;
  }
  .dsl-ports,
  .dsl-connection {
    padding: 9px 10px;
  }
  .dsl-settings-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .dsl-statusbar-session {
    max-width: 100%;
    margin-left: 0;
  }
  .dsl-log-viewport {
    height: 260px;
    min-height: 220px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .dsl-spinner {
    animation: none;
  }
  .dsl-button,
  .dsl-icon-button {
    transition: none;
  }
}
`;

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

    function ToolGlyph({ size = 15, children, viewBox = '0 0 24 24' } = {}) {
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
      }, children);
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

    function renderEmptyState(t) {
      return h('div', { className: 'dsl-empty' },
        h('span', { className: 'dsl-empty-art', 'aria-hidden': true }, h(SerialLogIcon, { size: 34 })),
        h('h2', { className: 'dsl-empty-title' }, t('emptyTitle')),
        h('p', { className: 'dsl-empty-body' }, t('emptyBody')),
        h('ol', { className: 'dsl-steps' },
          [t('step1'), t('step2'), t('step3')].map((step, index) => h('li', { className: 'dsl-step', key: `step-${index + 1}` },
            h('span', { className: 'dsl-step-index', 'aria-hidden': true }, String(index + 1)),
            h('span', { className: 'dsl-step-text' }, step),
          )),
        ),
      );
    }

    function connectionErrorInfo(t, code) {
      const info = CONNECTION_ERROR_INFO[code] ?? DEFAULT_CONNECTION_ERROR;
      return {
        title: t(info.title),
        body: t(info.body),
        action: info.action,
        actionLabel: info.action === 'refresh' ? t('refreshPorts') : t('retry'),
      };
    }

    function retryConnection(logModel) {
      if (logModel.getSnapshot().session !== null) {
        return Promise.resolve(logModel.disconnect()).then(() => logModel.connect());
      }
      return logModel.connect();
    }

    function formatMetric(value) {
      const number = Number(value);
      if (!Number.isFinite(number)) return '0';
      const bounded = Math.max(0, number);
      return Number.isInteger(bounded) ? String(bounded) : bounded.toFixed(1);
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

    function selectedPortFrom(snapshot) {
      if (snapshot.selectedStableId === null || !Array.isArray(snapshot.ports)) return null;
      return snapshot.ports.find(port => port.stableId === snapshot.selectedStableId) || null;
    }

    function renderPortRow(t, port, selectedStableId, model, locked) {
      const selected = port.stableId === selectedStableId;
      const meta = [];
      if (port.manufacturer) meta.push(port.manufacturer);
      if (port.vendorId || port.productId) {
        meta.push(t('vidPid', {
          vid: port.vendorId || t('notAvailable'),
          pid: port.productId || t('notAvailable'),
        }));
      }
      const identity = port.serialNumber || port.pnpId || t('notAvailable');
      const kind = port.kind in KIND_LABEL_KEY ? port.kind : 'unknown';
      const className = ['dsl-row', selected ? 'dsl-row-selected' : null, locked ? 'dsl-row-locked' : null]
        .filter(Boolean)
        .join(' ');
      return h('tr', {
        key: port.stableId,
        className,
        'data-stable-id': port.stableId,
        'aria-selected': selected,
        'aria-disabled': locked ? true : undefined,
        tabIndex: locked ? -1 : 0,
        onClick: locked ? undefined : () => model.select(port.stableId),
        onKeyDown: locked ? undefined : (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            model.select(port.stableId);
          }
        },
      },
        h('td', { className: 'dsl-cell' }, h('span', { className: 'dsl-path' }, port.path)),
        h('td', { className: 'dsl-cell' },
          h('span', { className: 'dsl-device' },
            h('span', { className: 'dsl-device-name' }, port.name),
            meta.map((line, index) => h('span', { className: 'dsl-device-meta', key: `meta-${index}` }, line)),
          ),
        ),
        h('td', { className: 'dsl-cell' },
          h('span', { className: `dsl-badge ${KIND_CLASS[kind]}` }, t(KIND_LABEL_KEY[kind])),
        ),
        h('td', { className: 'dsl-cell' },
          h('span', { className: 'dsl-chip' }, port.chip || t('notAvailable')),
        ),
        h('td', { className: 'dsl-cell' },
          h('span', { className: 'dsl-identity' }, identity),
        ),
      );
    }

    function renderPortTable(t, ports, selectedStableId, model, locked) {
      return h('div', { className: 'dsl-table-wrap' },
        h('table', { className: 'dsl-table' },
          h('thead', null,
            h('tr', null,
              h('th', { className: 'dsl-th', scope: 'col' }, t('tablePort')),
              h('th', { className: 'dsl-th', scope: 'col' }, t('tableDevice')),
              h('th', { className: 'dsl-th', scope: 'col' }, t('tableKind')),
              h('th', { className: 'dsl-th', scope: 'col' }, t('tableChip')),
              h('th', { className: 'dsl-th', scope: 'col' }, t('tableIdentity')),
            ),
          ),
          h('tbody', null,
            ports.map(port => renderPortRow(t, port, selectedStableId, model, locked)),
          ),
        ),
      );
    }

    function renderPortSection(t, snapshot, model, locked) {
      const ports = Array.isArray(snapshot.ports) ? snapshot.ports : [];
      const status = snapshot.status;
      const hasPorts = ports.length > 0;
      const busy = status === 'loading';
      const statusText = status === 'error'
        ? t('loadFailed')
        : status === 'ready'
          ? (ports.length === 0 ? t('noPorts') : t('portsFound', { count: ports.length }))
          : t('refreshing');

      return h('section', {
        className: 'dsl-ports',
        'aria-label': t('portsHeading'),
        'data-dsl-ports-locked': locked ? 'true' : 'false',
      },
        h('div', { className: 'dsl-toolbar' },
          h('div', { className: 'dsl-toolbar-copy' },
            h('h2', { className: 'dsl-ports-title' }, t('portsHeading')),
            h('p', { className: 'dsl-list-status', role: 'status', 'aria-live': 'polite' }, statusText),
          ),
          h('button', {
            type: 'button',
            className: 'dsl-button',
            disabled: busy,
            'aria-busy': busy ? 'true' : undefined,
            onClick: () => model.refresh(),
          }, busy ? t('refreshing') : t('refreshPorts')),
        ),
        status === 'error' ? h('div', { className: 'dsl-error', role: 'alert' },
          h('div', { className: 'dsl-error-copy' },
            h('p', { className: 'dsl-error-title' }, t('loadFailed')),
            h('p', { className: 'dsl-error-body' },
              snapshot.error && snapshot.error.message ? snapshot.error.message : t('errorNoPorts')),
            snapshot.error && snapshot.error.code
              ? h('p', { className: 'dsl-error-code' }, snapshot.error.code)
              : null,
          ),
          h('button', { type: 'button', className: 'dsl-button', onClick: () => model.refresh() }, t('retry')),
        ) : null,
        (status === 'idle' || status === 'loading') && !hasPorts ? h('div', { className: 'dsl-loading' },
          h('span', { className: 'dsl-spinner', 'aria-hidden': true }),
          h('span', null, t('loadingHint')),
        ) : null,
        hasPorts ? renderPortTable(t, ports, snapshot.selectedStableId, model, locked) : null,
        !hasPorts && (status === 'ready' || status === 'error') ? renderEmptyState(t) : null,
        hasPorts ? h('p', { className: 'dsl-select-hint' }, locked ? t('disconnectToSwitch') : t('selectHint')) : null,
      );
    }

    function renderHighlightedText(text, search) {
      return splitSearchText(text, search).map((part, index) => part.hit
        ? h('mark', { key: `hit-${index}`, className: 'dsl-search-hit' }, part.text)
        : part.text);
    }

    function renderAnsiText(text, search) {
      return parseAnsiSegments(text).map((segment, index) => h('span', {
        key: `ansi-${index}`,
        className: segment.color === null ? 'dsl-ansi' : `dsl-ansi dsl-ansi-${segment.color}`,
      }, renderHighlightedText(segment.text, search)));
    }

    function renderLogLine(t, line, index, options) {
      const parsedMode = options.parsedMode;
      const search = options.search;
      const selected = options.selected;
      const parsed = parsedMode ? parseEspLogLine(line.text) : null;
      const source = normalizeSource(line.source);
      const sourceMarker = source === null
        ? null
        : h('span', {
          className: source === 'flash'
            ? 'dsl-source-marker dsl-source-flash dsl-flash-source'
            : (source === 'agent'
              ? 'dsl-source-marker dsl-source-agent dsl-agent-source'
              : 'dsl-source-marker dsl-source-human dsl-human-source'),
          'data-source': source,
        }, t(source === 'flash' ? 'flashSource' : (source === 'agent' ? 'agentSource' : 'humanSource')));
      const lineClass = [
        selected ? 'dsl-log-line-selected' : null,
        source === 'flash' ? 'dsl-log-line-flash' : null,
        source === 'agent' ? 'dsl-log-line-agent' : null,
        source === 'human' ? 'dsl-log-line-human' : null,
      ].filter(Boolean).join(' ');
      const content = parsed !== null && parsed.parsed
        ? h('span', { className: 'dsl-log-text dsl-log-parsed' },
          h('span', {
            className: `dsl-level dsl-level-${parsed.level}`,
            'aria-label': t(ESP_LEVEL_LABEL_KEY[parsed.level]),
          }, parsed.level),
          h('span', { className: 'dsl-device-time' }, `(${parsed.deviceTime})`),
          h('span', { className: 'dsl-tag' }, renderHighlightedText(`${parsed.tag}:`, search)),
          h('span', { className: 'dsl-message' }, renderAnsiText(parsed.message, search)),
        )
        : h('span', { className: 'dsl-log-text' }, renderAnsiText(line.text, search));
      return h('div', {
        className: lineClass ? `dsl-log-line ${lineClass}` : 'dsl-log-line',
        key: line.id ?? `log-${index}`,
        role: 'option',
        'data-line-id': line.id,
        'data-source': source ?? undefined,
        'aria-selected': selected,
        tabIndex: 0,
        onClick: () => options.onToggle(line),
        onKeyDown: (event) => {
          if (event.ctrlKey === true || event.metaKey === true || event.altKey === true) return;
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            options.onToggle(line);
          }
        },
      },
        sourceMarker,
        h('span', { className: 'dsl-log-time' }, formatHostTime(line.hostTime, t('timeUnavailable'))),
        content,
      );
    }

    function buildConnectionView(t, portSnapshot, logSnapshot) {
      const selectedPort = logSnapshot.selectedPort ?? selectedPortFrom(portSnapshot);
      const session = logSnapshot.session;
      const displayPort = session === null
        ? selectedPort
        : {
          path: session.path || selectedPort?.path || session.id,
          name: selectedPort?.name || session.path || session.id,
          kind: session.kind || selectedPort?.kind,
        };
      if (displayPort === null) return null;
      const status = logSnapshot.status;
      const native = displayPort.kind === 'native';
      const active = status === 'connecting'
        || status === 'connected'
        || status === 'reconnecting'
        || status === 'flashing'
        || status === 'resuming'
        || status === 'disconnecting';
      const hasSession = session !== null;
      const canDisconnect = active || (status === 'error' && hasSession);
      const buttonDisabled = status === 'disconnecting';
      const buttonLabel = canDisconnect
        ? (status === 'disconnecting' ? t('disconnecting') : t('disconnect'))
        : t('connect');
      const baudRate = native ? DEFAULT_BAUD_RATE : logSnapshot.baudRate;
      const baudOptions = BAUD_RATES.includes(baudRate)
        ? BAUD_RATES
        : Object.freeze([...BAUD_RATES, baudRate].sort((left, right) => left - right));
      const statusKey = CONNECTION_STATUS_KEY[status] ?? 'connectionIdle';
      const lines = Array.isArray(logSnapshot.lines) ? logSnapshot.lines : [];
      const visibleLines = Array.isArray(logSnapshot.visibleLines) ? logSnapshot.visibleLines : lines;
      const paused = logSnapshot.paused === true;
      const autoScroll = logSnapshot.autoScroll !== false;
      const rawMode = logSnapshot.rawMode === true;
      const levelFilter = Array.isArray(logSnapshot.levelFilter) ? logSnapshot.levelFilter : [];
      const tagFilter = typeof logSnapshot.tagFilter === 'string' ? logSnapshot.tagFilter : '';
      const tagMode = logSnapshot.tagMode === 'exact' ? 'exact' : 'prefix';
      const includeFilter = typeof logSnapshot.includeFilter === 'string' ? logSnapshot.includeFilter : '';
      const excludeFilter = typeof logSnapshot.excludeFilter === 'string' ? logSnapshot.excludeFilter : '';
      const search = typeof logSnapshot.search === 'string' ? logSnapshot.search : '';
      const selectedLineIds = new Set(Array.isArray(logSnapshot.selectedLineIds) ? logSnapshot.selectedLineIds : []);
      const selectedCount = Number.isFinite(logSnapshot.selectedCount)
        ? logSnapshot.selectedCount
        : selectedLineIds.size;
      const copyStatus = typeof logSnapshot.copyStatus === 'string' ? logSnapshot.copyStatus : '';
      const lineCount = Number.isFinite(logSnapshot.lineCount)
        ? logSnapshot.lineCount
        : lines.length + (Number.isFinite(logSnapshot.pendingLines) ? logSnapshot.pendingLines : 0);
      const pendingLines = Number.isFinite(logSnapshot.pendingLines) ? logSnapshot.pendingLines : 0;
      const droppedLines = Number.isFinite(logSnapshot.droppedLines) ? logSnapshot.droppedLines : 0;
      const bytesPerSecond = Number.isFinite(logSnapshot.bytesPerSecond) ? logSnapshot.bytesPerSecond : 0;
      const linesPerSecond = Number.isFinite(logSnapshot.linesPerSecond) ? logSnapshot.linesPerSecond : 0;
      const errorInfo = logSnapshot.error ? connectionErrorInfo(t, logSnapshot.error.code) : null;
      const rawErrorMessage = logSnapshot.error && logSnapshot.error.message
        ? logSnapshot.error.message
        : '';
      const emptyLogText = paused
        ? (pendingLines > 0 ? t('pausedPending', { count: pendingLines }) : t('paused'))
        : (visibleLines.length === 0 && lineCount > 0
          ? t('noFilteredLines')
          : (status === 'connecting' || status === 'connected' || status === 'reconnecting'
            ? t('logWaiting')
            : t('logEmpty')));
      const levelChecked = level => levelFilter.length === 0 || levelFilter.includes(level);
      return {
        selectedPort,
        session,
        displayPort,
        status,
        native,
        active,
        hasSession,
        canDisconnect,
        buttonDisabled,
        buttonLabel,
        baudRate,
        baudOptions,
        statusKey,
        lines,
        visibleLines,
        paused,
        autoScroll,
        rawMode,
        levelFilter,
        tagFilter,
        tagMode,
        includeFilter,
        excludeFilter,
        search,
        selectedLineIds,
        selectedCount,
        copyStatus,
        lineCount,
        pendingLines,
        droppedLines,
        bytesPerSecond,
        linesPerSecond,
        errorInfo,
        rawErrorMessage,
        errorCode: logSnapshot.error && logSnapshot.error.code ? logSnapshot.error.code : '',
        externalSessionAttached: logSnapshot.externalSessionAttached === true,
        statusMessage: typeof logSnapshot.statusMessage === 'string' ? logSnapshot.statusMessage : '',
        emptyLogText,
        levelChecked,
      };
    }

    function renderConnectionError(t, view, logModel, portModel) {
      if (!view.errorInfo) return null;
      return h('div', { className: 'dsl-error', role: 'alert' },
        h('div', { className: 'dsl-error-copy' },
          h('p', { className: 'dsl-error-title' }, view.errorInfo.title),
          h('p', { className: 'dsl-error-body' }, view.errorInfo.body),
          view.errorCode ? h('p', { className: 'dsl-error-code' }, view.errorCode) : null,
          view.rawErrorMessage ? h('p', { className: 'dsl-error-raw' }, view.rawErrorMessage) : null,
        ),
        h('button', {
          type: 'button',
          className: 'dsl-button',
          onClick: () => view.errorInfo.action === 'refresh'
            ? portModel.refresh()
            : retryConnection(logModel),
        }, view.errorInfo.actionLabel),
      );
    }

    function renderConnectionCard(t, view, logModel, portModel) {
      return h('section', {
        className: 'dsl-connection',
        'aria-label': t('connectionHeading'),
        'data-dsl-connection-card': 'true',
      },
        h('div', { className: 'dsl-conn-head' },
          h('div', { className: 'dsl-conn-copy' },
            h('p', { className: 'dsl-card-eyebrow' }, t('connectionHeading')),
            h('h2', { className: 'dsl-conn-title' }, view.displayPort.path || view.displayPort.name || ''),
            view.displayPort.name && view.displayPort.name !== view.displayPort.path
              ? h('p', { className: 'dsl-conn-name' }, view.displayPort.name)
              : null,
          ),
          h('span', {
            className: `dsl-conn-badge dsl-conn-${view.status}`,
            role: 'status',
            'aria-live': 'polite',
          }, t(view.statusKey)),
        ),
        view.session !== null
          ? h('p', {
            className: 'dsl-observe',
            role: 'status',
            'data-session-id': view.session.id,
          }, t('humanObservationActive', { session: view.session.id }))
          : null,
        h('div', { className: 'dsl-conn-controls' },
          h('label', { className: 'dsl-field dsl-conn-baud' },
            h('span', { className: 'dsl-field-label' }, t('baudRate')),
            h('select', {
              className: 'dsl-select',
              value: String(view.baudRate),
              disabled: view.native || view.active || view.hasSession,
              onChange: event => logModel.setBaudRate(Number(event.target.value)),
            }, view.baudOptions.map(rate => h('option', { key: rate, value: String(rate) }, String(rate)))),
          ),
          h('button', {
            type: 'button',
            className: view.canDisconnect ? 'dsl-button dsl-conn-action' : 'dsl-button dsl-button-primary dsl-conn-action',
            disabled: view.buttonDisabled,
            title: view.canDisconnect ? t('shortcutDisconnect') : t('shortcutConnect'),
            'aria-label': view.buttonLabel,
            'aria-keyshortcuts': 'Control+Enter Meta+Enter',
            onClick: () => view.canDisconnect ? logModel.disconnect() : logModel.connect(),
          }, view.buttonLabel),
          view.native ? h('p', { className: 'dsl-conn-hint' }, t('baudIgnored')) : null,
        ),
        view.session !== null && view.displayPort.kind
          ? h('span', { className: 'dsl-conn-kind' }, view.displayPort.kind)
          : null,
        logSnapshotExternalNote(t, view),
        view.status === 'flashing' ? h('p', { className: 'dsl-flash-note', role: 'status' },
          `${view.statusMessage ? `${view.statusMessage} · ` : ''}${t('flashHint')}`) : null,
        view.status === 'resuming' ? h('p', { className: 'dsl-flash-note', role: 'status' },
          `${view.statusMessage ? `${view.statusMessage} · ` : ''}${t('resumeFlashHint')}`) : null,
        view.status === 'reconnecting' ? h('p', { className: 'dsl-reconnect' },
          view.statusMessage || t('reconnectHint')) : null,
        renderConnectionError(t, view, logModel, portModel),
      );
    }

    function logSnapshotExternalNote(t, view) {
      return view.externalSessionAttached
        ? h('p', { className: 'dsl-external-session', role: 'status' },
          `${t('externalSessionAttached')} ${t('externalSessionHint')}`)
        : null;
    }

    function renderTerminalSection(t, view, logModel) {
      const modeButton = (label, pressed, onClick, extra = {}) => h('button', {
        type: 'button',
        className: 'dsl-mode-button',
        'aria-pressed': pressed ? 'true' : 'false',
        'aria-label': label,
        onClick,
        ...extra,
      }, label);
      const actionButton = (label, props = {}, icon = null) => h('button', {
        type: 'button',
        className: props.primary ? 'dsl-button dsl-button-primary' : 'dsl-button',
        ...props,
      }, icon, h('span', { className: 'dsl-button-label' }, label));
      const stats = h('div', { className: 'dsl-stats', role: 'status', 'aria-label': t('logHeading') },
        h('span', { className: 'dsl-stat dsl-stat-rx' },
          h('span', { className: 'dsl-stat-label' }, t('statsBytes', { value: formatMetric(view.bytesPerSecond) }))),
        h('span', { className: 'dsl-stat dsl-stat-lines' },
          h('span', { className: 'dsl-stat-label' }, t('statsLines', { value: formatMetric(view.linesPerSecond) }))),
        view.droppedLines > 0
          ? h('span', { className: 'dsl-stat dsl-dropped' }, t('droppedLines', { count: view.droppedLines }))
          : null,
      );
      return h('section', {
        className: 'dsl-terminal',
        'aria-label': t('logHeading'),
        'data-dsl-terminal-card': 'true',
      },
        h('div', { className: 'dsl-terminal-head' },
          h('div', { className: 'dsl-log-head' },
            h('div', { className: 'dsl-terminal-title' },
              TerminalGlyph({ size: 16 }),
              h('h2', { className: 'dsl-log-title' }, t('logHeading')),
              h('span', { className: 'dsl-log-count' }, t('linesCount', { count: view.lineCount })),
            ),
          ),
          stats,
        ),
        h('div', { className: 'dsl-terminal-toolbar' },
          h('div', { className: 'dsl-mode-switch', 'aria-label': t('logHeading') },
            modeButton(t('rawMode'), view.rawMode, () => logModel.setRawMode(true), { title: t('rawMode') }),
            modeButton(t('parsedMode'), !view.rawMode, () => logModel.setParsedMode(true), { title: t('parsedMode') }),
          ),
          h('button', {
            type: 'button',
            className: 'dsl-icon-button dsl-toolbar-search',
            title: t('search'),
            'aria-label': t('search'),
            'aria-keyshortcuts': 'Control+K Meta+K',
            onClick: () => {
              if (activeSearchInput && typeof activeSearchInput.focus === 'function') {
                activeSearchInput.focus();
                if (typeof activeSearchInput.select === 'function') activeSearchInput.select();
              }
            },
          }, SearchGlyph({ size: 16 })),
          h('div', { className: 'dsl-log-actions' },
            actionButton(view.paused ? t('resume') : t('pause'), {
              'aria-label': view.paused ? t('resume') : t('pause'),
              'aria-pressed': view.paused ? 'true' : 'false',
              'aria-keyshortcuts': 'Control+Shift+P Meta+Shift+P',
              title: view.paused ? t('shortcutResume') : t('shortcutPause'),
              onClick: () => view.paused ? logModel.resume() : logModel.pause(),
            }, view.paused ? PlayGlyph({ size: 14 }) : PauseGlyph({ size: 14 })),
            actionButton(t('clear'), {
              disabled: view.lineCount === 0,
              'aria-label': t('clear'),
              'aria-keyshortcuts': 'Control+Shift+L Meta+Shift+L',
              title: t('shortcutClear'),
              onClick: () => logModel.clear(),
            }, ClearGlyph({ size: 14 })),
            actionButton(t('save'), {
              disabled: view.lineCount === 0,
              'aria-label': t('save'),
              'aria-keyshortcuts': 'Control+S Meta+S',
              title: t('shortcutSave'),
              onClick: () => downloadLogText(logModel.exportText(), 'serial-log.txt'),
            }, SaveGlyph({ size: 14 })),
            actionButton(t('copy'), {
              disabled: view.selectedCount === 0 && view.visibleLines.length === 0,
              'aria-label': t('copy'),
              onClick: () => {
                const copied = copyLogText(logModel.copyText());
                logModel.setCopyStatus(copied ? 'copied' : 'failed');
              },
            }, CopyGlyph({ size: 14 })),
            actionButton(t('copyAiSummary'), {
              'aria-label': t('copyAiSummary'),
              onClick: () => {
                const copied = copyLogText(logModel.getAiSummary());
                logModel.setCopyStatus(copied ? 'ai-copied' : 'failed');
              },
            }, CopyGlyph({ size: 14 })),
            view.copyStatus === 'ai-copied'
              ? h('span', { className: 'dsl-copy-status dsl-copy-status-success', role: 'status' }, t('copyAiSummaryCopied'))
              : (view.copyStatus === 'copied'
                ? h('span', { className: 'dsl-copy-status dsl-copy-status-success', role: 'status' }, t('copySucceeded'))
                : (view.copyStatus === 'failed'
                  ? h('span', { className: 'dsl-copy-status dsl-copy-status-error', role: 'alert' }, t('copyFailed'))
                  : null)),
            h('span', { className: 'dsl-selected-count' }, t('selectedCount', { count: view.selectedCount })),
            h('label', { className: 'dsl-toggle' },
              h('input', {
                type: 'checkbox',
                checked: view.autoScroll,
                onChange: event => logModel.setAutoScroll(event.target.checked),
              }),
              h('span', null, t('autoScroll')),
            ),
          ),
        ),
        h('p', { className: 'dsl-shortcuts' }, t('shortcutsHint')),
        view.paused ? h('p', { className: 'dsl-paused-note', role: 'status' },
          view.pendingLines > 0 ? t('pausedPending', { count: view.pendingLines }) : t('paused'),
        ) : null,
        h('section', { className: 'dsl-filters', 'aria-label': t('filtersHeading') },
          h('div', { className: 'dsl-search-row' },
            h('span', { className: 'dsl-search-icon', 'aria-hidden': true }, SearchGlyph({ size: 16 })),
            h('label', { className: 'dsl-field dsl-field-grow dsl-search-field' },
              h('input', {
                className: 'dsl-input',
                type: 'search',
                name: 'search',
                'data-dsl-search': 'true',
                'aria-label': t('search'),
                'aria-keyshortcuts': 'Control+K Meta+K',
                value: view.search,
                placeholder: t('searchPlaceholder'),
                ref: node => { activeSearchInput = node; },
                onChange: event => logModel.setSearch(event.target.value),
              }),
            ),
            h('button', {
              type: 'button',
              className: 'dsl-button dsl-button-ghost dsl-clear-search',
              onClick: () => logModel.clearSearch(),
            }, ClearGlyph({ size: 14 }), h('span', null, t('clearSearch'))),
          ),
          h('details', { className: 'dsl-filter-details' },
            h('summary', { className: 'dsl-filter-summary' },
              FilterGlyph({ size: 14 }),
              h('span', null, t('filtersHeading')),
            ),
            h('div', { className: 'dsl-filter-body' },
              h('div', { className: 'dsl-filter-row' },
                h('span', { className: 'dsl-filter-label' }, t('levelFilter')),
                ESP_LEVELS.map(level => h('label', { className: 'dsl-checkbox', key: `level-${level}` },
                  h('input', {
                    type: 'checkbox',
                    value: level,
                    checked: view.levelChecked(level),
                    onChange: () => logModel.toggleLevel(level),
                  }),
                  h('span', null, t(ESP_LEVEL_LABEL_KEY[level])),
                )),
              ),
              h('div', { className: 'dsl-filter-row' },
                h('label', { className: 'dsl-field dsl-field-grow' },
                  h('span', { className: 'dsl-field-label' }, t('tagFilter')),
                  h('input', {
                    className: 'dsl-input',
                    type: 'text',
                    value: view.tagFilter,
                    placeholder: t('tagPlaceholder'),
                    onChange: event => logModel.setTagFilter(event.target.value),
                  }),
                ),
                h('label', { className: 'dsl-field' },
                  h('span', { className: 'dsl-field-label' }, t('tagMode')),
                  h('select', {
                    className: 'dsl-select',
                    value: view.tagMode,
                    onChange: event => logModel.setTagMode(event.target.value),
                  },
                    h('option', { value: 'prefix' }, t('tagPrefix')),
                    h('option', { value: 'exact' }, t('tagExact')),
                  ),
                ),
              ),
              h('p', { className: 'dsl-filter-hint' }, t('tagFilterHint')),
              h('div', { className: 'dsl-filter-row' },
                h('label', { className: 'dsl-field dsl-field-grow' },
                  h('span', { className: 'dsl-field-label' }, t('includeFilter')),
                  h('input', {
                    className: 'dsl-input',
                    type: 'text',
                    value: view.includeFilter,
                    placeholder: t('includePlaceholder'),
                    onChange: event => logModel.setIncludeFilter(event.target.value),
                  }),
                ),
                h('label', { className: 'dsl-field dsl-field-grow' },
                  h('span', { className: 'dsl-field-label' }, t('excludeFilter')),
                  h('input', {
                    className: 'dsl-input',
                    type: 'text',
                    value: view.excludeFilter,
                    placeholder: t('excludePlaceholder'),
                    onChange: event => logModel.setExcludeFilter(event.target.value),
                  }),
                ),
              ),
            ),
          ),
        ),
        h('div', { className: 'dsl-log' },
          h('div', {
            className: 'dsl-log-viewport',
            role: view.visibleLines.length > 0 ? 'listbox' : undefined,
            'aria-multiselectable': view.visibleLines.length > 0 ? 'true' : undefined,
            'aria-label': t('logHeading'),
            ref: view.autoScroll && !view.paused ? (node) => {
              if (node && typeof node.scrollTop === 'number' && typeof node.scrollHeight === 'number') {
                node.scrollTop = node.scrollHeight;
              }
            } : undefined,
          },
            view.visibleLines.length > 0
              ? view.visibleLines.map((line, index) => renderLogLine(t, line, index, {
                parsedMode: !view.rawMode,
                search: view.search,
                selected: view.selectedLineIds.has(line.id),
                onToggle: target => logModel.toggleLine(target),
              }))
              : h('p', { className: 'dsl-log-empty' }, view.emptyLogText),
          ),
        ),
        h('footer', { className: 'dsl-statusbar', role: 'status', 'aria-live': 'polite' },
          h('span', { className: 'dsl-statusbar-item' }, t('linesCount', { count: view.lineCount })),
          h('span', { className: 'dsl-statusbar-item' }, t('statsBytes', { value: formatMetric(view.bytesPerSecond) })),
          h('span', { className: 'dsl-statusbar-item' }, t('statsLines', { value: formatMetric(view.linesPerSecond) })),
          view.droppedLines > 0
            ? h('span', { className: 'dsl-statusbar-item dsl-dropped' }, t('droppedLines', { count: view.droppedLines }))
            : null,
          h('span', { className: 'dsl-statusbar-session', title: view.session ? view.session.id : '' },
            view.session ? t('sessionId', { id: view.session.id }) : t('connectionIdle')),
        ),
      );
    }

    function renderPanelAppbar(t, portSnapshot, logSnapshot, model) {
      const ports = Array.isArray(portSnapshot.ports) ? portSnapshot.ports : [];
      const statusKey = CONNECTION_STATUS_KEY[logSnapshot.status] ?? 'connectionIdle';
      return h('header', { className: 'dsl-head dsl-appbar', role: 'banner' },
        h('div', { className: 'dsl-appbar-brand' },
          h('span', { className: 'dsl-mark', 'aria-hidden': true }, SerialLogIcon({ size: 22, active: true })),
          h('div', { className: 'dsl-heading' },
            h('h1', { className: 'dsl-title' }, t('title')),
            h('p', { className: 'dsl-desc' }, t('description')),
          ),
        ),
        h('div', { className: 'dsl-appbar-meta' },
          h('span', { className: 'dsl-status dsl-scope' }, t('status')),
          h('span', {
            className: `dsl-status-pill dsl-status-pill-${statusKey}`,
            role: 'status',
            'aria-live': 'polite',
          },
            h('span', { className: 'dsl-status-dot', 'aria-hidden': true }),
            h('span', null, t(statusKey)),
          ),
          ports.length > 0
            ? h('button', {
              type: 'button',
              className: 'dsl-icon-button dsl-topbar-action',
              title: t('refreshPorts'),
              'aria-label': t('refreshPorts'),
              onClick: () => model.refresh(),
            }, RefreshGlyph({ size: 16 }))
            : null,
        ),
      );
    }

function renderApprovalBanner(t, logSnapshot, logModel) {
      const approval = logSnapshot.pendingApproval;
      if (approval === null || typeof approval !== 'object') return null;
      const expired = logSnapshot.approvalExpired === true;
      const seconds = Number.isFinite(logSnapshot.approvalSecondsRemaining)
        ? logSnapshot.approvalSecondsRemaining
        : null;
      return h('section', {
        className: 'dsl-approval',
        role: 'alert',
        'aria-live': 'assertive',
        'data-approval-token': approval.token,
      },
        h('div', { className: 'dsl-approval-head' },
          h('h2', { className: 'dsl-approval-title' }, t('approvalHeading')),
          h('p', { className: 'dsl-approval-subtitle' }, t('approvalAction', {
            action: approval.action || t('notAvailable'),
          })),
        ),
        h('p', { className: 'dsl-approval-reason' }, t('approvalReason', {
          reason: approval.reason || t('notAvailable'),
        })),
        h('p', { className: `dsl-approval-expiry${expired ? ' dsl-approval-expired' : ''}`, role: 'status' },
          expired
            ? t('approvalExpired')
            : (seconds === null ? '' : t('approvalExpiresIn', { seconds }))),
        logSnapshot.approvalError
          ? h('p', { className: 'dsl-approval-error', role: 'alert' },
            `${t('approvalFailed')}${logSnapshot.approvalError}`)
          : null,
        logSnapshot.approvalResolving
          ? h('p', { className: 'dsl-approval-status', role: 'status' }, t('approvalResolving'))
          : null,
        h('div', { className: 'dsl-approval-actions' },
          h('button', {
            type: 'button',
            className: 'dsl-button dsl-button-primary',
            disabled: logSnapshot.approvalResolving === true || expired,
            onClick: () => logModel.resolveApproval('allow-once'),
          }, t('approvalApproveOnce')),
          h('button', {
            type: 'button',
            className: 'dsl-button',
            disabled: logSnapshot.approvalResolving === true,
            onClick: () => logModel.resolveApproval('reject'),
          }, t('approvalReject')),
        ),
      );
    }

    function renderSettingsSection(t, logSnapshot, logModel) {
      const settings = logSnapshot.settingsDraft && typeof logSnapshot.settingsDraft === 'object'
        ? logSnapshot.settingsDraft
        : (logSnapshot.settings && typeof logSnapshot.settings === 'object' ? logSnapshot.settings : SETTINGS_DEFAULTS);
      const status = logSnapshot.settingsStatus && typeof logSnapshot.settingsStatus === 'object'
        ? logSnapshot.settingsStatus
        : { type: 'idle', message: '' };
      const loadErrors = Array.isArray(logSnapshot.settingsLoadErrors) ? logSnapshot.settingsLoadErrors : [];
      const update = patch => logModel.updateSettingsDraft(patch);
      return h('details', { className: 'dsl-settings', 'aria-label': t('settingsHeading') },
        h('summary', { className: 'dsl-settings-summary' },
          h('span', { className: 'dsl-settings-summary-title' },
            SettingsGlyph({ size: 15 }),
            h('h2', { className: 'dsl-settings-title' }, t('settingsHeading')),
          ),
          h('span', { className: 'dsl-settings-hint' }, t('settingsHint')),
        ),
        h('div', { className: 'dsl-settings-body' },
          h('div', { className: 'dsl-settings-grid' },
            h('label', { className: 'dsl-field' },
              h('span', { className: 'dsl-field-label' }, t('settingsDefaultBaud')),
              h('input', {
                className: 'dsl-input',
                type: 'number',
                name: 'defaultBaudRate',
                min: '1',
                step: '1',
                value: settings.defaultBaudRate ?? '',
                onChange: event => update({ defaultBaudRate: event.target.value }),
              }),
            ),
            h('label', { className: 'dsl-field' },
              h('span', { className: 'dsl-field-label' }, t('settingsMaxLines')),
              h('input', {
                className: 'dsl-input',
                type: 'number',
                name: 'maxLines',
                min: '1000',
                max: '1000000',
                step: '1',
                value: settings.maxLines ?? '',
                onChange: event => update({ maxLines: event.target.value }),
              }),
              h('span', { className: 'dsl-settings-unit' }, t('settingsLinesHint')),
            ),
            h('label', { className: 'dsl-field' },
              h('span', { className: 'dsl-field-label' }, t('settingsMaxBytes')),
              h('input', {
                className: 'dsl-input',
                type: 'number',
                name: 'maxBytes',
                min: '1048576',
                max: '268435456',
                step: '1',
                value: settings.maxBytes ?? '',
                onChange: event => update({ maxBytes: event.target.value }),
              }),
              h('span', { className: 'dsl-settings-unit' }, t('settingsBytesHint')),
            ),
            h('div', { className: 'dsl-settings-checks' },
              h('label', { className: 'dsl-checkbox' },
                h('input', {
                  type: 'checkbox',
                  name: 'autoReconnect',
                  checked: settings.autoReconnect === true,
                  onChange: event => update({ autoReconnect: event.target.checked }),
                }),
                h('span', null, t('settingsAutoReconnect')),
              ),
              h('label', { className: 'dsl-checkbox' },
                h('input', {
                  type: 'checkbox',
                  name: 'defaultRawMode',
                  checked: settings.defaultRawMode === true,
                  onChange: event => update({ defaultRawMode: event.target.checked }),
                }),
                h('span', null, t('settingsDefaultRawMode')),
              ),
            ),
          ),
          h('p', { className: 'dsl-settings-validation' }, t('settingsValidationHint')),
          h('div', { className: 'dsl-settings-actions' },
            h('button', {
              type: 'button',
              className: 'dsl-button dsl-button-primary',
              'aria-label': t('settingsSave'),
              onClick: () => logModel.saveSettings(),
            }, t('settingsSave')),
          ),
          status.type === 'saved'
            ? h('p', { className: 'dsl-settings-status dsl-settings-saved', role: 'status' }, t('settingsSaved'))
            : null,
          status.type === 'error'
            ? h('p', { className: 'dsl-settings-status dsl-settings-error', role: 'alert' },
              `${t('settingsSaveFailed')} ${status.message || logSnapshot.settingsError || ''}`)
            : null,
          loadErrors.length > 0
            ? h('p', { className: 'dsl-settings-status dsl-settings-warning', role: 'status' },
              t('settingsLoadWarning', { count: loadErrors.length }))
            : null,
        ),
      );
    }

    function shortcutTargetIsEditable(target) {
      if (target === null || typeof target !== 'object') return false;
      const tagName = typeof target.tagName === 'string' ? target.tagName.toLowerCase() : '';
      if (tagName === 'input' || tagName === 'textarea' || tagName === 'select') return true;
      if (target.isContentEditable === true) return true;
      return typeof target.getAttribute === 'function' && target.getAttribute('contenteditable') === 'true';
    }

    let activeSearchInput = null;

    function handlePanelKeyDown(event, t, logModel) {
      if (!event || typeof event.key !== 'string') return false;
      if (event.isComposing === true || event.repeat === true) return false;
      if (!(event.ctrlKey === true || event.metaKey === true)) return false;
      const key = event.key.toLowerCase();
      const prevent = () => {
        if (typeof event.preventDefault === 'function') event.preventDefault();
      };

      // Ctrl/Cmd+S is intentionally global inside the panel, including inputs.
      if (key === 's') {
        prevent();
        downloadLogText(logModel.exportText(), 'serial-log.txt');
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

      if (key === 'p' && event.shiftKey === true) {
        prevent();
        const snapshot = logModel.getSnapshot();
        if (snapshot.paused) logModel.resume();
        else logModel.pause();
        return true;
      }

      if (key === 'l' && event.shiftKey === true) {
        prevent();
        logModel.clear();
        return true;
      }

      if (key === 'enter') {
        prevent();
        const snapshot = logModel.getSnapshot();
        const status = snapshot.status;
        const active = status === 'connecting'
          || status === 'connected'
          || status === 'reconnecting'
          || status === 'flashing'
          || status === 'resuming'
          || status === 'disconnecting';
        if (active || (status === 'error' && snapshot.session !== null)) {
          void logModel.disconnect();
        } else {
          void logModel.connect();
        }
        return true;
      }

      return false;
    }

    function SerialLogPanel(props) {
      const t = props && typeof props.t === 'function' ? props.t : FALLBACK_TRANSLATE;
      const model = props && props.model
        && typeof props.model.subscribe === 'function'
        && typeof props.model.getSnapshot === 'function'
        ? props.model
        : NO_MODEL;
      const logModel = props && props.logModel
        && typeof props.logModel.subscribe === 'function'
        && typeof props.logModel.getSnapshot === 'function'
        && typeof props.logModel.connect === 'function'
        && typeof props.logModel.disconnect === 'function'
        && typeof props.logModel.setBaudRate === 'function'
        && typeof props.logModel.pause === 'function'
        && typeof props.logModel.resume === 'function'
        && typeof props.logModel.clear === 'function'
        && typeof props.logModel.setAutoScroll === 'function'
        && typeof props.logModel.exportText === 'function'
        && typeof props.logModel.setRawMode === 'function'
        && typeof props.logModel.setParsedMode === 'function'
        && typeof props.logModel.setLevels === 'function'
        && typeof props.logModel.toggleLevel === 'function'
        && typeof props.logModel.setTagFilter === 'function'
        && typeof props.logModel.setTagMode === 'function'
        && typeof props.logModel.setIncludeFilter === 'function'
        && typeof props.logModel.setExcludeFilter === 'function'
        && typeof props.logModel.setSearch === 'function'
        && typeof props.logModel.clearSearch === 'function'
        && typeof props.logModel.toggleLine === 'function'
        && typeof props.logModel.copyText === 'function'
        ? props.logModel
        : NO_LOG_MODEL;
      const portSnapshot = React.useSyncExternalStore(model.subscribe, model.getSnapshot);
      const logSnapshot = React.useSyncExternalStore(logModel.subscribe, logModel.getSnapshot);
      const portLocked = logModel !== NO_LOG_MODEL && (
        logSnapshot.status === 'connecting'
        || logSnapshot.status === 'connected'
        || logSnapshot.status === 'reconnecting'
        || logSnapshot.status === 'flashing'
        || logSnapshot.status === 'resuming'
        || logSnapshot.status === 'disconnecting'
        || logSnapshot.session !== null
      );

      const connectionView = logModel !== NO_LOG_MODEL
        ? buildConnectionView(t, portSnapshot, logSnapshot)
        : null;

      return h('section', {
        className: 'dsl-panel',
        'aria-label': t('title'),
        onKeyDown: event => handlePanelKeyDown(event, t, logModel),
      },
        h('style', null, PANEL_CSS),
        h('div', { className: 'dsl-page' },
          renderPanelAppbar(t, portSnapshot, logSnapshot, model),
          h('div', { className: 'dsl-note', role: 'note' },
            h(WarningGlyph, null),
            h('p', { className: 'dsl-note-text' }, t('limitation')),
          ),
          logModel !== NO_LOG_MODEL ? renderApprovalBanner(t, logSnapshot, logModel) : null,
          h('div', { className: 'dsl-workspace' },
            h('div', { className: 'dsl-sidebar-column' },
              renderPortSection(t, portSnapshot, model, portLocked),
              connectionView !== null
                ? renderConnectionCard(t, connectionView, logModel, model)
                : null,
            ),
            connectionView !== null
              ? renderTerminalSection(t, connectionView, logModel)
              : null,
          ),
          logModel !== NO_LOG_MODEL
            && typeof logModel.updateSettingsDraft === 'function'
            && typeof logModel.saveSettings === 'function'
            ? renderSettingsSection(t, logSnapshot, logModel)
            : null,
        ),
      );
    }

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
          getCurrentSession: signal => ctx.connection.rpc.call('/api', 'serialLog/session/current', {}, signal),
          resolveApproval: (request, signal) => ctx.connection.rpc.call('/api', 'serialLog/flash/approval', request, signal),
          openSession: (request, signal) => ctx.connection.rpc.call('/api', 'serialLog/session/open', request, signal),
          closeSession: (request, signal) => ctx.connection.rpc.call('/api', 'serialLog/session/close', request, signal),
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