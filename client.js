window.__ModuleLoader__.load({
  id: '@local/dsh-serial-log',
  factory(require) {
    // @client-src:host/project-scope
    /**
     * One definition of "which project does this belong to".
     *
     * The SSH half is project-scoped: a profile, a session, an archive record and a
     * host-key change all carry a project key, and a caller only sees records from
     * its own scope. Before this module the rule was written three times — once as
     * a strict validator in the profile store, once as a lenient resolver in the
     * profile service — and the session registry had no rule at all, which is how a
     * session opened in one project stayed visible from every other.
     *
     * This module owns the vocabulary. Callers keep their own error types: the
     * profile store and the bootstrap service wrap `projectKeyProblem` in their own
     * error, the profile service resolves with a fallback. All three used to carry
     * their own copy of the rule — with three different sets of checks.
     */

    /** Everything that did not declare a project lands here, never in "all". */
    const DEFAULT_PROJECT_KEY = 'io-workbench-default';

    const MAX_PROJECT_KEY_LENGTH = 512;

    /**
     * A project key becomes an object key in the persisted profile document, so
     * these are refused rather than escaped.
     */
    const RESERVED_PROJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

    /**
     * Why `value` is not a usable project key, or null when it is.
     *
     * @param {unknown} value
     * @returns {string | null}
     */
    function projectKeyProblem(value) {
      if (typeof value !== 'string') return 'projectKey must be a non-empty string';
      const trimmed = value.trim();
      if (trimmed.length === 0) return 'projectKey must be a non-empty string';
      if (trimmed.length > MAX_PROJECT_KEY_LENGTH) return 'projectKey is too long';
      if (RESERVED_PROJECT_KEYS.has(trimmed)) return 'projectKey is not allowed';
      return null;
    }

    /**
     * The scope a caller acts in. An absent or empty key is *not* "all projects":
     * it falls back to the default project, so omitting the key can never widen
     * what the caller sees.
     *
     * @param {unknown} value
     * @param {string} [fallback]
     * @returns {string}
     */
    function resolveProjectKey(value, fallback = DEFAULT_PROJECT_KEY) {
      // Absent means "this caller did not say", which is the default project.
      // A wrong *type* is a bug, not an absence: silently defaulting it would
      // change the caller's scope without telling anyone.
      if (value !== undefined && value !== null && typeof value !== 'string') {
        throw new TypeError('projectKey must be a non-empty string');
      }
      const source = typeof value === 'string' && value.trim().length > 0 ? value : fallback;
      const problem = projectKeyProblem(source);
      if (problem !== null) throw new TypeError(problem);
      return source.trim();
    }

    /**
     * Does a record scoped to `entryScope` belong to a caller in `callerScope`?
     *
     * Both sides resolve first, so a record stored without a key and a caller
     * without a key meet in the default project instead of matching everything.
     *
     * @param {unknown} entryScope
     * @param {unknown} callerScope
     * @returns {boolean}
     */
    function scopeAllows(entryScope, callerScope) {
      return resolveProjectKey(entryScope) === resolveProjectKey(callerScope);
    }

    /**
     * How much a caller may see. The same three levels apply to every record kind —
     * devices, sessions, archives, history — so one setting moves the whole chain.
     *
     * - `global`  — no filter. Every project and every session.
     * - `project` — the caller's workspace, derived from its Session `cwd`.
     * - `session` — only what the caller's own DSH Session created.
     */
    const SCOPE_LEVELS = Object.freeze(['global', 'project', 'session']);

    const DEFAULT_SCOPE_LEVEL = 'project';

    /** An unknown level is the default, never the widest. */
    function normalizeScopeLevel(value) {
      return SCOPE_LEVELS.includes(value) ? value : DEFAULT_SCOPE_LEVEL;
    }

    /**
     * A caller's visibility, resolved so no field can widen it by accident.
     *
     * @param {{ level?: unknown, projectKey?: unknown, dshSessionId?: unknown }} [options]
     * @returns {Readonly<{ level: string, projectKey: string, dshSessionId: string | null }>}
     */
    function resolveScope({ level, projectKey, dshSessionId } = {}) {
      const session = typeof dshSessionId === 'string' && dshSessionId.trim() !== ''
        ? dshSessionId.trim()
        : null;
      return Object.freeze({
        level: normalizeScopeLevel(level),
        projectKey: resolveProjectKey(projectKey),
        dshSessionId: session,
      });
    }

    /**
     * Does a record belong to the caller's scope?
     *
     * `global` answers yes without looking at the record. `session` requires an
     * identified caller: an absent session id never matches, because "this caller
     * did not say" must not mean "show everything".
     *
     * @param {{ projectKey?: unknown, dshSessionId?: unknown } | null} entry
     * @param {{ level?: unknown, projectKey?: unknown, dshSessionId?: unknown } | null} scope
     * @returns {boolean}
     */
    function entryVisible(entry, scope) {
      if (scope === null || scope === undefined) return true;
      const resolved = resolveScope(scope);
      if (resolved.level === 'global') return true;
      if (resolved.level === 'session') {
        if (resolved.dshSessionId === null) return false;
        const owner = entry !== null && typeof entry === 'object' ? entry.dshSessionId : undefined;
        return typeof owner === 'string' && owner !== '' && owner === resolved.dshSessionId;
      }
      return scopeAllows(entry === null || typeof entry !== 'object' ? undefined : entry.projectKey, resolved.projectKey);
    }
    // @client-src:end
    // @client-src:lib/i18n
    // Locale dictionaries for the dsh-pane Client.
    //
    // Every user-facing string lives here. `client.js` keeps the plugin shell and
    // the composition; these dictionaries arrive through the `lib/i18n` generated
    // region (see scripts/build-client.mjs and docs/ARCHITECTURE.md).

    const zh = {
      panel: 'dsh-pane',
      title: 'dsh-pane',
      description: '设备操作，全程可见。串口与 SSH，在 DSH 里实时观察、随时接手。',
      emptyTitle: 'dsh-pane 里还没有会话',
      emptyBody: '接一块开发板，或登录一台远程主机——操作会实时出现在这里。',
      step1: '用 USB 线连接开发板。',
      step2: '确认 Windows 设备管理器中出现了新的 COM 口。',
      step3: '在下方端口表中选择该端口，然后点击「连接」。',
      status: 'Pane View · 实时观察',
      limitation: '会话与设备由 Host 托管；dsh-pane 只负责观察，发送与烧录仍在 Host 执行。',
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
      flashHint: 'AI 正在通过这个串口会话烧录；烧录输出实时显示，串口只是临时暂停，并未断开。',
      resumeFlashHint: '烧录已完成，正在恢复串口会话；人工观察保持中。',
      humanObservationActive: '人工观察保持中 · 会话 {session}',
      sessionId: '会话 {id}',
      flashSource: '烧录',
      agentSource: 'AI',
      humanSource: '人工',
      reconnectHint: '设备已断开，正在等待它重新出现…',
      disconnecting: '正在断开…',
      disconnectingFrozen: '正在断开…（已停止刷新）',
      disconnectFrozenBody: '关闭请求已发出，等待宿主回「已断开」。冻结期间到达的数据不再追加到这里，画面与速率都停在最后一帧；宿主侧仍保留归档，需要时可重拉快照。',
      disconnectFrozenSkipped: '冻结期间已跳过 {count} 帧（到达但未显示）',
      disconnectFailedTitle: '断开失败，已恢复刷新',
      disconnectFailedBody: '关闭请求没有完成，日志已恢复接收；冻结期间到达的行由新快照补回，任何丢失数字都只认宿主自己的账。',
      disconnectResumeFailedTitle: '断开失败，刷新未恢复',
      disconnectResumeFailedBody: '关闭没有完成，重新取快照也没成功。面板若仍在滚动，说明旧的数据流还在、日志没有丢，只是没能重新核对一遍。',
      disconnectTimeoutTitle: '断开未响应，已恢复刷新',
      disconnectTimeoutBody: '宿主一直没回「已断开」；面板已恢复接收，按钮仍是「断开」，需要时可以再试一次。',
      frozenWindowUnknownTitle: '断开期间可能有未显示的数据',
      frozenWindowUnknownBody: '无法用新快照核对断开期间到达的行；重新加载会话会再取一次快照。',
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
      errorCloseTimeoutTitle: '串口关闭超时',
      errorCloseTimeoutBody: '驱动仍握有串口句柄，这次断开没有真正完成。请稍后再试一次；仍然失败请重新插拔设备或重启宿主。',
      errorWorkerCloseTimeoutTitle: '子进程仍占用串口',
      errorWorkerCloseTimeoutBody: '负责读写串口的子进程没有退出，串口句柄还没交还，这次断开没有真正完成。请稍后再试一次；仍然失败请重启宿主。',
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
      timestamps: '时间戳',
      direction: '方向',
      level: '级别',
      settingsHeading: '设置',
      settingsMaxLines: '最大日志行数',
      settingsScopeLevel: '可见范围',
      settingsScopeGlobal: '全部项目',
      settingsScopeProject: '当前项目',
      settingsScopeSession: '当前会话',
      settingsMaxBytes: '最大日志字节数',
      guardHeading: 'SSH 命令黑名单',
      guardClassA: 'A类',
      guardClassB: 'B类',
      guardClassC: 'C类',
      guardClassCustom: '自定义',
      guardClassATitle: 'A类 · 硬拦截',
      guardClassBTitle: 'B类 · 拦截，需人工执行',
      guardClassCTitle: 'C类 · 只记录',
      guardClassCustomTitle: '自定义 · 全量匹配',
      guardRuleTitle: '拦截项',
      guardRuleUsage: '用途',
      guardRuleCount: '历史拦截次数',
      guardCustomHint: '输入一条完整命令，回车添加',
      guardCustomAdd: '添加',
      guardCustomEmpty: '还没有自定义命令',
      guardCustomRemove: '删除',
      guardClose: '关闭',
      settingsSave: '保存设置',
      settingsSaved: '设置已保存。',
      settingsSaveFailed: '设置保存失败。',
      settingsLoadWarning: '{count} 项本地设置无效，已恢复默认值。',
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
      streamGapTitle: '数据不连续：已丢弃 {count} 行',
      streamGapBody: 'Host 在这条连接上因消费过慢丢弃了日志帧；重载会话会用新快照补齐缓冲区里仍然保留的行。',
      streamGapAction: '重新加载会话',
      streamSilentTitle: '数据流已中断 {seconds} 秒（收不到 Host 任何帧）',
      streamSilentBody: '日志、状态与速率都停在最后一帧上，等待不会自己恢复；连接或消费端可能已卡死。',
      streamLostTitle: 'Host 缓冲已溢出：{count} 行不可恢复',
      streamLostBody: '这些行已被 Host 的环形缓冲挤出，重新加载会话也补不回；客户端已经收到的行不受影响。',
      streamStateStaleHint: '期间有状态帧被丢弃，状态与错误原因可能不同步。',
      timeUnavailable: '--:--:--.---',
      disconnectToSwitch: '请先断开连接再切换端口。',
      sessionsHeading: '会话',
      sessionCount: '{count} 个会话',
      historyHeading: '历史会话',
      historyShort: '历史',
      reusableDevices: '设备管理',
      noDevices: '暂无设备',
      resizeRail: '拖动调整上下区域高度',
      deleteDevice: '删除设备',
      deleteShort: '删除',
      connectDevice: '连接',
      noArchivedSessions: '暂无已归档会话',
      newSession: '新建会话',
      newSessionShort: '新建',
      originAi: 'Agent',
      originHuman: 'Human',
      originUnknown: 'External',
      originAiTitle: 'Agent initiated',
      originHumanTitle: 'Human initiated',
      startFromHistory: '从历史会话发起',
      viewRecord: '查看记录',
      sessionRecord: '会话记录',
      recordEmpty: '这次会话没有留下可显示的内容。',
      recordUnavailable: '记录不可用',
      recordClose: '关闭记录',
      newTerminal: '新建终端',
      tabPicker: '标签列表',
      tabPickerCount: '{count} 个标签',
      newSessionCom: 'COM 口连接',
      newSessionSsh: 'SSH 远程登录',
      newSessionBack: '返回',
      newSessionCreate: '创建会话',
      newSessionPortPlaceholder: '选择检测到的 COM 口',

      portLabel: '端口',
      sshLogin: 'SSH 登录',
      sshLoginHeading: 'SSH 远程登录',
      sshHost: '主机',
      sessionName: '会话名称',
      sessionNamePlaceholder: '例如：Mac 生产机 · 重启排查',
      sshUser: '用户',
      sshPort: '端口',
      sshIdentityFile: '身份文件',
      sshIdentityFileOptional: '身份文件（可选）',
      sshIdentityPlaceholder: '例如 ~/.ssh/id_ed25519',
      sshPasswordOptional: '密码（可选）',
      sshPasswordPlaceholder: '服务器密码（仅本次会话使用）',
      sshAuthMode: '认证方式',
      sshAuthLegacy: '临时密码',
      sshAuthExternal: '已有密钥',
      sshAuthManaged: '托管密钥',
      sshProfile: '配置档案',
      sshProfileNew: '新建托管密钥',
      sshProfileUpdate: '更新档案',
      sshProfileDelete: '删除档案',
      sshProfilePlaceholder: '选择配置档案',
      sshManagedKey: '托管密钥',
      sshExternalKey: '外部密钥',
      sshNeedsReauthorization: '需要重新授权',
      sshPasswordOnce: '一次性密码（仅用于安装密钥）',
      sshPasswordOncePlaceholder: '首次连接密码，用后即清除',
      sshPasswordRequired: '托管密钥首次连接需要一次性密码。',
      sshIdentityRequired: '已有密钥模式需要身份文件。',
      sshKeyNotAuthorizedTitle: 'SSH 密钥未授权',
      sshKeyNotAuthorizedBody: '目标机没有这个配置档案的公钥；请用一次性密码重新安装密钥。',
      sshBootstrapBlockedTitle: '需要人工恢复',
      sshBootstrapBlockedBody: '没有可用密码或控制台，无法自动安装密钥；请先在目标机配置 SSH 密钥。',
      sshRepairNeeded: '需要一次性密码重新安装密钥。',
      sshReinstallKey: '重新安装密钥',
      sshRotateKey: '轮换密钥',
      sshHostKeyChanged: '主机指纹已变化，已自动信任并更新',
      sshHostKeyOld: '旧指纹',
      sshHostKeyNew: '新指纹',
      sshProfilesLoadFailed: 'SSH 配置档案读取失败',
      sshConnect: '登录',
      sshConnecting: '正在登录…',
      sshCancel: '取消',
      sshCloseForm: '关闭 SSH 登录',
      sshLoginHint: '支持密钥或密码登录；密码仅用于本次会话，不保存。登录视图由「设置 → SSH 终端模式」决定：终端模式使用交互式终端，旧行日志模式以普通转录行显示；都不启动本地 shell。',
      sshRequired: '请填写主机和用户。',
      sshPortInvalid: 'SSH 端口必须是 1–65535 的整数。',
      sshInvalidTitle: 'SSH 登录信息不完整',
      sshInvalidBody: '请填写主机和用户；端口必须是 1–65535。',
      sshUnavailableTitle: 'SSH 登录不可用',
      sshUnavailableBody: 'Host 尚未提供 SSH 登录接口；请更新 Host 插件后重试。',
      sshOpenFailedTitle: 'SSH 登录失败',
      sshOpenFailedBody: '无法建立 SSH 会话；请检查主机、用户、端口和身份文件。',
      sshAuthFailedTitle: 'SSH 认证失败',
      sshAuthFailedBody: '服务器拒绝了认证。请检查身份文件和密码后重试；密码仅用于本次会话，不会保存。',
      sshHostKeyFailedTitle: 'SSH 主机密钥校验失败',
      sshHostKeyFailedBody: '服务器的主机密钥与本机 known_hosts 不一致。请确认服务器身份后更新 known_hosts，再重试。',
      sshHostNotFoundTitle: 'SSH 主机不可达',
      sshHostNotFoundBody: '无法解析或连接该主机；请检查主机名、网络和端口。',
      sshConnectionFailedTitle: 'SSH 连接失败',
      sshConnectionFailedBody: 'SSH 客户端在认证完成前退出；请检查网络、端口和服务端 SSH 配置。',
      sshSpawnFailedTitle: '无法启动 SSH 客户端',
      sshSpawnFailedBody: 'Host 无法启动系统 ssh.exe；请确认 OpenSSH 客户端已安装且路径可用。',
      sshSession: 'SSH 会话',
      sshSessionFallback: 'SSH 远程',
      sshNotSet: '未设置（使用 SSH 默认密钥）',
      sshNoIdentity: '未设置',
      sshTransport: 'SSH',
      sshCliPlaceholder: '输入 SSH 命令，回车发送（CRLF）',
      sshTerminalLoading: '正在加载终端…',
      sshTerminalLoadFailed: '终端视图加载失败，已切换到原始按键输入。',
      sshTerminalUnavailable: 'Host 未提供终端资源；当前使用原始按键输入。',
      sshTerminalRawHint: '原始按键输入：Tab、方向键、Enter 和 Ctrl 组合会原样发送。',
      sshTerminalRawPlaceholder: '在此输入；Tab 原样发送',
      sshTerminalDisconnected: '终端已断开。',
      sshTerminalSearch: '搜索终端输出',
      archiveSession: '归档会话',
      sshTerminalSearchPlaceholder: '在滚动缓冲区中搜索',
      sshTerminalSearchNext: '下一个匹配',
      sshTerminalSearchPrevious: '上一个匹配',
      sshTerminalSearchClose: '关闭搜索',
      sshTerminalSearchNoResults: '无匹配',
      sshTerminalSearchResults: '{current}/{total}',
      sshTerminalCopySelection: '复制选区',
      sshTerminalPaste: '粘贴',
      sshTerminalCopied: '已复制',
      sshTerminalClipboardFailed: '剪贴板不可用',
      sshTerminalInputHuman: '人类输入优先',
      sshTerminalInputHumanWaiting: '人类输入优先 · AI 等待 {count}',
      sshTerminalInputAgent: 'AI 正在运行 {operation}',
      sshTerminalInputAgentWaiting: 'AI 正在运行 {operation} · {count} 个等待',
      sshTerminalInputWaiting: 'AI 等待中 · {count}',
      sshTerminalEventsTitle: '输入记录',
      sshTerminalInputEventAgent: 'AI',
      sshTerminalBlocked: '已拦截',
      sshTerminalInputEventHuman: '人工',
      sshTerminalAiLegend: '紫色 = AI 输入',
      sshTerminalHumanLegend: '橙色 = 人工输入',
      sshTerminalInputEventKeys: '按键 {keys}',
      sshTerminalInputEventBytes: '{bytes} 字节',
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
      // 视口渲染下行没有被折叠，只是滚出了屏幕：提示要说「上面还有多少」，
      // 不能说「点击展开」——没有展开这个动作了。
      logFoldedEarlier: '… 上方还有 {hidden} 行',
      logFoldedBelow: '… 下方还有 {hidden} 行 · 跳到底部',
      exportMenu: '导出',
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
      dragHandle: '拖动排序',
      connectHint: '连接 {path}',
      disconnectHint: '断开 {path}',
      collapseRail: '收起左侧栏',
      expandRail: '展开左侧栏',
      noPortYet: '还没有选择串口。',
      settingsLogRetentionDays: '日志保留天数',
      settingsLogRetentionPlaceholder: '未设置',
      settingsLogRetentionUnset: '未设置（跟随 Host 当前生效值：{days} 天）',
      settingsLogRetentionUnsetUnknown: '未设置（跟随 Host 当前生效值；当前读不到）',
      settingsLogRetentionInvalid: '设置值无效（跟随 Host 当前生效值：{days} 天）',
      settingsLogRetentionInvalidUnknown: '设置值无效（跟随 Host 当前生效值；当前读不到）',
      settingsLogRetentionUnreadable: '设置读不到（跟随 Host 当前生效值：{days} 天）',
      settingsLogRetentionUnreadableUnknown: '设置读不到（跟随 Host 当前生效值；当前读不到）',
      settingsLogRetentionEffective: 'Host 生效值：{days} 天（0 = 不按天删，仍受容量上限约束）',
      settingsLogRetentionUnknown: '读不到 Host 的生效设置，暂不显示生效天数。',
      settingsLogRetentionNextOpen: '改动保存后，下次打开历史面板生效。',
      logStatusArchived: '有文件 · {size}',
      logStatusNone: '无文件',
      logStatusDeletedRetention: '保留期到期已删除 · 原 {size}',
      logStatusDeletedCapacity: '容量超限被淘汰 · 原 {size}',
      logStatusDeletedCrash: '崩溃残留已清理 · 原 {size}',
      logStatusDeletedUnknown: '已删除（原因未知） · 原 {size}',
      logStatusUnrecorded: '无记录',
      logStatusUnavailable: '落盘状态读取失败：{message}',
      logViewOpen: '查看完整日志',
      logViewerHeading: '完整日志',
      logViewerProgress: '{pages} 页 · {lines} 行',
      logViewerLineRange: '行号区间',
      logViewerSource: '来源',
      logViewerSourceAll: '全部',
      logViewerRetention: '保留 {days} 天',
      logViewerRetentionUnknown: '保留天数未知',
      logViewerBadLines: '跳过坏行 {count} 条',
      logViewerFilterScope: '过滤只作用于已加载的 {lines} 行，更早的内容还没读进来；继续往下翻会自动按同一条件筛。',
      logViewerCoverageLimited: '仅显示最近 {kept} 行（已丢弃更早的 {dropped} 行）；更早的内容请在文件里查看。',
      logViewerMore: '加载下一页',
      logViewerEof: '已到末尾',
      pruneRunning: '正在清理过期日志…',
      pruneDone: '已清理日志：{reasons}，释放 {size}。{daysNote}',
      pruneReasonRetention: '保留期到期 {count} 个',
      pruneReasonCapacity: '容量超限淘汰 {count} 个',
      pruneReasonCrash: '崩溃残留清理 {count} 个',
      pruneReasonNone: '没有需要删除的目录',
      pruneReasonSeparator: ' · ',
      pruneDaysApplied: '按 {days} 天保留。',
      pruneDaysDisabled: '不按天删除（仍受容量上限约束）。',
      pruneDaysUnset: '未设置保留天数（按 Host 当前生效值 {days} 天）。',
      pruneDaysUnknown: '保留天数未知。',
      pruneDaysMismatch: '你设置的是 {requested} 天，Host 实际按 {applied} 天执行。',
      pruneFailed: '日志清理失败（{code}）：{message}',
    };

    const en = {
      panel: 'dsh-pane',
      title: 'dsh-pane',
      description: 'Every device operation, in plain sight — serial and SSH, live inside DSH.',
      emptyTitle: 'Nothing in sight yet',
      emptyBody: 'Plug in a board or sign in to a remote host — every operation shows up here live.',
      step1: 'Connect the development board with a USB cable.',
      step2: 'Confirm that Windows Device Manager lists a new COM port.',
      step3: 'Select that port row below, then choose Connect.',
      status: 'Pane View · live',
      limitation: 'Sessions and devices are hosted by the Host; dsh-pane observes while sending and flashing still run on the Host.',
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
      flashHint: 'AI is flashing through this serial session. Flashing output is live; the serial port is temporarily suspended, not disconnected.',
      resumeFlashHint: 'Flashing finished. Restoring the serial session; human observation remains active.',
      humanObservationActive: 'Human observation active · session {session}',
      sessionId: 'Session {id}',
      flashSource: 'flash',
      agentSource: 'AI',
      humanSource: 'Human',
      reconnectHint: 'The device disconnected. Waiting for it to come back…',
      disconnecting: 'Disconnecting…',
      disconnectingFrozen: 'Disconnecting… (refresh paused)',
      disconnectFrozenBody: 'The close request is out and this pane is waiting for the Host to confirm. Data that arrives while frozen is not appended here: the view and the rate figures stay on the last frame, and the Host still keeps the archive if a snapshot is needed.',
      disconnectFrozenSkipped: '{count} frames skipped while frozen (arrived, not shown)',
      disconnectFailedTitle: 'Disconnect failed; refresh resumed',
      disconnectFailedBody: 'The close request did not complete and the log is receiving again; lines that arrived while frozen come back with the fresh snapshot, and any loss figure is the Host\'s own.',
      disconnectResumeFailedTitle: 'Disconnect failed; refresh not restored',
      disconnectResumeFailedBody: 'The close did not complete and the fresh snapshot could not be fetched. If the pane is still scrolling the old stream is still delivering, so the log is not lost — it just could not be re-checked.',
      disconnectTimeoutTitle: 'Disconnect got no answer; refresh resumed',
      disconnectTimeoutBody: 'The Host never confirmed the close; the pane is receiving again and the button is still Disconnect, so you can try once more.',
      frozenWindowUnknownTitle: 'Some data from while the pane was frozen may not be shown',
      frozenWindowUnknownBody: 'A fresh snapshot could not confirm the lines that arrived while frozen; reloading the session fetches another one.',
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
      errorCloseTimeoutTitle: 'Serial port close timed out',
      errorCloseTimeoutBody: 'The driver still holds the serial handle, so the disconnect did not complete. Try again; if it keeps failing, replug the device or restart the host.',
      errorWorkerCloseTimeoutTitle: 'The serial worker still holds the port',
      errorWorkerCloseTimeoutBody: 'The child process that reads and writes this port has not exited, so the handle was never returned and the disconnect did not complete. Try again; if it keeps failing, restart the host.',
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
      timestamps: 'Timestamps',
      direction: 'Direction',
      level: 'Level',
      settingsHeading: 'Settings',
      settingsMaxLines: 'Max log lines',
      settingsScopeLevel: 'Visible to',
      settingsScopeGlobal: 'All projects',
      settingsScopeProject: 'Current project',
      settingsScopeSession: 'Current session',
      settingsMaxBytes: 'Max log bytes',
      guardHeading: 'SSH command blacklist',
      guardClassA: 'A',
      guardClassB: 'B',
      guardClassC: 'C',
      guardClassCustom: 'Custom',
      guardClassATitle: 'A · Hard block',
      guardClassBTitle: 'B · Block, run manually',
      guardClassCTitle: 'C · Log only',
      guardClassCustomTitle: 'Custom · Exact match',
      guardRuleTitle: 'Rule',
      guardRuleUsage: 'Purpose',
      guardRuleCount: 'Blocked',
      guardCustomHint: 'Type a full command and press Enter',
      guardCustomAdd: 'Add',
      guardCustomEmpty: 'No custom commands yet',
      guardCustomRemove: 'Remove',
      guardClose: 'Close',
      settingsSave: 'Save settings',
      settingsSaved: 'Settings saved.',
      settingsSaveFailed: 'Could not save settings.',
      settingsLoadWarning: '{count} stored setting(s) were invalid and reset to defaults.',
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
      streamGapTitle: 'Data gap: {count} lines dropped',
      streamGapBody: 'The Host dropped stream frames while this pane could not keep up; reloading the session rebuilds the pane from a fresh snapshot of the retained buffer.',
      streamGapAction: 'Reload session',
      streamSilentTitle: 'Stream silent for {seconds}s (no frames from the Host)',
      streamSilentBody: 'Log, state and rate are frozen at the last frame; waiting cannot recover this. The link or the consumer may be stuck.',
      streamLostTitle: 'Host buffer overflowed: {count} lines are unrecoverable',
      streamLostBody: 'Those lines were evicted from the Host ring buffer, so reloading cannot bring them back; lines this pane already received are unaffected.',
      streamStateStaleHint: 'State frames were dropped, so state and error details may be out of sync.',
      timeUnavailable: '--:--:--.---',
      disconnectToSwitch: 'Disconnect before switching ports.',
      sessionsHeading: 'Sessions',
      sessionCount: '{count} sessions',
      historyHeading: 'History',
      historyShort: 'History',
      reusableDevices: 'Device management',
      noDevices: 'No devices',
      resizeRail: 'Drag to resize the two sections',
      deleteDevice: 'Delete device',
      deleteShort: 'Delete',
      connectDevice: 'Connect',
      noArchivedSessions: 'No archived sessions',
      newSession: 'New session',
      newSessionShort: 'New',
      originAi: 'Agent',
      originHuman: 'Human',
      originUnknown: 'External',
      originAiTitle: 'Agent initiated',
      originHumanTitle: 'Human-initiated',
      startFromHistory: 'Start from history',
      viewRecord: 'View record',
      sessionRecord: 'Session record',
      recordEmpty: 'This session left no displayable content.',
      recordUnavailable: 'Record unavailable',
      recordClose: 'Close record',
      newTerminal: 'New terminal',
      tabPicker: 'Tab list',
      tabPickerCount: '{count} tabs',
      newSessionCom: 'COM port',
      newSessionSsh: 'SSH remote login',
      newSessionBack: 'Back',
      newSessionCreate: 'Create session',
      newSessionPortPlaceholder: 'Choose a detected COM port',

      portLabel: 'Port',
      sshLogin: 'SSH login',
      sshLoginHeading: 'SSH remote login',
      sshHost: 'Host',
      sessionName: 'Session name',
      sessionNamePlaceholder: 'e.g. Mac production · restart investigation',
      sshUser: 'User',
      sshPort: 'Port',
      sshIdentityFile: 'Identity file',
      sshIdentityFileOptional: 'Identity file (optional)',
      sshIdentityPlaceholder: 'e.g. ~/.ssh/id_ed25519',
      sshPasswordOptional: 'Password (optional)',
      sshPasswordPlaceholder: 'Server password (used only for this session)',
      sshAuthMode: 'Authentication',
      sshAuthLegacy: 'Temporary password',
      sshAuthExternal: 'Existing key',
      sshAuthManaged: 'Managed key',
      sshProfile: 'Profile',
      sshProfileNew: 'New managed key',
      sshProfileUpdate: 'Update profile',
      sshProfileDelete: 'Delete profile',
      sshProfilePlaceholder: 'Select a profile',
      sshManagedKey: 'Managed key',
      sshExternalKey: 'External key',
      sshNeedsReauthorization: 'Re-authorization required',
      sshPasswordOnce: 'One-time password (key installation only)',
      sshPasswordOncePlaceholder: 'First-connection password, cleared after use',
      sshPasswordRequired: 'Managed-key first connection requires a one-time password.',
      sshIdentityRequired: 'Existing-key mode requires an identity file.',
      sshKeyNotAuthorizedTitle: 'SSH key not authorized',
      sshKeyNotAuthorizedBody: 'The target does not authorize this profile key; reinstall it with a one-time password.',
      sshBootstrapBlockedTitle: 'Manual recovery required',
      sshBootstrapBlockedBody: 'No password or console is available for automatic key installation; configure an SSH key on the target first.',
      sshRepairNeeded: 'A one-time password is required to reinstall the key.',
      sshReinstallKey: 'Reinstall key',
      sshRotateKey: 'Rotate key',
      sshHostKeyChanged: 'Host fingerprint changed; automatically trusted and updated',
      sshHostKeyOld: 'Old fingerprint',
      sshHostKeyNew: 'New fingerprint',
      sshProfilesLoadFailed: 'Cannot load SSH profiles',
      sshConnect: 'Log in',
      sshConnecting: 'Logging in…',
      sshCancel: 'Cancel',
      sshCloseForm: 'Close SSH login',
      sshLoginHint: 'Key or password login is supported; the password is used only for this session and is not saved. The login view follows Settings → SSH terminal mode: the terminal mode uses an interactive terminal, while legacy mode shows ordinary transcript lines; neither uses a local shell.',
      sshRequired: 'Host and user are required.',
      sshPortInvalid: 'The SSH port must be an integer from 1 to 65535.',
      sshInvalidTitle: 'Incomplete SSH login details',
      sshInvalidBody: 'Provide a host and user; the port must be from 1 to 65535.',
      sshUnavailableTitle: 'SSH login is unavailable',
      sshUnavailableBody: 'The Host does not expose the SSH login endpoint yet; update the Host plugin and retry.',
      sshOpenFailedTitle: 'SSH login failed',
      sshOpenFailedBody: 'Could not establish the SSH session; check the host, user, port and identity file.',
      sshAuthFailedTitle: 'SSH authentication failed',
      sshAuthFailedBody: 'The server rejected authentication. Check the identity file and password, then retry; the password is used only for this session and is not saved.',
      sshHostKeyFailedTitle: 'SSH host key verification failed',
      sshHostKeyFailedBody: 'The server host key does not match known_hosts. Verify the server identity, update known_hosts, then retry.',
      sshHostNotFoundTitle: 'SSH host unreachable',
      sshHostNotFoundBody: 'The host could not be resolved or reached; check the hostname, network and port.',
      sshConnectionFailedTitle: 'SSH connection failed',
      sshConnectionFailedBody: 'The SSH client exited before authentication completed; check the network, port and server SSH configuration.',
      sshSpawnFailedTitle: 'Cannot start the SSH client',
      sshSpawnFailedBody: 'The Host could not start the system ssh.exe; verify that the OpenSSH client is installed and available.',
      sshSession: 'SSH session',
      sshSessionFallback: 'SSH remote',
      sshNotSet: 'Not set (SSH default keys)',
      sshNoIdentity: 'Not set',
      sshTransport: 'SSH',
      sshCliPlaceholder: 'Type an SSH command, then press Enter (CRLF)',
      sshTerminalLoading: 'Loading terminal…',
      sshTerminalLoadFailed: 'The terminal view could not load; raw key input is active.',
      sshTerminalUnavailable: 'The Host does not serve terminal assets; raw key input is active.',
      sshTerminalRawHint: 'Raw key input: Tab, arrows, Enter and Ctrl combinations are sent unchanged.',
      sshTerminalRawPlaceholder: 'Type here; Tab is sent unchanged',
      sshTerminalDisconnected: 'Terminal disconnected.',
      sshTerminalSearch: 'Search terminal output',
      archiveSession: 'Archive session',
      sshTerminalSearchPlaceholder: 'Search the scrollback',
      sshTerminalSearchNext: 'Next match',
      sshTerminalSearchPrevious: 'Previous match',
      sshTerminalSearchClose: 'Close search',
      sshTerminalSearchNoResults: 'No matches',
      sshTerminalSearchResults: '{current}/{total}',
      sshTerminalCopySelection: 'Copy selection',
      sshTerminalPaste: 'Paste',
      sshTerminalCopied: 'Copied',
      sshTerminalClipboardFailed: 'Clipboard unavailable',
      sshTerminalInputHuman: 'Human input active',
      sshTerminalInputHumanWaiting: 'Human input active · {count} AI waiting',
      sshTerminalInputAgent: 'AI running {operation}',
      sshTerminalInputAgentWaiting: 'AI running {operation} · {count} waiting',
      sshTerminalInputWaiting: 'AI waiting · {count}',
      sshTerminalEventsTitle: 'Input log',
      sshTerminalInputEventAgent: 'AI',
      sshTerminalBlocked: 'Blocked',
      sshTerminalInputEventHuman: 'Human',
      sshTerminalAiLegend: 'Purple = AI input',
      sshTerminalHumanLegend: 'Amber = human input',
      sshTerminalInputEventKeys: 'Keys {keys}',
      sshTerminalInputEventBytes: '{bytes} bytes',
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
      logFoldedEarlier: '… {hidden} lines above',
      logFoldedBelow: '… {hidden} more lines below · jump to bottom',
      exportMenu: 'Export',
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
      dragHandle: 'Drag to reorder',
      connectHint: 'Connect {path}',
      disconnectHint: 'Disconnect {path}',
      collapseRail: 'Collapse session list',
      expandRail: 'Expand session list',
      noPortYet: 'No serial port has been selected.',
      settingsLogRetentionDays: 'Log retention (days)',
      settingsLogRetentionPlaceholder: 'Not set',
      settingsLogRetentionUnset: 'Not set (following the Host live value: {days} day(s))',
      settingsLogRetentionUnsetUnknown: 'Not set (following the Host live value; currently unreadable)',
      settingsLogRetentionInvalid: 'Invalid value (following the Host live value: {days} day(s))',
      settingsLogRetentionInvalidUnknown: 'Invalid value (following the Host live value; currently unreadable)',
      settingsLogRetentionUnreadable: 'Setting unreadable (following the Host live value: {days} day(s))',
      settingsLogRetentionUnreadableUnknown: 'Setting unreadable (following the Host live value; currently unreadable)',
      settingsLogRetentionEffective: 'Host is using {days} day(s) (0 = never delete by age; the size cap still applies)',
      settingsLogRetentionUnknown: 'The Host did not report its effective settings, so the live value is hidden.',
      settingsLogRetentionNextOpen: 'A saved change applies the next time the history panel opens.',
      logStatusArchived: 'On disk · {size}',
      logStatusNone: 'No file',
      logStatusDeletedRetention: 'Deleted after retention · was {size}',
      logStatusDeletedCapacity: 'Evicted by the size cap · was {size}',
      logStatusDeletedCrash: 'Crashed session cleaned up · was {size}',
      logStatusDeletedUnknown: 'Deleted (reason unknown) · was {size}',
      logStatusUnrecorded: 'No record',
      logStatusUnavailable: 'Could not read on-disk state: {message}',
      logViewOpen: 'Open full log',
      logViewerHeading: 'Full log',
      logViewerProgress: '{pages} page(s) · {lines} line(s)',
      logViewerLineRange: 'Line range',
      logViewerSource: 'Source',
      logViewerSourceAll: 'All',
      logViewerRetention: 'Retained {days} day(s)',
      logViewerRetentionUnknown: 'Retention unknown',
      logViewerBadLines: '{count} bad line(s) skipped',
      logViewerFilterScope: 'Filtering applies to the {lines} loaded line(s) only; earlier content has not been read yet and will be filtered the same way as you page down.',
      logViewerCoverageLimited: 'Showing the most recent {kept} line(s) only ({dropped} older line(s) dropped); open the file for anything earlier.',
      logViewerMore: 'Load next page',
      logViewerEof: 'End of file',
      pruneRunning: 'Cleaning up expired logs…',
      pruneDone: 'Log cleanup: {reasons}, freeing {size}. {daysNote}',
      pruneReasonRetention: '{count} past retention',
      pruneReasonCapacity: '{count} evicted by the size cap',
      pruneReasonCrash: '{count} crashed session(s) cleaned up',
      pruneReasonNone: 'nothing to delete',
      pruneReasonSeparator: ' · ',
      pruneDaysApplied: 'Keeping {days} day(s).',
      pruneDaysDisabled: 'Age-based deletion is off (the size cap still applies).',
      pruneDaysUnset: 'Retention days not set (the Host is using its live value: {days} day(s)).',
      pruneDaysUnknown: 'Retention days unknown.',
      pruneDaysMismatch: 'You set {requested} day(s) but the Host applied {applied}.',
      pruneFailed: 'Log cleanup failed ({code}): {message}',
    };
    // @client-src:end
    // @client-src:lib/ui-runtime
    // React runtime, plugin identity, and the shell constants the Client half shares.
    //
    // The hand-written shell used to declare these for the whole UI. They live in a
    // generated region now so that every UI module can be a region too: regions may
    // read other regions, they may not read hand-written code (docs/ARCHITECTURE.md).

    const React = require('react');

    const h = React.createElement;

    const NS = 'serialLog';

    const TAB_ID = '@local/dsh-serial-log/serial-log';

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

    const useRefSafe = typeof React.useRef === 'function' ? React.useRef : () => ({ current: null });
    const useEffectSafe = typeof React.useEffect === 'function' ? React.useEffect : () => {};
    // 写 DOM 的副作用（scrollTop）必须在 paint 之前生效：放进 useEffect 会先画一帧错位。
    const useLayoutEffectSafe = typeof React.useLayoutEffect === 'function'
      ? React.useLayoutEffect
      : useEffectSafe;
    const useStateSafe = typeof React.useState === 'function'
      ? React.useState
      : (initial) => [typeof initial === 'function' ? initial() : initial, () => {}];
    // @client-src:end

    // @client-src:lib/model-constants
    // Session, SSH and card constants consumed by the Client state models.

    /** Plugin identity; every Client registration and RPC scope is keyed by it. */
    const KIND = 'serial-log';

    const SSH_DEFAULT_PORT = 22;

    const SSH_PORT_MIN = 1;

    const SSH_PORT_MAX = 65535;

    const SSH_AUTH_MODES = Object.freeze(['legacy', 'external', 'managed']);

    const SSH_LOGIN_DRAFT = Object.freeze({
          host: '',
          name: '',
          user: '',
          port: String(SSH_DEFAULT_PORT),
          identityFile: '',
          password: '',
          // `legacy` keeps the pre-profile temporary-password/key-file flow as the
          // default so existing scripts and tests never change behavior implicitly.
          // The new card offers managed and external-key modes explicitly.
          authMode: 'legacy',
          profileId: '',
          alias: '',
        });

    const SSH_DRAFT_STORAGE_KEY = 'dsh.serial-log.ssh-draft.v1';

    const SSH_TERMINAL_STREAM_PATH = '/serialLog/ssh/terminal/stream';

    const SSH_TERMINAL_DEFAULT_COLS = 120;

    const SSH_TERMINAL_DEFAULT_ROWS = 30;

    const SEND_MODES = Object.freeze(['composer', 'cli']);

    const DEFAULT_PRESENCE_POLICY = 'strict';

    const DEFAULT_RECONNECT_DELAYS_MS = Object.freeze([250, 500, 1000, 2000, 5000, 10000]);

    const DRAFT_CARD_PREFIX = 'port:';

    const SSH_DRAFT_CARD_ID = 'ssh-draft';

    const NEW_SESSION_CARD_ID = 'new-session';

    const LINE_ENDINGS = Object.freeze({ CRLF: '\r\n', LF: '\n', CR: '\r', none: '' });

    const COPY_TTL_MS = 2500;

    const RESTORED_BANNER_TTL_MS = 8000;

    const MAX_LOG_LINES = 2000;

    // A flooded port must not repaint the pane on every frame: one publish per
    // interval keeps the click handler that disconnects the session reachable.
    const DATA_NOTIFY_INTERVAL_MS = 100;

    /**
     * 多久没收到任何帧就判定「数据流中断」。
     *
     * Host 在连接期间每秒发一帧 `stats` 心跳（串口空闲也发），所以「没有任何帧」
     * 本身就是一个干净判据；3 s 等于连丢 3 个心跳，比一次长重绘（<1 s）宽得多，
     * 又足够让半开链路/零读取的消费者在用户察觉「日志不动」之前就被点名。
     * 判据在 1 s ticker 上检查，所以提示最早出现在 3–4 s。
     */
    const STREAM_SILENT_TIMEOUT_MS = 3000;

    /**
     * 点了「断开」后最多等宿主多久，超过就自动解冻恢复刷新。
     *
     * 依据：宿主侧串口 transport 的关闭上限是 `closeTimeoutMs = 1800 ms`
     * （`host/serial-transport.js`，SSH 侧 1000 ms），它一定会在超时后回
     * `session/close-timeout`。所以客户端的下限是「1800 + 一次 RPC 往返 + 主线程
     * 抖动」；5 s 留出约 3.2 s 余量，足够覆盖主线程被长重绘/GC 占满的一次卡顿，
     * 又短到用户不会以为界面死了（3 s 的「数据流已中断」提示此时已被冻结豁免）。
     */
    const FREEZE_TIMEOUT_MS = 5000;

    const SSH_TERMINAL_RECONNECT_DELAY_MS = 800;
    const SSH_TERMINAL_RECONNECT_MAX_ATTEMPTS = 3;

    /** Pane arrangements the workbench can show. */
    const LAYOUTS = Object.freeze(['single', 'split-v', 'split-h']);

    /**
     * Every state a session can report. The Host owns this vocabulary; the Client
     * only mirrors it (PRD「Stream Contract」).
     *
     * Every state except `idle`, `disconnected` and `error` is offline-but-alive:
     * the Host keeps the session, so the tab, pane, logs, filters and selection
     * must survive them.
     */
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

    // Baud rates offered by the connect card.

    const BAUD_RATES = Object.freeze([9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600]);
    // @client-src:end




    // @client-src:lib/settings-constants
    // Defaults and enumerations shared by the Client settings stores.

    const DEFAULT_BAUD_RATE = 115200;

    const SETTINGS_STORAGE_KEY = 'dsh.serial-log.settings.v1';

    const SESSION_HISTORY_STORAGE_KEY = 'dsh.serial-log.session-history.v1';

    const DEVICE_STORAGE_KEY = 'dsh.serial-log.devices.v1';

    const DEVICE_STORE_LIMIT = 200;

    const SESSION_HISTORY_LIMIT = 50;

    const HISTORY_LINES_PER_SESSION = 100;

    const SSH_TERMINAL_SCROLLBACK = 10000;

    const SETTINGS_DEFAULTS = Object.freeze({
          defaultBaudRate: DEFAULT_BAUD_RATE,
          maxLines: 100000,
          maxBytes: 33554432,
          autoReconnect: true,
          defaultRawMode: false,
          showTimestamps: false,
          showLevel: false,
          scopeLevel: 'project',
          sendMode: 'composer',
          lastPortStableId: null,
          lastBaudRate: null,
          // 日志保留天数：与 Host 的 `logRetentionDays` 同名同义，0 = 不按天删。
          // 这里只是「界面上填的值」，真正生效的天数以 Host 的 logs/settings 为准。
          logRetentionDays: 3,
        });

    const SETTINGS_KEYS = Object.freeze([
          'defaultBaudRate',
          'maxLines',
          'maxBytes',
          'autoReconnect',
          'defaultRawMode',
          'showTimestamps',
          'showLevel',
          'scopeLevel',
          'sendMode',
          'lastPortStableId',
          'lastBaudRate',
          'logRetentionDays',
        ]);

    const EMPTY_LINES = Object.freeze([]);
    // @client-src:end
    // @client-src:lib/ssh-terminal-viewport-constants
    // Shared ssh terminal geometry/search constants.

    const SSH_TERMINAL_FIT_MIN_WIDTH = 40;
    const SSH_TERMINAL_FIT_MIN_HEIGHT = 32;
    const SSH_TERMINAL_FIT_DELAY_MS = 16;
    const SSH_TERMINAL_SEARCH_DECORATIONS = Object.freeze({
      matchBackground: '#7a6a2a',
      matchBorder: '#b8a04a',
      matchOverviewRuler: '#b8a04a',
      activeMatchBackground: '#d69e2e',
      activeMatchBorder: '#f6c453',
      activeMatchColorOverviewRuler: '#f6c453',
    });

    // Vendored xterm.js assets served by the Host (`host/xterm-assets.js`).

    const XTERM_MODULE_PATH = '/serialLog/vendor/xterm.mjs';
    const XTERM_FIT_MODULE_PATH = '/serialLog/vendor/addon-fit.mjs';
    const XTERM_SEARCH_MODULE_PATH = '/serialLog/vendor/addon-search.mjs';
    const XTERM_STYLESHEET_PATH = '/serialLog/vendor/xterm.css';
    // @client-src:end


    // @client-src:lib/error-copy
    // Error presentation copy for the panel.
    //
    // Maps a Host error code to the title/body translation keys and the action the
    // banner offers. This is presentation data only: the codes themselves belong
    // to host/operation-result.js and host/ssh-failure.js.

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
      // 关闭超时不是「打不开」。两种持有者（驱动 / 读端子进程）各有一个 code：
      // 这张表只按 code 取文案，没有 cause 通道，共用一个 code 就等于让子进程
      // 去讲驱动的话。文案与 host/operation-result.js 的 OPERATION_ERROR_COPY 同句。
      'session/close-timeout': { title: 'errorCloseTimeoutTitle', body: 'errorCloseTimeoutBody', action: 'retry' },
      'session/worker-close-timeout': { title: 'errorWorkerCloseTimeoutTitle', body: 'errorWorkerCloseTimeoutBody', action: 'retry' },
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
      'ssh/terminal-open-failed': { title: 'sshOpenFailedTitle', body: 'sshOpenFailedBody', action: 'retry' },
      'serialLog/ssh-open-failed': { title: 'sshOpenFailedTitle', body: 'sshOpenFailedBody', action: 'retry' },
      'serialLog/ssh-unavailable': { title: 'sshUnavailableTitle', body: 'sshUnavailableBody', action: 'retry' },
      'ssh/auth-failed': { title: 'sshAuthFailedTitle', body: 'sshAuthFailedBody', action: 'retry' },
      'ssh/host-not-found': { title: 'sshHostNotFoundTitle', body: 'sshHostNotFoundBody', action: 'retry' },
      'ssh/connection-failed': { title: 'sshConnectionFailedTitle', body: 'sshConnectionFailedBody', action: 'retry' },
      'ssh/spawn-failed': { title: 'sshSpawnFailedTitle', body: 'sshSpawnFailedBody', action: 'retry' },
      'ssh/key-not-authorized': { title: 'sshKeyNotAuthorizedTitle', body: 'sshKeyNotAuthorizedBody', action: 'repair' },
      'ssh/key-missing': { title: 'sshKeyNotAuthorizedTitle', body: 'sshKeyNotAuthorizedBody', action: 'repair' },
      'ssh/bootstrap-blocked': { title: 'sshBootstrapBlockedTitle', body: 'sshBootstrapBlockedBody', action: 'close' },
      'ssh/host-key-verification-failed': { title: 'sshHostKeyFailedTitle', body: 'sshHostKeyFailedBody', action: 'retry' },
      'ssh/profile-not-found': { title: 'sshOpenFailedTitle', body: 'sshOpenFailedBody', action: 'retry' },
      'ssh/bootstrap-cancelled': { title: 'sshOpenFailedTitle', body: 'sshOpenFailedBody', action: 'retry' },
    });

    const DEFAULT_CONNECTION_ERROR = Object.freeze({
      title: 'connectionError',
      body: 'connectionFailed',
      action: 'retry',
    });
    // @client-src:end


    // @client-src:lib/snapshots
    // Empty snapshot used as the initial state of Client models.

    const EMPTY_SNAPSHOT = Object.freeze({
          status: 'idle',
          ports: Object.freeze([]),
          error: null,
          selectedStableId: null,
          lastUpdated: null,
        });

    const EMPTY_GUARD = Object.freeze({
      enabled: Object.freeze({ A: true, B: false, C: false, custom: false }),
      custom: Object.freeze([]),
      counts: Object.freeze({}),
      rules: Object.freeze([]),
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
          streamGapLines: 0,
          streamSilentMs: 0,
          streamStateStale: false,
          streamFrozen: false,
          frozenSkippedFrames: 0,
          frozenReconcile: null,
          closeFailure: null,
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
          guard: EMPTY_GUARD,
          guardClass: null,
        });
    // @client-src:end
    // @client-src:lib/no-model
    // Null-object models used when the panel renders without a live model.
    //
    // They keep the views total: every method exists and returns an empty result,
    // so a missing model degrades to an empty panel instead of a thrown error.

    const NO_MODEL_SNAPSHOT = Object.freeze({ ...EMPTY_SNAPSHOT, status: 'ready' });

    const NO_MODEL = Object.freeze({
      subscribe: () => () => {},
      getSnapshot: () => NO_MODEL_SNAPSHOT,
      select: () => {},
      refresh: () => Promise.resolve(),
      dispose: () => {},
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
      toggleAutoScroll: () => {},
      toggleHexView: () => {},
      setShowTimestamps: () => {},
      toggleShowTimestamps: () => {},
      setShowLevel: () => {},
      toggleShowLevel: () => {},
      exportText: () => '',
      setLogViewport: () => {},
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
      setProjectKey: () => {},
      toggleHistoryHex: () => {},
      attachSession: () => false,
      getCurrentSession: () => Promise.resolve(null),
      pollCurrentSession: () => Promise.resolve(null),
      reloadStream: () => false,
      getAiSummary: () => [
        'dsh-pane AI Summary',
        'session: none',
        'noActiveSession: true',
        'message: No active session (无活动会话). 请先在 dsh-pane 连接串口或使用 SSH 登录 / Connect a serial port or use SSH login in dsh-pane first.',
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

    // The workbench (as opposed to the sidebar pane) null objects.

    const NO_WORKBENCH_SNAPSHOT = Object.freeze({
      ...EMPTY_SERIAL_SNAPSHOT,
      sessions: EMPTY_LINES,
      sessionCards: EMPTY_LINES,
      history: EMPTY_LINES,
      archivedHistory: EMPTY_LINES,
      reusableDevices: EMPTY_LINES,
      historyOpen: false,
      historyBrowser: Object.freeze({ open: false, selectedKey: null, entries: EMPTY_LINES }),
      archiveView: null,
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
      reloadStream: () => false,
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
      openNewSession: () => null,
      toggleHistory: () => {},
      closeHistory: () => {},
      startHistorySession: () => Promise.resolve(null),
      archiveActiveSession: () => Promise.resolve(null),
      openHistoryRecord: () => Promise.resolve(null),
      closeHistoryRecord: () => {},
      openHistoryBrowser: () => {},
      closeHistoryBrowser: () => {},
      selectHistoryEntry: () => {},
      deleteHistoryEntry: () => {},
      deleteDeviceRecord: () => Promise.resolve(null),
      closeNewSession: () => {},
      chooseNewSessionKind: () => {},
      selectNewSessionPort: () => {},
      updateNewSessionDraft: () => {},
      submitNewSession: () => Promise.resolve(null),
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
      toggleAutoScroll: () => {},
      setShowTimestamps: () => {},
      toggleShowTimestamps: () => {},
      setShowLevel: () => {},
      toggleShowLevel: () => {},
      exportText: () => '',
      exportVisibleText: () => '',
      setLogViewport: () => {},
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
        'dsh-pane AI Summary',
        'status: no-session',
        'noActiveSession: true',
      ].join('\n'),
      setCopyStatus: () => {},
      markSaved: () => {},
      updateSendDraft: () => {},
      setSessionDraft: () => {},
      getSettings: () => SETTINGS_DEFAULTS,
      getSettingsDraft: () => SETTINGS_DEFAULTS,
      updateSettingsDraft: () => {},
      saveSettings: () => ({ ok: false, error: { code: 'serialLog/no-model', message: 'settings unavailable' } }),
      setProjectKey: () => {},
      toggleHistoryHex: () => {},
      attachSession: () => false,
      getCurrentSession: () => Promise.resolve(null),
      dispose: () => {},
    });
    // @client-src:end
    // @client-src:lib/values
    // Primitive normalisation shared by the Client state modules.

    function textValue(value) {
          if (typeof value === 'string') return value.trim();
          if (value === null || value === undefined) return '';
          return String(value).trim();
        }

    /** Split a comma-separated filter string into lower-cased, non-empty terms. */
    function splitFilterTerms(value) {
          if (typeof value !== 'string') return [];
          return value.split(',')
            .map(term => term.trim().toLowerCase())
            .filter(term => term.length > 0);
        }
    // @client-src:end

    // @client-src:lib/theme
    // Dark/light detection for the Client half (CONTEXT.md: 主题判定).

    /**
     * True when the DSH shell is rendering dark.
     *
     * Three signals, checked in order: the explicit body attribute, the OS
     * preference, then the resolved CSS `color-scheme`. All three matter — the
     * shell has used each of them — so every caller reads this one function
     * instead of inlining its own subset.
     */
    function isDshDarkTheme() {
      try {
        if (typeof document === 'undefined') return false;
        const body = typeof document.querySelector === 'function' ? document.querySelector('body') : null;
        if (body?.hasAttribute?.('data-ds-dark-theme') === true) return true;
        if (typeof window !== 'undefined'
          && typeof window.matchMedia === 'function'
          && window.matchMedia('(prefers-color-scheme: dark)').matches) {
          return true;
        }
        return typeof document.documentElement !== 'undefined'
          && typeof getComputedStyle === 'function'
          && getComputedStyle(document.documentElement).colorScheme === 'dark';
      } catch {
        return false;
      }
    }
    // @client-src:end

    // @client-src:lib/model-helpers

    function isAsciiText(value) {
          const text = typeof value === 'string' ? value : String(value ?? '');
          for (let index = 0; index < text.length; index += 1) {
            if (text.charCodeAt(index) > 0x7F) return false;
          }
          return true;
        }

    /**
     * Canonical `source` marker for a log line (CONTEXT.md: 来源标记).
     * Unknown or missing values normalize to null so callers can fall back.
     */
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
          if (value.truncated === true) line.truncated = true;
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
          // Rendering a flooded log parses one line per painted row, and almost
          // every line is plain: no ESC, no backspace, no other control. The
          // char-by-char loop below costs ~4 µs per 320-char row (measured), so the
          // plain case skips it instead of rebuilding the same one-segment result.
          // \t and \n are literal in the slow path too, so only the rest may skip.
          if (!/[\x00-\x08\x0b-\x1f]/.test(source)) {
            return source === '' ? [] : [{ text: source, color: null }];
          }
          const segments = [];
          let color = null;
          let plain = '';
          const flush = () => {
            if (plain.length > 0) {
              segments.push({ text: plain, color });
              plain = '';
            }
          };
          const applySgr = (rawCodes) => {
            const codes = rawCodes === '' ? [0] : rawCodes.split(';').map(code => code === '' ? 0 : Number(code));
            for (const code of codes) {
              if (!Number.isInteger(code)) continue;
              if (code === 0 || code === 39) color = null;
              else if ((code >= 30 && code <= 37) || (code >= 90 && code <= 97)) color = code;
            }
          };

          for (let index = 0; index < source.length;) {
            const code = source.charCodeAt(index);
            if (code === 0x1b) {
              const next = source[index + 1];
              if (next === '[') {
                // CSI: ESC [ parameters intermediates final-byte. Only SGR (m)
                // carries color; cursor/title/mode changes are terminal noise.
                let end = index + 2;
                while (end < source.length && source.charCodeAt(end) < 0x40) end += 1;
                if (end >= source.length) break;
                if (source[end] === 'm') {
                  flush();
                  applySgr(source.slice(index + 2, end));
                }
                index = end + 1;
                continue;
              }
              if (next === ']') {
                // OSC title/hyperlink: terminated by BEL or ST.
                let end = index + 2;
                while (end < source.length
                  && source.charCodeAt(end) !== 0x07
                  && !(source[end] === '\x1b' && source[end + 1] === '\\')) {
                  end += 1;
                }
                if (end >= source.length) break;
                index = source.charCodeAt(end) === 0x07 ? end + 1 : end + 2;
                continue;
              }
              if (next === 'P' || next === '^' || next === '_') {
                // DCS/PM/APC: skip until ST.
                let end = index + 2;
                while (end < source.length && !(source[end] === '\x1b' && source[end + 1] === '\\')) end += 1;
                index = Math.min(source.length, end + 2);
                continue;
              }
              index += 2;
              continue;
            }
            if (code === 0x08) {
              if (plain.length > 0) plain = plain.slice(0, -1);
              index += 1;
              continue;
            }
            if (code < 0x20 && code !== 0x09 && code !== 0x0a) {
              index += 1;
              continue;
            }
            plain += source[index];
            index += 1;
          }
          flush();
          return segments.filter(segment => segment.text.length > 0);
        }

    function plainText(value) {
          if (typeof value !== 'string') return '';
          return parseAnsiSegments(value).map(segment => segment.text).join('');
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
    // @client-src:end

    // @client-src:lib/errors
    // Port and RPC error normalisation shared by the Client state modules.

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
            inUse: port.inUse === true,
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
    // @client-src:end



    // @esp-log:generated src="host/esp-log.js" sha256="95393e275a503869f6e86470a26e8f62cda06fea9d7020c82f1bc30a145f3e5c"
    // Generated by scripts/sync-esp-log.mjs — do not edit by hand.
    const ESP_LEVELS = Object.freeze(['I', 'W', 'E', 'D', 'V']);

    const LEVEL_ALIASES = Object.freeze({
      info: 'I',
      warn: 'W',
      warning: 'W',
      error: 'E',
      debug: 'D',
      verbose: 'V',
    });

    const ESP_LOG_PATTERN = /^[^\r\n]*?([IWEDV])\s*\(\s*(\d+)\s*\)\s*([^:\r\n]+?)\s*:\s*([\s\S]*)$/;
    const ANSI_PATTERN = /\x1b\[[0-?]*[ -/]*[@-~]/g;

    function stripAnsi(text) {
      return text.replace(ANSI_PATTERN, '');
    }

    /**
     * Normalize a level name or letter. Returns the uppercase ESP-IDF letter or
     * null when the value is not recognized.
     *
     * @param {unknown} value
     * @returns {'I' | 'W' | 'E' | 'D' | 'V' | null}
     */
    function normalizeLevel(value) {
      if (typeof value !== 'string') return null;
      const text = value.trim();
      if (text === '') return null;
      const upper = text.toUpperCase();
      if (ESP_LEVELS.includes(upper)) return upper;
      return LEVEL_ALIASES[text.toLowerCase()] ?? null;
    }

    /**
     * Parse one ESP-IDF style line. Unrecognized, bootloader, and panic lines are
     * returned with `parsed: false` and the original text in `message`.
     *
     * @param {unknown} text
     * @returns {{level: string | null, deviceTime: number | null, tag: string | null, message: string, parsed: boolean}}
     */
    function parseEspLogLine(text) {
      const raw = typeof text === 'string' ? text : String(text ?? '');
      const match = ESP_LOG_PATTERN.exec(raw);
      if (match === null) {
        return {
          level: null,
          deviceTime: null,
          tag: null,
          message: raw,
          parsed: false,
        };
      }

      const tag = stripAnsi(match[3]).trim();
      if (tag === '' || /^(boot|bootloader|panic)$/i.test(tag)) {
        return {
          level: null,
          deviceTime: null,
          tag: null,
          message: raw,
          parsed: false,
        };
      }

      return {
        level: match[1],
        deviceTime: Number.parseInt(match[2], 10),
        tag,
        message: match[4],
        parsed: true,
      };
    }

    /**
     * Parse an array of line objects or strings.
     *
     * @param {unknown} lines
     * @returns {object[]}
     */
    function parseEspLog(lines) {
      if (typeof lines === 'string') return [parseEspLogLine(lines)];
      if (!Array.isArray(lines)) return [];
      return lines.map((line) => {
        if (typeof line === 'string') return parseEspLogLine(line);
        const text = line !== null && typeof line === 'object' ? line.text : undefined;
        return parseEspLogLine(text);
      });
    }
    // @esp-log:end

    // @client-src:lib/text
    // Pure text helpers shared by the panel views.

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
    // @client-src:end


    // @client-src:lib/log-viewport
    // 视口渲染的纯计算：给行数、滚动几何与行高，算出「该画哪几行、上下各垫多高」。
    //
    // 这段只做算术，不碰 DOM：调用方负责占位块、提示条、滚动监听与写回。把它单独放
    // 一处，是因为「画多少行」必须能脱离面板被测——缓冲 2 万行时成本还应该是一屏，
    // 这条承诺只能靠在纯函数上量。

    /**
     * 一行的固定高度（px）。
     *
     * 视口渲染靠「scrollTop ÷ 行高 = 首行下标」把滚动条对到行上，所以行高必须是
     * 常数，CSS 里用同一个变量把 `.dsl-log-virtual > .dsl-log-row` 钉成这个高度。
     * 27 = 12px × 1.65 行高 + 上下 3px 内边距 + 1px 分隔线。
     */
    const LOG_ROW_HEIGHT = 27;

    /**
     * 可视区上下各多画几行。
     *
     * 滚动事件比浏览器的合成帧慢半拍：只画正好一屏，快速滚动时会露出还没画的新行
     * （一帧空白）。8 行约 216px，够盖住一次合成跳变，又不把成本拉回「按整块重建」
     * 的量级。
     */
    const LOG_OVERSCAN_ROWS = 8;

    /**
     * 还没量过视口高度时按多少行画。
     *
     * 首帧（面板刚挂载、ResizeObserver 还没回调）没有 clientHeight 可用，只能先按
     * 一个偏大的屏幕估；估小了会先露一帧空白，估大了只多画几行。
     */
    const LOG_FALLBACK_VIEWPORT_ROWS = 32;

    const EMPTY_VIEWPORT = Object.freeze({
      start: 0,
      end: 0,
      visibleStart: 0,
      visibleEnd: 0,
      padTop: 0,
      padBottom: 0,
      hiddenAbove: 0,
      hiddenBelow: 0,
    });

    /**
     * 一帧该画的行区间与占位高度。
     *
     * 窗口永远由**真实滚动位置**决定：`scrollTop` 变了，画的行就跟着变。这一点是硬
     * 约束——「自动滚动」关掉后浏览器不再贴住尾部，如果仍按「跟随」画尾部，视口就会
     * 落在没有节点的垫块上，整屏空白。
     *
     * `following` 只描述「新行到达时视图会不会被钉到底部」：面板在同一个 commit 里
     * 把 `scrollTop` 设成 `scrollHeight`，所以跟随状态下的窗口就是尾部窗口——它与
     * 「按钉住后的 scrollTop 算」是同一个结果，不是第二套定位。
     *
     * 返回的 `start`/`end` 含 overscan，`visibleStart`/`visibleEnd` 不含——提示条的
     * 计数要用后者，否则会多报 overscan 那几行。
     */
    function computeLogViewport(options = {}) {
      const rawCount = Number(options.lineCount);
      const lineCount = Number.isFinite(rawCount) && rawCount > 0 ? Math.floor(rawCount) : 0;
      if (lineCount === 0) return EMPTY_VIEWPORT;
      // 行高保留小数：CSS 可能是 27.4px（主题/缩放/字体），DOM 行就按这个值排；
      // 取整会让「scrollTop ÷ 行高」系统性偏移（27.4 → 27 时 500000px 处差 270 行）。
      const rowHeight = Number.isFinite(options.rowHeight) && options.rowHeight > 0
        ? options.rowHeight
        : LOG_ROW_HEIGHT;
      const overscan = Number.isInteger(options.overscan) && options.overscan >= 0
        ? options.overscan
        : LOG_OVERSCAN_ROWS;
      const height = Number.isFinite(options.viewportHeight) && options.viewportHeight > 0
        ? options.viewportHeight
        : 0;
      const visibleRows = height > 0
        ? Math.max(1, Math.ceil(height / rowHeight))
        : LOG_FALLBACK_VIEWPORT_ROWS;

      if (options.following === true) {
        const visibleEnd = lineCount;
        const visibleStart = Math.max(0, lineCount - visibleRows);
        const start = Math.max(0, visibleStart - overscan);
        return {
          start,
          end: lineCount,
          visibleStart,
          visibleEnd,
          padTop: start * rowHeight,
          padBottom: 0,
          hiddenAbove: visibleStart,
          hiddenBelow: 0,
        };
      }

      const scrollTop = Number.isFinite(options.scrollTop) && options.scrollTop > 0
        ? options.scrollTop
        : 0;
      const viewportHeight = height > 0 ? height : visibleRows * rowHeight;
      const visibleStart = Math.min(lineCount - 1, Math.floor(scrollTop / rowHeight));
      const visibleEnd = Math.min(
        lineCount,
        Math.max(visibleStart + 1, Math.ceil((scrollTop + viewportHeight) / rowHeight)),
      );
      const start = Math.max(0, visibleStart - overscan);
      const end = Math.min(lineCount, visibleEnd + overscan);
      return {
        start,
        end,
        visibleStart,
        visibleEnd,
        padTop: start * rowHeight,
        padBottom: (lineCount - end) * rowHeight,
        hiddenAbove: visibleStart,
        hiddenBelow: lineCount - visibleEnd,
      };
    }

    /**
     * 环形缓冲从前方裁掉 k 行后，滚动位置该落在哪。
     *
     * 视口是按 `scrollTop ÷ 行高` 定位的：前面少掉 k 行而滚动位置不动，读者正在看的
     * 那一屏就会每帧上窜 k 行（900 行/s 时肉眼可见地飞）。旧实现靠「锚点行始终是画
     * 出来的第一行」天然免疫，视口方案必须显式把位置一起往回挪。
     */
    function trimmedScrollTop(scrollTop, dropped, rowHeight = LOG_ROW_HEIGHT) {
      const rows = Number.isFinite(dropped) && dropped > 0 ? Math.floor(dropped) : 0;
      if (rows === 0) return Math.max(0, Number(scrollTop) || 0);
      const step = Number.isFinite(rowHeight) && rowHeight > 0 ? rowHeight : LOG_ROW_HEIGHT;
      return Math.max(0, (Number(scrollTop) || 0) - rows * step);
    }
    // @client-src:end


    // @client-src:lib/log-copy
    // 把浏览器的选区翻译成「模型行区间」，再按模型里的完整行文本拼出剪贴板内容。
    //
    // 视口只把看得见的几十行放进 DOM，浏览器默认复制（拖选 / Ctrl+A）只能拿到那些
    // 行——用户以为拿全了，实际静默丢掉 95% 以上。这里把选区的两端映射回模型的行号
    // （首尾两行再按字符偏移切分），复制从此不依赖「画出来的行」，也不再是静默的。
    //
    // 偏移只在「DOM 单元格文本 == 模型文本」时照抄。parsed 模式下单元格被重排过
    // （模型 `I (1234) TAG: hello world`、单元格 `(1234) TAG:  hello world`），hex 模式
    // 是字节展开——这两种情况下 DOM 偏移不能直接套到模型文本上：只有「与模型同尾的
    // 消息段」能线性对齐，其余端点一律按行边界处理（宁可多给，不静默丢字）。


    /** 取不到字符偏移时的行边界标记。 */
    const LINE_END = Number.POSITIVE_INFINITY;
    const LINE_START = 0;

    function rowIndexOf(row) {
      if (row === null || row === undefined || typeof row.getAttribute !== 'function') return null;
      const raw = row.getAttribute('data-dsl-index');
      if (raw === null || raw === '') return null;
      const value = Number(raw);
      return Number.isInteger(value) && value >= 0 ? value : null;
    }

    /** 端点所在的日志行（`data-dsl-line` 的外层 div）。 */
    function rowOf(node) {
      if (node === null || typeof node !== 'object') return null;
      const element = typeof node.closest === 'function' ? node : node.parentElement;
      if (element === null || element === undefined || typeof element.closest !== 'function') return null;
      try {
        return element.closest('[data-dsl-line]');
      } catch {
        return null;
      }
    }

    /**
     * 端点 → `{ domOffset, cellText }`（消息单元格内的偏移与它的可见文本）。
     *
     * 量不到就返回 null：没有 Range、没有消息单元格、或者这一行是 hex 视图（DOM 里是
     * 字节展开，与模型字符没有一一对应，只能整行处理）。
     */
    function measureInRow(row, node, offset) {
      if (typeof document === 'undefined' || typeof document.createRange !== 'function') return null;
      const cell = typeof row.querySelector === 'function' ? row.querySelector('[data-dsl-msg]') : null;
      if (cell === null) return null;
      if (typeof cell.getAttribute === 'function' && cell.getAttribute('data-dsl-hex') === 'true') return null;
      try {
        const range = document.createRange();
        range.setStart(cell, 0);
        range.setEnd(node, offset);
        const domOffset = range.toString().length;
        const cellText = typeof cell.textContent === 'string' ? cell.textContent : '';
        return { domOffset, cellText };
      } catch {
        return null;
      }
    }

    /**
     * DOM 偏移 → 模型偏移（同一个字符数口径）。
     *
     * 文本相同就照抄；被重排过就找「与模型同尾」的消息段——`cellText.slice(cut)` 是
     * `modelText` 的后缀时，`cut` 之后的部分线性映射到模型尾部，`cut` 之前是
     * deviceTime / tag 前缀（模型里另有位置），端点落在那里就无法确定，返回 null 让
     * 调用方按行边界处理。
     */
    function modelOffset(cellText, modelText, domOffset) {
      if (cellText === modelText) return domOffset;
      if (cellText === '' || modelText === '') return null;
      for (let cut = 0; cut < cellText.length; cut += 1) {
        const rest = cellText.slice(cut);
        if (rest === '' || !modelText.endsWith(rest)) continue;
        if (domOffset < cut) return null;
        const start = modelText.length - rest.length;
        return Math.min(modelText.length, start + (domOffset - cut));
      }
      return null;
    }

    function lineText(line) {
      if (line === null || line === undefined) return '';
      return plainText(typeof line.text === 'string' ? line.text : String(line.text ?? ''));
    }

    /**
     * 端点 → `{ offset, exact }`（模型行内偏移，以及这个偏移是否真的从 DOM 量出来）。
     *
     * 量不出来（行外、hex、重排单元格的前缀段）时按行首/行尾处理：多给不丢。
     */
    function endpointOffset(row, node, offset, lines, edge) {
      const fallback = edge === 'start' ? LINE_START : LINE_END;
      if (row === null) return { offset: fallback, exact: false };
      const index = rowIndexOf(row);
      if (index === null || lines[index] === undefined) return { offset: fallback, exact: false };
      const measured = measureInRow(row, node, offset);
      if (measured === null) return { offset: fallback, exact: false };
      const mapped = modelOffset(measured.cellText, lineText(lines[index]), measured.domOffset);
      return mapped === null ? { offset: fallback, exact: false } : { offset: mapped, exact: true };
    }

    /**
     * 选区 → `{ startIndex, startOffset, endIndex, endOffset }`（缓冲里的绝对行号）。
     *
     * 端点落在行外（`Ctrl+A` 的容器端点、拖到垫块上）就夹到缓冲两端；偏移量取不到
     * 就夹到行首/行尾。同一行内偏移前后颠倒（反向选择、重排过的单元格）取两端包住
     * 的区间。
     *
     * 选区整段在日志之外（比如聊天区里的选择）返回 null，交回浏览器默认行为。
     */
    function copyRangeFromSelection(selection, container, lines) {
      if (selection === null || typeof selection !== 'object') return null;
      if (!(selection.rangeCount > 0) || typeof selection.getRangeAt !== 'function') return null;
      if (selection.isCollapsed === true) return null;
      if (!Array.isArray(lines) || lines.length === 0) return null;
      const range = selection.getRangeAt(0);
      if (range === null || typeof range !== 'object' || range.collapsed === true) return null;
      const startRow = rowOf(range.startContainer);
      const endRow = rowOf(range.endContainer);
      const coversContainer = typeof selection.containsNode === 'function'
        && container !== null && container !== undefined
        && selection.containsNode(container, true);
      if (startRow === null && endRow === null && !coversContainer) return null;
      const startIndex = startRow === null ? 0 : rowIndexOf(startRow);
      const endIndex = endRow === null ? lines.length - 1 : rowIndexOf(endRow);
      if (startIndex === null || endIndex === null) return null;
      if (startIndex > endIndex || endIndex >= lines.length) return null;
      let startOffset = endpointOffset(startRow, range.startContainer, range.startOffset, lines, 'start');
      let endOffset = endpointOffset(endRow, range.endContainer, range.endOffset, lines, 'end');
      // 同一行、两端都真量到同一个位置：这是空选区，不接管（绝不拿空串冲掉剪贴板）。
      if (startIndex === endIndex && startOffset.exact && endOffset.exact
        && startOffset.offset === endOffset.offset) return null;
      if (startIndex === endIndex && startOffset.offset > endOffset.offset) {
        // 反向选择 / 重排后的单元格：偏移可能前后颠倒，取包住两端的那段。
        const low = Math.min(startOffset.offset, endOffset.offset);
        endOffset = { offset: Math.max(startOffset.offset, endOffset.offset), exact: false };
        startOffset = { offset: low, exact: false };
      }
      return {
        startIndex,
        startOffset: startOffset.offset,
        endIndex,
        endOffset: endOffset.offset,
        whole: startRow === null && endRow === null,
      };
    }

    /**
     * 行区间 → 剪贴板文本（模型全文，首尾按偏移切）。行号越界或结果为空返回 null：
     * 交回浏览器默认行为，也绝不用空串覆盖用户原有剪贴板。
     */
    function buildLogCopyText(lines, range) {
      if (!Array.isArray(lines) || range === null || typeof range !== 'object') return null;
      const { startIndex, endIndex } = range;
      if (!Number.isInteger(startIndex) || !Number.isInteger(endIndex)) return null;
      if (startIndex < 0 || endIndex < startIndex || endIndex >= lines.length) return null;
      const endOffset = Number.isFinite(range.endOffset) ? range.endOffset : LINE_END;
      const startOffset = Number.isFinite(range.startOffset) ? range.startOffset : 0;
      let text;
      if (startIndex === endIndex) {
        text = lineText(lines[startIndex]).slice(startOffset, endOffset);
      } else {
        const parts = [lineText(lines[startIndex]).slice(startOffset)];
        for (let index = startIndex + 1; index < endIndex; index += 1) parts.push(lineText(lines[index]));
        parts.push(lineText(lines[endIndex]).slice(0, endOffset));
        text = parts.join('\n');
      }
      return text === '' ? null : text;
    }

    /** 选区 → 完整文本（一次搞定；拿不到范围或结果为空时返回 null）。 */
    function logSelectionText(selection, container, lines) {
      if (!Array.isArray(lines) || lines.length === 0) return null;
      const range = copyRangeFromSelection(selection, container, lines);
      if (range === null) return null;
      return buildLogCopyText(lines, range);
    }
    // @client-src:end


    // @client-src:lib/settings-helpers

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

    function defaultSshDraftStorage() {
          try {
            if (typeof window === 'undefined') return null;
            return window.sessionStorage ?? window.localStorage ?? null;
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
            case 'showTimestamps':
            case 'showLevel':
              return typeof value === 'boolean' ? null : 'must be a boolean';
            case 'scopeLevel':
              return value === 'global' || value === 'project' || value === 'session'
                ? null
                : "must be 'global', 'project' or 'session'";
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
            case 'logRetentionDays':
              // 0 是合法的「不按天删」，负数在 Host 侧同样表示不删，所以这里允许负数；
              // 上限十年只是挡笔误，与 logs/prune 的校验一致。
              return Number.isInteger(value) && Math.abs(value) <= 36500
                ? null
                : 'must be an integer within ±36500 (0 disables pruning)';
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
    // @client-src:end

    /** Pure persisted settings store; injectable storage keeps it testable. */
    // @client-src:model/serial-log-settings-store

    /**
     * 设置的来源，和「值」一样重要。
     *
     * `missing`（键不存在）与「键存在且值恰好等于默认值」是两件事：前者是用户没表态，
     * 后者是用户明确选了那个值。保留天数就是靠这一条区分「跟随 Host」与「用户设 3 天」。
     */
    const SETTING_SOURCES = Object.freeze(['user', 'missing', 'invalid', 'unavailable']);

    class SerialLogSettingsStore {
          #storage;
          #settings = SETTINGS_DEFAULTS;
          #errors = EMPTY_LINES;
          /** `{ [key]: 'user' | 'missing' | 'invalid' | 'unavailable' }`。 */
          #sources = Object.freeze({});
          /** 用户显式写过（且合法）的键：只有这些才落盘，缺失键才能一直保持「缺失」。 */
          #explicit = new Set();

          constructor(storage = defaultSettingsStorage()) {
            this.#storage = storage ?? null;
          }

          get = () => this.#settings;

          getSettings = () => this.#settings;

          getErrors = () => this.#errors;

          /** 每个键的来源；保留天数用它区分「用户设了 3」与「用户没设」。 */
          getSources = () => this.#sources;

          hasExplicit = key => this.#explicit.has(key);

          get errors() {
            return this.#errors;
          }

          loadSettings = () => this.load();

          #commit(settings, errors, sources = null, explicit = null) {
            const value = { ...settings };
            Object.defineProperty(value, 'errors', {
              value: Object.freeze([...errors]),
              enumerable: false,
              configurable: false,
            });
            this.#settings = Object.freeze(value);
            this.#errors = Object.freeze([...errors]);
            if (sources !== null) this.#sources = Object.freeze({ ...sources });
            if (explicit !== null) this.#explicit = new Set(explicit);
            return this.#settings;
          }

          /** 所有键先按 `missing` 起步；读不到 store 时整批 `unavailable`。 */
          static #sourcesFor(state) {
            const sources = {};
            for (const key of SETTINGS_KEYS) sources[key] = state;
            return sources;
          }

          load = () => {
            const defaults = { ...SETTINGS_DEFAULTS };
            const errors = [];
            const storage = this.#storage;
            if (storage === null || typeof storage.getItem !== 'function') {
              // 没有 storage：不是「用户设了默认值」，而是根本没有用户设置。
              return this.#commit(defaults, errors, SerialLogSettingsStore.#sourcesFor('unavailable'), []);
            }

            let raw;
            try {
              raw = storage.getItem(SETTINGS_STORAGE_KEY);
            } catch (error) {
              errors.push(settingsFieldError('storage', errorMessage(error)));
              return this.#commit(defaults, errors, SerialLogSettingsStore.#sourcesFor('unavailable'), []);
            }
            if (raw === null || raw === undefined || raw === '') {
              // 键不存在 / storage 被清空：明确是 missing，不是默认值。
              return this.#commit(defaults, errors, SerialLogSettingsStore.#sourcesFor('missing'), []);
            }

            let parsed;
            try {
              parsed = JSON.parse(raw);
            } catch (error) {
              errors.push(settingsFieldError('root', `stored JSON could not be parsed: ${errorMessage(error)}`));
              return this.#commit(defaults, errors, SerialLogSettingsStore.#sourcesFor('unavailable'), []);
            }
            if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
              errors.push(settingsFieldError('root', 'stored settings must be a JSON object'));
              return this.#commit(defaults, errors, SerialLogSettingsStore.#sourcesFor('unavailable'), []);
            }

            const next = { ...SETTINGS_DEFAULTS };
            const sources = SerialLogSettingsStore.#sourcesFor('missing');
            const explicit = [];
            for (const key of SETTINGS_KEYS) {
              if (!Object.prototype.hasOwnProperty.call(parsed, key)) continue;
              const value = parsed[key];
              // 保留天数写 `null` 是界面「清空 = 未设置」的落盘形态，不是非法值。
              if (key === 'logRetentionDays' && (value === null || value === '')) continue;
              const reason = settingsFieldErrorReason(key, value);
              if (reason !== null) {
                sources[key] = 'invalid';
                errors.push(settingsFieldError(key, reason, value));
                continue;
              }
              next[key] = normalizeSettingsValue(key, value);
              sources[key] = 'user';
              explicit.push(key);
            }
            return this.#commit(next, errors, sources, explicit);
          };

          save = (patch) => {
            if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) {
              return settingsFailure('serialLog/settings-invalid', 'settings patch must be an object');
            }
            const next = { ...this.#settings };
            const errors = [];
            const sources = { ...this.#sources };
            const explicit = new Set(this.#explicit);
            for (const key of SETTINGS_KEYS) {
              if (!Object.prototype.hasOwnProperty.call(patch, key)) continue;
              const value = patch[key];
              if (key === 'logRetentionDays' && (value === null || value === '')) {
                // 清空保留天数 = 回到「未设置，跟随 Host」：从落盘对象里删掉这个键。
                // 0 是「不按天删」这条真实语义，绝不能被空输入误触发（与旧行为一致）。
                next[key] = SETTINGS_DEFAULTS[key];
                sources[key] = 'missing';
                explicit.delete(key);
                continue;
              }
              const reason = settingsFieldErrorReason(key, value);
              if (reason !== null) {
                errors.push(settingsFieldError(key, reason, value));
                continue;
              }
              next[key] = normalizeSettingsValue(key, value);
              sources[key] = 'user';
              explicit.add(key);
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
            // 只落「用户显式设过」的键：否则一次无关的保存会把默认值写成用户设置，
            // 「未设置 → 跟随 Host」就永远回不去了。
            const payload = {};
            for (const key of SETTINGS_KEYS) {
              if (explicit.has(key)) payload[key] = next[key];
            }
            try {
              storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(payload));
            } catch (error) {
              return settingsFailure('serialLog/settings-write-failed', errorMessage(error));
            }
            this.#commit(next, [], sources, [...explicit]);
            return { ok: true, value: this.#settings };
          };

          saveSettings = (patch) => this.save(patch);
        }
    // @client-src:end

    SerialLogSettingsStore.KEY = SETTINGS_STORAGE_KEY;
    SerialLogSettingsStore.STORAGE_KEY = SETTINGS_STORAGE_KEY;
    SerialLogSettingsStore.DEFAULTS = SETTINGS_DEFAULTS;
    SerialLogSettingsStore.DEFAULT_SETTINGS = SETTINGS_DEFAULTS;

    // @client-src:model/serial-log-deleted-ledger

    /**
     * 删除台账：`{ [directoryName]: { reason, bytes, sessionId, at } }`。
     *
     * 存在的唯一理由：文件被删之后，Host 只能说「这个目录没有了」，**说不出为什么**。
     * 保留期到期、容量淘汰、崩溃残留清理在磁盘上留下的痕迹一模一样。而「无文件」
     * （会话确实没产生内容）和「已删除」在界面上必须能区分——这条判据只有台账能给，
     * 所以它必须落盘：刷新页面或新开窗口之后仍然能说清原因。
     *
     * 存 localStorage 而不是让 Host 记：Host 的 prune 返回里已经有 `deleted/evicted/
     * crashed` 三个数，但它记不住「哪个目录因为哪个原因消失」，那是每个客户端视角的事。
     * 台账只存事实（谁、为什么、多大、什么时候），不存任何日志内容。
     */
    const DELETED_LEDGER_STORAGE_KEY = 'dsh.serial-log.deleted-log-ledger.v1';

    /** 台账最多留多少条：够覆盖一个项目的保留期窗口，再多的旧记录没人看。 */
    const DELETED_LEDGER_LIMIT = 500;

    class SerialLogDeletedLedger {
      #storage;
      #entries = {};

      constructor(storage = defaultSettingsStorage()) {
        this.#storage = storage ?? null;
        this.load();
      }

      load = () => {
        const storage = this.#storage;
        if (storage === null || typeof storage.getItem !== 'function') {
          this.#entries = {};
          return this.#entries;
        }
        let raw;
        try {
          raw = storage.getItem(DELETED_LEDGER_STORAGE_KEY);
        } catch {
          this.#entries = {};
          return this.#entries;
        }
        if (typeof raw !== 'string' || raw === '') {
          this.#entries = {};
          return this.#entries;
        }
        try {
          const parsed = JSON.parse(raw);
          this.#entries = parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
        } catch {
          // 台账坏了不能影响面板：当成空台账，界面会如实显示「无记录」。
          this.#entries = {};
        }
        return this.#entries;
      };

      /** 已记录的删除（只读副本）。 */
      list = () => ({ ...this.#entries });

      get = (directoryName) => (typeof directoryName === 'string' ? this.#entries[directoryName] ?? null : null);

      /**
       * 记一批删除。同名目录**后写覆盖前写**：同一个目录名被复用又删掉时，最近那次
       * 的原因才是对的。
       *
       * `batch` 形如「目录名 → { reason, bytes, sessionId, at }」的普通对象。
       */
      record = (batch) => {
        if (batch === null || typeof batch !== 'object') return this.#entries;
        let changed = false;
        for (const [name, entry] of Object.entries(batch)) {
          if (typeof name !== 'string' || name === '' || entry === null || typeof entry !== 'object') continue;
          this.#entries[name] = {
            reason: typeof entry.reason === 'string' ? entry.reason : 'unknown',
            bytes: Number.isFinite(entry.bytes) ? entry.bytes : 0,
            sessionId: typeof entry.sessionId === 'string' ? entry.sessionId : '',
            at: Number.isFinite(entry.at) ? entry.at : Date.now(),
          };
          changed = true;
        }
        if (changed) this.#pruneAndPersist();
        return this.#entries;
      };

      remove = (directoryName) => {
        if (typeof directoryName !== 'string' || this.#entries[directoryName] === undefined) return false;
        delete this.#entries[directoryName];
        this.#pruneAndPersist();
        return true;
      };

      clear = () => {
        this.#entries = {};
        this.#persist();
      };

      #pruneAndPersist() {
        const names = Object.keys(this.#entries);
        if (names.length > DELETED_LEDGER_LIMIT) {
          // 留最近的：`at` 越大越新。
          names
            .sort((left, right) => (this.#entries[right].at ?? 0) - (this.#entries[left].at ?? 0))
            .slice(DELETED_LEDGER_LIMIT)
            .forEach((name) => { delete this.#entries[name]; });
        }
        this.#persist();
      }

      #persist() {
        const storage = this.#storage;
        if (storage === null || typeof storage.setItem !== 'function') return;
        try {
          storage.setItem(DELETED_LEDGER_STORAGE_KEY, JSON.stringify(this.#entries));
        } catch {
          // 台账写不进去只是下次分不清原因，绝不能让面板崩掉。
        }
      }
    }
    // @client-src:end
    // @client-src:model/serial-log-history-store

    function normalizeHistoryEntry(value) {
          if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
          const key = textValue(value.key);
          if (key === '') return null;
          const transport = value.transport === 'ssh' ? 'ssh' : 'serial';
          const origin = value.origin === 'ai' ? 'ai' : (value.origin === 'human' ? 'human' : 'unknown');
          const entry = {
            key,
            transport,
            origin,
            label: textValue(value.label),
            name: textValue(value.name),
            deviceLabel: textValue(value.deviceLabel),
            dshSessionId: textValue(value.dshSessionId),
            projectKey: textValue(value.projectKey),
            lastSessionId: textValue(value.lastSessionId),
            createdAt: Number.isFinite(value.createdAt) ? value.createdAt : null,
            lastUsedAt: Number.isFinite(value.lastUsedAt) ? value.lastUsedAt : null,
            archivedAt: Number.isFinite(value.archivedAt) ? value.archivedAt : null,
            lines: Array.isArray(value.lines)
              ? value.lines
                .filter(line => line !== null && typeof line === 'object' && typeof line.text === 'string')
                .slice(-100)
                .map(line => Object.freeze({
                  text: line.text.slice(0, 512),
                  hostTime: Number.isFinite(line.hostTime) ? line.hostTime : null,
                  source: typeof line.source === 'string' ? line.source : null,
                  kind: typeof line.kind === 'string' ? line.kind : null,
                }))
              : [],
          };
          if (transport === 'ssh') {
            entry.host = textValue(value.host);
            entry.user = textValue(value.user);
            entry.port = Number.isInteger(value.port) ? value.port : 22;
            entry.identityFile = textValue(value.identityFile);
            entry.profileId = textValue(value.profileId);
            entry.authMode = value.authMode === 'external'
              ? 'external'
              : (value.authMode === 'managed' || entry.profileId !== '' ? 'managed' : 'legacy');
            entry.terminal = value.terminal === true;
          } else {
            entry.path = textValue(value.path);
            entry.stableId = textValue(value.stableId);
            entry.baudRate = Number.isInteger(value.baudRate) && value.baudRate > 0 ? value.baudRate : DEFAULT_BAUD_RATE;
            entry.kind = value.kind === 'native' || value.kind === 'bridge' ? value.kind : 'unknown';
            entry.presencePolicy = value.presencePolicy === 'intermittent' ? 'intermittent' : 'strict';
            entry.dataBits = [5, 6, 7, 8].includes(value.dataBits) ? value.dataBits : 8;
            entry.parity = value.parity === 'even' || value.parity === 'odd' ? value.parity : 'none';
            entry.stopBits = value.stopBits === 2 ? 2 : 1;
            entry.flow = value.flow === 'rtscts' ? 'rtscts' : 'none';
            entry.rts = value.rts === true;
            entry.dtr = value.dtr === true;
            entry.autoReconnect = value.autoReconnect === true;
          }
          return Object.freeze(entry);
        }

    class SerialLogHistoryStore {
          #storage;
          #entries = [];

          constructor(storage = defaultSettingsStorage()) {
            this.#storage = storage ?? null;
            this.load();
          }

          load = () => {
            const storage = this.#storage;
            if (storage === null || typeof storage.getItem !== 'function') {
              this.#entries = [];
              return this.#entries;
            }
            let raw;
            try {
              raw = storage.getItem(SESSION_HISTORY_STORAGE_KEY);
            } catch {
              this.#entries = [];
              return this.#entries;
            }
            if (raw === null || raw === undefined || raw === '') {
              this.#entries = [];
              return this.#entries;
            }
            try {
              const parsed = JSON.parse(raw);
              const list = Array.isArray(parsed) ? parsed : [];
              this.#entries = list.map(normalizeHistoryEntry).filter(Boolean).slice(0, SESSION_HISTORY_LIMIT);
            } catch {
              this.#entries = [];
            }
            return this.#entries;
          };

          list = () => this.#entries.slice();

          remember = (value) => {
            const entry = normalizeHistoryEntry(value);
            if (entry === null) return null;
            const next = [entry, ...this.#entries.filter(item => item.key !== entry.key)]
              .slice(0, SESSION_HISTORY_LIMIT);
            this.#entries = next;
            this.#persist();
            return entry;
          };

          clear = () => {
            this.#entries = [];
            this.#persist();
          };

          remove = (key) => {
            if (typeof key !== 'string' || key === '') return false;
            const next = this.#entries.filter((entry) => entry.key !== key);
            if (next.length === this.#entries.length) return false;
            this.#entries = next;
            this.#persist();
            return true;
          };

          markArchived = (key, at = Date.now()) => {
            if (typeof key !== 'string' || key === '') return null;
            let changed = false;
            this.#entries = this.#entries.map((entry) => {
              if (entry.key !== key) return entry;
              changed = true;
              return Object.freeze({ ...entry, archivedAt: Number.isFinite(at) ? at : Date.now() });
            });
            if (changed) this.#persist();
            return this.#entries.find(entry => entry.key === key) ?? null;
          };

          #persist() {
            const storage = this.#storage;
            if (storage === null || typeof storage.setItem !== 'function') return;
            try {
              storage.setItem(SESSION_HISTORY_STORAGE_KEY, JSON.stringify(this.#entries));
            } catch {
              // History is best-effort; a full localStorage must not break the panel.
            }
          }
        }
    // @client-src:end

    // @client-src:model/serial-log-device-store
    // Persistent device list, separate from session history.
    //
    // A device is something you connect to (a COM port identity or an SSH
    // endpoint). A history record is one session's log. They used to share a single
    // store — 设备管理 was derived from history — so deleting a history row also
    // forgot the device. They are different lifetimes: forgetting a past session
    // must not make the device disappear from 设备管理.

    /**
     * A device record: the fields needed to show the row and reconnect to it.
     *
     * Deliberately no `lines`, `archivedAt` or `lastSessionId` — those belong to a
     * session, not to the device.
     */
    function normalizeDeviceEntry(value) {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
      const key = textValue(value.key);
      if (key === '') return null;
      const transport = value.transport === 'ssh' ? 'ssh' : 'serial';
      const entry = {
        key,
        transport,
        label: textValue(value.label),
        name: textValue(value.name),
        deviceLabel: textValue(value.deviceLabel),
        projectKey: textValue(value.projectKey),
        dshSessionId: textValue(value.dshSessionId),
        createdAt: Number.isFinite(value.createdAt) ? value.createdAt : null,
        lastUsedAt: Number.isFinite(value.lastUsedAt) ? value.lastUsedAt : null,
      };
      if (transport === 'ssh') {
        entry.host = textValue(value.host);
        entry.user = textValue(value.user);
        entry.port = Number.isInteger(value.port) ? value.port : 22;
        entry.identityFile = textValue(value.identityFile);
        entry.profileId = textValue(value.profileId);
        entry.authMode = value.authMode === 'external'
          ? 'external'
          : (value.authMode === 'managed' || entry.profileId !== '' ? 'managed' : 'legacy');
        entry.terminal = value.terminal === true;
      } else {
        entry.path = textValue(value.path);
        entry.stableId = textValue(value.stableId);
        entry.baudRate = Number.isInteger(value.baudRate) && value.baudRate > 0 ? value.baudRate : DEFAULT_BAUD_RATE;
        entry.kind = value.kind === 'native' || value.kind === 'bridge' ? value.kind : 'unknown';
        entry.presencePolicy = value.presencePolicy === 'intermittent' ? 'intermittent' : 'strict';
        entry.dataBits = [5, 6, 7, 8].includes(value.dataBits) ? value.dataBits : 8;
        entry.parity = value.parity === 'even' || value.parity === 'odd' ? value.parity : 'none';
        entry.stopBits = value.stopBits === 2 ? 2 : 1;
        entry.flow = value.flow === 'rtscts' ? 'rtscts' : 'none';
        entry.rts = value.rts === true;
        entry.dtr = value.dtr === true;
        entry.autoReconnect = value.autoReconnect === true;
      }
      return Object.freeze(entry);
    }

    class SerialLogDeviceStore {
      #storage;
      #entries = [];
      #initialized = false;

      constructor(storage = defaultSettingsStorage()) {
        this.#storage = storage ?? null;
        this.load();
      }

      load = () => {
        const storage = this.#storage;
        if (storage === null || typeof storage.getItem !== 'function') {
          this.#entries = [];
          this.#initialized = false;
          return this.#entries;
        }
        let raw;
        try {
          raw = storage.getItem(DEVICE_STORAGE_KEY);
        } catch {
          this.#entries = [];
          this.#initialized = false;
          return this.#entries;
        }
        // "Never written" and "written empty" are different: the first is a fresh
        // install that may seed from history, the second is a user who deleted
        // every device and must stay empty.
        this.#initialized = raw !== null && raw !== undefined;
        if (raw === null || raw === undefined || raw === '') {
          this.#entries = [];
          return this.#entries;
        }
        try {
          const parsed = JSON.parse(raw);
          const list = Array.isArray(parsed) ? parsed : [];
          this.#entries = list.map(normalizeDeviceEntry).filter(Boolean).slice(0, DEVICE_STORE_LIMIT);
        } catch {
          this.#entries = [];
        }
        return this.#entries;
      };

      list = () => this.#entries.slice();

      isInitialized = () => this.#initialized;

      remember = (value) => {
        const entry = normalizeDeviceEntry(value);
        if (entry === null) return null;
        const next = [entry, ...this.#entries.filter(item => item.key !== entry.key)]
          .slice(0, DEVICE_STORE_LIMIT);
        this.#entries = next;
        this.#persist();
        return entry;
      };

      remove = (key) => {
        if (typeof key !== 'string' || key === '') return false;
        const next = this.#entries.filter((entry) => entry.key !== key);
        if (next.length === this.#entries.length) return false;
        this.#entries = next;
        this.#persist();
        return true;
      };

      clear = () => {
        this.#entries = [];
        this.#persist();
      };

      #persist() {
        this.#initialized = true;
        const storage = this.#storage;
        if (storage === null || typeof storage.setItem !== 'function') return;
        try {
          storage.setItem(DEVICE_STORAGE_KEY, JSON.stringify(this.#entries));
        } catch {
          // The device list is best-effort; a full localStorage must not break the panel.
        }
      }
    }
    // @client-src:end

    /** Persisted recent-session list, scoped by origin/session/project metadata. */
    SerialLogHistoryStore.KEY = SESSION_HISTORY_STORAGE_KEY;
    SerialLogHistoryStore.LIMIT = SESSION_HISTORY_LIMIT;

    /** Pure port-list state store; the panel owns one instance. */
    // @client-src:model/port-list-model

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
    // @client-src:end


    // @client-src:lib/model-normalizers

    const PRESENCE_POLICIES = Object.freeze(['strict', 'intermittent']);

    const PRESENCE_STATES = Object.freeze(['waiting-device', 'ambiguous']);
    const PRESENCE_STATE_SET = new Set(PRESENCE_STATES);

    const ABSENCE_TIMEOUT_CHOICES_MS = Object.freeze([0, 300000, 1800000]);
    const PRESENCE_RESTORED_BADGE_MS = 120000;



    const DEFAULT_CHARSET = 'UTF-8';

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

    function normalizeOrigin(value) {
      return value === 'ai' ? 'ai' : (value === 'human' ? 'human' : 'unknown');
    }

    /**
     * Normalize the Host terminal input ownership snapshot for the human
     * status bar. `owner` is `human` / `agent` / null; `waiting` lists queued
     * agent operations. Unknown fields are dropped so a newer Host cannot
     * leak arbitrary data into the UI model.
     */
    function normalizeTerminalInputState(value) {
      if (value === null || typeof value !== 'object') return null;
      const owner = value.owner === 'human' || value.owner === 'agent' ? value.owner : null;
      const rawActive = value.active !== null && typeof value.active === 'object' ? value.active : null;
      const active = rawActive !== null && (rawActive.actor === 'human' || rawActive.actor === 'agent')
        ? Object.freeze({
          actor: rawActive.actor,
          operation: textValue(rawActive.operation),
          kind: textValue(rawActive.kind),
          label: textValue(rawActive.label),
          since: Number.isFinite(rawActive.since) ? rawActive.since : null,
        })
        : null;
      const waiting = Array.isArray(value.waiting)
        ? value.waiting
          .filter(item => item !== null && typeof item === 'object')
          .slice(0, 100)
          .map(item => Object.freeze({
            actor: 'agent',
            operation: textValue(item.operation),
            kind: textValue(item.kind),
            label: textValue(item.label),
            since: Number.isFinite(item.since) ? item.since : null,
          }))
        : [];
      return Object.freeze({
        owner,
        humanActive: value.humanActive === true,
        active,
        waiting,
        queueLength: Number.isInteger(value.queueLength) && value.queueLength >= 0
          ? value.queueLength
          : waiting.length,
      });
    }

    /**
     * Normalize one input-attribution event. Human text is absent by design;
     * agent commands carry the Host-redacted audit text.
     */
    function normalizeTerminalInputEvent(value) {
      if (value === null || typeof value !== 'object') return null;
      const actor = value.actor === 'agent' ? 'agent' : (value.actor === 'human' ? 'human' : null);
      if (actor === null) return null;
      const event = {
        actor,
        kind: textValue(value.kind) || 'input',
        bytes: Number.isInteger(value.bytes) && value.bytes >= 0 ? value.bytes : 0,
        text: textValue(value.text).slice(0, 240),
        at: Number.isFinite(value.at) ? value.at : null,
      };
      if (typeof value.inputText === 'string' && value.inputText.length > 0) {
        event.inputText = textValue(value.inputText).slice(0, 240);
      }
      if (Array.isArray(value.keys)) {
        const keys = value.keys.filter(key => typeof key === 'string').slice(0, 32);
        if (keys.length > 0) event.keys = Object.freeze(keys);
      }
      return Object.freeze(event);
    }

    const TERMINAL_SESSION_STATS_FIELDS = Object.freeze([
      'totalBytes',
      'totalChunks',
      'totalLines',
      'currentBufferLines',
      'currentBufferBytes',
      'droppedLines',
      'replayBytes',
      'replayChunks',
      'replayMaxBytes',
      'replayMaxChunks',
      'droppedReplayBytes',
      'droppedReplayChunks',
      'droppedLiveBytes',
      'droppedLiveFrames',
    ]);
    const TERMINAL_CONNECTION_STATS_FIELDS = Object.freeze([
      'bufferedAmount',
      'droppedOutputFrames',
      'droppedOutputBytes',
      'sentOutputFrames',
      'sentOutputBytes',
    ]);

    /**
     * Normalize bounded-buffer/backpressure counters for the terminal model.
     * `connectionValue` is used for the per-WebSocket counters carried in a
     * `stats` control frame; session counters stay under the same flat object
     * so the UI has one stable read model.
     */
    function normalizeTerminalStats(value, connectionValue) {
      const source = value !== null && typeof value === 'object' ? value : null;
      const connection = connectionValue !== null && typeof connectionValue === 'object'
        ? connectionValue
        : source?.connection !== null && typeof source?.connection === 'object'
          ? source.connection
          : source;
      if (source === null && connection === null) return null;
      const stats = {};
      for (const key of TERMINAL_SESSION_STATS_FIELDS) {
        const number = Number(source?.[key]);
        if (Number.isFinite(number) && number >= 0) stats[key] = Math.trunc(number);
      }
      for (const key of TERMINAL_CONNECTION_STATS_FIELDS) {
        const number = Number(connection?.[key]);
        if (Number.isFinite(number) && number >= 0) stats[key] = Math.trunc(number);
      }
      return Object.keys(stats).length > 0 ? Object.freeze(stats) : null;
    }

    const SSH_KEY_STATUS = new Set(['managed', 'external', 'needs-reauthorization']);

    /** Normalize one Host profile row; never accepts key material. */
    function normalizeSshProfile(value) {
      if (value === null || typeof value !== 'object') return null;
      const id = textValue(value.id);
      if (id === '') return null;
      const host = textValue(value.host);
      const user = textValue(value.user);
      if (host === '' || user === '') return null;
      const authMode = value.authMode === 'external' ? 'external' : 'managed';
      const keyStatus = SSH_KEY_STATUS.has(value.keyStatus)
        ? value.keyStatus
        : (authMode === 'external' ? 'external' : 'needs-reauthorization');
      return Object.freeze({
        id,
        alias: textValue(value.alias) || `${user}@${host}`,
        host,
        user,
        port: Number.isInteger(value.port) && value.port >= 1 && value.port <= 65535 ? value.port : 22,
        authMode,
        keyId: textValue(value.keyId),
        identityFile: textValue(value.identityFile),
        keyState: value.keyState === 'key-missing' ? 'key-missing' : textValue(value.keyState) || 'ready',
        keyStatus,
        keyFingerprint: textValue(value.keyFingerprint),
        hostKeyFingerprint: textValue(value.hostKeyFingerprint),
        hostKeyPolicy: value.hostKeyPolicy === 'strict' ? 'strict' : 'dev-auto',
        lastConnectedAt: Number.isFinite(value.lastConnectedAt) ? value.lastConnectedAt : null,
      });
    }

    /** Normalize one non-blocking host-key change event. */
    function normalizeHostKeyChange(value) {
      if (value === null || typeof value !== 'object') return null;
      if (value.type !== 'ssh/host-key-auto-updated') return null;
      if (typeof value.oldFingerprint !== 'string' || typeof value.newFingerprint !== 'string') return null;
      return Object.freeze({
        id: textValue(value.id),
        type: 'ssh/host-key-auto-updated',
        result: 'auto-accepted',
        host: textValue(value.host),
        port: Number.isInteger(value.port) ? value.port : 22,
        oldFingerprint: value.oldFingerprint,
        newFingerprint: value.newFingerprint,
        at: Number.isFinite(value.at) ? value.at : null,
        profileId: textValue(value.profileId),
        projectKey: textValue(value.projectKey),
        sessionId: textValue(value.sessionId),
      });
    }

    function sshKeyStatusLabelKey(status) {
      if (status === 'managed') return 'sshManagedKey';
      if (status === 'external') return 'sshExternalKey';
      if (status === 'needs-reauthorization') return 'sshNeedsReauthorization';
      return 'sshNoIdentity';
    }

    function normalizeSessionInfo(value) {
      if (value === null || typeof value !== 'object') return null;
      const id = textValue(value.id);
      if (id === '') return null;
      const origin = normalizeOrigin(value.origin);
      const dshSessionId = textValue(value.dshSessionId);
      const projectKey = textValue(value.projectKey);
      const createdAt = Number.isFinite(value.createdAt) ? value.createdAt : null;
      if (value.transport === 'ssh') {
        const host = textValue(value.host);
        const user = textValue(value.user);
        if (host === '' || user === '') return null;
        const port = Number.isInteger(value.port) && value.port >= 1 && value.port <= 65535
          ? value.port
          : 22;
        const error = value.error !== null && typeof value.error === 'object'
          ? normalizeError(value.error, 'ssh/connection-failed')
          : null;
        return Object.freeze({
          transport: 'ssh',
          id,
          name: textValue(value.name),
          host,
          user,
          port,
          label: textValue(value.label) || `${user}@${host}`,
          identityFile: textValue(value.identityFile),
          profileId: textValue(value.profileId),
          terminal: value.terminal === true,
          cols: Number.isInteger(value.cols) && value.cols > 0 ? value.cols : SSH_TERMINAL_DEFAULT_COLS,
          rows: Number.isInteger(value.rows) && value.rows > 0 ? value.rows : SSH_TERMINAL_DEFAULT_ROWS,
          input: normalizeTerminalInputState(value.input),
          origin,
          dshSessionId,
          projectKey,
          createdAt,
          state: normalizeSessionState(value.state),
          error,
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
        origin,
        dshSessionId,
        projectKey,
        createdAt,
      });
    }

    function sessionInfoOf(record) {
      if (record === null || record === undefined) return null;
      if (record.transport === 'ssh') {
        return Object.freeze({
          transport: 'ssh',
          id: record.id,
          name: record.name ?? '',
          host: record.host,
          user: record.user,
          port: record.port,
          label: record.label,
          terminal: record.terminal === true,
          cols: record.cols,
          rows: record.rows,
          profileId: record.profileId ?? '',
          input: record.input ?? null,
          origin: record.origin ?? 'unknown',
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
    // @client-src:end


    /** Multi-session serial workbench store; every pane owns its own view state. */
    // @client-src:model/card-layout-state
    /**
     * Which workbench card is expanded, and whether the user has ever chosen.
     *
     * This is a value object rather than a store: it has no subscription and no
     * snapshot of its own, because every reader already runs inside a
     * `SerialLogModel` publish cycle. It exists so that state which several
     * domains write — the session list, the SSH login form, the history browser —
     * has one owner instead of living as two private fields on the workbench.
     *
     * `touched` separates "the user picked a card" from "nobody has chosen yet":
     * automatic selection may move `expandedId` only while `touched` is false, and
     * once the user collapses everything the default must not come back.
     */
    class CardLayoutState {
      #expandedId = null;
      #touched = false;

      get expandedId() {
        return this.#expandedId;
      }

      get touched() {
        return this.#touched;
      }

      set expandedId(value) {
        this.#expandedId = typeof value === 'string' && value !== '' ? value : null;
      }

      set touched(value) {
        this.#touched = value === true;
      }

      /** Expand a card because something asked for it (a link, a button, a reply). */
      requestExpand(cardId) {
        this.expandedId = cardId;
        this.#touched = true;
      }

      /** Expand only if the user has never picked a card. */
      requestDefault(cardId) {
        if (this.#touched) return false;
        this.expandedId = cardId;
        return true;
      }

      /** Replace the expanded card when the named card goes away. */
      releaseIfExpanded(cardId, fallback = null) {
        if (this.#expandedId !== cardId) return false;
        this.expandedId = fallback;
        this.#touched = this.#expandedId !== null;
        return true;
      }

      isExpanded(cardId) {
        return this.#expandedId === cardId;
      }
    }
    // @client-src:end
    // @client-src:model/ssh-profile-model

    const EMPTY_PROFILE_SNAPSHOT = Object.freeze({
      sshProfiles: Object.freeze([]),
      sshProfilesStatus: 'idle',
      sshProfilesError: null,
      sshHostKeyChanges: Object.freeze([]),
      sshHostKeyNotice: null,
    });

    /**
     * The SSH profile catalogue: the managed-key profiles the Agent can connect
     * with, plus the host-key changes the verifier reported.
     *
     * It owns its own snapshot and subscription so the workbench panel can read it
     * independently of `SerialLogModel`. The login *form* stays in
     * `SerialLogModel`: creating a session also moves the card layout, and that is
     * the workbench's state, not this catalogue's.
     */
    class SshProfileModel {
      #list;
      #repair;
      #rotate;
      #update;
      #remove;
      #projectKey = null;
      #now;
      #disposed = false;
      #listeners = new Set();
      #profiles = [];
      #status = 'idle';
      #error = null;
      #request = null;
      #hostKeyChanges = [];
      #hostKeyNotice = null;

      constructor({
        list = null,
        repair = null,
        rotate = null,
        update = null,
        remove = null,
        projectKey = null,
        now = Date.now,
      } = {}) {
        for (const [name, fn] of [['list', list], ['repair', repair], ['rotate', rotate], ['update', update], ['remove', remove]]) {
          if (fn !== null && typeof fn !== 'function') throw new TypeError(`SshProfileModel ${name} must be a function`);
        }
        this.#list = list;
        this.#repair = repair;
        this.#rotate = rotate;
        this.#update = update;
        this.#remove = remove;
        this.#projectKey = typeof projectKey === 'string' && projectKey.trim() !== '' ? projectKey.trim() : null;
        this.#now = typeof now === 'function' ? now : Date.now;
      }

      get disposed() {
        return this.#disposed;
      }

      /** True when the Host gave us a way to list profiles at all. */
      get canList() {
        return this.#list !== null;
      }

      get profiles() {
        return this.#profiles;
      }

      get notice() {
        return this.#hostKeyNotice;
      }

      getSnapshot() {
        return Object.freeze({
          ...EMPTY_PROFILE_SNAPSHOT,
          sshProfiles: this.#profiles,
          sshProfilesStatus: this.#status,
          sshProfilesError: this.#error,
          sshHostKeyChanges: this.#hostKeyChanges,
          sshHostKeyNotice: this.#hostKeyNotice,
        });
      }

      subscribe(listener) {
        if (typeof listener !== 'function') throw new TypeError('subscribe listener must be a function');
        this.#listeners.add(listener);
        return () => {
          this.#listeners.delete(listener);
        };
      }

      setProjectKey(projectKey) {
        this.#projectKey = typeof projectKey === 'string' && projectKey.trim() !== '' ? projectKey.trim() : null;
      }

      profileById(profileId) {
        if (typeof profileId !== 'string' || profileId === '') return null;
        return this.#profiles.find(profile => profile.id === profileId) ?? null;
      }

      refresh() {
        if (this.#disposed || this.#list === null) return Promise.resolve(null);
        if (this.#request !== null) return this.#request;
        this.#status = this.#profiles.length === 0 ? 'loading' : 'ready';
        const request = (async () => {
          try {
            const result = await Promise.resolve().then(() => this.#list({ projectKey: this.#projectKey }));
            if (result === null || typeof result !== 'object' || result.ok !== true) {
              this.#status = 'error';
              this.#error = normalizeError(
                errorFromResult(result, 'serialLog/ssh-profiles-failed'),
                'serialLog/ssh-profiles-failed',
              );
              this.#publish();
              return result;
            }
            const value = result.value ?? {};
            const profiles = Array.isArray(value.profiles) ? value.profiles : [];
            this.#profiles = Object.freeze(profiles.map(normalizeSshProfile).filter(profile => profile !== null));
            const changes = Array.isArray(value.hostKeyChanges)
              ? value.hostKeyChanges.map(normalizeHostKeyChange).filter(change => change !== null)
              : [];
            this.#hostKeyChanges = Object.freeze(changes);
            this.#hostKeyNotice = changes.length > 0 ? changes[0] : null;
            this.#status = 'ready';
            this.#error = null;
            this.#publish();
            return result;
          } catch (error) {
            this.#status = 'error';
            this.#error = normalizeError(errorFromThrow(error), 'serialLog/ssh-profiles-failed');
            this.#publish();
            return null;
          } finally {
            if (this.#request === request) this.#request = null;
          }
        })();
        this.#request = request;
        return request;
      }

      /** Reinstall a profile key with one password; the profile is kept on failure. */
      async repair(profileId, password = '') {
        const unavailable = this.#unavailable(this.#repair);
        if (unavailable !== null) return unavailable;
        if (typeof password !== 'string' || password === '') {
          return { ok: false, error: { code: 'ssh/bootstrap-blocked', message: 'a one-time password is required' } };
        }
        const result = await Promise.resolve().then(() => this.#repair({
          projectKey: this.#projectKey,
          profileId,
          password,
        }));
        if (result?.ok === true && result.value?.profile !== undefined) {
          this.#merge(result.value.profile);
          this.#publish();
        }
        return result;
      }

      async rotate(profileId, password = '') {
        const unavailable = this.#unavailable(this.#rotate);
        if (unavailable !== null) return unavailable;
        if (typeof password !== 'string' || password === '') {
          return { ok: false, error: { code: 'ssh/bootstrap-blocked', message: 'a one-time password is required' } };
        }
        const result = await Promise.resolve().then(() => this.#rotate({
          projectKey: this.#projectKey,
          profileId,
          password,
        }));
        if (result?.ok === true && result.value?.profile !== undefined) {
          this.#merge(result.value.profile);
          this.#publish();
        }
        return result;
      }

      async update(profileId, patch) {
        const unavailable = this.#unavailable(this.#update);
        if (unavailable !== null) return unavailable;
        const result = await Promise.resolve().then(() => this.#update({
          projectKey: this.#projectKey,
          profileId,
          patch,
        }));
        if (result?.ok === true && result.value?.profile !== undefined) {
          this.#merge(result.value.profile);
          this.#publish();
        }
        return result;
      }

      async remove(profileId) {
        const unavailable = this.#unavailable(this.#remove);
        if (unavailable !== null) return unavailable;
        const result = await Promise.resolve().then(() => this.#remove({
          projectKey: this.#projectKey,
          profileId,
        }));
        if (result?.ok === true) {
          this.#profiles = Object.freeze(this.#profiles.filter(profile => profile.id !== profileId));
          this.#publish();
        }
        return result;
      }

      dispose() {
        this.#disposed = true;
        this.#listeners.clear();
        if (this.#request !== null && typeof this.#request.cancel === 'function') this.#request.cancel();
        this.#request = null;
      }

      #unavailable(handler) {
        if (this.#disposed) {
          return { ok: false, error: { code: 'serialLog/disposed', message: 'model is disposed' } };
        }
        if (handler === null) {
          return { ok: false, error: { code: 'serialLog/ssh-profiles-unavailable', message: 'SSH profile service is unavailable' } };
        }
        return null;
      }

      /**
       * Insert or replace one profile in the catalogue and publish. `#startSshOpen`
       * calls this after the Host returns a freshly created profile.
       */
      mergeProfile(value) {
        const profile = this.#merge(value);
        this.#publish();
        return profile;
      }

      #merge(value) {
        const profile = normalizeSshProfile(value);
        if (profile === null) return null;
        const next = this.#profiles.filter(entry => entry.id !== profile.id);
        next.push(profile);
        next.sort((left, right) => left.alias.localeCompare(right.alias));
        this.#profiles = Object.freeze(next);
        return profile;
      }

      #publish() {
        const snapshot = this.getSnapshot();
        for (const listener of [...this.#listeners]) {
          try {
            listener(snapshot);
          } catch {
            // A failing subscriber must not break the catalogue.
          }
        }
      }
    }

    /** True when the value is a usable profile id. */
    function isProfileId(value) {
      return textValue(value) !== '';
    }
    // @client-src:end
    // @client-src:model/archive-viewer-model
    /**
     * 落盘日志的只读查看器（item 27）。
     *
     * 三个硬约束都落在这里，而不是散在界面里：
     *
     * 1. **不许整份读进内存**：一次只持有一页（`maxBytes` 由 Host 裁定上限），翻页
     *    靠 `nextOffsetBytes` 推进。没有「先读全文再切片」的旁路——唯一的读取入口是
     *    `fetchPage`，它一次只发一个分页请求。
     * 2. **没有读生效设置的通道就不显示设置**：`settings` 只由 `serialLog/logs/settings`
     *    填进来；读不到就是 `null`，界面如实说「读不到」，绝不拿前端默认值冒充。
     * 3. **「删了多少」只用汇总**：prune 的 `deleted/freedBytes` 直接来自 Host 的
     *    `logs/prune` 返回值；`queue-overflow` 告警里的 `lostLines` 是快照，不进这里。
     *
     * 过滤（行号区间 / 来源）在**客户端**做，只作用于已经拿到的页：Host 的分页只按
     * 字节切，按行号或来源裁剪都得先知道每行是什么，那等于整份读一遍。代价写在这里：
     * 过滤看得见的是「已加载的行」，翻页继续按同一条件筛。
     */

    /** 一次分页请求的默认字节数：与 Host 的默认页一致（256 KiB）。 */
    const DEFAULT_VIEWER_PAGE_BYTES = 256 * 1024;

    /** 最多在内存里保留多少行（超出丢最旧的）：4 万行 × 约 100 B 的文本 ≈ 4 MB 字符数据（不含每行对象开销）。 */
    const MAX_VIEWER_LINES = 40000;

    /**
     * 驻留内容的字节上限（**按字符串内容估算**，不是精确 heap 占用），默认 16 MiB。
     *
     * 只按行数兜底挡不住「几行超大行」：一行 100 KB 时 4 万行 ≈ 3.8 GiB，足以把渲染
     * 进程吃穿——这正是 item 27 复核量出来的风险。所以字节闸门必须独立存在。
     *
     * **口径**：JS 字符串在 V8 里按 UTF-16 计，每个码元 2 字节，所以估算按
     * `2 × text.length`，不拿「字符数」冒充「字节数」。但**这个估算只覆盖字符串内容**，
     * 不含每行对象的固定开销（头部/对齐，实测 93–163 B/行），所以**整体方向是低估、不是
     * 偏安全**：中文长行约低估 1.5%，4 万行短行可低估 5–12 倍，最坏组合（4 万行 × 200
     * 中文字）实测真实占用 22.24 MiB，比名义 16 MiB 高 6.24 MiB。**别把它当精确上界**：
     * 真正兜住上界的是 `MAX_VIEWER_LINES` 这道硬闸门 + 每行开销有上界 ≈ 22–25 MiB
     * （详见 README 与 `estimateViewerLineBytes`）。
     */
    const MAX_VIEWER_BYTES = 16 * 1024 * 1024;

    /** 每码元字节数：V8 的字符串是 UTF-16。 */
    const VIEWER_BYTES_PER_CHAR = 2;

    /** 分页读的来源标签，与 `lines.ndjson` 的 `s` 字段一一对应。 */
    const VIEWER_SOURCES = Object.freeze(['rx', 'tx', 'flash', 'sys']);

    function textOf(value) {
      return typeof value === 'string' ? value : '';
    }

    function integerOf(value, fallback) {
      return Number.isInteger(value) ? value : fallback;
    }

    /** base64 字母表（按 6 位取索引）。 */
    const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

    /**
     * base64 → 字节。
     *
     * 不依赖 `atob`：Client 单文件是在宿主的作用域里跑的，不是每个宿主都给它 `atob`/
     * `Buffer`（测试用的 vm 沙箱就没有）。自己按字母表解一次，30 行换来「哪里都能读」，
     * 比在每个调用点兜底可靠。
     */
    function decodeBase64(base64) {
      const source = typeof base64 === 'string' ? base64 : '';
      if (source === '') return new Uint8Array(0);
      const clean = source.replace(/[^A-Za-z0-9+/]/gu, '');
      const bytes = new Uint8Array(Math.floor((clean.length * 3) / 4));
      let bits = 0;
      let value = 0;
      let written = 0;
      for (let index = 0; index < clean.length; index += 1) {
        const digit = BASE64_ALPHABET.indexOf(clean[index]);
        if (digit < 0) continue;
        value = (value << 6) | digit;
        bits += 6;
        if (bits >= 8) {
          bits -= 8;
          bytes[written] = (value >> bits) & 0xff;
          written += 1;
        }
      }
      return written === bytes.length ? bytes : bytes.subarray(0, written);
    }

    /** base64 字符串 → 它编码的原始字节数（不建字节数组，只算长度）。 */
    function base64ByteLength(base64) {
      const source = typeof base64 === 'string' ? base64 : '';
      if (source === '') return 0;
      const padding = source.endsWith('==') ? 2 : (source.endsWith('=') ? 1 : 0);
      return Math.floor((source.length * 3) / 4) - padding;
    }

    /** 字节 → 字符串：优先 `TextDecoder`（浏览器/Node 都有），没有就按 UTF-8 自己解。 */
    function decodeUtf8(bytes) {
      if (bytes.length === 0) return '';
      if (typeof TextDecoder === 'function') return new TextDecoder('utf-8').decode(bytes);
      let out = '';
      for (let index = 0; index < bytes.length;) {
        const first = bytes[index];
        let codePoint;
        let width;
        if (first < 0x80) {
          codePoint = first;
          width = 1;
        } else if (first >= 0xc2 && first < 0xe0) {
          codePoint = first & 0x1f;
          width = 2;
        } else if (first >= 0xe0 && first < 0xf0) {
          codePoint = first & 0x0f;
          width = 3;
        } else if (first >= 0xf0 && first < 0xf5) {
          codePoint = first & 0x07;
          width = 4;
        } else {
          out += '\uFFFD';
          index += 1;
          continue;
        }
        if (index + width > bytes.length) {
          out += '\uFFFD';
          break;
        }
        for (let offset = 1; offset < width; offset += 1) {
          codePoint = (codePoint << 6) | (bytes[index + offset] & 0x3f);
        }
        out += String.fromCodePoint(codePoint);
        index += width;
      }
      return out;
    }

    /**
     * base64 → UTF-8 文本。
     *
     * 不能直接 `atob` 再当字符串用：那是按 Latin-1 解的，中文会碎。先转字节再按 UTF-8 解。
     */
    function decodePageBytes(base64) {
      return decodeUtf8(decodeBase64(base64));
    }

    /**
     * 一页字节 → 记录数组。坏行（JSON 非法 / 字段不全）跳过并计数：Host 已经剔过一遍，
     * 这里再兜一次是因为「读到一半的文件」也可能在下一页尾部出现撕裂行。
     *
     * @param {string} base64
     * @returns {{ records: Array<{ t: number | null, s: string, x: string }>, badLines: number }}
     */
    function parsePageRecords(base64) {
      const text = decodePageBytes(base64);
      const records = [];
      let badLines = 0;
      for (const line of text.split('\n')) {
        if (line === '') continue;
        let value;
        try {
          value = JSON.parse(line);
        } catch {
          badLines += 1;
          continue;
        }
        if (value === null || typeof value !== 'object' || typeof value.x !== 'string') {
          badLines += 1;
          continue;
        }
        records.push({
          t: Number.isFinite(value.t) ? value.t : null,
          s: VIEWER_SOURCES.includes(value.s) ? value.s : 'sys',
          x: value.x,
        });
      }
      return { records, badLines };
    }

    /**
     * 一行在内存里的估算字节数 = `2 × 文本字符数`（UTF-16，每码元 2 字节）。
     *
     * 这只是**字符串内容**的字节数：不含 V8 字符串头、行对象与 `index/hostTime/source`
     * 字段的固定开销，这部分实测 93–163 B/行（ASCII 12 码元 92.8 B、中文 6 码元 132.8 B、
     * 混合 15 码元 162.5 B）。因此误差方向**整体是低估，不是偏安全**：中文长行约低估 1.5%
     * （CJK 没有 ASCII 那 2 倍余量来吸收固定开销），4 万行短行可低估 5–12 倍，最坏组合
     * （4 万行 × 200 中文字）实测 22.24 MiB，比名义 16 MiB 高 6.24 MiB。**不要把它当成
     * 精确上界**：真正兜住上界的是 `MAX_VIEWER_LINES` 这道硬闸门 + 每行固定开销有上界
     * （≈ 22–25 MiB，详见 README）。逐字段精算是另一件事，本卡刻意不做：闸门要挡的是
     * 「一行 100 KB」这种几十万倍的放大，误差写清、不假装精确即可。
     */
    function estimateViewerLineBytes(line) {
      const text = typeof line?.text === 'string' ? line.text : '';
      return text.length * VIEWER_BYTES_PER_CHAR;
    }

    /** 「第 a-b 行」区间：两端都省略就是全选；非法输入退回「全选」而不是报错。 */
    function normalizeLineRange(from, to) {
      const low = Number.isInteger(from) && from > 0 ? from : 1;
      const high = Number.isInteger(to) && to >= low ? to : null;
      return { from: low, to: high };
    }

    class ArchiveViewerModel {
      #fetchPage;
      #fetchSettings;
      #onChange;
      #disposed = false;
      #open = false;
      #loading = false;
      #error = null;
      /** 当前会话（`{ sessionId, directoryName, title }`），没打开时为 null。 */
      #target = null;
      #lines = [];
      #residentBytes = 0;
      /** 已经解析过的**好行**总数：行号按它递增，不能拿驻留行数当基数（丢旧行之后会重号）。 */
      #linesSeen = 0;
      #maxLines = MAX_VIEWER_LINES;
      #maxBytes = MAX_VIEWER_BYTES;
      #nextOffsetBytes = 0;
      #eof = true;
      #badLines = 0;
      #pagesLoaded = 0;
      #maxPageBytes = 0;
      #pageBytes;
      #droppedOldest = 0;
      #sourceFilter = null;
      #lineRange = Object.freeze({ from: 1, to: null });
      #settings = null;
      #settingsError = null;
      #requestSeq = 0;

      constructor({
        fetchPage = null,
        fetchSettings = null,
        onChange = null,
        pageBytes = DEFAULT_VIEWER_PAGE_BYTES,
        maxResidentLines = MAX_VIEWER_LINES,
        maxResidentBytes = MAX_VIEWER_BYTES,
      } = {}) {
        this.#fetchPage = typeof fetchPage === 'function' ? fetchPage : null;
        this.#fetchSettings = typeof fetchSettings === 'function' ? fetchSettings : null;
        this.#onChange = typeof onChange === 'function' ? onChange : () => {};
        this.#pageBytes = Number.isInteger(pageBytes) && pageBytes > 0 ? pageBytes : DEFAULT_VIEWER_PAGE_BYTES;
        // 两道上限都可配：默认值必须真实存在（行 40000 / 字节 16 MiB），测试与验收要能
        // 用小上限把两条闸门分别逼出来，而不是等 4 万行/16 MiB。
        this.#maxLines = Number.isInteger(maxResidentLines) && maxResidentLines > 0
          ? maxResidentLines
          : MAX_VIEWER_LINES;
        this.#maxBytes = Number.isInteger(maxResidentBytes) && maxResidentBytes > 0
          ? maxResidentBytes
          : MAX_VIEWER_BYTES;
      }

      get isOpen() {
        return this.#open;
      }

      /** 本查看器一次向 Host 要多少字节（固定，不随文件大小变化）。 */
      get pageBytes() {
        return this.#pageBytes;
      }

      getSettings() {
        return this.#settings;
      }

      getSnapshot() {
        const filterActive = this.#sourceFilter !== null
          || this.#lineRange.from > 1
          || this.#lineRange.to !== null;
        return Object.freeze({
          open: this.#open,
          loading: this.#loading,
          error: this.#error,
          target: this.#target,
          lines: Object.freeze(this.#lines.slice()),
          eof: this.#eof,
          nextOffsetBytes: this.#nextOffsetBytes,
          badLines: this.#badLines,
          pagesLoaded: this.#pagesLoaded,
          maxPageBytes: this.#maxPageBytes,
          droppedOldest: this.#droppedOldest,
          sourceFilter: this.#sourceFilter,
          lineRange: this.#lineRange,
          settings: this.#settings,
          settingsError: this.#settingsError,
          // 三条「覆盖范围」事实，界面必须**显式**说出来，不许让人以为滤/看了整份文件：
          // - `filterActive`：有过滤条件；
          // - `filterScope: 'loaded'`：过滤只作用于**已加载的页**（Host 分页只按字节切，
          //   按行号/来源裁剪得先知道每行是什么，那等于整份读一遍）；
          // - `coverageLimited`：任何一道驻留闸门（行数 / 估算字节）撞了上限，最旧的已被丢，
          //   实际只覆盖最后 `loadedLines` 行；两条闸门共用同一条界面提示，不许静默丢。
          filterActive,
          filterScope: 'loaded',
          loadedLines: this.#lines.length,
          residentLimit: this.#maxLines,
          residentBytes: this.#residentBytes,
          residentLimitBytes: this.#maxBytes,
          coverageLimited: this.#droppedOldest > 0,
        });
      }

      /** 打开一条会话的落盘文件并读第一页。已经打开同一个文件时不重复读。 */
      async open(target) {
        if (this.#disposed) return null;
        const sessionId = textOf(target?.sessionId).trim();
        if (sessionId === '') return null;
        const directoryName = textOf(target?.directoryName).trim() || sessionId;
        if (this.#open && this.#target !== null
          && this.#target.sessionId === sessionId && this.#target.directoryName === directoryName) {
          return this.getSnapshot();
        }
        this.#target = Object.freeze({
          sessionId,
          directoryName,
          title: textOf(target?.title) || directoryName,
        });
        this.#open = true;
        this.#lines = [];
        this.#residentBytes = 0;
        this.#linesSeen = 0;
        this.#nextOffsetBytes = 0;
        this.#eof = false;
        this.#badLines = 0;
        this.#pagesLoaded = 0;
        this.#maxPageBytes = 0;
        this.#droppedOldest = 0;
        this.#error = null;
        this.#requestSeq += 1;
        this.#onChange();
        await this.loadMore();
        return this.getSnapshot();
      }

      close() {
        if (this.#disposed || !this.#open) return;
        this.#open = false;
        this.#loading = false;
        this.#target = null;
        this.#lines = [];
        this.#residentBytes = 0;
        this.#linesSeen = 0;
        this.#requestSeq += 1;
        this.#onChange();
      }

      /**
       * 再读一页。`eof` 之后不再发请求（滚动到底部会反复触发，不许无限打 Host）。
       *
       * 同一时刻只允许一个分页请求在飞：并发翻页会让两页的 `nextOffsetBytes` 互相
       * 覆盖，最后加载的行数比实际少而没人发现。
       */
      async loadMore() {
        if (this.#disposed || !this.#open || this.#target === null) return null;
        if (this.#loading || this.#eof) return this.getSnapshot();
        if (this.#fetchPage === null) {
          this.#error = 'serialLog/logs/read is unavailable';
          this.#eof = true;
          this.#onChange();
          return this.getSnapshot();
        }
        const seq = ++this.#requestSeq;
        const offsetBytes = this.#nextOffsetBytes;
        const directoryName = this.#target.directoryName;
        this.#loading = true;
        this.#error = null;
        this.#onChange();
        let result;
        try {
          result = await Promise.resolve(this.#fetchPage({
            sessionId: this.#target.sessionId,
            // 同名会话重启产生的 `~n` 目录是不同的一次记录：不带目录名就只能读到最新那份。
            directoryName,
            offsetBytes,
            maxBytes: this.#pageBytes,
          }));
        } catch (error) {
          result = { ok: false, error: { code: 'serialLog/log-read-failed', message: error instanceof Error ? error.message : String(error) } };
        }
        if (this.#disposed || seq !== this.#requestSeq || !this.#open) return null;
        this.#loading = false;
        if (result === null || typeof result !== 'object' || result.ok !== true) {
          const error = result?.error ?? {};
          this.#error = `${textOf(error.code) || 'serialLog/log-read-failed'}: ${textOf(error.message)}`.trim();
          this.#eof = true;
          this.#onChange();
          return this.getSnapshot();
        }
        const value = result.value ?? {};
        const page = parsePageRecords(value.bytes);
        // 行号必须按「已经读过的好行总数」递增：用驻留行数当基数的话，丢旧行之后新行会
        // 跟旧行重号（`2×length` 的字节闸门让丢旧行来得比 4 万行早得多，这个错会被放大）。
        const baseIndex = this.#linesSeen;
        const appended = page.records.map((record, index) => Object.freeze({
          index: baseIndex + index + 1,
          hostTime: record.t,
          source: record.s,
          text: record.x.endsWith('\n') ? record.x.slice(0, -1) : record.x,
        }));
        this.#linesSeen += appended.length;
        this.#lines = this.#lines.concat(appended);
        this.#residentBytes += appended.reduce((sum, line) => sum + estimateViewerLineBytes(line), 0);
        this.#trimResident();
        // 峰值按**原始字节**算，不按 base64 字符串长度：base64 会放大 4/3，拿它当
        // 内存证据会虚报三分之一。
        const pageSize = base64ByteLength(textOf(value.bytes));
        if (pageSize > this.#maxPageBytes) this.#maxPageBytes = pageSize;
        this.#badLines += Math.max(integerOf(value.badLines, 0), page.badLines);
        this.#pagesLoaded += 1;
        this.#nextOffsetBytes = integerOf(value.nextOffsetBytes, offsetBytes);
        this.#eof = value.eof === true;
        this.#onChange();
        return this.getSnapshot();
      }

      /**
       * 双闸门释放：行数与估算字节任一超限，就**从最旧的行开始**丢（确定性：只看驻留
       * 顺序的头，不挑「最占内存的那行」）。先算要丢几条再一次性切片，避免逐条 shift 的
       * O(n²)。
       *
       * 单行本身就让字节超限时，它也会被丢掉（行闸门只管行数，不保底留一行）：宁可如实
       * 说「只覆盖最近 0 行」，也不让字节闸门被一行撑破。
       */
      #trimResident() {
        const lines = this.#lines;
        let dropCount = Math.max(0, lines.length - this.#maxLines);
        let bytes = this.#residentBytes;
        // 行闸门先给出保底丢弃数；字节闸门在同一个「从最旧」顺序上继续丢。
        for (let index = 0; index < dropCount; index += 1) {
          bytes -= estimateViewerLineBytes(lines[index]);
        }
        while (dropCount < lines.length && bytes > this.#maxBytes) {
          bytes -= estimateViewerLineBytes(lines[dropCount]);
          dropCount += 1;
        }
        if (dropCount === 0) return;
        this.#lines = lines.slice(dropCount);
        this.#residentBytes = bytes;
        this.#droppedOldest += dropCount;
      }

      /** 来源过滤（`null` = 全部）。 */
      setSourceFilter(source) {
        if (this.#disposed) return;
        const next = VIEWER_SOURCES.includes(source) ? source : null;
        if (next === this.#sourceFilter) return;
        this.#sourceFilter = next;
        this.#onChange();
      }

      setLineRange(from, to) {
        if (this.#disposed) return;
        const next = normalizeLineRange(from, to);
        if (next.from === this.#lineRange.from && next.to === this.#lineRange.to) return;
        this.#lineRange = Object.freeze(next);
        this.#onChange();
      }

      /**
       * 可见行 = 已加载行 ∩ 来源过滤 ∩ 行号区间。行号是**文件里的行号**（加载顺序），
       * 不随过滤重排：过滤之后仍然显示原来的行号，否则「按行号定位」就失去意义。
       */
      selectVisibleLines() {
        const { from, to } = this.#lineRange;
        const source = this.#sourceFilter;
        return this.#lines.filter((line) => {
          if (line.index < from) return false;
          if (to !== null && line.index > to) return false;
          if (source !== null && line.source !== source) return false;
          return true;
        });
      }

      /** 读一次生效设置（只读）。失败如实记 `settingsError`，不回落到前端默认值。 */
      async refreshSettings() {
        if (this.#disposed || this.#fetchSettings === null) return null;
        let result;
        try {
          result = await Promise.resolve(this.#fetchSettings({}));
        } catch (error) {
          result = { ok: false, error: { code: 'serialLog/log-settings-failed', message: error instanceof Error ? error.message : String(error) } };
        }
        if (this.#disposed) return null;
        const settings = result?.ok === true ? result.value?.settings : null;
        if (settings === null || typeof settings !== 'object') {
          const error = result?.error ?? {};
          this.#settings = null;
          this.#settingsError = `${textOf(error.code) || 'serialLog/log-settings-failed'}: ${textOf(error.message)}`.trim();
          this.#onChange();
          return null;
        }
        this.#settings = Object.freeze({ ...settings });
        this.#settingsError = null;
        this.#onChange();
        return this.#settings;
      }

      dispose() {
        this.#disposed = true;
        this.#lines = [];
      }
    }
    // @client-src:end
    // @client-src:model/history-browser-model

    /**
     * 删除原因。三种是 Host 真能分辨的（`logs/prune` 的 `removed[].reason` 原样照抄），
     * `unknown` 是「Host 没给这个目录的原因（旧版本 / 对不上）」——宁可写「无记录」，
     * 也不许猜成「无文件」或按配额顺序编一个。
     */
    const DELETION_REASONS = Object.freeze(['retention', 'capacity', 'crash-residue', 'unknown']);

    /** Host 的 reason → 台账 reason。旧台账里写过 `crash`，读回来时归一到新取值。 */
    function normalizeDeletionReason(value) {
      if (value === 'crash') return 'crash-residue';
      return DELETION_REASONS.includes(value) ? value : 'unknown';
    }

    /**
     * 会话目录名「sessionId」或「sessionId~n」的基名。
     *
     * 与 Host 的 `logSessionBaseName` 同一套规则（`~` 不在合法 id 字符集里，所以能无
     * 歧义地剥掉），但不 import 它：Client 生成区不该读 Host 模块的实现细节，这条规则
     * 只有两行，重复一次比跨层依赖便宜。
     */
    function baseSessionIdOf(directoryName) {
      if (typeof directoryName !== 'string') return '';
      const match = /^(.+?)~[0-9]{1,3}$/u.exec(directoryName);
      return match === null ? directoryName : match[1];
    }

    /**
     * The history browser: which recorded session row is selected, the archived
     * transcript for it, and (item 27) what the Host has on disk for it.
     *
     * It is a value object with an `onChange` callback rather than a store of its
     * own: the workbench already owns one publish cycle, and giving this a second
     * subscription would double every render. The record list itself stays in
     * `SerialLogModel` — the card projection and the device list read it too — so
     * the browser asks for its entries through the injected `entries` callback.
     *
     * 落盘状态（`archiveIndex`）是**批量**取的：一次 `logs/sessions` 回答本项目
     * 所有会话目录，而不是每行一次 RPC。一个 sessionId 可能对应多个目录（同名会话
     * 重启会产生 `~2`…），所以索引按 `directoryName` 分桶，列表把每个目录单独列出。
     */
    class HistoryBrowserModel {
      #entries;
      #fetchArchive;
      #onChange;
      #onMissing;
      #listLogSessions;
      #pruneLogs;
      #viewer;
      #disposed = false;
      #open = false;
      #selectedKey = null;
      #archive = null;
      #loading = false;
      #error = null;
      #archiveKey = null;
      /** Serial entries the person asked to read as bytes. Per entry, not global. */
      #hexKeys = new Set();
      /** `{ [directoryName]: entry }`，来自 `logs/sessions`。 */
      #archiveIndex = Object.freeze({});
      #archiveIndexLoaded = false;
      #archiveIndexError = null;
      #archiveIndexLoading = false;
      /** 在飞的那次 `logs/sessions`：并发调用共享它，而不是各自返回 null。 */
      #archiveIndexPromise = null;
      /** 界面自己记下的「这条会话曾经有过多大的文件」：文件被清掉之后只剩这条线索。 */
      #knownBytes = new Map();
      /** 目录名 → 真实 sessionId（`~n` 目录也能对回会话）。 */
      #knownSessionIds = new Map();
      /** 持久化的删除台账：`{ [directoryName]: { reason, bytes, at } }`，跨刷新仍在。 */
      #deletedReasons = new Map();
      #deletedLedger = null;
      /** 用户设置里的保留天数（`() => number | null`）；null = 没有设置源。 */
      #readRetentionDaysSource = null;
      #now;
      #prune = null;
      #pruneRunning = false;

      constructor({
        entries = null,
        fetchArchive = null,
        onChange = null,
        onMissing = null,
        listLogSessions = null,
        pruneLogs = null,
        viewer = null,
        readRetentionDays = null,
        deletedLedger = null,
        now = Date.now,
      } = {}) {
        this.#entries = typeof entries === 'function' ? entries : () => [];
        this.#fetchArchive = typeof fetchArchive === 'function' ? fetchArchive : null;
        this.#onChange = typeof onChange === 'function' ? onChange : () => {};
        this.#onMissing = typeof onMissing === 'function' ? onMissing : null;
        this.#listLogSessions = typeof listLogSessions === 'function' ? listLogSessions : null;
        this.#pruneLogs = typeof pruneLogs === 'function' ? pruneLogs : null;
        this.#readRetentionDaysSource = typeof readRetentionDays === 'function' ? readRetentionDays : null;
        this.#now = typeof now === 'function' ? now : Date.now;
        this.#viewer = viewer !== null && viewer !== undefined
          ? viewer
          : new ArchiveViewerModel({ onChange: () => this.#onChange() });
        // 删除台账必须**落盘**：刷新之后 Host 只能说「没有」，分不清是无文件还是删掉了。
        this.#deletedLedger = deletedLedger !== null && typeof deletedLedger === 'object' ? deletedLedger : null;
        const stored = this.#deletedLedger !== null && typeof this.#deletedLedger.load === 'function'
          ? this.#deletedLedger.load()
          : null;
        if (stored !== null && typeof stored === 'object') {
          for (const [name, entry] of Object.entries(stored)) {
            if (entry === null || typeof entry !== 'object') continue;
            this.#deletedReasons.set(name, Object.freeze({
              reason: normalizeDeletionReason(entry.reason),
              bytes: Number.isFinite(entry.bytes) ? entry.bytes : 0,
              sessionId: typeof entry.sessionId === 'string' && entry.sessionId !== ''
                ? entry.sessionId
                : baseSessionIdOf(name),
              at: Number.isFinite(entry.at) ? entry.at : null,
            }));
          }
        }
      }

      get isOpen() {
        return this.#open;
      }

      get selectedKey() {
        return this.#selectedKey;
      }

      get viewer() {
        return this.#viewer;
      }

      /** 给 `SerialLogModel` 的构造用：界面打开时才读生效设置。 */
      get settingsSource() {
        return this.#viewer;
      }

      /**
       * 每条会话目录 → 落盘状态。
       *
       * 四种状态，**不许互相顶替**：
       * - `archived`：Host 报有文件；
       * - `none`：Host 报目录在、但没有日志文件（会话确实没产生内容）；
       * - `deleted`：Host 里已经没有这个目录，而删除台账里有它的记录——带 `reason`
       *   （`retention` 保留期到期 / `capacity` 容量淘汰 / `crash` 崩溃残留清理）；
       * - `unrecorded`：Host 里没有、台账里也没有。**如实说「无记录」**，不猜成
       *   `none`（会让人以为会话没产生过内容）也不猜成 `deleted`（会编一个删除原因）。
       *
       * 台账是持久化的，所以刷新页面/新开窗口之后仍然能区分——这是这条判据唯一的
       * 跨会话证据来源。
       */
      archiveStatusOf(directoryName, sessionId) {
        const key = typeof directoryName === 'string' && directoryName !== ''
          ? directoryName
          : (typeof sessionId === 'string' ? sessionId : '');
        const known = this.#archiveIndex[key];
        if (known !== undefined && known !== null) {
          if (known.fileKind !== null) {
            return Object.freeze({
              state: 'archived',
              bytes: known.bytes,
              fileKind: known.fileKind,
              directoryName: key,
              closedAt: known.closedAt ?? null,
              reason: null,
            });
          }
          return Object.freeze({
            state: 'none', bytes: 0, fileKind: null, directoryName: key, closedAt: known.closedAt ?? null, reason: null,
          });
        }
        const ledger = this.#deletedReasons.get(key);
        if (ledger !== undefined && ledger !== null) {
          return Object.freeze({
            state: 'deleted',
            bytes: Number.isFinite(ledger.bytes) ? ledger.bytes : 0,
            fileKind: null,
            directoryName: key,
            closedAt: null,
            reason: ledger.reason,
            deletedAt: ledger.at,
          });
        }
        return Object.freeze({
          state: 'unrecorded', bytes: 0, fileKind: null, directoryName: key, closedAt: null, reason: null,
        });
      }

      /**
       * 一行 → 它在磁盘上的每一个目录（`~n` 各一行）。没有落盘记录的会话给一条
       * 「无文件」的行，这样历史列表的口径统一：每行都能看到状态。
       */
      archiveRowsFor(entry) {
        if (entry === null || entry === undefined || entry.transport === 'ssh') return Object.freeze([]);
        const sessionId = typeof entry.lastSessionId === 'string' ? entry.lastSessionId.trim() : '';
        if (sessionId === '') return Object.freeze([]);
        const matches = Object.values(this.#archiveIndex)
          .filter(item => item !== null && item !== undefined && item.sessionId === sessionId)
          .sort((left, right) => (right.directoryIndex ?? 0) - (left.directoryIndex ?? 0));
        if (matches.length === 0) {
          // 目录已经不在 Host 里了：只有台账知道它叫什么、为什么被删。台账里同一
          // sessionId 有记录时按记录逐条给行，否则给一条「无记录」。
          const remembered = [...this.#deletedReasons.entries()]
            .filter(([, value]) => value !== null && value !== undefined && value.sessionId === sessionId);
          if (remembered.length > 0) {
            return Object.freeze(remembered.map(([name]) => Object.freeze({
              entryKey: entry.key,
              sessionId,
              directoryName: name,
              status: this.archiveStatusOf(name, sessionId),
            })));
          }
          return Object.freeze([Object.freeze({
            entryKey: entry.key,
            sessionId,
            directoryName: sessionId,
            status: this.archiveStatusOf(sessionId, sessionId),
          })]);
        }
        return Object.freeze(matches.map(item => Object.freeze({
          entryKey: entry.key,
          sessionId,
          directoryName: item.directoryName,
          status: this.archiveStatusOf(item.directoryName, sessionId),
        })));
      }

      getSnapshot() {
        return Object.freeze({
          historyOpen: this.#open,
          historyBrowser: Object.freeze({
            open: this.#open,
            selectedKey: this.#selectedKey,
            entries: Object.freeze(this.#entries()),
            archive: this.#archive,
            loading: this.#loading,
            error: this.#error,
            archiveKey: this.#archiveKey,
            hexKeys: Object.freeze([...this.#hexKeys]),
            logArchiveIndex: this.#archiveIndex,
            logArchiveLoaded: this.#archiveIndexLoaded,
            logArchiveLoading: this.#archiveIndexLoading,
            logArchiveError: this.#archiveIndexError,
            prune: this.#prune,
            pruneRunning: this.#pruneRunning,
            // 删除台账（持久化）：刷新/新窗口之后仍能说清「为什么没有这个文件」。
            deletedReasons: Object.freeze(Object.fromEntries(this.#deletedReasons)),
            deletedLedgerLoaded: this.#deletedReasons.size > 0,
          }),
        });
      }

      toggle() {
        if (this.#disposed) return;
        this.#open = !this.#open;
        this.#onChange();
      }

      open() {
        if (this.#disposed) return;
        const entries = this.#entries();
        const selectedKey = entries.some(entry => entry.key === this.#selectedKey)
          ? this.#selectedKey
          : (entries[0]?.key ?? null);
        this.#reset(selectedKey);
        this.#open = true;
        this.#onChange();
        // 面板打开这一次：刷落盘状态 + 清一次保留期 + 读一次生效设置。
        void this.refreshLogArchive();
        void this.runPrune();
        const selected = entries.find(entry => entry.key === selectedKey) ?? null;
        if (selected !== null) void this.#load(selected);
      }

      close() {
        if (this.#disposed) return;
        this.#open = false;
        this.#viewer.close();
        this.#onChange();
      }

      /** Hide the browser without the "close" semantics (opening a wizard does this). */
      hide() {
        if (this.#disposed || !this.#open) return false;
        this.#open = false;
        this.#viewer.close();
        this.#onChange();
        return true;
      }

      select(key) {
        if (this.#disposed) return;
        const entry = this.#entries().find(item => item.key === key) ?? null;
        if (entry === null) return;
        this.#reset(key);
        this.#onChange();
        void this.#load(entry);
      }

      /** Re-derive the selection after the record list changed underneath us. */
      resync() {
        if (this.#disposed) return;
        const entries = this.#entries();
        const selectedKey = entries.some(entry => entry.key === this.#selectedKey)
          ? this.#selectedKey
          : (entries[0]?.key ?? null);
        this.#reset(selectedKey);
        this.#onChange();
        const selected = entries.find(entry => entry.key === selectedKey) ?? null;
        if (selected !== null) void this.#load(selected);
      }

      dispose() {
        this.#disposed = true;
        this.#viewer.dispose();
      }

      #reset(selectedKey) {
        this.#selectedKey = selectedKey;
        this.#archive = null;
        this.#loading = false;
        this.#error = null;
        this.#archiveKey = null;
        this.#viewer.close();
      }

      /**
       * Hex is a per-entry reading mode: two records can be read differently, so the
       * flag lives on the key rather than on the browser. Turning it on selects the
       * row, otherwise the switch would flip with nothing happening.
       */
      toggleHex(key) {
        if (this.#disposed || typeof key !== 'string' || key === '') return;
        const entry = this.#entries().find((item) => item.key === key) ?? null;
        if (entry === null || entry.transport === 'ssh') return;
        if (this.#hexKeys.has(key)) {
          this.#hexKeys.delete(key);
        } else {
          this.#hexKeys.add(key);
          this.#selectedKey = key;
        }
        this.#onChange();
      }

      isHex(key) {
        return this.#hexKeys.has(key);
      }

      // ──── 落盘日志（item 27）────────────────────────────────────────────────────

      /** 一次 `logs/sessions`：本项目所有会话目录及其文件状态。 */
      async refreshLogArchive() {
        if (this.#disposed || this.#listLogSessions === null) return null;
        // 已有请求在飞：把它交出去而不是返回 null。调用方（尤其是清理后记台账那条）
        // 需要的是「刷新完成」这个事件，不是「我刚发起了一次」。
        if (this.#archiveIndexLoading) return this.#archiveIndexPromise;
        this.#archiveIndexLoading = true;
        this.#onChange();
        const request = (async () => {
          let result;
          try {
            result = await Promise.resolve(this.#listLogSessions({}));
          } catch (error) {
            result = { ok: false, error: { code: 'serialLog/log-sessions-failed', message: error instanceof Error ? error.message : String(error) } };
          }
          if (this.#disposed) return null;
          this.#archiveIndexLoading = false;
          if (result === null || typeof result !== 'object' || result.ok !== true) {
            const error = result?.error ?? {};
            this.#archiveIndexLoaded = false;
            this.#archiveIndexError = `${error.code ?? 'serialLog/log-sessions-failed'}: ${error.message ?? ''}`.trim();
            this.#onChange();
            return null;
          }
          const sessions = Array.isArray(result.value?.sessions) ? result.value.sessions : [];
          const index = {};
          for (const item of sessions) {
            if (item === null || typeof item !== 'object') continue;
            const directoryName = typeof item.directoryName === 'string' && item.directoryName !== ''
              ? item.directoryName
              : (typeof item.sessionId === 'string' ? item.sessionId : '');
            if (directoryName === '') continue;
            index[directoryName] = Object.freeze({
              sessionId: typeof item.sessionId === 'string' ? item.sessionId : directoryName,
              directoryName,
              directoryIndex: Number.isInteger(item.directoryIndex) ? item.directoryIndex : 0,
              fileKind: item.fileKind === 'ndjson' || item.fileKind === 'gz' ? item.fileKind : null,
              bytes: Number.isFinite(item.bytes) ? item.bytes : 0,
              createdAt: Number.isFinite(item.createdAt) ? item.createdAt : null,
              closedAt: Number.isFinite(item.closedAt) ? item.closedAt : null,
            });
            // 有文件就记住它的字节数与真实 sessionId：之后文件被清掉时，只剩这两条线索。
            this.#knownSessionIds.set(directoryName, index[directoryName].sessionId);
            if (index[directoryName].fileKind !== null && index[directoryName].bytes > 0) {
              this.#knownBytes.set(directoryName, index[directoryName].bytes);
            }
          }
          this.#archiveIndex = Object.freeze(index);
          this.#archiveIndexLoaded = true;
          this.#archiveIndexError = null;
          this.#onChange();
          return this.#archiveIndex;
        })();
        this.#archiveIndexPromise = request;
        try {
          return await request;
        } finally {
          if (this.#archiveIndexPromise === request) this.#archiveIndexPromise = null;
        }
      }

      /**
       * 面板打开时清一次保留期（`dryRun: false`）。
       *
       * `days` 取**用户在设置里存的那个值**（`readRetentionDays()`），不是 Host 的
       * 生效设置——设置项存在的意义就是覆盖 Host 的构造值。以前这里读的是
       * `viewer.getSettings()`，于是「界面设 0、Host 构造 3」时仍然按 3 天删，设置项
       * 是断的。读不到用户设置时**不下发 `days`**（让 Host 用它自己的值），而不是猜一个。
       *
       * 结果只留一条汇总，界面据此显示一行提示；失败如实记下错误，不静默。
       */
      async runPrune() {
        if (this.#disposed || this.#pruneLogs === null || this.#pruneRunning) return null;
        this.#pruneRunning = true;
        this.#onChange();
        // 先读一次生效设置：界面要同时显示「你设的」与「Host 在用的」，两者不一致时
        // 提示才说得清。读不到不影响清理。
        if (this.#viewer.getSettings() === null) await this.#viewer.refreshSettings();
        const requestedDays = this.#readRetentionDays();
        let result;
        try {
          result = await Promise.resolve(this.#pruneLogs(
            Number.isInteger(requestedDays) ? { dryRun: false, days: requestedDays } : { dryRun: false },
          ));
        } catch (error) {
          result = { ok: false, error: { code: 'serialLog/prune-failed', message: error instanceof Error ? error.message : String(error) } };
        }
        if (this.#disposed) return null;
        this.#pruneRunning = false;
        if (result === null || typeof result !== 'object' || result.ok !== true) {
          const error = result?.error ?? {};
          this.#prune = Object.freeze({
            ok: false,
            code: typeof error.code === 'string' ? error.code : 'serialLog/prune-failed',
            message: typeof error.message === 'string' ? error.message : '',
          });
          this.#onChange();
          return this.#prune;
        }
        const value = result.value ?? {};
        // 逐目录原因**只照抄 Host**：旧 Host 没有 `removed` 就是空数组，后续一律记 unknown。
        const removed = Array.isArray(value.removed)
          ? Object.freeze(value.removed
            .filter(item => item !== null && typeof item === 'object'
              && typeof item.directoryName === 'string' && item.directoryName !== '')
            .map(item => Object.freeze({
              directoryName: item.directoryName,
              reason: normalizeDeletionReason(item.reason),
            })))
          : Object.freeze([]);
        const hostSupportsRemoved = Array.isArray(value.removed);
        this.#prune = Object.freeze({
          ok: true,
          deleted: Number.isInteger(value.deleted) ? value.deleted : 0,
          // 三种删除原因分开记：保留期到期 / 容量淘汰 / 崩溃残留。`deleted` 是总数
          // （= 前两者 + crashed），界面不再把崩溃残留算成「过期删除」。
          expired: Number.isInteger(value.deleted) && Number.isInteger(value.evicted) && Number.isInteger(value.crashed)
            ? Math.max(0, value.deleted - value.evicted - value.crashed)
            : (Number.isInteger(value.deleted) && Number.isInteger(value.evicted)
              ? Math.max(0, value.deleted - value.evicted)
              : null),
          evicted: Number.isInteger(value.evicted) ? value.evicted : 0,
          crashed: Number.isInteger(value.crashed) ? value.crashed : 0,
          freedBytes: Number.isFinite(value.freedBytes) ? value.freedBytes : 0,
          keptActive: Number.isInteger(value.keptActive) ? value.keptActive : 0,
          scanned: Number.isInteger(value.scanned) ? value.scanned : 0,
          // 逐目录删除原因（Host 判定）；`removedSupported === false` 表示旧 Host，
          // 界面只能逐目录显示「原因未知」。
          removed,
          removedSupported: hostSupportsRemoved,
          // 界面下发的天数与 Host 实际采用的天数分开：两者不一致时界面要说得清。
          requestedDays: Number.isInteger(requestedDays) ? requestedDays : null,
          days: Number.isInteger(value.days) ? value.days : (Number.isInteger(requestedDays) ? requestedDays : null),
          errors: Array.isArray(value.errors) ? value.errors.length : 0,
        });
        // 记下这次删除的目录与原因，供「刷新后仍能区分删除原因」使用。
        // 它自己开一条异步链（可能还要等一次在飞的 logs/sessions），**不能**让它的
        // 异常打断 runPrune 的返回——以前这里同步 .then(null) 直接把整次清理吞了。
        try {
          this.#recordPruneReasons(this.#prune);
        } catch {
          // 台账记不上只是下次分不清原因，清理结果照样要报给界面。
        }
        this.#onChange();
        // 清理可能刚删掉某个目录：状态要立刻重读，否则列表还显示「有文件」。
        if (this.#prune.deleted > 0) void this.refreshLogArchive();
        return this.#prune;
      }

      /** 用户设置里的保留天数；没有设置源或读不出来返回 null（不猜）。 */
      #readRetentionDays() {
        if (this.#readRetentionDaysSource === null) return null;
        let value;
        try {
          value = this.#readRetentionDaysSource();
        } catch {
          return null;
        }
        return Number.isInteger(value) ? value : null;
      }

      /**
       * 把这次清理删掉的目录与原因记进**持久化**的删除台账。
       *
       * 为什么必须落盘：文件删掉之后 Host 只能说「没有」，刷新页面（或换一个窗口）
       * 就再也分不清「无文件」和「已按保留期删除」，更分不清是保留期、容量还是崩溃
       * 残留。台账是唯一还能说话的东西。
       *
       * 原因由 Host 的 `removed` 逐目录决定，界面**只照抄**：以前按「崩溃/容量/保留期」
       * 的剩余额度顺序猜，评审实测 4 个目录里 3 个标错、还有两组原因直接互换。
       * Host 没有 `removed`（旧版本）时，消失的目录一律记 `unknown`，不编。
       */
      #recordPruneReasons(prune) {
        if (this.#deletedLedger === null || prune === null || prune.ok !== true) return;
        const before = new Set(Object.keys(this.#archiveIndex));
        const hostReasons = new Map((Array.isArray(prune.removed) ? prune.removed : [])
          .map(item => [item.directoryName, normalizeDeletionReason(item.reason)]));
        void (async () => {
          // 清理前可能还有一次 logs/sessions 在飞（打开面板那一下发的），它看到的是
          // **删之前**的目录。先等它落地，再发一次真正的事后快照。
          if (this.#archiveIndexPromise !== null) await this.#archiveIndexPromise.catch(() => null);
          if (this.#disposed) return;
          await this.refreshLogArchive();
          if (this.#disposed) return;
          const after = this.#archiveIndex;
          const gone = [...before].filter((name) => after[name] === undefined);
          if (gone.length === 0) return;
          const entries = {};
          for (const name of gone) {
            // 对不上 Host 的逐目录原因（旧 Host / 竞争窗口）：明确记 unknown。
            const reason = hostReasons.has(name) ? hostReasons.get(name) : 'unknown';
            entries[name] = Object.freeze({
              reason,
              bytes: this.#knownBytes.get(name) ?? 0,
              // sessionId 必须存：目录名可能带 `~n`，只有它能和真实会话对上号。
              sessionId: this.#knownSessionIds.get(name) ?? baseSessionIdOf(name),
              at: this.#now(),
            });
          }
          if (typeof this.#deletedLedger.record === 'function') this.#deletedLedger.record(entries);
          for (const [name, entry] of Object.entries(entries)) {
            this.#deletedReasons.set(name, entry);
          }
          this.#onChange();
        })();
      }

      /** 打开某条会话目录的完整日志（分页读第一页）。 */
      async openLogViewer({ sessionId, directoryName, title } = {}) {
        if (this.#disposed) return null;
        await this.#viewer.refreshSettings();
        const settings = this.#viewer.getSettings();
        // 生效设置还没到、但 Host 一定有 prune 通道时，补读一次再决定天数：
        // 宁可多一次只读请求，也不拿前端默认值去删别人的日志。
        if (settings === null && this.#prune === null) await this.runPrune();
        return this.#viewer.open({ sessionId, directoryName, title });
      }

      closeLogViewer() {
        this.#viewer.close();
      }

      async loadMoreLogLines() {
        return this.#viewer.loadMore();
      }

      setLogSourceFilter(source) {
        this.#viewer.setSourceFilter(source);
      }

      setLogLineRange(from, to) {
        this.#viewer.setLineRange(from, to);
      }

      async #load(entry) {
        if (entry === null || entry.transport !== 'ssh' || entry.terminal !== true) return;
        const sessionId = typeof entry.lastSessionId === 'string' ? entry.lastSessionId.trim() : '';
        if (sessionId === '' || this.#fetchArchive === null) return;
        const key = entry.key;
        this.#selectedKey = key;
        this.#loading = true;
        this.#error = null;
        this.#archive = null;
        this.#archiveKey = key;
        this.#onChange();
        try {
          const result = await Promise.resolve(this.#fetchArchive({ sessionId }));
          if (this.#disposed || this.#selectedKey !== key) return;
          // The Host knows when a record is gone rather than merely unreadable. Only
          // that verdict prunes the entry; a transport failure must not delete
          // someone's history.
          if (result?.ok === false && result.error?.code === 'ssh/archive-not-found') {
            this.#loading = false;
            this.#archive = null;
            this.#archiveKey = key;
            this.#error = null;
            this.#selectedKey = null;
            this.#onMissing?.(key);
            this.#onChange();
            return;
          }
          const archive = result?.value?.archive ?? result?.archive ?? null;
          this.#loading = false;
          this.#error = archive === null ? '没有找到这次会话的记录' : null;
          this.#archive = archive;
          this.#archiveKey = key;
          this.#onChange();
        } catch {
          if (this.#disposed || this.#selectedKey !== key) return;
          this.#loading = false;
          this.#error = '没有找到这次会话的记录';
          this.#archive = null;
          this.#archiveKey = key;
          this.#onChange();
        }
      }
    }
    // @client-src:end
    // @client-src:model/session-view
    // The per-session view projection.
    //
    // Pure functions over one session record: no model, no publishing, no state.
    // The two pieces of model state a view needs — the port catalogue entry and
    // the offline clock — arrive as injected functions.


    /**
     * 过滤条件是否生效。
     *
     * 绝大多数时候没有任何过滤：可见行就是缓冲本身。那条路径必须零成本——每帧重算
     * 一遍 2 万行的过滤（≈5ms）正是「视口只画 40 行、每帧却还是 6.7ms」的另一半原因
     * （review B3）。
     */
    function filtersActive(record) {
      return (record.levelFilter !== null && record.levelFilter !== undefined && record.levelFilter.size > 0)
        || record.tagFilter !== ''
        || record.includeFilter !== ''
        || record.excludeFilter !== '';
    }

    function filterSignature(record) {
      return [
        record.tagMode,
        record.tagFilter,
        record.includeFilter,
        record.excludeFilter,
        [...record.levelFilter].join(','),
      ].join('\u0000');
    }

    function visibleLines(record) {
      const visibleRaw = record.paused
        ? record.lines.slice(0, Math.max(0, record.lines.length - record.pendingLineCount))
        : record.lines;
      // 无过滤：缓冲自己就是可见集合，直接返回（不拷贝、不重建、不 freeze）。
      if (!filtersActive(record)) return visibleRaw;
      // 有过滤：结果按「缓冲引用 + 过滤签名」缓存。滚动/状态变化走缓存，只有新行到达
      // 或过滤条件变化才重算一次。
      const key = filterSignature(record);
      const cache = record.visibleCache;
      if (cache !== undefined && cache !== null && cache.source === visibleRaw && cache.key === key) {
        return cache.value;
      }
      const value = Object.freeze(filterLogLines(visibleRaw, {
        levelFilter: [...record.levelFilter],
        tagFilter: record.tagFilter,
        tagMode: record.tagMode,
        includeFilter: record.includeFilter,
        excludeFilter: record.excludeFilter,
      }));
      record.visibleCache = { source: visibleRaw, key, value };
      return value;
    }

    function lineId(record, target) {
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

    function buildSessionView(record, { portFor, offlineDurationMs }) {
      const isSsh = record.transport === 'ssh';
      const visible = visibleLines(record);
      // 选中集合由模型维护有效性（追加时按裁剪逐条删、整条替换时对账），所以这里
      // 只做一次拷贝与排序，不再每帧扫一遍整条缓冲去筛 id（review B3）。
      const selectedLineIds = Object.freeze([...record.selected].sort((left, right) => left - right));
      return Object.freeze({
        id: record.id,
        transport: isSsh ? 'ssh' : 'serial',
        path: isSsh ? record.label : record.path,
        name: isSsh ? '' : (portFor(record)?.name || ''),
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
        offlineDurationMs: isSsh ? 0 : offlineDurationMs(record),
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
        terminal: isSsh && record.terminal === true,
        cols: isSsh ? record.cols : 0,
        rows: isSsh ? record.rows : 0,
        state: record.state,
        status: record.state,
        statusMessage: record.statusMessage,
        // 点了「断开」即冻结：界面据此把「不再滚动」本身显示成信号；被跳过多少帧
        // 是事实（不是丢了多少行），用于提示里那句「已跳过 N 帧」。
        streamFrozen: record.streamFrozen === true,
        frozenSkippedFrames: record.frozenFrames ?? 0,
        // 恢复后拿快照对账的结论：只有 'unknown' 会让界面说「可能有未显示的数据」，
        // 而且那句话不带数字；丢行数字只来自 Host 自己的账（droppedLines）。
        frozenReconcile: record.frozenReconcile ?? null,
        // 关闭失败但会话还活着：为真时界面显示恢复结果（已恢复刷新 / 刷新未恢复）。
        closeFailure: record.closeFailure ?? null,
        error: record.error,
        external: record.external,
        socketOpen: record.socket !== null,
        lines: record.paused
          ? Object.freeze(record.lines.slice(0, Math.max(0, record.lines.length - record.pendingLineCount)))
          : record.lines,
        visibleLines: visible,
        filteredCount: visible.length,
        lineCount: record.lines.length,
        pendingLines: record.paused ? record.pendingLineCount : 0,
        paused: record.paused,
        autoScroll: record.autoScroll,
        hexView: record.hexView === true,
        // 视口几何：渲染只画这一段，所以面板每次滚动都要把它报上来。
        logScrollTop: Number.isFinite(record.logScrollTop) ? record.logScrollTop : 0,
        logViewportHeight: Number.isFinite(record.logViewportHeight) ? record.logViewportHeight : 0,
        logRowHeight: Number.isFinite(record.logRowHeight) && record.logRowHeight > 0
          ? record.logRowHeight
          : LOG_ROW_HEIGHT,
        // 只在缓冲真的裁掉了最老的行时变；面板据此把修正后的滚动位置写回 DOM。
        logTrimToken: Number.isFinite(record.logTrimToken) ? record.logTrimToken : 0,
        logFollow: record.logFollow !== false,
        // 「贴不贴住尾部」的唯一判据：面板按它同步滚动条，渲染按它决定画尾部还是按
        // scrollTop 画。两处读同一个派生值，不会出现「按跟随画、却没人贴尾」的空白。
        logFollowing: record.autoScroll !== false && record.logFollow !== false && record.paused !== true,
        droppedLines: record.droppedLines,
        // 这条连接因 Host 背压丢掉的行数（见 serial-log-model 的流记账）。
        streamGapLines: record.streamGapLines ?? 0,
        // 是否已经「一段时间没有任何帧」：丢行与断流是两种语义，界面要分开显示。
        streamSilentMs: record.streamSilentMs ?? 0,
        // 被丢的帧里含不带行的 state/event：状态与错误原因可能不同步。
        streamStateStale: record.streamStateStale === true,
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
    // @client-src:end
    // @client-src:model/serial-log-model

    /**
     * The Client state layer for the workbench.
     *
     * This class is deliberately one object holding seven domains. The banner
     * comments below mark the boundaries, and this map is the navigation contract —
     * it says where a change belongs, not what is left to extract:
     *
     *   Ports and drafts      #portModel, #drafts, #draftStates, #newSessionDraft
     *   Session records       #sessions, #tabs, #closedTabIds, #openSocket, #handleFrame
     *   Cards and layout      #activeCardId, #cardLayout, #layout, #splitSessionId
     *   SSH login form        #sshForm, #sshStatus, #sshError, #sshAvailable, #sshController
     *   History and archive   #historyBrowserModel, #archiveView (records live in the store)
     *   Log view              #filterSessionId, selection, search, copy, export
     *   Settings              #settings, #settingsDraft
     *
     * These domains share `#publish()` and the session records, so splitting them
     * into separate objects would replace one readable class with several implicit
     * callback edges. The file is large; the structure is not unclear. Extracting a
     * domain is only worth it when it stops needing `#publish` and the records —
     * which is what `card-layout-state`, `ssh-profile-model`, `history-browser-model`
     * and `session-view` already do.
     *
     * `#cardLayout` is a value object, so a domain that wants to expand a card can
     * be handed it instead of owning the field.
     *
     * `#history` used to be the third shared field: a copy of `SerialLogHistoryStore`
     * that every mutation had to refresh by hand. It is gone — the store owns the
     * records and `#historyEntries()` reads through. A shared *field* became a
     * shared *query*.
     */
    function normalizeGuardSnapshot(value) {
      const source = value !== null && typeof value === 'object' ? value : {};
      const enabled = source.enabled !== null && typeof source.enabled === 'object' ? source.enabled : {};
      const custom = Array.isArray(source.custom)
        ? source.custom.filter((item) => typeof item === 'string' && item.trim() !== '')
        : [];
      const counts = source.counts !== null && typeof source.counts === 'object' && !Array.isArray(source.counts)
        ? Object.fromEntries(Object.entries(source.counts).filter(([, count]) => Number.isInteger(count) && count >= 0))
        : {};
      const rules = Array.isArray(source.rules)
        ? source.rules.filter((rule) => rule !== null && typeof rule === 'object' && typeof rule.id === 'string')
        : [];
      return Object.freeze({
        enabled: Object.freeze({
          A: enabled.A !== false,
          B: enabled.B === true,
          C: enabled.C === true,
          custom: enabled.custom === true,
        }),
        custom: Object.freeze(custom),
        counts: Object.freeze(counts),
        rules: Object.freeze(rules),
      });
    }

    /**
     * 冻结期间仍然丢弃的帧类型：它们要么追加日志行、要么改速率/计数，都会引起
     * 重绘。`state` / `error` / `snapshot` 不在其中——断开结果必须收得到，失败回退
     * 也要靠新快照重新定基。
     */
    const FROZEN_FRAME_TYPES = new Set(['data', 'event', 'stats', 'dropped']);

    class SerialLogModel {
      #portModel;
      #openSession;
      #closeSession;
      #writeSession = null;
      #sshTerminalOpen = null;
      #terminalInput = null;
      #terminalResize = null;
      #terminalActive = null;
      #lastNotifiedActiveSsh = null;
      #openWebSocket;
      #listSessions = null;
      #getCurrentSession = null;
      #settingsStore;
      #settings = SETTINGS_DEFAULTS;
      #settingsDraft = SETTINGS_DEFAULTS;
      /** 每个设置键的来源（user/missing/invalid/unavailable）；保留天数靠它区分「没设」与「设了 3」。 */
      #settingsSources = Object.freeze({});
      #settingsStatus = Object.freeze({ type: 'idle', message: '' });
      #settingsError = '';
      #settingsLoadErrors = EMPTY_LINES;
      #guard = EMPTY_GUARD;
      #guardClass = null;
      #guardGet = null;
      #guardSet = null;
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
      #cardLayout = null;
      #historyBrowserModel = null;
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
      #sshProfileModel = null;
      #draftStorage = null;
      #dshSessionId = null;
      #projectKey = null;
      #historyStore = null;
      #deviceStore = null;
      #deletedLedger = null;
      #sshScopeOverride = null;
      #archiveView = null;
      #terminalArchive = null;
      #terminalArchiveNow = null;
      #logSessionsList = null;
      #logPrune = null;
      #logRead = null;
      #logSettings = null;
      #newSessionOpen = false;
      #newSessionStep = 'choose';
      #newSessionDraft = null;
      #lineSeq = 1_000_000;
      #pollTimer = null;
      #presenceTimer = null;
      #now;
      #notifyTimer = null;
      #lastNotifyAt = 0;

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
        this.#sshTerminalOpen = typeof options.sshTerminalOpen === 'function'
          ? options.sshTerminalOpen
          : (typeof options.openSshTerminal === 'function' ? options.openSshTerminal : null);
        this.#terminalInput = typeof options.terminalInput === 'function' ? options.terminalInput : null;
        this.#terminalResize = typeof options.terminalResize === 'function' ? options.terminalResize : null;
        this.#terminalActive = typeof options.terminalActive === 'function' ? options.terminalActive : null;
        this.#terminalArchive = typeof options.terminalArchive === 'function' ? options.terminalArchive : null;
        this.#terminalArchiveNow = typeof options.terminalArchiveNow === 'function' ? options.terminalArchiveNow : null;
        this.#logSessionsList = typeof options.listLogSessions === 'function' ? options.listLogSessions : null;
        this.#logPrune = typeof options.pruneLogs === 'function' ? options.pruneLogs : null;
        this.#logRead = typeof options.readLogPage === 'function' ? options.readLogPage : null;
        this.#logSettings = typeof options.logSettings === 'function' ? options.logSettings : null;
        this.#listSessions = typeof options.listSessions === 'function' ? options.listSessions : null;
        this.#getCurrentSession = typeof options.getCurrentSession === 'function' ? options.getCurrentSession : null;
        this.#guardGet = typeof options.guardGet === 'function' ? options.guardGet : null;
        this.#guardSet = typeof options.guardSet === 'function' ? options.guardSet : null;
        this.#now = typeof options.now === 'function' ? options.now : Date.now;
        this.#settingsStore = options.settingsStore ?? new SerialLogSettingsStore(null);
        if (!this.#settingsStore || typeof this.#settingsStore.get !== 'function') {
          throw new TypeError('SerialLogModel needs a settings store');
        }
        this.#dshSessionId = typeof options.dshSessionId === 'string' && options.dshSessionId.trim() !== ''
          ? options.dshSessionId.trim()
          : null;
        this.#projectKey = typeof options.projectKey === 'string' && options.projectKey.trim() !== ''
          ? options.projectKey.trim()
          : null;
        this.#sshProfileModel = new SshProfileModel({
          list: typeof options.sshProfilesList === 'function' ? options.sshProfilesList : null,
          repair: typeof options.sshProfileRepair === 'function' ? options.sshProfileRepair : null,
          rotate: typeof options.sshProfileRotate === 'function' ? options.sshProfileRotate : null,
          update: typeof options.sshProfileUpdate === 'function' ? options.sshProfileUpdate : null,
          remove: typeof options.sshProfileDelete === 'function' ? options.sshProfileDelete : null,
          projectKey: this.#projectKey,
        });
        this.#sshProfileModel.subscribe(() => this.#publish());
        this.#cardLayout = new CardLayoutState();
        // 删除台账要在 HistoryBrowserModel 构造**之前**就位：构造时会把已记录的删除
        // 读进内存，刷新之后「已删除 vs 无记录」才有据可依。
        // 不传就自己建一个**带 localStorage** 的：传 null 等于台账永远空，刷新后
        // 又退回「无记录」——那正是评审点名的那个缺陷。
        this.#deletedLedger = options.deletedLedger ?? new SerialLogDeletedLedger();
        // 落盘日志的三条 RPC 都带调用方作用域：Host 只认从 `dshSessionId` 推出的项目，
        // 界面把当前会话 id 一起发过去，所以不传 projectKey 也不会被当成默认项目。
        const withScope = (payload) => ({
          ...(payload ?? {}),
          ...this.#scopeRequest(),
        });
        this.#historyBrowserModel = new HistoryBrowserModel({
          entries: () => this.#historyBrowserEntries(),
          fetchArchive: this.#terminalArchive,
          onChange: () => this.#publish(),
          // The Host reported the record gone, so the row goes too instead of
          // sitting there opening onto "record not found" forever.
          onMissing: (key) => {
            if (this.#historyStore !== null && typeof this.#historyStore.remove === 'function') {
              this.#historyStore.remove(key);
            }
          },
          listLogSessions: this.#logSessionsList === null
            ? null
            : () => this.#logSessionsList(withScope({})),
          pruneLogs: this.#logPrune === null
            ? null
            : request => this.#logPrune(withScope(request)),
          viewer: new ArchiveViewerModel({
            onChange: () => this.#publish(),
            fetchPage: this.#logRead === null ? null : request => this.#logRead(withScope(request)),
            fetchSettings: this.#logSettings === null ? null : () => this.#logSettings(withScope({})),
          }),
          // 设置项「日志保留天数」的**真实读者**：只有用户显式设置过才下发。
          // 「键不存在 / 读异常 / 值非法」都不是用户表态，必须返回 null，让 Host 用自己
          // 生效的值；前端默认 3 绝不能被当成用户设置发出去（评审实测过这个缺陷）。
          readRetentionDays: () => this.#readRetentionDays(),
          deletedLedger: this.#deletedLedger,
        });
        this.#historyStore = options.historyStore ?? new SerialLogHistoryStore(null);
        // Devices and session history are separate lifetimes: 设备管理 owns its
        // rows, history owns its logs. They briefly share a store, which made
        // deleting a history row forget the device.
        this.#deviceStore = options.deviceStore ?? new SerialLogDeviceStore(null);
        this.#seedDevicesFromHistory();
        if (typeof this.#settingsStore.load === 'function') this.#settingsStore.load();
        const stored = this.#settingsStore.get() || {};
        this.#settingsSources = this.#readSettingsSources();
        const settings = Object.freeze({
          ...SETTINGS_DEFAULTS,
          ...stored,
          sendMode: stored.sendMode === 'cli' ? 'cli' : 'composer',
        });
        this.#settings = settings;
        this.#settingsDraft = Object.freeze(this.#draftOf(settings));
        const loadErrors = typeof this.#settingsStore.getErrors === 'function'
          ? this.#settingsStore.getErrors()
          : EMPTY_LINES;
        this.#settingsLoadErrors = Array.isArray(loadErrors) ? loadErrors : EMPTY_LINES;
        this.#draftStorage = options.draftStorage ?? defaultSshDraftStorage();
        this.#restoreSshDraft();
        this.#sendMode = settings.sendMode;
        this.#snapshot = Object.freeze(this.#buildSnapshot());
        if (this.#guardGet !== null) void this.refreshGuard();
      }

      getSnapshot = () => this.#snapshot;

      /**
       * 从 store 读每个键的来源。老 store 没有 `getSources` 时返回空对象——调用方按
       * 「不知道来源」处理，绝不把它当成用户设置。
       */
      #readSettingsSources() {
        if (typeof this.#settingsStore.getSources !== 'function') return Object.freeze({});
        const sources = this.#settingsStore.getSources();
        return sources !== null && typeof sources === 'object'
          ? Object.freeze({ ...sources })
          : Object.freeze({});
      }

      /** 保留天数的来源：user / unset / invalid / unreadable。 */
      #retentionSource() {
        const source = this.#settingsSources.logRetentionDays;
        if (source === 'user') return 'user';
        if (source === 'invalid') return 'invalid';
        if (source === 'unavailable') return 'unreadable';
        return 'unset';
      }

      /** 只有用户显式设置过才返回数字；其余一律 null（让 Host 用自己生效的值）。 */
      #readRetentionDays() {
        if (this.#retentionSource() !== 'user') return null;
        const value = this.#settings.logRetentionDays;
        return Number.isInteger(value) ? value : null;
      }

      /** 设置草稿：未设置/非法/读不到时，保留天数在框里是空（null），不是一个默认 3。 */
      #draftOf(settings) {
        const draft = { ...settings };
        if (this.#retentionSource() !== 'user') draft.logRetentionDays = null;
        return draft;
      }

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
          if (this.#sshProfileModel.canList) void this.refreshSshProfiles();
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

      // ──── Ports and drafts ────────────────────────────────────────────────────────────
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
                result = await Promise.resolve().then(() => this.#listSessions(this.#scopeRequest(), controller.signal));
              } catch (error) {
                result = { ok: false, error: errorFromThrow(error) };
              }
            }
            if (result !== null && result.ok === true) {
              this.#sessionListAvailable = true;
              const value = result.value ?? {};
              // The Host resolves the caller's project from its own session store
              // and reports it back. Adopt it: otherwise the client compares
              // `session/list` results against a key it never learned and rejects
              // sessions the Host just approved.
              this.#adoptProjectKey(value);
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
              // `session/current` is the fallback when `session/list` is missing: it
              // can teach the key, but it must never override the authoritative one.
              if (this.#projectKey === null) this.#adoptProjectKey(value);
              const raw = value.session === undefined ? value.activeSession : value.session;
              if (raw !== null && raw !== undefined) {
                this.#adopt(raw, {
                  external: true,
                  activateOnFirst: true,
                  projectKey: value.projectKey,
                });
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

      setDshSessionId = (sessionId) => {
        if (this.#disposed) return;
        const next = typeof sessionId === 'string' && sessionId.trim() !== '' ? sessionId.trim() : null;
        if (next === this.#dshSessionId) return;
        this.#dshSessionId = next;
        // A different caller can live in a different project. Drop the key before
        // re-listing: sending the previous project's key would let the Host fall
        // back to it whenever it cannot resolve the new session, and every local
        // consumer would keep showing the previous project until the answer lands.
        this.#projectKey = null;
        // Do not rebuild every session view here. The main view has just switched,
        // so this publish only drops the previous project's scoped lists; the new
        // scope's list is fetched after the switch has painted.
        this.#listController?.abort();
        this.#listController = null;
        this.#listRequest = null;
        this.#publishLight({
          projectKey: null,
          reusableDevices: EMPTY_LINES,
          history: EMPTY_LINES,
          archivedHistory: EMPTY_LINES,
          recentHistory: EMPTY_LINES,
          historyBrowser: Object.freeze({
            ...(this.#snapshot.historyBrowser ?? {}),
            entries: EMPTY_LINES,
            selectedKey: null,
            archive: null,
            loading: true,
          }),
        });
        // A macrotask, not a microtask: the conversation switch paints first, then
        // the Host round-trip and the full snapshot rebuild run. The SSH profile
        // scope follows the adopted key inside refreshSessions, so it is not reset
        // to null here.
        setTimeout(() => {
          if (this.#disposed || this.#dshSessionId !== next) return;
          void this.refreshSessions();
        }, 0);
      };

      /**
       * The panel's project. The Host's `session/list` filters by it, so a change
       * has to re-list: `#reconcileSessions` then drops every record the Host no
       * longer reports for the new scope, which is what stops the previous
       * project's sessions from lingering in the rail and tab strip.
       */
      setProjectKey = (projectKey) => {
        if (this.#disposed) return;
        const next = typeof projectKey === 'string' && projectKey.trim() !== '' ? projectKey.trim() : null;
        if (next === this.#projectKey) return;
        this.#projectKey = next;
        this.#sshProfileModel.setProjectKey(next);
        // A list already in flight was asked with the old scope; drop it rather
        // than letting its answer reconcile against the new one.
        this.#listController?.abort();
        this.#listController = null;
        this.#listRequest = null;
        void this.refreshSessions();
        this.#publish();
      };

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
        this.#publish();
        return true;
      };

      pollCurrentSession = () => this.refreshSessions();

      /**
       * Resubscribe this session's log stream.
       *
       * A new WebSocket is answered with a fresh snapshot of the bounded ring
       * buffer and a restarted `streamSeq` baseline, so the dropped range is
       * rebuilt from what the Host still holds. This is the notice's action.
       *
       * 缺口不在这里清：只有新快照到达（`#trackStreamAccounting` 的快照分支）才算
       * 重新定基。开流失败时提示必须原地保留，否则一次失败的重载会把唯一证据抹掉。
       *
       * 冻结期间不许手动重载：重载会把新快照整段换进面板，等于解冻刷新，与
       * 「正在断开…（已停止刷新）」自相矛盾。失败回退走的是先解冻再重载的路径。
       */
      reloadStream = (sessionId) => {
        if (this.#disposed) return false;
        const record = this.#sessions.get(typeof sessionId === 'string' ? sessionId : '') ?? null;
        if (record === null) return false;
        if (record.streamFrozen === true) return false;
        // 先开新流、拿到 socket 才关旧流：开不起来时旧流还在出数据，不会出现
        // 「旧流被掐死、新流没起来、界面却写着已恢复刷新」的面板。
        const attached = this.#attachSocket(record, record.socket);
        if (attached === null) {
          // 旧连接还在：它的计数基线必须原样留着，否则下一帧会被当成新连接，
          // 冻结窗口里被跳过的行就没人报了。
          this.#publish();
          return false;
        }
        // 新连接从新基线开始；累计缺口等它的快照说话（快照分支重新定基）。
        record.streamSeq = null;
        record.streamLines = null;
        record.streamDroppedFrames = null;
        this.#publish();
        return true;
      };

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
          let dirty = false;
          for (const record of this.#sessions.values()) {
            // 冻结期间不再刷新：静默计时的任何变化都只会换来一次没有意义的 repaint。
            if (record.streamFrozen === true) continue;
            if (isPresenceState(record.state) || record.state === 'reconnecting') dirty = true;
            // B1：连接期间 Host 每秒一帧 stats 心跳，所以「多久没收到帧」是干净判据。
            // 秒数每秒递增，静默期间每秒刷新一次这条提示，不是每帧。
            const silentMs = this.#streamSilentMs(record);
            if (silentMs !== record.streamSilentMs) {
              record.streamSilentMs = silentMs;
              dirty = true;
            }
          }
          if (dirty) this.#publish();
        }, 1000);
        this.#presenceTimer.unref?.();
      }

      /** 距最后一次收到帧多久；只有 `connected` 且开流中才算静默。 */
      #streamSilentMs(record) {
        // SSH 的 transcript 流没有每秒 stats 心跳，空闲是正常输出节奏；
        // 静默判据只对串口会话成立（它的心跳是每秒一帧）。
        if (record.transport === 'ssh') return 0;
        if (record.state !== 'connected' || record.socket === null) return 0;
        if (!Number.isFinite(record.streamLastFrameAt)) return 0;
        const elapsed = this.#now() - record.streamLastFrameAt;
        return elapsed >= STREAM_SILENT_TIMEOUT_MS ? elapsed : 0;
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

      /**
       * Adopt the project key the Host reported for this caller. This is the only
       * way `#projectKey` becomes known (besides an explicit `setProjectKey`): the
       * client never derives one from the browser environment.
       */
      #adoptProjectKey(value) {
        if (value === null || typeof value !== 'object') return;
        const projectKey = value.projectKey;
        if (typeof projectKey !== 'string' || projectKey === '' || projectKey === this.#projectKey) return;
        this.#projectKey = projectKey;
        this.#sshProfileModel.setProjectKey(projectKey);
      }

      /**
       * The scope an RPC carries. `dshSessionId` is the authoritative half: the Host
       * derives the project from its own session store, so a panel that never
       * learned its workspace still acts in the right one. The key is only sent
       * once the Host has reported it — the client never invents one.
       */
      #scopeRequest() {
        const request = { scopeLevel: normalizeScopeLevel(this.#settings.scopeLevel) };
        if (this.#projectKey !== null) request.projectKey = this.#projectKey;
        if (this.#dshSessionId !== null) request.dshSessionId = this.#dshSessionId;
        return request;
      }

      /** The same scope, as a stream query string. */
      #scopeQuery() {
        const query = this.#projectKey === null ? '' : `&projectKey=${encodeURIComponent(this.#projectKey)}`;
        return this.#dshSessionId === null ? query : `${query}&dshSessionId=${encodeURIComponent(this.#dshSessionId)}`;
      }

      #historyKeyOf(record) {
        return record.transport === 'ssh'
          ? `ssh:${record.id}`
          : `serial:${record.id || record.stableId || record.path}`;
      }

      /**
       * Project isolation is a hard rule, not a preference: a session recorded in
       * another project must never be listed, opened or reused here.
       *
       * `#projectKey` is a Host fact, adopted from `session/list`. Until it has
       * arrived the panel cannot tell whose records it is holding, so it shows
       * none: an unknown scope is never widened to the default project or to
       * every project. This is the one predicate every consumer goes through;
       * none of them handles "unknown" on its own.
       */
      #visibleInScope(entry) {
        if (entry === null || typeof entry !== 'object') return false;
        const level = normalizeScopeLevel(this.#settings.scopeLevel);
        if (level === 'project' && this.#projectKey === null) return false;
        return entryVisible(entry, {
          level,
          projectKey: this.#projectKey,
          dshSessionId: this.#dshSessionId,
        });
      }

      #visibleHistory() {
        return this.#historyEntries().filter(entry => this.#visibleInScope(entry));
      }

      /**
       * An entry that can never produce a detail pane does not belong in the
       * history list. This gate is deliberately on the browser projection, not on
       * `#visibleHistory()`: the rail's reusable-device list reads the same
       * records and must keep a device the moment it is seen, whether or not the
       * session ever produced output.
       */
      #historyIsDisplayable(entry) {
        if (entry.transport === 'ssh' && entry.terminal === true) return entry.lastSessionId !== '';
        return Array.isArray(entry.lines) && entry.lines.length > 0;
      }

      #visibleArchivedHistory() {
        return this.#visibleHistory().filter(entry => entry.archivedAt !== null);
      }

      /** History browser shows closed sessions only; a live session is not history. */
      #historyBrowserEntries() {
        return this.#visibleHistory().filter(entry =>
          this.#historyIsDisplayable(entry)
          && (entry.archivedAt !== null
            || (entry.lastSessionId !== '' && !this.#sessions.has(entry.lastSessionId))));
      }

      /**
       * The device identity a record belongs to. Two sessions on the same COM port
       * or the same SSH endpoint are one device; the session id is not the key.
       */
      #deviceKeyOf(entry) {
        if (entry === null || typeof entry !== 'object') return '';
        return entry.transport === 'ssh'
          ? `ssh:${entry.profileId || entry.identityFile || 'legacy'}:${entry.user}@${entry.host}:${entry.port}`
          : `serial:${entry.stableId || entry.path}`;
      }

      /**
       * 设备管理 reads the device store, not session history. Deleting a history
       * row must not make the device disappear, and deleting a device must not
       * erase the logs of the sessions it was used in.
       */
      #reusableDevices() {
        if (this.#deviceStore === null) return [];
        const ports = Array.isArray(this.#portModel?.getSnapshot?.()?.ports)
          ? this.#portModel.getSnapshot().ports
          : [];
        return this.#deviceStore.list()
          .filter(entry => this.#visibleInScope(entry))
          .map((entry) => {
            const port = ports.find((item) => (entry.stableId && item.stableId === entry.stableId)
              || (entry.path && item.path === entry.path)) ?? null;
            return Object.freeze({
              ...entry,
              currentPath: port?.path ?? entry.path,
              inUse: port?.inUse === true,
            });
          })
          .sort((left, right) => (right.lastUsedAt ?? 0) - (left.lastUsedAt ?? 0));
      }

      /** First run after the split: keep whatever 设备管理 already showed. */
      #seedDevicesFromHistory() {
        if (this.#deviceStore === null || this.#deviceStore.isInitialized()) return;
        const history = this.#historyEntries();
        if (history.length === 0) return;
        // Oldest first so the newest record wins the device's `lastUsedAt`.
        for (const entry of [...history].reverse()) this.#rememberDevice(entry);
      }

      #rememberDevice(entry) {
        if (this.#deviceStore === null || entry === null || typeof entry !== 'object') return;
        const key = this.#deviceKeyOf(entry);
        if (key === '') return;
        this.#deviceStore.remember({ ...entry, key });
      }

      /**
       * The history records. `SerialLogHistoryStore` owns them; this is a read,
       * not a cached copy, so no mutation has to remember to refresh anything.
       */
      #historyEntries() {
        return typeof this.#historyStore?.list === 'function' ? this.#historyStore.list() : [];
      }

      #markArchived(key, at = this.#now()) {
        if (this.#historyStore === null || typeof this.#historyStore.markArchived !== 'function') return;
        this.#historyStore.markArchived(key, at);
      }

      #deviceLabelFor(record) {
        if (record.transport !== 'ssh') return record.name || record.path || record.stableId || '';
        const profile = this.#sshProfileModel.profiles.find(entry => entry.id === record.profileId) ?? null;
        if (profile !== null) {
          const alias = textValue(profile.alias);
          if (alias !== '') return alias;
        }
        return `${record.user}@${record.host}:${record.port}`;
      }

      /** Resolve a history record's current COM path by stable id when it is empty. */
      #resolveHistoryPath(entry) {
        const stored = textValue(entry.path);
        if (stored !== '') return stored;
        const stableId = textValue(entry.stableId);
        if (stableId === '') return '';
        const snapshot = this.#portModel?.getSnapshot?.();
        const ports = Array.isArray(snapshot?.ports) ? snapshot.ports : [];
        const match = ports.find((port) => port.stableId === stableId);
        return textValue(match?.path);
      }

      #rememberRecord(record) {
        if (record === null || typeof record !== 'object' || this.#historyStore === null) return;
        const historyLines = Array.isArray(record.lines)
          ? record.lines.slice(-HISTORY_LINES_PER_SESSION).map(line => {
            const text = String(line.text ?? '')
              .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')
              .replace(/\[[0-9;?]*[A-Za-z]/g, '')
              .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
              .replace(/[\r\n]/g, ' ');
            return {
              text: text.slice(0, 512),
              hostTime: Number.isFinite(line.hostTime) ? line.hostTime : null,
              source: typeof line.source === 'string' ? line.source : null,
              kind: typeof line.kind === 'string' ? line.kind : null,
            };
          })
          : [];
        const entry = {
          key: this.#historyKeyOf(record),
          transport: record.transport,
          origin: record.origin ?? 'unknown',
          label: record.transport === 'ssh'
            ? (record.name || record.label || `${record.user}@${record.host}`)
            : (record.path || record.stableId),
          name: record.name ?? '',
          deviceLabel: this.#deviceLabelFor(record),
          dshSessionId: record.dshSessionId ?? '',
          projectKey: record.projectKey ?? '',
          lastSessionId: record.id ?? '',
          createdAt: record.createdAt ?? null,
          lastUsedAt: this.#now(),
          archivedAt: null,
          lines: historyLines,
          ...record.transport === 'ssh'
            ? {
              host: record.host,
              user: record.user,
              port: record.port,
              identityFile: record.identityFile ?? '',
              profileId: record.profileId ?? '',
              authMode: record.profileId
                ? 'managed'
                : (record.identityFile ? 'external' : 'legacy'),
              terminal: record.terminal === true,
            }
            : {
              path: record.path,
              stableId: record.stableId,
              baudRate: record.baudRate,
              kind: record.kind,
              presencePolicy: record.presencePolicy ?? DEFAULT_PRESENCE_POLICY,
              dataBits: record.dataBits,
              parity: record.parity,
              stopBits: record.stopBits,
              flow: record.flow,
              rts: record.rts === true,
              dtr: record.dtr === true,
              autoReconnect: record.autoReconnect === true,
            },
        };
        this.#historyStore.remember(entry);
        this.#rememberDevice(entry);
      }

      // ──── Session records and stream frames ───────────────────────────────────────────
      #adopt(raw, options = {}) {
        const normalized = normalizeSessionInfo(raw);
        if (normalized === null) return null;
        let projectKey = normalized.projectKey;
        if (projectKey === '') {
          // An open response describes the device, not its provenance: a session
          // this panel opened inherits the scope it was opened in. Any other
          // response has to state the key itself.
          if (options.openedHere === true) projectKey = this.#projectKey ?? '';
          else if (typeof options.projectKey === 'string') projectKey = options.projectKey;
        }
        const info = { ...normalized, projectKey };
        // One predicate for every path into the model — list, current, attach,
        // open — so no path can skip project isolation.
        if (!this.#visibleInScope(info)) return null;
        const external = options.external === true;
        let record = this.#sessions.get(info.id) ?? null;
        let created = false;
        if (record === null) {
          record = this.#createRecord(info, external);
          this.#sessions.set(record.id, record);
          created = true;
        } else {
          this.#mergeRecordInfo(record, info);
        }
        if (created) this.#rememberRecord(record);
        if (options.tab !== false
          && !this.#tabs.includes(record.id)
          && !this.#closedTabIds.has(record.id)) {
          this.#tabs.push(record.id);
        }
        if (options.activate === true
          || (options.activateOnFirst === true && this.#activeSessionId === null)) {
          this.#activeSessionId = record.id;
          this.#activeCardId = record.id;
          this.#cardLayout.expandedId = record.id;
          this.#cardLayout.touched = true;
        }
        // Auto-expand only the first card of a fresh model. Once the user has
        // touched the rail, stream frames must never re-open a collapsed card.
        if (created && !this.#cardLayout.touched && this.#cardLayout.expandedId === null) {
          this.#cardLayout.expandedId = record.id;
        }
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
          name: transport === 'ssh' ? info.name ?? '' : '',
          label: transport === 'ssh' ? info.label : '',
          identityFile: transport === 'ssh' ? info.identityFile ?? '' : '',
          profileId: transport === 'ssh' ? info.profileId ?? '' : '',
          terminal: transport === 'ssh' && info.terminal === true,
          cols: transport === 'ssh' && Number.isInteger(info.cols) ? info.cols : SSH_TERMINAL_DEFAULT_COLS,
          rows: transport === 'ssh' && Number.isInteger(info.rows) ? info.rows : SSH_TERMINAL_DEFAULT_ROWS,
          input: transport === 'ssh' ? normalizeTerminalInputState(info.input) : null,
          sshPassword: '',
          presencePolicy: info.presencePolicy ?? DEFAULT_PRESENCE_POLICY,
          lastSeen: info.lastSeen ?? null,
          offlineSince: info.offlineSince ?? (isPresenceState(state) ? this.#now() : null),
          reconnectAttempt: info.reconnectAttempt ?? null,
          restoredAt: null,
          restoredFromPath: '',
          restoredTimer: null,
          state,
          statusMessage: '',
          error: info.error ?? null,
          external,
          origin: info.origin ?? 'unknown',
          dshSessionId: info.dshSessionId ?? '',
          projectKey: info.projectKey ?? '',
          createdAt: info.createdAt ?? null,
          socket: null,
          lines: EMPTY_LINES,
          pendingLineCount: 0,
          paused: false,
          autoScroll: true,
          hexView: false,
          // 视口渲染只画看得见的行，所以界面必须把「滚到哪、视口多高、行高多少」报
          // 回来：行高固定，`logScrollTop ÷ 行高` 就是屏幕首行下标。0 表示还没量过。
          logScrollTop: 0,
          logViewportHeight: 0,
          // 行高由界面按真实 DOM 复核，CSS 被覆盖（主题/用户样式）时几何跟着实测值走。
          logRowHeight: LOG_ROW_HEIGHT,
          // 环形缓冲满时最老的 k 行被裁掉：视口按 scrollTop 定位，前面少了 k 行就要
          // 把滚动位置一起往回挪，读者才不会觉得内容自己在动。token 只在真裁掉行时
          // 递增，面板靠它决定要不要把修正后的位置写回 DOM。
          logTrimToken: 0,
          // True while the paint follows the newest line; false once the human
          // scrolls up. 几何本身只看 scrollTop，这个标志只决定「要不要贴住尾部」。
          logFollow: true,
          droppedLines: 0,
          // 流连续性基线（见 #trackStreamAccounting）：当前 WebSocket 的累计计数，
          // 以及这条连接因 Host 背压丢掉的行数。换连接时由快照重新定基。
          streamSeq: null,
          streamLines: null,
          streamGapLines: 0,
          // 上一次送达帧里的 Host 丢弃帧数：用来识别“被丢的不只是计数的 data/stats，
          // 还有不带行的 state 帧”，那意味着状态/错误原因可能不同步。
          streamDroppedFrames: null,
          streamStateStale: false,
          // 点「断开」那一刻就冻结（见 closeSession）：冻结期间 data/event/stats/
          // dropped 只计数、不落盘也不重绘；state/error/snapshot 照收。
          streamFrozen: false,
          // 冻结窗口里被拒收的帧数与行数：帧数是界面上的事实（「已跳过 N 帧」），
          // 行数只用于恢复时和快照对账，不上界面、也不折成缺口。
          frozenFrames: 0,
          frozenLines: 0,
          // 点下去那一刻面板已有的行数与 Host 已报的环形缓冲丢失数：恢复后拿快照
          // 对账用，用来判断「快照是否补回了冻结窗口」而不是凭空报一个缺口。
          frozenLinesAtFreeze: 0,
          frozenDroppedBefore: 0,
          // 冻结窗口的对账结论：pending（等快照）/ recovered（快照补齐）/ missing
          // （Host 自己报了永久丢失，数字以它为准）/ unknown（决断不了，只给无数字提示）。
          frozenReconcile: null,
          // 关闭失败后保留失败原因：会话其实还活着，界面据此显示恢复结果。
          closeFailure: null,
          // 冻结超时的兜底定时器：宿主卡死/链路断了就永远不回话，界面不能陪它一起
          // 冻着。每次点「断开」重置同一个定时器，不叠加。
          freezeTimer: null,
          // 关闭结局：只有关闭 RPC 的结果才写（'closed' / 'failed'）。冻结兜底超时
          // 用它分辨「真收尾了」与「只是日志流自己掉了」。
          closeOutcome: null,
          // 最后一次收到任何帧的时间：没有帧就没有证据，B1 的静默判据靠它。
          streamLastFrameAt: null,
          streamSilentMs: 0,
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
        if (info.origin && info.origin !== 'unknown') record.origin = info.origin;
        if (info.dshSessionId !== '') record.dshSessionId = info.dshSessionId;
        if (info.projectKey !== '') record.projectKey = info.projectKey;
        if (info.createdAt !== null) record.createdAt = info.createdAt;
        if (info.transport === 'ssh' && record.transport === 'ssh') {
          if (info.host !== '') record.host = info.host;
          if (info.user !== '') record.user = info.user;
          if (Number.isInteger(info.port) && info.port > 0) record.port = info.port;
          if (info.label !== '') record.label = info.label;
          if (info.identityFile !== '') record.identityFile = info.identityFile;
          if (info.profileId !== '') record.profileId = info.profileId;
          if (info.terminal === true) record.terminal = true;
          if (Number.isInteger(info.cols) && info.cols > 0) record.cols = info.cols;
          if (Number.isInteger(info.rows) && info.rows > 0) record.rows = info.rows;
          if (info.input !== null && info.input !== undefined) record.input = normalizeTerminalInputState(info.input);
          if (info.state !== null) record.state = info.state;
          if (info.error !== null) record.error = info.error;
          else if (info.state === 'connected') record.error = null;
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
              this.#scheduleRestoredClear(record);
            }
          }
        }
      }

      #openSocket(record) {
        if (this.#disposed || record === null || record.socket !== null) return;
        this.#attachSocket(record, null);
      }

      /**
       * 装一条新流；`previous` 是它要顶替的旧流。新流建好之前不动旧的：开流失败时
       * 旧流仍在出数据，面板不会出现「一条流都没有」的静默状态。
       */
      #attachSocket(record, previous) {
        let socket;
        try {
          socket = this.#openWebSocket('/serialLog/stream?sessionId=' + encodeURIComponent(record.id)
            + this.#scopeQuery());
        } catch (error) {
          record.error = normalizeError({
            code: 'serialLog/stream-open-failed',
            message: errorMessage(error),
          }, 'serialLog/stream-open-failed');
          record.state = 'error';
          return null;
        }
        if (!socket
          || typeof socket.addEventListener !== 'function'
          || typeof socket.close !== 'function') {
          record.error = normalizeError({ code: 'serialLog/stream-invalid' }, 'serialLog/stream-invalid');
          record.state = 'error';
          return null;
        }
        record.socket = socket;
        // 静默计时从“开流”起算：一条从来没送来过任何帧的流同样要被判为中断，
        // 否则最坏的情况（订阅后一帧都没有）反而不会提示。
        record.streamLastFrameAt = this.#now();
        record.streamSilentMs = 0;
        socket.addEventListener('open', () => {
          if (this.#disposed || record.socket !== socket) return;
          // 握手可能比开流慢很多：静默计时从「真正连上」重新起算，否则慢握手会
          // 一上来就被判成 3 s 没帧。
          record.streamLastFrameAt = this.#now();
          record.streamSilentMs = 0;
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
          // 恢复后换上的新流又倒了：提示必须跟着改口，不能留着「已恢复刷新」。
          if (record.closeFailure !== null && record.closeFailure.recovery === 'resumed') {
            record.closeFailure = Object.freeze({ ...record.closeFailure, recovery: 'recovery-failed' });
          }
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
        // 新流已经挂好，旧流才关：它的监听器用 socket 身份守卫，之后的帧一律忽略。
        if (previous !== null && previous !== undefined && previous !== socket) {
          try { previous.close(); } catch { /* the carrier may already be closed */ }
        }
        return socket;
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

        // 冻结（点了「断开」、宿主还没回话）期间只停“进站数据”：这些帧既不追加
        // 日志也不触发重绘，只记账。冻结不等于丢数据——宿主侧仍然归档，需要时重拉
        // 快照；`state` 帧必须继续处理，否则收不到「已断开」，失败也无从回退。
        if (record.streamFrozen === true && FROZEN_FRAME_TYPES.has(frame.type)) {
          record.frozenFrames += 1;
          if (frame.type === 'data') {
            record.frozenLines += Array.isArray(frame.lines) ? frame.lines.length : 0;
          } else if (frame.type === 'event') {
            // 防御性分支：当前 Host 不发 `event` 帧（事件走 data 追加行），这里按
            // 一行下限记，将来真有生产者也不会漏账。
            record.frozenLines += 1;
          }
          // 链路仍然活着（不该冻结之后又冒出一条「中断 N 秒」），但不发布：
          // 冻结期间任何一次通知都是一次重绘。
          record.streamLastFrameAt = this.#now();
          return;
        }

        // 任何一帧都是链路还活着的证据；有帧到达，静默提示立即收掉。
        record.streamLastFrameAt = this.#now();
        if (record.streamSilentMs !== 0) record.streamSilentMs = 0;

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
              if (info.terminal === true) record.terminal = true;
              if (Number.isInteger(info.cols) && info.cols > 0) record.cols = info.cols;
              if (Number.isInteger(info.rows) && info.rows > 0) record.rows = info.rows;
              record.state = info.state ?? record.state;
              if (info.error !== null) record.error = info.error;
              else if (info.state === 'connected') record.error = null;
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
                this.#scheduleRestoredClear(record);
                record.offlineSince = null;
                record.error = null;
              }
            }
          }
          record.lines = this.#adoptLines(record, normalizeLines(capLines(Array.isArray(frame.lines) ? frame.lines : EMPTY_LINES)), record.selected);
          record.pendingLineCount = record.paused ? record.lines.length : 0;
          // 快照整条替换了缓冲：旧的滚动位置可能落在线尾之外，夹回来。（不夹的话渲染
          // 窗口会被夹到尾部、DOM 的滚动条又被浏览器夹回底部，读者被静默弹到底部。）
          record.logScrollTop = Math.min(
            record.logScrollTop,
            Math.max(0, record.lines.length * record.logRowHeight - record.logViewportHeight),
          );
          // 选中集合跟着新缓冲对账：整条替换是唯一需要全表核对的地方。
          this.#pruneSelection(record);
          const dropped = Number(frame.droppedLines);
          if (Number.isFinite(dropped)) record.droppedLines = Math.max(0, Math.round(dropped));
          this.#trackStreamAccounting(record, frame, 0);
          // 冻结窗口有没有丢，靠这一帧对账（不折回、不猜数字）；结论只决定界面
          // 说什么，「已丢弃 N 行」这类数字永远只来自 Host 自己的账。
          if (record.frozenReconcile === 'pending' || record.frozenReconcile === 'unknown') {
            const reconciled = this.#reconcileFrozenWindow(record, frame);
            if (reconciled !== null) record.frozenReconcile = reconciled;
          }
          record.error = null;
          this.#publish();
          return;
        }

        if (frame.type === 'data') {
          // 行数按 Host 报的原样记：normalizeLines 可能会筛掉不合法的行，
          // 用它算缺口会和 Host 的账对不上。
          this.#trackStreamAccounting(record, frame, Array.isArray(frame.lines) ? frame.lines.length : 0);
          const incoming = this.#adoptLines(record, normalizeLines(capLines(Array.isArray(frame.lines) ? frame.lines : EMPTY_LINES)));
          if (incoming.length === 0) return;
          this.#appendLines(record, incoming);
          if (record.paused) record.pendingLineCount += incoming.length;
          if (record.state === 'connecting' || record.state === 'idle') record.state = 'connected';
          record.error = null;
          this.#publish({ throttle: true });
          return;
        }

        if (frame.type === 'dropped') {
          const count = Number(frame.count);
          const total = Number(frame.total);
          record.droppedLines = Number.isFinite(total)
            ? Math.max(0, Math.round(total))
            : record.droppedLines + (Number.isFinite(count) ? Math.max(0, Math.round(count)) : 0);
          // A full buffer drops lines on every receiving frame, so this counter
          // rides along with the throttled repaint instead of forcing its own.
          this.#publish({ throttle: true });
          return;
        }

        if (frame.type === 'stats') {
          const bytesPerSecond = Number(frame.bytesPerSecond);
          const linesPerSecond = Number(frame.linesPerSecond);
          const droppedLines = Number(frame.droppedLines);
          if (Number.isFinite(bytesPerSecond)) record.bytesPerSecond = Math.max(0, bytesPerSecond);
          if (Number.isFinite(linesPerSecond)) record.linesPerSecond = Math.max(0, linesPerSecond);
          if (Number.isFinite(droppedLines)) record.droppedLines = Math.max(0, Math.round(droppedLines));
          this.#trackStreamAccounting(record, frame, 0);
          this.#publish();
          return;
        }

        if (frame.type === 'state') {
          const state = normalizeSessionState(frame.state);
          if (state !== null) {
            // 一帧完整的 state 把状态、message、code 一起带来，之前被丢的 state
            // 帧就不再算“可能不同步”。
            record.streamStateStale = false;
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
              this.#scheduleRestoredClear(record);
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
              // `disconnected` 是真正的结局：等宿主回话的兜底定时器到此为止；已经
              // 喊过的「断开未响应」也要撤掉——同一块面板不许同时说「未响应」和
              // 「已断开」（评审 Q2 的 5001 ms 边界）。
              this.#clearFreezeTimeout(record);
              if (record.closeFailure !== null && record.closeFailure.recovery === 'timeout') {
                record.closeFailure = null;
              }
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
            this.#appendLines(record, this.#adoptLines(record, [line]));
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

      /**
       * 把一帧的流记账并进记录。
       *
       * Host 对连接上“提供过”的每个 data/snapshot/stats 帧编号，被丢掉的也编号，
       * 所以两帧就够了：本帧的累计 `streamLines` 减去上一帧的，再减去本帧自己带的
       * 行数，就是中间没送达的行数——不需要一条“我丢了 N 行”的消息帧（那条消息
       * 自己也会被丢）。快照是重新定基：客户端会整段换成 Host 的环形缓冲，且每换一
       * 条 WebSocket 计数归零，所以它清掉缺口而不是跨连接比较。
       */
      #trackStreamAccounting(record, frame, frameLines) {
        const seq = Number(frame.streamSeq);
        const totalLines = Number(frame.streamLines);
        // 旧 Host 不带计数：基线留空，提示不会出现（也就不会误报）。
        if (!Number.isInteger(seq) || seq <= 0 || !Number.isFinite(totalLines) || totalLines < 0) return;
        const rebase = frame.type === 'snapshot' || record.streamSeq === null || seq <= record.streamSeq;
        const lostFrames = rebase ? 0 : seq - record.streamSeq - 1;
        const lostLines = rebase ? 0 : totalLines - record.streamLines - frameLines;
        // 两个 Host 计数一起看：占序号的帧（data/stats）缺口由 lostFrames 解释，
        // 而被丢的 state/event 帧不占序号。丢帧总数的增量大于序号缺口，就说明
        // 有不带行的帧没到，状态与错误原因可能不同步（评审 S2）。
        const droppedFrames = Number(frame.streamDroppedFrames);
        if (!rebase && Number.isFinite(droppedFrames) && record.streamDroppedFrames !== null
          && droppedFrames - record.streamDroppedFrames > lostFrames) {
          record.streamStateStale = true;
        }
        if (Number.isFinite(droppedFrames)) record.streamDroppedFrames = droppedFrames;
        record.streamSeq = seq;
        record.streamLines = totalLines;
        if (frame.type === 'snapshot') {
          // 重连 / 重订阅：快照本身就是新的权威基线，旧的缺口到此为止。
          record.streamGapLines = 0;
          record.streamStateStale = false;
          return;
        }
        if (rebase) return;
        if (lostLines > 0) {
          // 持续丢帧只更新这一条提示的计数，不按帧追加日志行。
          record.streamGapLines += lostLines;
        }
      }

      /**
       * 冻结窗口对账：重拉回来的快照到底补没补回冻结期间到达的行。
       *
       * 冻结只是不再刷新，数据仍在 Host 的环形缓冲里，所以「重拉快照」大概率把
       * 这段补回来了——那就不能报缺口；反过来，快照本身也缺时，丢行的数字只认
       * Host 自己的账（环形缓冲的累计 `droppedLines`），客户端不再加一份估算。
       * 三条路径：补齐 → recovered（不提示）；Host 报了永久丢失 → missing（界面
       * 用 Host 的「N 行不可恢复」卡）；决断不了 → unknown（只说「可能有」，无数字）。
       */
      #reconcileFrozenWindow(record, frame) {
        const windowLines = record.frozenLines;
        if (windowLines <= 0) return null;
        const snapshotLines = Array.isArray(frame.lines) ? frame.lines.length : 0;
        const knownLines = record.frozenLinesAtFreeze + windowLines;
        const reportedDropped = Number(frame.droppedLines);
        const dropDelta = Number.isFinite(reportedDropped)
          ? Math.round(reportedDropped) - record.frozenDroppedBefore
          : null;
        // Host 自己报了环形缓冲的永久丢失：数字以它的账为准，这里不下结论也不加数字。
        if (dropDelta !== null && dropDelta > 0) return 'missing';
        if (snapshotLines >= knownLines) return 'recovered';
        // 面板快照有行数预算：只要容得下整个冻结窗口，窗口（缓冲里最新的一段）就被
        // 补回了；被裁掉的是点击之前就在面板窗口之外的老行。
        if (snapshotLines >= windowLines) return 'recovered';
        return 'unknown';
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
        draft.visible = true;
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

      refreshSshProfiles = () => this.#sshProfileModel.refresh();

      #sshProfileById(profileId) {
        return this.#sshProfileModel.profileById(profileId);
      }

      selectSshProfile = (profileId) => {
        if (this.#disposed) return null;
        const id = textValue(profileId);
        if (id === '') {
          this.#sshForm = Object.freeze({ ...this.#sshForm, profileId: '' });
          this.#saveSshDraft();
          this.#publish();
          return this.#sshForm;
        }
        const profile = this.#sshProfileById(id);
        if (profile === null) return null;
        this.#sshForm = Object.freeze({
          ...this.#sshForm,
          profileId: profile.id,
          host: profile.host,
          user: profile.user,
          port: String(profile.port),
          identityFile: profile.identityFile,
          authMode: profile.authMode === 'external' ? 'external' : 'managed',
          password: '',
        });
        this.#saveSshDraft();
        this.#publish();
        return this.#sshForm;
      };

      /** Reinstall a profile key with one password; the profile is kept on failure. */
      repairSshProfile = (profileId, password = '') => this.#sshProfileModel.repair(profileId, password);

      rotateSshProfile = (profileId, password = '') => this.#sshProfileModel.rotate(profileId, password);

      updateSshProfile = (profileId, patch) => this.#sshProfileModel.update(profileId, patch);

      /**
       * Forget a device. This touches 设备管理 only: the session logs that mention
       * it stay in 历史, because they are records of what happened, not the device.
       */
      deleteDeviceRecord = async (deviceKey) => {
        if (this.#disposed || this.#deviceStore === null) {
          return { ok: false, error: { code: 'serialLog/device-not-found', message: 'device record not found' } };
        }
        if (typeof deviceKey !== 'string' || deviceKey === '' || !this.#deviceStore.remove(deviceKey)) {
          return { ok: false, error: { code: 'serialLog/device-not-found', message: 'device record not found' } };
        }
        this.#publish();
        return { ok: true };
      };

      deleteSshProfile = (profileId) => this.#sshProfileModel.remove(profileId);

      // ──── SSH login form ──────────────────────────────────────────────────────────────
      openSshLogin = () => {
        if (this.#disposed) return null;
        if (this.#sshProfileModel.canList) void this.refreshSshProfiles();
        if (!this.#sshFormOpen) {
          this.#sshStatus = 'idle';
          this.#sshError = null;
        }
        this.#sshFormOpen = true;
        this.#cardLayout.expandedId = SSH_DRAFT_CARD_ID;
        this.#cardLayout.touched = true;
        this.#saveSshDraft();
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
        this.#sshForm = Object.freeze({ ...this.#sshForm, password: '' });
        this.#clearSshDraft();
        if (this.#cardLayout.expandedId === SSH_DRAFT_CARD_ID) {
          this.#cardLayout.expandedId = this.#activeSessionId ?? this.#firstCardId();
          this.#cardLayout.touched = this.#cardLayout.expandedId !== null;
        }
        this.#publish();
      };

      toggleSshLogin = () => {
        if (this.#sshFormOpen && this.#cardLayout.expandedId === SSH_DRAFT_CARD_ID) {
          this.closeSshLogin();
          return;
        }
        if (this.#sshFormOpen) {
          this.#cardLayout.expandedId = SSH_DRAFT_CARD_ID;
          this.#cardLayout.touched = true;
          this.#publish();
        } else {
          this.openSshLogin();
        }
      };

      updateSshForm = (patch) => {
        if (this.#disposed || patch === null || typeof patch !== 'object') return;
        const next = { ...this.#sshForm };
        for (const key of ['host', 'user', 'port', 'identityFile', 'password', 'authMode', 'profileId', 'alias']) {
          if (Object.prototype.hasOwnProperty.call(patch, key)) {
            next[key] = typeof patch[key] === 'string' ? patch[key] : String(patch[key] ?? '');
          }
        }
        this.#sshForm = Object.freeze(next);
        this.#saveSshDraft();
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
        if (this.#sshTerminalOpen === null) {
          const error = normalizeError({
            code: 'serialLog/ssh-unavailable',
            message: 'SSH login endpoint is unavailable',
          }, 'serialLog/ssh-unavailable');
          this.#sshAvailable = false;
          this.#sshStatus = 'error';
          this.#sshError = error;
          this.#cardLayout.expandedId = SSH_DRAFT_CARD_ID;
          this.#cardLayout.touched = true;
          this.#publish();
          return Promise.resolve({ ok: false, error });
        }
        const identityFile = textValue(this.#sshForm.identityFile);
        const password = typeof this.#sshForm.password === 'string' ? this.#sshForm.password : '';
        const authMode = SSH_AUTH_MODES.includes(this.#sshForm.authMode) ? this.#sshForm.authMode : 'legacy';
        const profileId = textValue(this.#sshForm.profileId);
        if (authMode === 'managed' && profileId === '' && password === '') {
          return this.#failSshValidation('managed-key first connection requires a one-time password');
        }
        const selectedProfile = profileId === '' ? null : this.#sshProfileById(profileId);
        if (authMode === 'managed' && selectedProfile?.keyStatus === 'needs-reauthorization' && password === '') {
          return this.#failSshValidation('re-authorizing this profile requires a one-time password');
        }
        if (authMode === 'external' && identityFile === '') {
          return this.#failSshValidation('existing-key mode requires an identity file');
        }
        const payload = { host, user, port, origin: 'human' };
        const sessionName = textValue(this.#sshForm.name);
        if (sessionName !== '') payload.name = sessionName;
        const scope = this.#sshScopeOverride;
        this.#sshScopeOverride = null;
        const scopeSessionId = scope === null ? this.#dshSessionId : (scope.dshSessionId === '' ? null : scope.dshSessionId);
        const scopeProjectKey = scope === null ? this.#projectKey : (scope.projectKey === '' ? null : scope.projectKey);
        if (scopeSessionId !== null) payload.dshSessionId = scopeSessionId;
        if (scopeProjectKey !== null) payload.projectKey = scopeProjectKey;
        if (authMode === 'managed') {
          if (profileId !== '') {
            payload.profileId = profileId;
          } else {
            payload.managedKey = true;
            payload.password = password;
            const alias = textValue(this.#sshForm.alias);
            if (alias !== '') payload.alias = alias;
          }
        } else {
          if (identityFile !== '') payload.identityFile = identityFile;
          if (password !== '') payload.password = password;
        }
        if (authMode === 'managed' && selectedProfile?.keyStatus === 'needs-reauthorization' && password !== '') {
          return (async () => {
            const repair = await this.repairSshProfile(profileId, password);
            if (repair.ok !== true) {
              const error = normalizeError(
                errorFromResult(repair, 'ssh/key-not-authorized'),
                'ssh/key-not-authorized',
              );
              this.#sshStatus = 'error';
              this.#sshError = error;
              this.#publish();
              return { ok: false, error };
            }
            return this.#startSshOpen(payload);
          })();
        }
        return this.#startSshOpen(payload);
      };

      #restoreSshDraft() {
        const storage = this.#draftStorage;
        if (storage === null || typeof storage.getItem !== 'function') return;
        try {
          const raw = storage.getItem(SSH_DRAFT_STORAGE_KEY);
          if (typeof raw !== 'string' || raw === '') return;
          const value = JSON.parse(raw);
          if (value === null || typeof value !== 'object' || value.open !== true) return;
          const host = textValue(value.host);
          const user = textValue(value.user);
          const identityFile = textValue(value.identityFile);
          if (host === '' && user === '' && identityFile === '') return;
          this.#sshForm = Object.freeze({
            host,
            name: textValue(value.name),
            user,
            port: textValue(value.port) || String(SSH_DEFAULT_PORT),
            identityFile,
            password: '',
            authMode: SSH_AUTH_MODES.includes(value.authMode) ? value.authMode : 'legacy',
            profileId: textValue(value.profileId),
            alias: textValue(value.alias),
          });
          this.#sshFormOpen = true;
          this.#cardLayout.expandedId = SSH_DRAFT_CARD_ID;
          this.#cardLayout.touched = true;
        } catch {
          // Corrupt or unavailable draft storage must not block the panel.
        }
      }

      #saveSshDraft() {
        const storage = this.#draftStorage;
        if (storage === null) return;
        try {
          if (!this.#sshFormOpen) {
            storage.removeItem?.(SSH_DRAFT_STORAGE_KEY);
            return;
          }
          const host = textValue(this.#sshForm.host);
          const user = textValue(this.#sshForm.user);
          const identityFile = textValue(this.#sshForm.identityFile);
          if (host === '' && user === '' && identityFile === '') {
            storage.removeItem?.(SSH_DRAFT_STORAGE_KEY);
            return;
          }
          storage.setItem(SSH_DRAFT_STORAGE_KEY, JSON.stringify({
            open: true,
            host,
            name: textValue(this.#sshForm.name),
            user,
            port: textValue(this.#sshForm.port),
            identityFile,
            authMode: SSH_AUTH_MODES.includes(this.#sshForm.authMode) ? this.#sshForm.authMode : 'legacy',
            profileId: textValue(this.#sshForm.profileId),
            alias: textValue(this.#sshForm.alias),
          }));
        } catch {
          // Draft persistence is a convenience; never break typing.
        }
      }

      #clearSshDraft() {
        try {
          this.#draftStorage?.removeItem?.(SSH_DRAFT_STORAGE_KEY);
        } catch {
          // Draft cleanup is best effort.
        }
      }

      #failSshValidation(message) {
        const error = normalizeError({ code: 'serialLog/ssh-invalid', message }, 'serialLog/ssh-invalid');
        this.#sshStatus = 'error';
        this.#sshError = error;
        this.#cardLayout.expandedId = SSH_DRAFT_CARD_ID;
        this.#cardLayout.touched = true;
        this.#publish();
        return Promise.resolve({ ok: false, error });
      }

      #normalizeSshError(error) {
        const code = typeof error?.code === 'string' ? error.code : '';
        const message = typeof error?.message === 'string' ? error.message : '';
        const preserved = new Set([
          'ssh/key-not-authorized',
          'ssh/key-missing',
          'ssh/bootstrap-blocked',
          'ssh/bootstrap-cancelled',
          'ssh/host-key-verification-failed',
          'ssh/profile-not-found',
          'ssh/profile-invalid',
        ]);
        if (preserved.has(code)) return normalizeError({ code, message }, code);
        if (/^(?:ssh\/validation-failed|serialLog\/ssh-invalid)$/.test(code)) {
          return normalizeError({ code: 'serialLog/ssh-invalid', message }, 'serialLog/ssh-invalid');
        }
        if (/unknown|unsupported|not-impl|unavailable|no-route|method-not-found/i.test(code)) {
          return normalizeError({ code: 'serialLog/ssh-unavailable', message }, 'serialLog/ssh-unavailable');
        }
        return normalizeError({ code: 'serialLog/ssh-open-failed', message }, 'serialLog/ssh-open-failed');
      }

      #startSshOpen(options) {
        if (this.#sshTerminalOpen === null) {
          const error = normalizeError({
            code: 'serialLog/ssh-unavailable',
            message: 'SSH login endpoint is unavailable',
          }, 'serialLog/ssh-unavailable');
          this.#sshAvailable = false;
          this.#sshStatus = 'error';
          this.#sshError = error;
          this.#cardLayout.expandedId = SSH_DRAFT_CARD_ID;
          this.#cardLayout.touched = true;
          this.#publish();
          return Promise.resolve({ ok: false, error });
        }
        const controller = new AbortController();
        this.#sshController = controller;
        this.#sshStatus = 'connecting';
        this.#sshError = null;
        this.#cardLayout.expandedId = SSH_DRAFT_CARD_ID;
        this.#cardLayout.touched = true;
        this.#publish();
        const promise = (async () => {
          try {
            let result = null;
            try {
              result = await Promise.resolve().then(() => this.#sshTerminalOpen(options, controller.signal));
            } catch (error) {
              result = { ok: false, error: errorFromThrow(error) };
            }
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
            if (value.profile !== undefined && value.profile !== null) this.#sshProfileModel.mergeProfile(value.profile);
            const raw = value.session ?? value;
            const info = normalizeSessionInfo(raw);
            if (info === null || info.transport !== 'ssh') {
              const error = normalizeError({
                code: 'serialLog/ssh-open-failed',
                message: 'ssh/terminal/open returned an invalid session',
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
            }, { external: false, openedHere: true, tab: true, activate: true });
            if (record !== null) {
              record.identityFile = info.identityFile || options.identityFile || '';
              record.profileId = info.profileId || options.profileId || '';
              // A managed-key bootstrap password is one-time only: never keep it
              // for reconnect, memory state, or a later RPC.
              record.sshPassword = options.managedKey === true
                ? ''
                : (typeof options.password === 'string' ? options.password : '');
              record.state = 'connected';
              record.error = null;
              record.origin = info.origin === 'unknown' ? 'human' : info.origin;
              record.dshSessionId = record.dshSessionId || this.#dshSessionId || '';
              this.#rememberRecord(record);
              this.#cardLayout.expandedId = null;
              this.#cardLayout.touched = true;
              this.#activeCardId = record.id;
            }
            this.#sshAvailable = true;
            this.#sshStatus = 'idle';
            this.#sshError = null;
            this.#sshForm = Object.freeze({ ...this.#sshForm, password: '' });
            this.#clearSshDraft();
            this.#sshFormOpen = false;
            if (this.#sshProfileModel.canList) void this.refreshSshProfiles();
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
          : (this.#activeCardId ?? this.#cardLayout.expandedId);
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
          : (this.#activeCardId ?? this.#cardLayout.expandedId);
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
          this.#cardLayout.expandedId = cardId;
          this.#cardLayout.touched = true;
          this.#activeCardId = cardId;
          this.#publish();
          return Promise.resolve({ ok: false, error });
        }
        const controller = new AbortController();
        this.#openControllers.set(cardId, controller);
        this.#draftStates.set(cardId, { state: 'connecting', error: null });
        this.#cardLayout.expandedId = cardId;
        this.#cardLayout.touched = true;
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
          // A blank draft (the 新建会话 card) has no stable id yet. Omit the field
          // instead of sending an explicit empty string, which the Host rejects.
          ...textValue(draft.stableId) === '' ? {} : { stableId: draft.stableId },
          origin: 'human',
          ...this.#dshSessionId === null ? {} : { dshSessionId: this.#dshSessionId },
          ...this.#projectKey === null ? {} : { projectKey: this.#projectKey },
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
            }, { external: false, openedHere: true, tab: true, activate: true });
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
              record.origin = info.origin === 'unknown' ? 'human' : info.origin;
              record.dshSessionId = record.dshSessionId || this.#dshSessionId || '';
              this.#rememberRecord(record);
              this.#draftStates.delete(cardId);
              this.#cardLayout.expandedId = null;
              this.#cardLayout.touched = true;
              this.#activeCardId = record.id;
              // Refresh the port catalogue so the device rail sees the new inUse flag.
              void this.refreshPorts();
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
        // 关闭请求还在飞：再点一次只是「重新从此刻开始等宿主」，绝不重发请求，
        // 也不叠加第二个定时器（宿主可能还在处理那一次关闭）。
        if (this.#closing.has(record.id)) {
          this.#freezeForClose(record);
          this.#publish();
          return this.#closing.get(record.id);
        }
        const controller = new AbortController();
        this.#closeControllers.set(record.id, controller);
        this.#freezeForClose(record);
        this.#publish();
        const promise = (async () => {
          try {
            const result = await Promise.resolve().then(() =>
              this.#closeSession({ sessionId: record.id }, controller.signal));
            if (this.#disposed || controller.signal.aborted) return null;
            const notFound = result && result.ok === false
              && result.error && result.error.code === 'session/not-found';
            if (result !== null && typeof result === 'object' && result.ok === true) {
              record.closeOutcome = 'closed';
              this.#removeSession(record);
              return result;
            }
            if (notFound) {
              record.closeOutcome = 'closed';
              this.#removeSession(record);
              return { ok: true, value: { closed: true } };
            }
            record.closeOutcome = 'failed';
            record.state = 'error';
            record.error = errorFromResult(result, 'serialLog/session-close-failed');
            const failure = record.error;
            this.#resumeAfterCloseFailure(record);
            this.#publish();
            return result ?? { ok: false, error: failure };
          } catch (error) {
            if (this.#disposed || controller.signal.aborted) return null;
            record.closeOutcome = 'failed';
            record.state = 'error';
            record.error = errorFromThrow(error);
            const failure = record.error;
            this.#resumeAfterCloseFailure(record);
            this.#publish();
            return { ok: false, error: failure };
          } finally {
            if (this.#closeControllers.get(record.id) === controller) this.#closeControllers.delete(record.id);
            if (this.#closing.get(record.id) === promise) this.#closing.delete(record.id);
          }
        })();
        this.#closing.set(record.id, promise);
        return promise;
      };

      /**
       * 点「断开」时的冻结：这一整块不 await、不排任务，所以点击之后到达的 data
       * 帧在同一个 tick 里就被挡掉。冻结期间照发关闭请求、照收 state 帧；同时起
       * 一个客户端兜底超时——宿主卡死或链路断了就永远不回话，界面不能陪它冻着。
       */
      #freezeForClose(record) {
        record.state = 'disconnecting';
        record.streamFrozen = true;
        record.frozenFrames = 0;
        record.frozenLines = 0;
        // 对账基线：点击这一刻面板已有多少行、Host 已经报过多少永久丢失。恢复后
        // 只有拿新快照和这两个数比，才能判断窗口里的行是不是被补回来了。
        record.frozenLinesAtFreeze = record.lines.length;
        record.frozenDroppedBefore = Number.isFinite(record.droppedLines) ? record.droppedLines : 0;
        record.frozenReconcile = null;
        record.closeFailure = null;
        // 关闭结局只由「RPC 结果」或「disconnected 状态帧」写；每次冻结重新归零，
        // 好让兜底超时能分辨「真的收尾了」还是「只是日志流自己掉了」。
        record.closeOutcome = null;
        record.streamSilentMs = 0;
        record.error = null;
        this.#armFreezeTimeout(record);
      }

      /** 起/重置冻结兜底定时器：同一个会话永远只有一个，重复点击是重置不是叠加。 */
      #armFreezeTimeout(record) {
        this.#clearFreezeTimeout(record);
        if (typeof setTimeout !== 'function') return;
        record.freezeTimer = setTimeout(() => {
          record.freezeTimer = null;
          this.#thawAfterFreezeTimeout(record);
        }, FREEZE_TIMEOUT_MS);
        record.freezeTimer?.unref?.();
      }

      #clearFreezeTimeout(record) {
        if (record.freezeTimer !== null && typeof clearTimeout === 'function') {
          clearTimeout(record.freezeTimer);
        }
        record.freezeTimer = null;
      }

      /**
       * 宿主在 `FREEZE_TIMEOUT_MS` 内没有回话：自动解冻、恢复接收，并明说「断开未
       * 响应，已恢复刷新」。**不重发关闭请求**——宿主可能还在处理那一次，重发只会
       * 把它再叠一遍。这里也不假装核对过：老连接上的漏行由 Host 自己的 `streamLines`
       * 差额在下一帧报出来，客户端不编数字。
       */
      #thawAfterFreezeTimeout(record) {
        if (record.streamFrozen !== true) return;
        // 只认「真正的结局」：关闭 RPC 已有结果（`closeOutcome`），或宿主回了
        // `disconnected` 状态帧。**不许把 `state==='error'` 当结局**——日志流自己
        // 出错（断链、握手失败）也会把 state 写成 error，而那时宿主根本没回话，
        // 正是这个兜底超时要救的情况；拿它当结局就等于把「界面锁死」从这道门放回来。
        if (record.closeOutcome !== null || record.state === 'disconnected') return;
        record.streamFrozen = false;
        record.closeFailure = Object.freeze({ recovery: 'timeout' });
        record.frozenReconcile = null;
        if (record.socket !== null) {
          record.state = 'connected';
          record.error = null;
        } else {
          // 流已经没了：状态留在 error，但**错误原因不许清**，否则面板会变成
          // 「状态是 error 却说不出为什么」。
          record.state = 'error';
        }
        this.#publish();
      }

      /**
       * 关闭失败 = 会话其实还活着（例如 `session/close-timeout`：驱动仍握着句柄）。
       *
       * 冻结必须当场收起来，否则界面永远停在「正在断开」、数据再也不进来；状态回到
       * `connected`，主按钮就是「断开」（= 重试关闭），不会把用户引去「连接」。然后
       * 重拉一次快照；能不能补回冻结窗口由快照对账决定，客户端不凭空加缺口。
       * 重开流失败时如实说「刷新未恢复」：旧的流还在就留着它，绝不谎报已恢复。
       */
      #resumeAfterCloseFailure(record) {
        const failure = record.error;
        // 关闭请求已经有结论了：兜底超时不再需要，清掉，别留一个会在 5 s 后
        // 把一个健康面板改成「断开未响应」的定时器。
        this.#clearFreezeTimeout(record);
        record.streamFrozen = false;
        // 先解冻再重载：重载本身会拒绝在冻结中执行（见 reloadStream）。
        const resumed = this.reloadStream(record.id);
        record.frozenReconcile = record.frozenLines > 0 ? (resumed ? 'pending' : 'unknown') : null;
        record.closeFailure = Object.freeze({
          ...(failure !== null && typeof failure === 'object' ? failure : {}),
          recovery: resumed ? 'resumed' : 'recovery-failed',
        });
        // 旧流还在就意味着会话仍在出数据：状态与错误面板都不该再声称连接故障。
        record.state = record.socket !== null ? 'connected' : 'error';
        if (record.socket !== null) record.error = null;
      }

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
          if (record.error !== null && record.error.code === 'ssh/auth-failed') {
            const closed = await this.closeSession(record.id);
            if (!closed || closed.ok !== true) return closed;
            this.#sshForm = Object.freeze({
              host: record.host,
              user: record.user,
              port: String(record.port),
              identityFile: record.identityFile,
              password: '',
            });
            this.#sshFormOpen = true;
            this.#sshStatus = 'idle';
            this.#sshError = null;
            this.#cardLayout.expandedId = SSH_DRAFT_CARD_ID;
            this.#cardLayout.touched = true;
            this.#publish();
            return { ok: false, error: record.error, needsCredentials: true };
          }
          const options = {
            host: record.host,
            user: record.user,
            port: record.port,
          };
          if (record.identityFile !== '') options.identityFile = record.identityFile;
          if (typeof record.sshPassword === 'string' && record.sshPassword !== '') {
            options.password = record.sshPassword;
          }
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

      /** Clear the restored banner automatically after a short grace period. */
      #scheduleRestoredClear(record) {
        if (record.restoredTimer !== null && typeof clearTimeout === 'function') {
          clearTimeout(record.restoredTimer);
        }
        record.restoredTimer = setTimeout(() => {
          record.restoredTimer = null;
          record.restoredAt = null;
          record.restoredFromPath = '';
          this.#publish();
        }, RESTORED_BANNER_TTL_MS);
        record.restoredTimer?.unref?.();
      }

      #removeSession(record) {
        if (record === null) return;
        this.#rememberRecord(record);
        this.#markArchived(this.#historyKeyOf(record));
        this.#closeSocket(record);
        if (record.copyTimer !== null && typeof clearTimeout === 'function') {
          clearTimeout(record.copyTimer);
          record.copyTimer = null;
        }
        if (record.restoredTimer !== null && typeof clearTimeout === 'function') {
          clearTimeout(record.restoredTimer);
          record.restoredTimer = null;
        }
        // 会话已经收尾（成功断开或被 Host 摘掉）：兜底超时不许再叫醒一个死记录。
        this.#clearFreezeTimeout(record);
        this.#sessions.delete(record.id);
        this.#closedTabIds.delete(record.id);
        const tabIndex = this.#tabs.indexOf(record.id);
        if (tabIndex >= 0) this.#tabs.splice(tabIndex, 1);
        if (this.#activeSessionId === record.id) {
          const next = this.#tabs[Math.min(tabIndex, this.#tabs.length - 1)] ?? null;
          this.#activeSessionId = next;
          this.#activeCardId = next;
          if (next !== null) this.#cardLayout.expandedId = next;
        }
        if (this.#cardLayout.expandedId === record.id) {
          const draftCard = this.#draftCardFor(record.stableId || record.path);
          this.#cardLayout.expandedId = this.#activeSessionId ?? draftCard ?? this.#firstCardId();
        }
        if (this.#filterSessionId === record.id) this.#filterSessionId = null;
        this.#recomputeSplit();
        void this.refreshPorts();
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

      #defaultNewSessionDraft() {
        return {
          key: NEW_SESSION_CARD_ID,
          stableId: '',
          presencePolicy: DEFAULT_PRESENCE_POLICY,
          absenceTimeoutMs: 0,
          reconnectDelaysMs: [...DEFAULT_RECONNECT_DELAYS_MS],
          waitForDeviceMs: 0,
          path: '',
          name: '',
          kind: 'unknown',
          baudRate: this.#settings.defaultBaudRate ?? DEFAULT_BAUD_RATE,
          dataBits: 8,
          parity: 'none',
          stopBits: 1,
          flow: 'none',
          rts: false,
          dtr: false,
          autoReconnect: false,
        };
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
          if (!this.#cardLayout.touched) this.#cardLayout.expandedId = this.#activeCardId;
          if (typeof this.#portModel.select === 'function') this.#portModel.select(lastPort);
        }
      }

      #ensureExpanded() {
        const cardIds = this.#cards().map(card => card.cardId);
        if (this.#cardLayout.expandedId !== null && cardIds.includes(this.#cardLayout.expandedId)) {
          if (this.#activeCardId === null) this.#activeCardId = this.#cardLayout.expandedId;
          return;
        }
        if (this.#cardLayout.touched && this.#cardLayout.expandedId === null) {
          this.#activeCardId = this.#activeSessionId ?? cardIds[0] ?? null;
          return;
        }
        const next = this.#activeSessionId
          ?? (this.#activeCardId !== null && cardIds.includes(this.#activeCardId) ? this.#activeCardId : null)
          ?? cardIds[0]
          ?? null;
        this.#cardLayout.expandedId = next;
        if (this.#activeCardId === null) this.#activeCardId = next;
      }

      // ──── Cards, tabs and layout projection ───────────────────────────────────────────
      #cards() {
        const cards = [];
        const matchedStableIds = new Set();
        const matchedPaths = new Set();
        if (this.#newSessionOpen) cards.push(this.#cardForNewSession());
        const orderedIds = [...this.#tabs];
        for (const id of this.#sessions.keys()) {
          if (!orderedIds.includes(id)) orderedIds.push(id);
        }
        for (const id of orderedIds) {
          const record = this.#sessions.get(id);
          if (record === undefined) continue;
          if (record.stableId !== '') matchedStableIds.add(record.stableId);
          if (record.path !== '') matchedPaths.add(record.path);
          // No scope filter here. `#sessions` only ever receives what the Host
          // already scoped (`session/list`) or what this panel opened itself, so a
          // second check adds nothing — and with no client-side project key it
          // hides the card of a session whose terminal is right there streaming.
          cards.push(this.#cardForSession(record));
        }
        for (const draft of this.#drafts.values()) {
          if (draft.visible !== true) continue;
          if (draft.stableId !== '' && matchedStableIds.has(draft.stableId)) continue;
          if (draft.path !== '' && matchedPaths.has(draft.path)) continue;
          cards.push(this.#cardForDraft(draft));
        }
        if (this.#sshFormOpen) cards.push(this.#cardForSshDraft());
        return cards;
      }

      #cardForNewSession() {
        const draft = this.#newSessionDraft ?? this.#defaultNewSessionDraft();
        const status = this.#draftStates.get(NEW_SESSION_CARD_ID) ?? null;
        return {
          cardId: NEW_SESSION_CARD_ID,
          sessionId: null,
          transport: 'new',
          draft: true,
          stage: this.#newSessionStep,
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
          state: status?.state ?? 'idle',
          external: false,
          expanded: true,
          active: this.#activeCardId === NEW_SESSION_CARD_ID,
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
          label: textValue(form.name) || (host === '' && user === '' ? '' : `${user}@${host}`),
          identityFile: textValue(form.identityFile),
          password: typeof form.password === 'string' ? form.password : '',
          authMode: SSH_AUTH_MODES.includes(form.authMode) ? form.authMode : 'legacy',
          profileId: textValue(form.profileId),
          alias: textValue(form.alias),
          sshProfiles: this.#sshProfileModel.profiles,
          path: '',
          name: textValue(form.name),
          kind: 'ssh',
          state,
          external: false,
          expanded: this.#cardLayout.expandedId === SSH_DRAFT_CARD_ID,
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
          const profile = this.#sshProfileModel.profiles.find((entry) => entry.id === record.profileId)
            ?? this.#sshProfileModel.profiles.find((entry) => entry.host === record.host
              && entry.port === record.port
              && entry.user === record.user)
            ?? null;
          const notice = this.#sshProfileModel.notice !== null
            && ((this.#sshProfileModel.notice.profileId !== ''
              && this.#sshProfileModel.notice.profileId === record.profileId)
              || (this.#sshProfileModel.notice.host === record.host && this.#sshProfileModel.notice.port === record.port))
            ? this.#sshProfileModel.notice
            : null;
          return {
            cardId: record.id,
            sessionId: record.id,
            transport: 'ssh',
            host: record.host,
            user: record.user,
            port: record.port,
            label: record.name || record.label,
            name: record.name || record.label,
            identityFile: record.identityFile,
            profileId: record.profileId ?? '',
            keyStatus: profile?.keyStatus ?? '',
            keyFingerprint: profile?.keyFingerprint ?? '',
            hostKeyNotice: notice,
            path: record.name || record.label,
            kind: 'ssh',
            state: record.state,
            streamFrozen: record.streamFrozen === true,
            external: record.external,
            origin: record.origin ?? 'unknown',
            dshSessionId: record.dshSessionId ?? '',
            projectKey: record.projectKey ?? '',
            expanded: this.#cardLayout.expandedId === record.id,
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
          streamFrozen: record.streamFrozen === true,
          external: record.external,
          origin: record.origin ?? 'unknown',
          dshSessionId: record.dshSessionId ?? '',
          projectKey: record.projectKey ?? '',
          expanded: this.#cardLayout.expandedId === record.id,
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
          expanded: this.#cardLayout.expandedId === cardId,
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
        this.#cardLayout.touched = true;
        if (card.expanded) {
          this.#cardLayout.expandedId = null;
          this.#activeCardId = this.#activeSessionId;
          this.#publish();
          return;
        }
        this.#cardLayout.expandedId = card.cardId;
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
        this.#cardLayout.expandedId = cardId;
        this.#cardLayout.touched = true;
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
        // Switching tabs must not expand the matching rail card; expansion is a
        // card interaction only.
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
        this.#cardLayout.expandedId = sessionId;
        this.#cardLayout.touched = true;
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
          this.#cardLayout.expandedId = candidate;
          this.#cardLayout.touched = true;
          this.#recomputeSplit();
          this.#publish();
          return candidate;
        }
        const draft = this.#firstDraftCard();
        if (draft !== null) {
          this.#activeCardId = draft;
          this.#cardLayout.expandedId = draft;
          this.#cardLayout.touched = true;
          this.#publish();
          return draft;
        }
        void this.refreshPorts();
        return null;
      };

      moveSessionBefore = (sessionId, targetId) => {
        if (this.#disposed) return;
        if (typeof sessionId !== 'string' || typeof targetId !== 'string' || sessionId === targetId) return;
        const from = this.#tabs.indexOf(sessionId);
        const to = this.#tabs.indexOf(targetId);
        if (from < 0 || to < 0) return;
        this.#tabs.splice(from, 1);
        const insertAt = from < to ? to - 1 : to;
        this.#tabs.splice(insertAt, 0, sessionId);
        this.#publish();
      };

      moveSessionAfter = (sessionId, targetId) => {
        if (this.#disposed) return;
        if (typeof sessionId !== 'string' || typeof targetId !== 'string' || sessionId === targetId) return;
        const from = this.#tabs.indexOf(sessionId);
        const to = this.#tabs.indexOf(targetId);
        if (from < 0 || to < 0) return;
        this.#tabs.splice(from, 1);
        const insertAt = from < to ? to : to + 1;
        this.#tabs.splice(insertAt, 0, sessionId);
        this.#publish();
      };

      // ──── History and archive ─────────────────────────────────────────────────────────
      toggleHistory = () => this.#historyBrowserModel.toggle();

      openHistoryBrowser = () => this.#historyBrowserModel.open();

      closeHistoryBrowser = () => this.#historyBrowserModel.close();

      selectHistoryEntry = (key) => this.#historyBrowserModel.select(key);


      deleteHistoryEntry = (key) => {
        if (this.#disposed || this.#historyStore === null || typeof this.#historyStore.remove !== 'function') return;
        if (typeof key !== 'string' || key === '') return;
        this.#historyStore.remove(key);
        this.#historyBrowserModel.resync();
      };

      closeHistory = () => this.#historyBrowserModel.close();

      toggleHistoryHex = (key) => this.#historyBrowserModel.toggleHex(key);

      // ──── 落盘日志查看器（item 27，只读）──────────────────────────────────────────

      /** 面板/查看器打开时读一次生效设置；读不到就显示读不到，不猜默认值。 */
      refreshLogSettings = () => this.#historyBrowserModel.settingsSource.refreshSettings();

      refreshLogArchive = () => this.#historyBrowserModel.refreshLogArchive();

      pruneLogArchive = () => this.#historyBrowserModel.runPrune();

      openLogViewer = (row) => this.#historyBrowserModel.openLogViewer(row);

      closeLogViewer = () => this.#historyBrowserModel.closeLogViewer();

      loadMoreLogLines = () => this.#historyBrowserModel.loadMoreLogLines();

      setLogSourceFilter = (source) => this.#historyBrowserModel.setLogSourceFilter(source);

      setLogLineRange = (from, to) => this.#historyBrowserModel.setLogLineRange(from, to);

      /** 一行历史 → 它在磁盘上的每个目录及状态（`~n` 各一条）。渲染时直接读，不进快照。 */
      archiveRowsFor = (entry) => this.#historyBrowserModel.archiveRowsFor(entry);

      openNewSession = () => {
        if (this.#disposed) return null;
        if (!this.#newSessionOpen) return this.newSession();
        this.#historyBrowserModel.hide();
        this.#cardLayout.expandedId = NEW_SESSION_CARD_ID;
        this.#cardLayout.touched = true;
        this.#activeCardId = NEW_SESSION_CARD_ID;
        this.#publish();
        return NEW_SESSION_CARD_ID;
      };

      newSession = () => {
        if (this.#disposed) return null;
        this.#historyBrowserModel.hide();
        if (this.#newSessionOpen) {
          this.closeNewSession();
          return null;
        }
        if (this.#sshController !== null) {
          this.#sshController.abort();
          this.#sshController = null;
        }
        this.#sshFormOpen = false;
        this.#sshStatus = 'idle';
        this.#sshError = null;
        this.#clearSshDraft();
        this.#newSessionOpen = true;
        this.#newSessionStep = 'choose';
        this.#newSessionDraft = this.#defaultNewSessionDraft();
        this.#draftStates.delete(NEW_SESSION_CARD_ID);
        this.#cardLayout.expandedId = NEW_SESSION_CARD_ID;
        this.#cardLayout.touched = true;
        this.#activeCardId = NEW_SESSION_CARD_ID;
        this.#publish();
        return NEW_SESSION_CARD_ID;
      };

      closeNewSession = () => {
        if (this.#disposed || !this.#newSessionOpen) return;
        this.#newSessionOpen = false;
        this.#newSessionStep = 'choose';
        this.#newSessionDraft = null;
        this.#draftStates.delete(NEW_SESSION_CARD_ID);
        if (this.#cardLayout.expandedId === NEW_SESSION_CARD_ID) {
          this.#cardLayout.expandedId = this.#activeSessionId ?? this.#firstCardId();
          this.#cardLayout.touched = this.#cardLayout.expandedId !== null;
        }
        this.#publish();
      };

      chooseNewSessionKind = (kind) => {
        if (this.#disposed || !this.#newSessionOpen) return;
        if (kind === 'ssh') {
          this.#newSessionOpen = false;
          this.#newSessionStep = 'choose';
          this.#newSessionDraft = null;
          this.openSshLogin();
          return;
        }
        if (kind === 'back') {
          this.#newSessionStep = 'choose';
          this.#newSessionDraft = this.#defaultNewSessionDraft();
          this.#draftStates.delete(NEW_SESSION_CARD_ID);
          this.#publish();
          return;
        }
        if (kind !== 'com') return;
        this.#newSessionStep = 'com';
        this.#newSessionDraft = this.#defaultNewSessionDraft();
        this.#draftStates.delete(NEW_SESSION_CARD_ID);
        this.#publish();
      };

      selectNewSessionPort = (value) => {
        if (this.#disposed || !this.#newSessionOpen || this.#newSessionDraft === null) return;
        const choice = textValue(value);
        const draft = this.#newSessionDraft;
        const portsSnapshot = this.#portModel.getSnapshot();
        const ports = Array.isArray(portsSnapshot.ports) ? portsSnapshot.ports : [];
        const port = ports.find(item => item.path === choice || item.stableId === choice) ?? null;
        if (port === null) return;
        draft.path = textValue(port.path);
        draft.name = textValue(port.name) || draft.path;
        draft.stableId = textValue(port.stableId) || draft.path;
        draft.kind = port.kind === 'native' || port.kind === 'bridge' ? port.kind : 'unknown';
        draft.baudRate = draft.kind === 'native'
          ? DEFAULT_BAUD_RATE
          : (this.#settings.defaultBaudRate ?? DEFAULT_BAUD_RATE);
        draft.presencePolicy = 'strict';
        draft.autoReconnect = draft.kind === 'native' ? this.#settings.autoReconnect !== false : false;
        this.#publish();
      };

      updateNewSessionDraft = (patch) => {
        if (this.#disposed || this.#newSessionDraft === null || patch === null || typeof patch !== 'object') return;
        const draft = this.#newSessionDraft;
        if (Object.prototype.hasOwnProperty.call(patch, 'presencePolicy')) {
          const policy = normalizePresencePolicy(patch.presencePolicy);
          if (policy !== null) draft.presencePolicy = policy;
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'baudRate')) {
          const baud = Number(patch.baudRate);
          if (Number.isInteger(baud) && baud > 0) draft.baudRate = baud;
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'absenceTimeoutMs')) {
          const absence = Number(patch.absenceTimeoutMs);
          if (Number.isInteger(absence) && absence >= 0) draft.absenceTimeoutMs = absence;
        }
        this.#publish();
      };

      submitNewSession = () => {
        if (this.#disposed || !this.#newSessionOpen || this.#newSessionDraft === null) return Promise.resolve(null);
        if (this.#newSessionStep !== 'com') return Promise.resolve(null);
        const draft = this.#newSessionDraft;
        const path = textValue(draft.path);
        const stableId = textValue(draft.stableId);
        const presencePolicy = normalizePresencePolicy(draft.presencePolicy) ?? DEFAULT_PRESENCE_POLICY;
        let error = null;
        if (path === '' && presencePolicy !== 'intermittent') {
          error = normalizeError({ code: 'session/validation-failed', message: 'COM port path is required' }, 'session/validation-failed');
        } else if (presencePolicy === 'intermittent' && stableId === '') {
          error = normalizeError({ code: 'device/stable-id-required', message: 'intermittent presence requires a stableId' }, 'device/stable-id-required');
        }
        if (error !== null) {
          this.#draftStates.set(NEW_SESSION_CARD_ID, { state: 'error', error });
          this.#publish();
          return Promise.resolve({ ok: false, error });
        }
        const requestDraft = {
          ...draft,
          key: NEW_SESSION_CARD_ID,
          presencePolicy,
          path,
          stableId,
          autoReconnect: draft.autoReconnect === true || presencePolicy === 'intermittent',
        };
        const promise = this.#startOpen(NEW_SESSION_CARD_ID, requestDraft);
        return promise.then((result) => {
          if (result !== null && result !== undefined && result.ok === true && this.#newSessionOpen) {
            this.#newSessionOpen = false;
            this.#newSessionStep = 'choose';
            this.#newSessionDraft = null;
            this.#draftStates.delete(NEW_SESSION_CARD_ID);
            this.#publish();
          }
          return result;
        });
      };

      archiveActiveSession = async () => {
        const sessionId = this.#activeSessionId;
        if (this.#disposed || sessionId === null || this.#terminalArchiveNow === null) return null;
        try {
          const result = await Promise.resolve(this.#terminalArchiveNow({ sessionId }));
          const record = this.#sessions.get(sessionId);
          if (record !== undefined) {
            this.#markArchived(this.#historyKeyOf(record));
            this.#publish();
          }
          return result;
        } catch {
          return null;
        }
      };

      openHistoryRecord = async (historyKey) => {
        if (this.#disposed) return null;
        const entry = this.#historyEntries().find(item => item.key === historyKey) ?? null;
        if (entry === null) return null;
        const sessionId = textValue(entry.lastSessionId);
        this.#historyBrowserModel.hide();
        if (sessionId === '') {
          this.#archiveView = {
            open: true,
            loading: false,
            error: '该历史记录没有可用的会话记录',
            entry,
            archive: null,
          };
          this.#publish();
          return null;
        }
        if (this.#terminalArchive === null) {
          this.#archiveView = {
            open: true,
            loading: false,
            error: '当前 Host 不支持会话记录',
            entry,
            archive: null,
          };
          this.#publish();
          return null;
        }
        this.#archiveView = { open: true, loading: true, error: null, entry, archive: null };
        this.#publish();
        try {
          const result = await Promise.resolve(this.#terminalArchive({ sessionId }));
          const archive = result?.value?.archive ?? result?.archive ?? null;
          if (this.#disposed) return null;
          if (archive === null || typeof archive !== 'object') {
            this.#archiveView = {
              open: true,
              loading: false,
              error: '没有找到这次会话的记录',
              entry,
              archive: null,
            };
          } else {
            this.#archiveView = { open: true, loading: false, error: null, entry, archive };
          }
          this.#publish();
          return archive;
        } catch (error) {
          if (this.#disposed) return null;
          this.#archiveView = {
            open: true,
            loading: false,
            error: errorMessage(error),
            entry,
            archive: null,
          };
          this.#publish();
          return null;
        }
      };

      closeHistoryRecord = () => {
        if (this.#disposed || this.#archiveView === null) return;
        this.#archiveView = null;
        this.#publish();
      };

      openSshDevice = (entry) => {
        if (this.#disposed || entry === null || typeof entry !== 'object') return Promise.resolve(null);
        this.openSshLogin();
        this.updateSshForm({
          host: textValue(entry.host),
          user: textValue(entry.user),
          port: String(Number.isInteger(entry.port) ? entry.port : SSH_DEFAULT_PORT),
          identityFile: textValue(entry.identityFile),
          authMode: textValue(entry.profileId) !== ''
            ? 'managed'
            : (textValue(entry.identityFile) !== '' ? 'external' : 'legacy'),
          profileId: textValue(entry.profileId),
        });
        return this.submitSshLogin();
      };

      startHistorySession = (deviceKey) => {
        if (this.#disposed) return Promise.resolve(null);
        // 设备管理 passes a device key. A history key still works as a fallback so
        // old bookmarks and the history browser can hand any record over.
        const device = this.#deviceStore === null
          ? null
          : this.#deviceStore.list().find(item => item.key === deviceKey) ?? null;
        const entry = device ?? this.#historyEntries().find(item => item.key === deviceKey) ?? null;
        if (entry === null) return Promise.resolve(null);
        this.#historyBrowserModel.hide();
        if (entry.transport === 'ssh') {
          // Device-management SSH rows always open a fresh session; SSH is not
          // exclusive, so reuse would make the button look dead.
          this.openSshLogin();
          // Profiles are scoped; open the one the entry was recorded in instead of
          // the current project, otherwise a valid profile looks missing.
          this.#sshScopeOverride = {
            projectKey: typeof entry.projectKey === 'string' ? entry.projectKey : '',
            dshSessionId: typeof entry.dshSessionId === 'string' ? entry.dshSessionId : '',
          };
          this.updateSshForm({
            host: entry.host,
            user: entry.user,
            port: String(entry.port),
            identityFile: entry.identityFile,
            authMode: entry.profileId !== ''
              ? 'managed'
              : (entry.identityFile !== '' ? 'external' : 'legacy'),
            profileId: entry.profileId ?? '',
          });
          return Promise.resolve(this.submitSshLogin()).then(async (result) => {
            if (result?.ok !== false || result.error?.code !== 'ssh/profile-not-found') return result;
            // The profile may live in a different project scope than the entry
            // recorded; retry once with the current scope before giving up.
            this.openSshLogin();
            this.updateSshForm({
              host: entry.host,
              user: entry.user,
              port: String(entry.port),
              identityFile: entry.identityFile,
              authMode: 'managed',
              profileId: entry.profileId,
            });
            this.#sshScopeOverride = null;
            const scoped = await this.submitSshLogin();
            if (scoped?.ok !== false || scoped.error?.code !== 'ssh/profile-not-found') return scoped;
            // The profile no longer exists anywhere; fall back to the recorded
            // identity file (or the local agent) so the row is not dead.
            this.openSshLogin();
            this.updateSshForm({
              host: entry.host,
              user: entry.user,
              port: String(entry.port),
              identityFile: entry.identityFile,
              authMode: entry.identityFile !== '' ? 'external' : 'legacy',
              profileId: '',
            });
            return this.submitSshLogin();
          });
        }
        const deviceKeyOfEntry = device === null ? this.#deviceKeyOf(entry) : device.key;
        const active = [...this.#sessions.values()].find(record => this.#deviceKeyOf(record) === deviceKeyOfEntry);
        if (active !== undefined) {
          this.activateSession(active.id);
          return Promise.resolve({ ok: true, value: { session: sessionInfoOf(active) } });
        }
        const draft = {
          ...this.#defaultNewSessionDraft(),
          path: this.#resolveHistoryPath(entry),
          name: entry.label || entry.path,
          baudRate: entry.baudRate,
          kind: entry.kind,
          stableId: entry.stableId,
          presencePolicy: entry.presencePolicy,
          dataBits: entry.dataBits,
          parity: entry.parity,
          stopBits: entry.stopBits,
          flow: entry.flow,
          rts: entry.rts,
          dtr: entry.dtr,
          autoReconnect: entry.autoReconnect,
        };
        this.#newSessionOpen = true;
        this.#newSessionStep = 'com';
        this.#newSessionDraft = draft;
        this.#draftStates.delete(NEW_SESSION_CARD_ID);
        this.#cardLayout.expandedId = NEW_SESSION_CARD_ID;
        this.#cardLayout.touched = true;
        this.#activeCardId = NEW_SESSION_CARD_ID;
        this.#publish();
        return this.submitNewSession();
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
        if (open && this.#guardGet !== null) void this.refreshGuard();
        // 打开设置面板就读一次 Host 生效设置：未设置保留天数时，界面要写清
        // 「按 Host 当前生效值（N 天）」，N 只能来自 logs/settings。
        if (open) void this.#historyBrowserModel.viewer.refreshSettings();
      };

      toggleSettings = () => {
        this.setSettingsOpen(!this.#settingsOpen);
      };

      refreshGuard = async () => {
        if (this.#disposed || this.#guardGet === null) return null;
        try {
          const result = await this.#guardGet({});
          if (result?.ok === true && result.value?.guard !== undefined) {
            this.#guard = normalizeGuardSnapshot(result.value.guard);
            this.#publish();
            return this.#guard;
          }
        } catch {
          // Keep the last known guard state when the Host is unreachable.
        }
        return null;
      };

      setGuardEnabled = async (cls, enabled) => {
        if (!['A', 'B', 'C', 'custom'].includes(cls)) return null;
        return this.#updateGuard({ enabled: { ...this.#guard.enabled, [cls]: Boolean(enabled) } });
      };

      addGuardCustom = async (command) => {
        const text = typeof command === 'string' ? command.trim() : '';
        if (text === '' || text.length > 200 || this.#guard.custom.includes(text)) return null;
        return this.#updateGuard({ custom: [...this.#guard.custom, text] });
      };

      removeGuardCustom = async (command) => {
        const text = typeof command === 'string' ? command.trim() : '';
        if (text === '') return null;
        return this.#updateGuard({ custom: this.#guard.custom.filter((item) => item !== text) });
      };

      openGuardClass = (cls) => {
        if (!['A', 'B', 'C', 'custom'].includes(cls)) return;
        this.#guardClass = cls;
        this.#publish();
      };

      closeGuardClass = () => {
        if (this.#guardClass === null) return;
        this.#guardClass = null;
        this.#publish();
      };

      #updateGuard = async (patch) => {
        if (this.#disposed || this.#guardSet === null) return null;
        try {
          const result = await this.#guardSet(patch);
          if (result?.ok === true && result.value?.guard !== undefined) {
            this.#guard = normalizeGuardSnapshot(result.value.guard);
            this.#publish();
            return this.#guard;
          }
        } catch {
          // A failed save leaves the previous guard state in place.
        }
        return null;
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
        // A cleared pane starts fresh: leaving this behind would keep a viewport
        // scrolled into a buffer that no longer exists, with no hint in the UI.
        record.logScrollTop = 0;
        record.logFollow = true;
        // 清空是用户对“已经发生的丢失”的确认：丢行提示复位，但流基线保留——
        // 否则清空后的下一帧会被当成新基线，把之后的缺口吞掉。
        record.streamGapLines = 0;
        // 冻结窗口的对账账本一并复位：否则迟到的快照会拿旧账重新报「可能有未显示
        // 的数据」，用户刚清完的面板又冒出一条无法核对的历史提示。
        record.frozenLines = 0;
        record.frozenLinesAtFreeze = 0;
        record.frozenReconcile = null;
        this.#publish();
      };

      setAutoScroll = (value, sessionId) => {
        if (this.#disposed) return;
        const record = this.#target(sessionId);
        if (record === null) return;
        const autoScroll = Boolean(value);
        if (autoScroll === record.autoScroll) return;
        record.autoScroll = autoScroll;
        this.#publish();
      };

      toggleAutoScroll = (sessionId) => {
        const record = this.#target(sessionId);
        if (record === null) return;
        this.setAutoScroll(record.autoScroll === false, sessionId);
      };

      toggleHexView = (sessionId) => {
        if (this.#disposed) return;
        const record = this.#target(sessionId);
        if (record === null) return;
        record.hexView = record.hexView !== true;
        this.#publish();
      };

      setShowTimestamps = (value) => {
        if (this.#disposed) return;
        const showTimestamps = Boolean(value);
        if (showTimestamps === (this.#settings.showTimestamps !== false)) return;
        this.#persistPreference({ showTimestamps });
        this.#publish();
      };

      toggleShowTimestamps = () => {
        this.setShowTimestamps(this.#settings.showTimestamps === false);
      };

      setShowLevel = (value) => {
        if (this.#disposed) return;
        const showLevel = Boolean(value);
        if (showLevel === (this.#settings.showLevel === true)) return;
        this.#persistPreference({ showLevel });
        this.#publish();
      };

      toggleShowLevel = () => {
        this.setShowLevel(this.#settings.showLevel !== true);
      };

      exportText = (sessionId) => {
        const record = this.#target(sessionId);
        if (record === null) return '';
        return record.lines.map(line => line.text).join('\n');
      };

      exportVisibleText = (sessionId) => {
        const record = this.#target(sessionId);
        if (record === null) return '';
        return visibleLines(record).map(line => plainText(line.text)).join('\n');
      };

      /**
       * 界面上报视口几何：滚到哪、视口多高、行高多少、还在不在跟随尾部。
       *
       * 视口渲染只画看得见的行（见 ui/log-view.js 与 lib/log-viewport.js），代价是
       * 「画哪几行」必须由真实的滚动位置决定；行高固定，`scrollTop ÷ 行高` 就是屏幕
       * 首行。`following` 只决定新行到达时面板要不要贴住尾部，不决定画哪一段——关掉
       * 「自动滚动」后浏览器不再贴尾，窗口必须跟着 scrollTop 走，否则整屏空白。
       */
      setLogViewport = (sessionId, view = {}) => {
        if (this.#disposed) return;
        const record = this.#target(sessionId);
        if (record === null || view === null || typeof view !== 'object') return;
        const scrollTop = Number.isFinite(view.scrollTop)
          ? Math.max(0, Math.round(view.scrollTop))
          : record.logScrollTop;
        const height = Number.isFinite(view.height)
          ? Math.max(0, Math.round(view.height))
          : record.logViewportHeight;
        // 行高按真实 DOM 复核：只要和当前值有实质差异就采信（存在 0.01px 的死区，
        // 免得浮点噪声把几何搓来搓去）。27.4px 这种分数行高必须被采纳——取整会让
        // 「scrollTop ÷ 行高」系统性偏移（500000px 处差 270 行）。
        const measured = Number.isFinite(view.rowHeight) && view.rowHeight > 0 ? view.rowHeight : null;
        const rowHeight = measured !== null && Math.abs(measured - record.logRowHeight) > 0.01
          ? Math.round(measured * 100) / 100
          : record.logRowHeight;
        const following = view.following === undefined ? record.logFollow : view.following === true;
        if (scrollTop === record.logScrollTop
          && height === record.logViewportHeight
          && rowHeight === record.logRowHeight
          && following === record.logFollow) return;
        record.logScrollTop = scrollTop;
        record.logViewportHeight = height;
        record.logRowHeight = rowHeight;
        record.logFollow = following;
        // 滚动每秒几十次，所以只替换这一条会话的视图（#publishSessionView），不重建
        // 整份快照：2 万行时整份重建要好几毫秒，滚动手感直接归零。
        this.#publishSessionView(record);
      };

      /**
       * 追加行并处理环形缓冲的裁剪。
       *
       * 先整段拼接、再按上限切。看着像多一次拷贝，其实更快：frozen 数组的 slice 在 V8
       * 里走慢路径（2 万行 1.3ms），而 spread 一份冻结数组只要 0.09ms——「先切再拼」
       * 恰好踩在慢路径上（实测 1.5ms vs 0.14ms）。
       *
       * 裁剪发生时还要：把已经被删掉的选中行去掉、把滚动位置往回挪 k 行（否则读者那
       * 一屏每帧上窜 k 行）、递增 token 让面板把修正后的位置写回 DOM。
       */
      #appendLines(record, incoming) {
        if (!Array.isArray(incoming) || incoming.length === 0) return;
        const previous = record.lines;
        const merged = [...previous, ...incoming];
        record.lines = Object.freeze(capLines(merged));
        const trimmed = merged.length - record.lines.length;
        if (trimmed <= 0) return;
        const removedFromOld = Math.min(previous.length, trimmed);
        for (let index = 0; index < removedFromOld; index += 1) record.selected.delete(previous[index].id);
        this.#noteTrimmedFront(record, trimmed);
      }

      /**
       * 环形缓冲从最老的开始丢（见 capLines）：非跟随时把滚动位置一起往回挪。
       *
       * 视口是按 `scrollTop ÷ 行高` 定位的：前面少掉 k 行而滚动位置不动，正在读的那
       * 一屏就会每帧上窜 k 行。旧实现靠「锚点行始终是画出来的第一行」天然免疫，视口
       * 方案必须显式补这一刀，否则洪水下锚定等于没锚。
       */
      #noteTrimmedFront(record, dropped) {
        if (!(dropped > 0)) return;
        if (record.logFollow === false) {
          record.logScrollTop = trimmedScrollTop(record.logScrollTop, dropped, record.logRowHeight);
        }
        record.logTrimToken += 1;
      }

      /** 选中集合与缓冲对账（只在整条替换时用：追加路径按裁剪逐条删）。 */
      #pruneSelection(record) {
        if (record.selected.size === 0) return;
        const existing = new Set(record.lines.map(line => line.id));
        for (const id of record.selected) {
          if (!existing.has(id)) record.selected.delete(id);
        }
      }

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
        const id = lineId(record, target);
        if (id === null) return;
        if (record.selected.has(id)) record.selected.delete(id);
        else record.selected.add(id);
        this.#publish();
      };

      selectLine = (target, sessionId) => {
        if (this.#disposed) return;
        const record = this.#target(sessionId);
        if (record === null) return;
        const id = lineId(record, target);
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
        return visibleLines(record).map(line => plainText(line.text)).join('\n');
      };

      /** Copy log with a timestamp prefix on every line (toolbar copy action). */
      copyTimestampedText = (sessionId) => {
        const record = this.#target(sessionId);
        if (record === null) return '';
        const source = record.selected.size > 0
          ? record.lines.filter(line => record.selected.has(line.id))
          : visibleLines(record);
        return source.map(line => {
          const stamp = formatHostTime(line.hostTime, '');
          const text = plainText(line.text);
          return stamp === '' ? text : `${stamp} ${text}`;
        }).join('\n');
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
          'dsh-pane AI Summary',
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
          header.push('message: No active session (无活动会话). 请先在 dsh-pane 连接串口或使用 SSH 登录 / Connect a serial port or use SSH login in dsh-pane first.');
          return header.join('\n');
        }
        const lines = visibleLines(record);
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

      // ──── Send and write ──────────────────────────────────────────────────────────────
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

      openTerminalStream = (sessionId) => {
        if (this.#disposed || typeof sessionId !== 'string' || sessionId === '') return null;
        // `screen=1` requests the serialized screen snapshot before live bytes
        // and lets the Host skip the legacy raw replay for this subscriber.
        return this.#openWebSocket(
          `${SSH_TERMINAL_STREAM_PATH}?sessionId=${encodeURIComponent(sessionId)}&screen=1`
            + this.#scopeQuery(),
        );
      };

      sendTerminalInput = (sessionId, data) => {
        if (this.#disposed) {
          return Promise.resolve({ ok: false, error: { code: 'serialLog/disposed', message: 'model is disposed' } });
        }
        if (typeof data !== 'string' || data.length === 0) {
          return Promise.resolve({ ok: true, value: { bytesWritten: 0 } });
        }
        if (this.#terminalInput === null) {
          return Promise.resolve({
            ok: false,
            error: { code: 'ssh/terminal-input-unavailable', message: 'terminal input is unavailable' },
          });
        }
        try {
          return Promise.resolve(this.#terminalInput({ sessionId, data, encoding: 'utf8' }));
        } catch (error) {
          return Promise.resolve({ ok: false, error: errorFromThrow(error) });
        }
      };

      resizeTerminal = (sessionId, cols, rows) => {
        if (this.#disposed || this.#terminalResize === null) return Promise.resolve(null);
        try {
          return Promise.resolve(this.#terminalResize({ sessionId, cols, rows }));
        } catch (error) {
          return Promise.resolve({ ok: false, error: errorFromThrow(error) });
        }
      };

      // ──── Settings ────────────────────────────────────────────────────────────────────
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
          showTimestamps: booleanValue(draft.showTimestamps),
          showLevel: booleanValue(draft.showLevel),
          sendMode: draft.sendMode === 'cli' ? 'cli' : 'composer',
          // 保留天数：空输入 = 未设置（显式 null，回到跟随 Host）；0 是「不按天删」这条
          // 真实语义，不许被空框意外触发。
          logRetentionDays: draft.logRetentionDays === null || draft.logRetentionDays === undefined || draft.logRetentionDays === ''
            ? null
            : numberOrValue(draft.logRetentionDays),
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
        this.#settingsSources = this.#readSettingsSources();
        this.#settingsDraft = Object.freeze(this.#draftOf(this.#settings));
        const rawMode = this.#settings.defaultRawMode === true;
        for (const record of this.#sessions.values()) {
          record.autoScroll = true;
          record.rawMode = rawMode;
        }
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
        this.#settingsSources = this.#readSettingsSources();
        this.#settingsDraft = Object.freeze(this.#draftOf(this.#settings));
        this.#settingsStatus = Object.freeze({ type: 'idle', message: '' });
        this.#settingsError = '';
        this.#settingsLoadErrors = EMPTY_LINES;
        return result;
      }

      dispose = () => {
        if (this.#disposed) return;
        this.#disposed = true;
        this.#clearNotifyTimer();
        this.#sshProfileModel.dispose();
        this.#stopSessionPolling();
        this.#stopPresenceTicker();
        this.#listController?.abort();
        this.#listController = null;
        this.#listRequest = null;
        this.#sshController?.abort();
        this.#sshController = null;
        this.#sshStatus = 'idle';
        this.#newSessionOpen = false;
        this.#newSessionStep = 'choose';
        this.#newSessionDraft = null;
        for (const controller of this.#openControllers.values()) controller.abort();
        for (const controller of this.#closeControllers.values()) controller.abort();
        this.#openControllers.clear();
        this.#closeControllers.clear();
        for (const record of this.#sessions.values()) {
          this.#closeSocket(record);
          if (record.copyTimer !== null && typeof clearTimeout === 'function') {
            clearTimeout(record.copyTimer);
            record.copyTimer = null;
          }
          this.#clearFreezeTimeout(record);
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

      // ──── Log view: filter, search, selection, copy ───────────────────────────────────



      // ──── Snapshot assembly ───────────────────────────────────────────────────────────
      #buildSnapshot() {
        this.#ensureExpanded();
        const cards = this.#cards();
        const sessions = [];
        const views = new Map();
        for (const record of this.#sessions.values()) {
          const view = this.#sessionView(record);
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
            .filter(id => typeof id === 'string' && id !== '')
            // Keep a stable left/right order: activating the right pane must not
            // swap the two views, so order by the tab strip rather than by focus.
            .sort((left, right) => {
              const leftIndex = this.#tabs.indexOf(left);
              const rightIndex = this.#tabs.indexOf(right);
              return (leftIndex < 0 ? Number.MAX_SAFE_INTEGER : leftIndex)
                - (rightIndex < 0 ? Number.MAX_SAFE_INTEGER : rightIndex);
            });
        const mirror = activeView === null
          ? {}
          : {
            transport: activeView.transport,
            host: activeView.host,
            user: activeView.user,
            port: activeView.port,
            label: activeView.label,
            identityFile: activeView.identityFile,
            terminal: activeView.terminal,
            cols: activeView.cols,
            rows: activeView.rows,
            lines: activeView.lines,
            visibleLines: activeView.visibleLines,
            filteredCount: activeView.filteredCount,
            lineCount: activeView.lineCount,
            pendingLines: activeView.pendingLines,
            paused: activeView.paused,
            autoScroll: activeView.autoScroll,
          hexView: activeView.hexView === true,
            droppedLines: activeView.droppedLines,
            streamGapLines: activeView?.streamGapLines ?? 0,
            streamSilentMs: activeView?.streamSilentMs ?? 0,
            streamStateStale: activeView?.streamStateStale === true,
            streamFrozen: activeView?.streamFrozen === true,
            frozenSkippedFrames: activeView?.frozenSkippedFrames ?? 0,
            frozenReconcile: activeView?.frozenReconcile ?? null,
            closeFailure: activeView?.closeFailure ?? null,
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
          history: Object.freeze(this.#visibleArchivedHistory()),
          archivedHistory: Object.freeze(this.#visibleArchivedHistory()),
          recentHistory: Object.freeze(this.#visibleHistory()),
          ...this.#historyBrowserModel.getSnapshot(),
          // 查看器是另一个值对象（自己持有分页状态），快照里单列一块。
          logViewer: this.#historyBrowserModel.viewer.getSnapshot(),
          logViewerLines: Object.freeze(this.#historyBrowserModel.viewer.selectVisibleLines()),
          // 设置里「日志保留天数」：用户显式设置的值、来源、草稿值分开给。
          // 未设置/非法/读不到时 `logRetentionDays` 是 null（不是前端默认 3），
          // `logRetentionDaysSource` 让界面能写「未设置，按 Host 生效值」。
          logRetentionDays: this.#retentionSource() === 'user' ? this.#settings.logRetentionDays : null,
          logRetentionDaysSource: this.#retentionSource(),
          logRetentionDaysDraft: this.#settingsDraft.logRetentionDays,
          logArchiveSettings: this.#historyBrowserModel.viewer.getSettings(),
          reusableDevices: Object.freeze(this.#reusableDevices()),
          archiveView: this.#archiveView,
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
          ...this.#sshProfileModel.getSnapshot(),
          guard: this.#guard,
          guardClass: this.#guardClass,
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

      /**
       * Publish a snapshot patch without rebuilding every session view. Used when
       * the caller switches conversations: the panel repaints immediately with the
       * previous project's lists hidden, while the new scope's list is fetched in a
       * later task.
       */
      #publishLight(patch) {
        if (this.#disposed) return;
        this.#snapshot = Object.freeze({ ...this.#snapshot, ...patch });
        for (const listener of [...this.#listeners]) {
          try {
            listener();
          } catch {
            // A bad subscriber must not break the next frame.
          }
        }
      }

      /** 一条会话的视图投影（整份快照与单条刷新共用）。 */
      #sessionView(record) {
        return buildSessionView(record, {
          portFor: (value) => this.#portFor(value),
          offlineDurationMs: (value) => this.#offlineDurationMs(value),
        });
      }

      /**
       * 只替换一条会话的视图（滚动几何）。
       *
       * 滚动事件每秒几十次，如果每次都重建整份快照，2 万行时一次就是好几毫秒，滚动
       * 手感直接归零。几何只影响这一条视图，其余字段原样复用。
       */
      #publishSessionView(record) {
        if (this.#disposed) return;
        const view = this.#sessionView(record);
        const sessions = this.#snapshot.sessions.map(item => (item.id === record.id ? view : item));
        this.#publishLight({ sessions });
      }

      /**
       * Tell the Host which SSH tab the panel is showing. The Agent's default
       * session then follows the human's current view, not the open order.
       */
      #syncActiveSsh() {
        if (this.#terminalActive === null) return;
        const sessionId = this.#activeSessionId;
        if (sessionId === null || sessionId === this.#lastNotifiedActiveSsh) return;
        const record = this.#sessions.get(sessionId);
        if (record === undefined || record.transport !== 'ssh') return;
        this.#lastNotifiedActiveSsh = sessionId;
        void Promise.resolve(this.#terminalActive({
          sessionId,
          ...(this.#projectKey === null ? {} : { projectKey: this.#projectKey }),
        })).catch(() => {});
      }

      /**
       * Rebuild the snapshot and notify subscribers.
       *
       * `throttle` is for receive lines: the snapshot is still rebuilt
       * synchronously, so `getSnapshot()` is never stale, but a viewer is only
       * asked to repaint at most once per `DATA_NOTIFY_INTERVAL_MS`. Without this a
       * flooded port repaints the pane on every frame, which starves the click
       * handler that would disconnect it.
       */
      #publish({ throttle = false } = {}) {
        if (this.#disposed) return;
        this.#syncActiveSsh();
        this.#snapshot = Object.freeze(this.#buildSnapshot());
        if (!throttle) {
          this.#clearNotifyTimer();
          this.#notify();
          return;
        }
        const now = Date.now();
        if (now - this.#lastNotifyAt >= DATA_NOTIFY_INTERVAL_MS) {
          this.#lastNotifyAt = now;
          this.#clearNotifyTimer();
          this.#notify();
          return;
        }
        this.#scheduleNotify();
      }

      #scheduleNotify() {
        if (this.#notifyTimer !== null) return;
        this.#notifyTimer = setTimeout(() => {
          this.#notifyTimer = null;
          if (this.#disposed) return;
          this.#lastNotifyAt = Date.now();
          this.#notify();
        }, DATA_NOTIFY_INTERVAL_MS);
        this.#notifyTimer.unref?.();
      }

      #clearNotifyTimer() {
        if (this.#notifyTimer === null) return;
        clearTimeout(this.#notifyTimer);
        this.#notifyTimer = null;
      }

      #notify() {
        for (const listener of [...this.#listeners]) {
          try {
            listener();
          } catch {
            // A bad subscriber must not break the next frame.
          }
        }
      }
    }
    // @client-src:end
    // @client-src:lib/panel-css
    // The panel stylesheet.
    //
    // Kept as a template string so the Client bundle stays a single file. Every
    // selector is scoped under `.dsl-` so the panel cannot restyle the host UI.

    const PANEL_CSS = `.dsl-panel {
      --dsl-bg: var(--dsw-alias-bg-base);
      --dsl-surface: var(--dsw-alias-bg-layer-1);
      --dsl-surface-muted: var(--dsw-alias-bg-layer-2);
      --dsl-control: var(--dsw-alias-bg-layer-3);
      --dsl-hover: var(--dsw-alias-interactive-bg-hover);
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
      --dsl-warn-ink: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 62%, var(--dsw-alias-label-primary));
      --dsl-warn-soft: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 12%, transparent);
      --dsl-danger: var(--dsw-alias-state-error-primary);
      --dsl-danger-soft: color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent);
      --dsl-ai: var(--dsw-alias-json-tree-keyword);
      --dsl-ai-ink: color-mix(in srgb, var(--dsw-alias-json-tree-keyword) 78%, var(--dsw-alias-label-primary));
      --dsl-ai-soft: color-mix(in srgb, var(--dsw-alias-json-tree-keyword) 7%, var(--dsw-alias-bg-primary));
      --dsl-shadow: var(--dsl-elevation-soft);
      /* A surface one step away from the sheet, plus a hairline divider. Both are
         derived from the ink colour, so the step darkens in a light theme and
         lightens in a dark one — the direction follows the theme by construction,
         with no dark-mode branch to keep in sync. The host's bg-base/bg-primary
         tokens are not reliably distinguishable in light mode, which is why the
         history list and its detail pane used to render on the same colour. */
      --dsl-layer: color-mix(in srgb, var(--dsw-alias-label-primary) 4%, var(--dsw-alias-bg-base));
      --dsl-radius-sm: var(--dsw-radius-sm, 8px);
      --dsl-radius-md: var(--dsw-radius-md, 12px);
      --dsl-radius-lg: var(--dsw-radius-lg, 16px);
      --dsl-radius-panel: var(--dsw-radius-panel, 28px);
      --dsl-hairline: .5px;
      --dsl-border: var(--dsw-alias-border-l2);
      --dsl-border-strong: var(--dsw-alias-border-l3);
      --dsl-border-control: var(--dsw-alias-border-l4);
      --dsl-elevation-soft: var(--dsw-elevation-soft, 0 0 0 .5px var(--dsl-border-control), 0 4px 16px rgba(0, 0, 0, 0.03));
      --dsl-elevation-panel: var(--dsw-elevation-panel, 0 0 0 .5px var(--dsl-border-control), 0 3px 8px rgba(0, 0, 0, 0.03));
      --dsl-elevation-prominent: var(--dsw-elevation-prominent, 0 0 0 .5px var(--dsl-border-control), 0 3px 8px rgba(0, 0, 0, 0.04), 0 0 20px rgba(0, 0, 0, 0.05));
      --dsl-font-ui: "PingFang SC", "HarmonyOS Sans SC", "Microsoft YaHei", "Inter", system-ui, sans-serif;
      --dsl-font-mono: ui-monospace, "Cascadia Code", "SFMono-Regular", "JetBrains Mono", Consolas, monospace;
      /* Heading typography comes from the host's type scale, not a local one:
         --dsw-font-* is DSH's 24/20/16/14/13/12/11 ladder (strong = 500) and
         --ds-font-family-code is its code family. The fallbacks repeat the same
         numbers so the panel keeps its proportions if the host tokens change. */
      --dsl-font-heading: var(--dsw-font-family, var(--dsl-font-ui));
      --dsl-font-heading-mono: var(--ds-font-family-code, var(--dsl-font-mono));
      --dsl-font-item-mono: 500 12px/18px var(--dsl-font-heading-mono);
      --dsl-font-label: 500 11px/14px var(--dsl-font-heading);
      --dsl-heading: var(--dsw-alias-label-primary);
      --dsl-heading-muted: var(--dsw-alias-label-secondary);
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
      padding: 0 2px 10px;
      border-bottom: var(--dsl-hairline) solid var(--dsl-line);
      flex: none;
    }
    .dsl-icon-btn {
      display: inline-grid;
      place-items: center;
      width: 30px;
      height: 30px;
      padding: 0;
      border: var(--dsl-hairline) solid transparent;
      border-radius: var(--dsl-radius-sm);
      background: transparent;
      color: var(--dsl-muted);
      flex: none;
    }
    .dsl-icon-btn:hover { background: var(--dsl-hover); color: var(--dsl-text); }
    .dsl-icon-btn svg { width: 17px; height: 17px; }
    .dsl-sidebar-toggle svg { transition: transform .18s ease; }
    .dsl-sidebar-collapsed .dsl-sidebar-toggle svg { transform: rotate(180deg); }
    .dsl-appbar-spacer { flex: 1; min-width: 4px; }
    .dsl-appbar-controls { display: flex; align-items: center; gap: 6px; flex: none; }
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
    /* 窄宽度下 rail 与终端区叠成一列（见下方 @container），收起时必须把 rail 移出布局：
       只归零列宽的话，它仍占着 auto 那一行，把终端区挤到窗口底部。 */
    .dsl-sidebar-collapsed .dsl-rail { visibility: hidden; opacity: 0; overflow: hidden; padding: 0; }
    .dsl-rail {
      min-width: 0;
      min-height: 0;
      flex: 1 1 auto;
      overflow: hidden;
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 8px;
      background: var(--dsl-bg);
      border: var(--dsl-hairline) solid var(--dsl-border);
      border-radius: var(--dsl-radius-lg);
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
    .dsl-rail-title { font: var(--dsw-font-xs-strong-13, 500 13px/20px var(--dsl-font-heading)); color: var(--dsl-heading-muted); white-space: nowrap; }
    .dsl-rail-count { color: var(--dsl-muted); font: var(--dsw-font-xs-strong-13, 500 13px/20px var(--dsl-font-heading)); white-space: nowrap; }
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
    .dsl-rail-empty { flex: 1; min-height: 0; display: grid; place-items: center; padding: 18px 0; }
    .dsl-rail-empty-card {
      width: 100%;
      min-height: 112px;
      padding: 16px 10px;
      border: var(--dsl-hairline) dashed var(--dsl-border-strong);
      border-radius: var(--dsl-radius-md);
      background: color-mix(in srgb, var(--dsl-surface-muted) 55%, transparent);
      color: var(--dsl-muted);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 9px;
    }
    .dsl-rail-empty-card:hover {
      border-color: var(--dsl-primary);
      background: color-mix(in srgb, var(--dsl-primary) 6%, var(--dsl-surface));
      color: var(--dsl-primary);
    }
    .dsl-rail-empty-plus {
      display: grid;
      place-items: center;
      width: 34px;
      height: 34px;
      border: var(--dsl-hairline) solid var(--dsl-line-strong);
      border-radius: 50%;
      background: var(--dsl-surface);
    }
    .dsl-rail-empty-plus svg { width: 16px; height: 16px; }
    .dsl-rail-empty-label { font-size: 12px; }
    .dsl-origin-badge {
      display: inline-flex;
      align-items: center;
      height: 20px;
      padding: 0 6px;
      border-radius: 4px;
      font-size: 12px;
      font-weight: 600;
      white-space: nowrap;
      flex: none;
    }
    .dsl-origin-ai { background: var(--dsl-ai-soft); color: var(--dsl-ai-ink); }
    .dsl-origin-human { background: var(--dsl-warn-soft); color: var(--dsl-warn); }
    .dsl-origin-unknown { background: var(--dsl-surface-muted); color: var(--dsl-muted); }
    .dsl-history {
      flex: none;
      border-top: var(--dsl-hairline) solid var(--dsl-line);
      padding-top: 3px;
    }
    .dsl-history > summary {
      display: flex;
      align-items: center;
      gap: 6px;
      min-height: 28px;
      padding: 0 2px;
      color: var(--dsl-muted);
      font-size: 12px;
      cursor: default;
      list-style: none;
    }
    .dsl-history > summary::-webkit-details-marker { display: none; }
    .dsl-history > summary svg { width: 13px; height: 13px; }
    .dsl-history-count { margin-left: auto; font-variant-numeric: tabular-nums; }
    .dsl-rail-subsection { border-top: var(--dsl-hairline) solid var(--dsl-line); margin-top: 6px; padding-top: 7px; }
    /* Sessions on top, device management underneath; history sits with the sessions. */
    .dsl-rail-pane[data-dsl-pane="sessions"] { order: 1; }
    .dsl-rail-splitter { order: 2; }
    .dsl-rail-pane[data-dsl-pane="devices"] { order: 3; }
    .dsl-rail-body { display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0; }
    .dsl-rail-pane { display: flex; flex-direction: column; flex: 0 0 50%; min-height: 0; overflow: hidden; }
    .dsl-rail-pane-head { display: flex; align-items: center; gap: 6px; padding: 4px 2px; flex: 0 0 auto; }
    .dsl-rail-scroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding-right: 2px; }
    .dsl-rail-splitter { flex: 0 0 6px; cursor: ns-resize; background: var(--dsl-line); opacity: .55; }
    .dsl-rail-splitter:hover { opacity: 1; }
    .dsl-rail-subtitle { font: var(--dsw-font-xs-strong-13, 500 13px/20px var(--dsl-font-heading)); color: var(--dsl-heading-muted); padding: 0 2px 4px; }
    .dsl-reusable-list { display: flex; flex-direction: column; gap: 8px; padding: 2px 0 4px; }
    .dsl-reusable-item {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
      min-height: 44px;
      padding: 0 10px;
      border: var(--dsl-hairline) solid var(--dsl-border-strong);
      border-radius: var(--dsl-radius-md);
      background: var(--dsl-surface);
      overflow: hidden;
      color: var(--dsl-text);
      text-align: left;
    }
    .dsl-reusable-item[data-dsl-reusable-connected="true"] {
      border-color: color-mix(in srgb, var(--dsl-primary) 32%, var(--dsl-border-strong));
      background: var(--dsl-surface-muted);
    }
    .dsl-reusable-main { display: flex; flex-direction: column; min-width: 0; gap: 1px; flex: 1; border: 0; padding: 0; background: transparent; color: var(--dsl-text); text-align: left; }
    .dsl-reusable-main b,
    .dsl-reusable-main span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .dsl-reusable-main b { font: var(--dsl-font-item-mono); color: var(--dsl-heading); }
    .dsl-reusable-main span { color: var(--dsl-muted); font-size: 12px; }
    .dsl-reusable-actions { display: flex; flex: 0 0 auto; align-items: center; gap: 2px; }
    .dsl-reusable-actions .dsl-btn.dsl-small {
      flex: none;
      width: auto;
      height: 24px;
      padding: 0 7px;
      border: 0;
      border-radius: var(--dsl-radius-sm);
      background: transparent;
      color: var(--dsl-muted);
      font-size: 11px;
      font-weight: 500;
    }
    .dsl-reusable-actions .dsl-btn.dsl-small:hover { background: var(--dsl-hover); color: var(--dsl-text); }
    .dsl-reusable-actions .dsl-btn.dsl-small[data-dsl-action="reusable-delete"]:hover {
      background: var(--dsl-danger-soft);
      color: var(--dsl-danger);
    }
    .dsl-history-empty { color: var(--dsl-muted); font-size: 11px; padding: 8px 6px; }
    .dsl-history-list { display: flex; flex-direction: column; gap: 2px; padding: 2px 0 4px; }
    .dsl-history-item {
      display: flex;
      align-items: center;
      gap: 6px;
      min-height: 36px;
      padding: 3px 4px;
      border: 0;
      border-radius: var(--dsl-radius-sm);
      background: transparent;
      color: var(--dsl-text);
      text-align: left;
    }
    .dsl-history-item:hover { background: var(--dsl-hover); }
    .dsl-history-row { display: flex; align-items: stretch; gap: 3px; }
    .dsl-history-row .dsl-history-item { flex: 1 1 auto; min-width: 0; }
    .dsl-history-record {
      flex: none;
      border: 0;
      border-radius: var(--dsl-radius-sm);
      background: transparent;
      color: var(--dsl-muted);
      font-size: 10px;
      padding: 0 6px;
      cursor: pointer;
      white-space: nowrap;
    }
    .dsl-history-record:hover { background: var(--dsl-hover); color: var(--dsl-text); }
    .dsl-history-main { display: flex; flex-direction: column; min-width: 0; gap: 1px; }
    .dsl-history-main b { font: var(--dsl-font-item-mono); color: var(--dsl-heading); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .dsl-history-main span { color: var(--dsl-muted); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .dsl-session {
      min-width: 0;
      border: var(--dsl-hairline) solid var(--dsl-border-strong);
      border-radius: var(--dsl-radius-md);
      background: var(--dsl-surface);
      overflow: hidden;
    }
    .dsl-session.dsl-dragging-card,
    .dsl-term-tab.dsl-dragging-card {
      position: relative;
      z-index: 10000;
      opacity: 1;
      background: var(--dsl-surface) !important;
      border-color: var(--dsl-primary);
      box-shadow: var(--dsl-elevation-prominent);
    }
    .dsl-session.dsl-expanded { border-color: color-mix(in srgb, var(--dsl-primary) 35%, var(--dsl-line)); }
    .dsl-session.dsl-active-session {
      border-color: var(--dsl-primary);
      background: var(--dsl-surface-muted);
    }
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
    .dsl-session-summary:hover { background: var(--dsl-hover); }
    .dsl-drag-handle {
      flex: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 12px;
      color: var(--dsl-muted);
      opacity: 0;
      cursor: grab;
      font-size: 13px;
      line-height: 1;
      user-select: none;
    }
    .dsl-session:hover .dsl-drag-handle,
    .dsl-term-tab:hover .dsl-drag-handle { opacity: .75; }
    .dsl-drag-handle:active { cursor: grabbing; }
    .dsl-session-summary:focus-visible { outline-offset: -2px; }
    .dsl-session-main { display: flex; flex-direction: column; min-width: 0; gap: 1px; flex: 1; }
    .dsl-session-main b {
      font: var(--dsl-font-item-mono);
      color: var(--dsl-heading);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .dsl-new-session-summary .dsl-session-main b {
      font: var(--dsw-font-xxs-strong-12, 500 12px/18px var(--dsl-font-heading));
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
      border-top: var(--dsl-hairline) solid var(--dsl-line);
      background: var(--dsl-surface);
    }
    .dsl-presence-summary {
      display: flex;
      flex-direction: column;
      gap: 1px;
      margin: 0 0 6px;
      padding: 6px 8px;
      border: var(--dsl-hairline) solid var(--dsl-border-control);
      border-radius: var(--dsl-radius-sm);
      background: var(--dsl-surface-muted);
      color: var(--dsl-muted);
      font-size: 12px;
      line-height: 1.45;
    }
    .dsl-presence-summary b { font: var(--dsw-font-xxs-strong-12, 500 12px/18px var(--dsl-font-heading)); color: var(--dsl-heading); }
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
      border: var(--dsl-hairline) solid var(--dsl-border-control);
      border-radius: var(--dsl-radius-sm);
      background: var(--dsl-control);
      color: var(--dsl-text);
      font-size: 12px;
      font-variant-numeric: tabular-nums;
    }
    .dsl-input:hover,
    .dsl-select:hover { border-color: var(--dsl-border-control); }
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
      border: var(--dsl-hairline) solid var(--dsl-border-control);
      border-radius: var(--dsl-radius-sm);
      background: var(--dsl-surface);
      color: var(--dsl-text);
      font-size: 12px;
      white-space: nowrap;
    }
    .dsl-btn:hover { background: var(--dsl-hover); }
    .dsl-btn.dsl-primary { border-color: var(--dsl-primary); background: var(--dsl-primary); color: var(--dsl-on-primary); }
    .dsl-btn.dsl-primary:hover { background: var(--dsl-primary-hover); border-color: var(--dsl-primary-hover); }
    .dsl-btn.dsl-small { height: 28px; width: auto; padding: 0 10px; }
    .dsl-btn svg { width: 14px; height: 14px; }
    .dsl-btn:disabled { opacity: .6; cursor: default; }
    .dsl-session-empty {
      margin: 2px 0 6px;
      padding: 9px 10px;
      border: var(--dsl-hairline) dashed var(--dsl-border);
      border-radius: var(--dsl-radius-md);
      background: var(--dsl-surface);
      color: var(--dsl-muted);
      font-size: 12px;
      line-height: 1.55;
    }
    .dsl-session-empty b { display: block; font: var(--dsw-font-xxs-strong-12, 500 12px/18px var(--dsl-font-heading)); color: var(--dsl-heading); margin-bottom: 2px; }
    .dsl-error {
      margin: 2px 0 6px;
      padding: 7px 8px;
      border: var(--dsl-hairline) solid color-mix(in srgb, var(--dsl-danger) 35%, var(--dsl-line));
      border-radius: var(--dsl-radius-sm);
      background: var(--dsl-danger-soft);
      color: var(--dsl-danger);
      font-size: 12px;
      line-height: 1.5;
    }
    .dsl-error b { display: block; font: var(--dsw-font-xxs-strong-12, 500 12px/18px var(--dsl-font-heading)); color: var(--dsl-danger); }
    .dsl-error code { font-family: var(--dsl-font-mono); font-size: 11px; color: var(--dsl-muted); overflow-wrap: anywhere; }
    .dsl-terminal-card {
      position: relative;
      display: flex;
      flex-direction: column;
      min-width: 0;
      min-height: 0;
      height: 100%;
      border: var(--dsl-hairline) solid var(--dsl-line);
      border-radius: var(--dsl-radius-lg);
      background: var(--dsl-surface);
      overflow: hidden;
      container-type: inline-size;
      container-name: dsl-terminal;
    }
    .dsl-terminal-empty {
      flex: 1;
      min-height: 0;
      display: grid;
      place-items: center;
      align-content: center;
      gap: 10px;
      padding: 24px;
      background: var(--dsl-surface);
    }
    .dsl-terminal-empty-art { color: var(--dsl-faint); opacity: 0.45; }
    .dsl-terminal-empty-art svg { width: 42px; height: 42px; }
    .dsl-terminal-empty-action {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 28px;
      padding: 0 10px;
      border: var(--dsl-hairline) solid var(--dsl-border-control);
      border-radius: var(--dsl-radius-sm);
      background: var(--dsl-surface);
      color: var(--dsl-muted);
      font-size: 13px;
      font-weight: 500;
      white-space: nowrap;
    }
    .dsl-terminal-empty-action:hover { background: var(--dsl-hover); color: var(--dsl-text); }
    .dsl-terminal-tabs {
      display: flex;
      align-items: center;
      gap: 6px;
      position: relative;
      min-height: 40px;
      padding: 5px 8px;
      border-bottom: var(--dsl-hairline) solid var(--dsl-line);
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
    .dsl-tab-name { max-width: 8em; overflow: hidden; white-space: nowrap; }
    .dsl-tab-port { max-width: 7em; overflow: hidden; white-space: nowrap; }
    .dsl-term-tab {
      display: inline-flex;
      flex: 0 0 auto;
      align-items: center;
      gap: 6px;
      height: 30px;
      padding: 0 6px 0 10px;
      border: var(--dsl-hairline) solid transparent;
      border-radius: var(--dsl-radius-sm);
      background: transparent;
      color: var(--dsl-muted);
      font-size: 12px;
      white-space: nowrap;
      flex: none;
    }
    .dsl-term-tab:hover { background: var(--dsl-hover); color: var(--dsl-text); }
    .dsl-term-tab .dsl-tab-port { font-family: var(--dsl-font-mono); font-size: 12px; }
    .dsl-term-tab .dsl-tab-name { color: var(--dsl-muted); }
    .dsl-term-tab.dsl-term-tab-active {
      border-color: var(--dsl-border-strong);
      background: var(--dsl-control);
      color: var(--dsl-text);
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
      border: var(--dsl-hairline) dashed var(--dsl-border-strong);
      border-radius: var(--dsl-radius-sm);
      background: transparent;
      color: var(--dsl-muted);
      font-weight: 500;
      flex: none;
    }
    .dsl-tab-new:hover { border-color: var(--dsl-primary); color: var(--dsl-primary); }
    .dsl-drag-handle:active { cursor: grabbing; }
    .dsl-tab-new svg { width: 14px; height: 14px; }
    .dsl-history-button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: auto;
      padding: 0 8px;
      white-space: nowrap;
    }
    .dsl-new-session-entry {
      width: auto;
      padding: 0 8px;
      display: inline-flex;
      gap: 4px;
      border-style: solid;
      font-size: 13px;
    }
    .dsl-new-session-entry svg { width: 12px; height: 12px; }
    .dsl-history-picker { position: relative; flex: none; }
    .dsl-history-summary { height: 28px; padding: 0 8px; font-size: 12px; }
    .dsl-history-picker:not([open]) .dsl-tab-picker-menu { display: none; }
    .dsl-history-menu-item {
      display: flex;
      align-items: center;
      gap: 6px;
      width: 100%;
      min-height: 30px;
      padding: 0 8px;
      border: 0;
      border-radius: var(--dsl-radius-sm);
      background: transparent;
      color: var(--dsl-text);
      text-align: left;
      font-size: 12px;
    }
    .dsl-history-menu-item:hover { background: var(--dsl-hover); }
    .dsl-tab-scroll .dsl-term-tab { display: inline-flex; }
    .dsl-tabs-spacer { flex: 1; min-width: 8px; }
    .dsl-layout-switch {
      display: inline-flex;
      gap: 2px;
      padding: 2px;
      border: var(--dsl-hairline) solid var(--dsl-border-control);
      border-radius: var(--dsl-radius-sm);
      background: var(--dsl-surface-muted);
      flex: none;
    }
    .dsl-layout-switch .dsl-icon-btn { width: 26px; height: 26px; border-radius: var(--dsl-radius-sm); }
    .dsl-layout-switch .dsl-icon-btn.dsl-on { background: var(--dsl-surface); color: var(--dsl-primary); box-shadow: var(--dsl-shadow); }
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
      border: var(--dsl-hairline) solid var(--dsl-border-control);
      border-radius: var(--dsl-radius-sm);
      background: var(--dsl-control);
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
      border: var(--dsl-hairline) solid var(--dsl-line);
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
      border: var(--dsl-hairline) solid var(--dsl-border-control);
      border-radius: var(--dsl-radius-sm);
      background: var(--dsl-surface);
      color: var(--dsl-muted);
      font-size: 12px;
      white-space: nowrap;
      flex: none;
    }
    .dsl-filter-summary b { color: var(--dsl-text); font-weight: 500; }
    .dsl-filter-summary svg { width: 13px; height: 13px; }
    .dsl-mini-btn {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      height: 28px;
      padding: 0 8px;
      border: var(--dsl-hairline) solid var(--dsl-border-control);
      border-radius: var(--dsl-radius-sm);
      background: var(--dsl-surface);
      color: var(--dsl-muted);
      font-size: 12px;
      white-space: nowrap;
      flex: none;
    }
    .dsl-mini-btn svg { width: 13px; height: 13px; color: var(--dsl-ai); }
    .dsl-mini-btn:hover { background: var(--dsl-hover); }
    .dsl-copy-status { color: var(--dsl-success-ink); font-size: 12px; white-space: nowrap; }
    .dsl-copy-status.dsl-send-error { color: var(--dsl-danger); }
    .dsl-split-area {
      display: grid;
      position: relative;
      min-height: 0;
      gap: 6px;
      padding: 0;
      background: var(--dsl-surface-muted);
      border: var(--dsl-hairline) solid var(--dsl-border);
      border-radius: var(--dsl-radius-lg);
      /* The single-pane layout drops the pane's own border, so clip it to the
         rounded frame or its square corners would show through. */
      overflow: hidden;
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
      border: var(--dsl-hairline) solid var(--dsl-line);
      border-radius: var(--dsl-radius-md);
      background: var(--dsl-surface);
      container-type: inline-size;
      container-name: dsl-pane;
    }
    .dsl-split-area[data-layout="single"] .dsl-pane { border: 0; border-radius: 0; }
    .dsl-pane.dsl-pane-active { border-color: var(--dsl-primary); }
    .dsl-pane.dsl-pane-secondary-split {
      border-color: color-mix(in srgb, var(--dsl-accent) 45%, var(--dsl-line));
    }
    .dsl-pane-actions {
      display: flex;
      align-items: center;
      gap: 3px;
      min-width: 0;
      min-height: 34px;
      height: 34px;
      padding: 0 6px;
      border-bottom: var(--dsl-hairline) solid var(--dsl-line);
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
    /* 三个图标按钮绑成一组：窄到放不下时整组换行，不会只剩一个按钮单独掉到下一行。 */
    .dsl-pane-actions .dsl-pane-action-group { display: flex; align-items: center; gap: inherit; flex: none; }
    .dsl-pane-actions .dsl-filter-summary { height: 25px; padding: 0 6px; font-size: 12px; }
    .dsl-pane-actions .dsl-filter-summary svg { width: 12px; height: 12px; }
    .dsl-pane-actions .dsl-mini-btn { height: 25px; padding: 0 6px; font-size: 12px; gap: 4px; }
    .dsl-pane-actions .dsl-mini-btn svg { width: 12px; height: 12px; }
    .dsl-pane-actions .dsl-mini-btn.dsl-icon-only {
      width: 25px;
      padding: 0;
      justify-content: center;
      font-size: 13px;
    }
    .dsl-export-menu { position: relative; flex: none; }
    .dsl-export-menu > summary { list-style: none; }
    .dsl-export-menu > summary::-webkit-details-marker { display: none; }
    .dsl-export-menu-list {
      position: absolute;
      right: 0;
      top: calc(100% + 4px);
      bottom: auto;
      z-index: 40;
      min-width: 170px;
      padding: 4px;
      border: var(--dsl-hairline) solid var(--dsl-border);
      border-radius: var(--dsl-radius-md);
      background: var(--dsl-surface);
      box-shadow: var(--dsl-elevation-prominent);
    }
    .dsl-export-menu:not([open]) .dsl-export-menu-list { display: none; }
    .dsl-export-menu-item {
      display: flex;
      align-items: center;
      gap: 6px;
      width: 100%;
      min-height: 28px;
      padding: 0 7px;
      border: 0;
      border-radius: var(--dsl-radius-sm);
      background: transparent;
      color: var(--dsl-text);
      font-size: 12px;
      text-align: left;
    }
    .dsl-export-menu-item:hover { background: var(--dsl-hover); }
    .dsl-export-menu-item svg { width: 13px; height: 13px; color: var(--dsl-muted); }
    .dsl-pane-actions .dsl-pane-search { flex: 1 1 150px; max-width: 240px; min-width: 110px; }
    .dsl-pane-actions .dsl-pane-search input { height: 26px; padding: 0 8px 0 26px; }
    .dsl-pane-actions .dsl-pane-search svg { top: 7px; left: 7px; width: 13px; height: 13px; }
    .dsl-pane-metric { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; font-size: 12px; }
    .dsl-pane-metric b { color: var(--dsl-text); font: 600 12px/1 var(--dsl-font-mono); font-variant-numeric: tabular-nums; }
    .dsl-autoscroll-toggle {
      border: var(--dsl-hairline) solid var(--dsl-border-control);
      border-radius: var(--dsl-radius-sm);
      padding: 2px 8px;
      background: transparent;
      color: var(--dsl-muted);
      font-size: 11px;
      cursor: pointer;
    }
    .dsl-autoscroll-toggle[aria-pressed="true"] {
      color: var(--dsl-success-ink);
      border-color: color-mix(in srgb, var(--dsl-success) 35%, var(--dsl-line));
    }
    .dsl-autoscroll-toggle[aria-pressed="false"] { opacity: .55; }
    .dsl-log {
      flex: 1 1 auto;
      min-height: 0;
      overflow: auto;
      padding-bottom: 4px;
      font-family: var(--dsl-font-mono);
      font-size: 12px;
      line-height: 1.65;
      scrollbar-width: thin;
      background: var(--dsl-surface);
      /* The DSH shell disables selection on plugin chrome; log text must opt back in. */
      user-select: text;
      -webkit-user-select: text;
    }
    .dsl-log-row,
    .dsl-log-msg { user-select: text; -webkit-user-select: text; }
    .dsl-log-hex { font-family: var(--dsl-font-mono); color: var(--dsl-accent-ink); word-break: break-all; }
    /* hex 视图不能折行（折行会撑坏固定行高），但一行也装不下 2KB 的字节：改成行内横向
       滚动——字节按原样躺着，拖横向滚动条就能读全，DOM 里也一直是全部字节（review N6）。 */
    .dsl-log-virtual .dsl-log-hex {
      display: block;
      overflow-x: auto;
      overflow-y: hidden;
      white-space: pre;
      word-break: normal;
      scrollbar-width: thin;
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
      border-bottom: var(--dsl-hairline) solid var(--dsl-line);
      font-variant-numeric: tabular-nums;
      cursor: default;
    }
    .dsl-log-row:hover { background: var(--dsl-hover); }
    /* 视口渲染把每一行钉成固定高度：滚动条位置 ÷ 行高 才是首行下标，行高一旦随内容
       变化，这个换算就失效。行内放不下的部分被行裁掉，但 DOM 里仍是全文，复制由
       lib/log-copy 从模型拼出来（拖选 / Ctrl+A 拿到的就是全文）。 */
    .dsl-log-virtual { --dsl-log-row-h: 27px; }
    .dsl-log-virtual > .dsl-log-row {
      box-sizing: border-box;
      height: var(--dsl-log-row-h);
      overflow: hidden;
    }
    /* 上下垫块：不画行，只把「整条缓冲有多长」交给滚动条。 */
    .dsl-log-virtual > .dsl-log-spacer { flex: none; pointer-events: none; }
    /* 日志区：上面一条「上方还有 N 行」，下面一条「下方还有 M 行 · 跳到底部」。
       两条都在滚动容器**外面**——浮在行上会压住 27px 的行文字，还会吞掉那一行的点击
       （review N5）；放在外面也不参与滚动几何，垫块 + 行 = 整条缓冲高度依然精确。 */
    .dsl-log-frame {
      display: flex;
      flex: 1 1 auto;
      flex-direction: column;
      min-height: 0;
      min-width: 0;
    }
    .dsl-log-frame > .dsl-log { flex: 1 1 auto; min-height: 0; }
    .dsl-log-hint {
      display: block;
      flex: none;
      box-sizing: border-box;
      height: 20px;
      padding: 0 10px;
      border: 0;
      border-bottom: var(--dsl-hairline) solid var(--dsl-line);
      background: var(--dsl-surface-muted);
      color: var(--dsl-muted);
      font: 12px/19px var(--dsl-font-mono);
      text-align: left;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      user-select: none;
      -webkit-user-select: none;
    }
    .dsl-log-hint-bottom {
      cursor: pointer;
      border-top: var(--dsl-hairline) solid var(--dsl-line);
      border-bottom: 0;
    }
    .dsl-log-hint-bottom:hover { background: var(--dsl-hover); color: var(--dsl-primary); }
    .dsl-log-hint:focus-visible {
      outline: 2px solid var(--dsl-primary);
      outline-offset: -2px;
    }
    /* Long lines stay whole in the DOM (selection and Ctrl+A copy them) and are
       clipped to one row here; text-overflow draws the ellipsis. */
    .dsl-log-msg.dsl-log-clip {
      display: block;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .dsl-log-row.dsl-selected {
      background: color-mix(in srgb, var(--dsl-primary) 8%, var(--dsl-surface));
    }
    .dsl-log-row.dsl-log-event {
      background: var(--dsl-surface-muted);
    }
    .dsl-log-row.dsl-log-event .dsl-log-msg { color: var(--dsl-success-ink); }
    .dsl-log-time { color: var(--dsl-muted); padding-top: 1px; white-space: nowrap; }
    .dsl-log-dir { color: var(--dsl-muted); padding-top: 1px; font-size: 12px; white-space: nowrap; }
    .dsl-log-dir.dsl-rx { color: var(--dsl-success-ink); }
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
      border-top: var(--dsl-hairline) solid var(--dsl-line);
      background: var(--dsl-surface);
      position: static;
      flex: none;
    }
    .dsl-term-composer .dsl-tc-input {
      flex: 1 1 90px;
      min-width: 60px;
      height: 28px;
      padding: 0 7px;
      border: var(--dsl-hairline) solid var(--dsl-border-control);
      border-radius: var(--dsl-radius-sm);
      background: var(--dsl-control);
      color: var(--dsl-text);
      font: 12px/1.2 var(--dsl-font-mono);
    }
    .dsl-term-composer .dsl-tc-input::placeholder { color: var(--dsl-faint); }
    .dsl-term-composer .dsl-tc-input:focus { outline: 1px solid var(--dsl-primary); outline-offset: -1px; }
    .dsl-tc-seg {
      display: inline-flex;
      gap: 1px;
      padding: 1px;
      border: var(--dsl-hairline) solid var(--dsl-border-control);
      border-radius: var(--dsl-radius-sm);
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
      border: var(--dsl-hairline) solid var(--dsl-border-control);
      border-radius: var(--dsl-radius-sm);
      background: var(--dsl-control);
      color: var(--dsl-text);
      font-size: 12px;
      flex: none;
    }
    .dsl-tc-send {
      height: 28px;
      padding: 0 8px;
      border: 0;
      border-radius: var(--dsl-radius-sm);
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
      border-top: var(--dsl-hairline) solid var(--dsl-line);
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
    .dsl-presence {
      display: flex;
      align-items: flex-start;
      gap: 7px;
      padding: 6px 9px;
      border-bottom: var(--dsl-hairline) solid var(--dsl-line);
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
    .dsl-presence-stream-gap {
      border-bottom-color: color-mix(in srgb, var(--dsl-warn) 35%, var(--dsl-line));
      background: var(--dsl-warn-soft);
    }
    .dsl-presence-stream-gap b { color: var(--dsl-warn); font-variant-numeric: tabular-nums; }
    .dsl-presence-stream-silent {
      border-bottom-color: color-mix(in srgb, var(--dsl-danger) 35%, var(--dsl-line));
      background: var(--dsl-danger-soft);
    }
    .dsl-presence-stream-silent b { color: var(--dsl-danger); font-variant-numeric: tabular-nums; }
    .dsl-presence-stream-lost {
      border-bottom-color: color-mix(in srgb, var(--dsl-warn) 25%, var(--dsl-line));
      background: color-mix(in srgb, var(--dsl-warn) 6%, var(--dsl-surface));
    }
    .dsl-presence-stream-lost b { color: var(--dsl-muted); font-variant-numeric: tabular-nums; }
    .dsl-presence-frozen {
      border-bottom-color: color-mix(in srgb, var(--dsl-line) 90%, var(--dsl-muted));
      background: color-mix(in srgb, var(--dsl-muted) 8%, var(--dsl-surface));
    }
    .dsl-presence-frozen b { color: var(--dsl-muted); }
    .dsl-presence-close-failed {
      border-bottom-color: color-mix(in srgb, var(--dsl-danger) 35%, var(--dsl-line));
      background: var(--dsl-danger-soft);
    }
    .dsl-presence-close-failed b { color: var(--dsl-danger); }
    .dsl-presence-skipped { font-variant-numeric: tabular-nums; }
    .dsl-presence-frozen-unshown {
      border-bottom-color: color-mix(in srgb, var(--dsl-line) 80%, var(--dsl-muted));
      background: color-mix(in srgb, var(--dsl-muted) 5%, var(--dsl-surface));
    }
    .dsl-presence-frozen-unshown b { color: var(--dsl-muted); }
    .dsl-term-composer.dsl-offline .dsl-tc-input,
    .dsl-term-input-line.dsl-offline .dsl-term-entry { opacity: .7; }
    .dsl-term-composer.dsl-offline .dsl-tc-input:disabled { cursor: not-allowed; }
    .dsl-pane-error {
      padding: 6px 9px;
      border-bottom: var(--dsl-hairline) solid color-mix(in srgb, var(--dsl-danger) 30%, var(--dsl-line));
      background: var(--dsl-danger-soft);
      color: var(--dsl-danger);
      font-size: 12px;
      line-height: 1.45;
      flex: none;
    }
    .dsl-pane-error b { display: block; font: var(--dsw-font-xxs-strong-12, 500 12px/18px var(--dsl-font-heading)); }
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
    .dsl-empty-title { margin: 2px 0 0; font: var(--dsw-font-s-strong-14, 500 14px/22px var(--dsl-font-heading)); color: var(--dsl-heading); text-wrap: balance; }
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
      border: 0;
      border-radius: var(--dsl-radius-panel);
      background: var(--dsl-surface-muted);
      box-shadow: var(--dsl-elevation-prominent);
      padding: 14px;
      color: var(--dsl-text);
      margin: auto;
    }
    .dsl-sheet.dsl-sheet-wide { width: min(640px, 100%); }
    .dsl-sheet-head { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; }
    .dsl-sheet-title { font: var(--dsw-font-base-strong-16, 500 16px/24px var(--dsl-font-heading)); color: var(--dsl-heading); text-wrap: balance; }
    .dsl-sheet-subtitle { color: var(--dsl-muted); font-size: 12px; }
    .dsl-sheet-head .dsl-spacer { flex: 1; }
    .dsl-sheet-body { display: flex; flex-direction: column; gap: 6px; }
    .dsl-sheet .dsl-field { grid-template-columns: 156px minmax(0, 1fr); }
    .dsl-guard { margin-top: 10px; padding-top: 10px; border-top: var(--dsl-hairline) solid var(--dsl-line); }
    .dsl-guard-title { font: var(--dsw-font-xs-strong-13, 500 13px/20px var(--dsl-font-heading)); color: var(--dsl-heading); }
    .dsl-guard-options { display: flex; flex-wrap: wrap; gap: 8px 14px; margin-top: 8px; }
    .dsl-guard-option { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--dsl-text); }
    .dsl-guard-option input { width: 14px; height: 14px; margin: 0; accent-color: var(--dsl-primary); }
    .dsl-guard-link { border: 0; padding: 0; background: transparent; color: var(--dsl-text); font: inherit; cursor: pointer; }
    .dsl-guard-link:hover { color: var(--dsl-primary); }
    .dsl-guard-scrim { z-index: 60; }
    .dsl-guard-sheet { display: flex; flex-direction: column; width: min(560px, 100%); max-height: min(640px, calc(100vh - 80px)); overflow: hidden; }
    .dsl-guard-sheet .dsl-sheet-head { flex: 0 0 auto; }
    .dsl-guard-body { flex: 1 1 auto; min-height: 0; overflow: auto; padding-right: 2px; }
    .dsl-guard-table { width: 100%; border-collapse: collapse; font-size: 12px; }
    .dsl-guard-table thead th { position: sticky; top: 0; z-index: 1; background: var(--dsl-surface-muted); }
    .dsl-guard-table th { text-align: left; color: var(--dsl-muted); font-weight: 500; padding: 6px 8px; border-bottom: var(--dsl-hairline) solid var(--dsl-line); }
    .dsl-guard-table td { padding: 7px 8px; border-bottom: var(--dsl-hairline) solid var(--dsl-line); vertical-align: top; }
    .dsl-guard-table tr:last-child td { border-bottom: 0; }
    .dsl-guard-rule { font-family: var(--dsl-font-mono); font-size: 11px; color: var(--dsl-text); overflow-wrap: anywhere; }
    .dsl-guard-count { text-align: right; color: var(--dsl-muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
    .dsl-guard-empty { color: var(--dsl-muted); font-size: 12px; padding: 8px 0; }
    .dsl-guard-custom-list { display: flex; flex-direction: column; gap: 4px; margin-bottom: 8px; }
    .dsl-guard-custom-item { display: flex; align-items: center; gap: 8px; }
    .dsl-guard-custom-item .dsl-guard-rule { flex: 1; }
    .dsl-guard-custom-row { display: flex; gap: 6px; margin-top: 8px; }
    .dsl-guard-custom-row .dsl-input { flex: 1; }
    .dsl-sheet-status { color: var(--dsl-success); font-size: 12px; }
    .dsl-sheet-status.dsl-sheet-error { color: var(--dsl-danger); }
    .dsl-sheet-actions { display: flex; align-items: center; gap: 8px; margin-top: 10px; }
    .dsl-sheet-actions .dsl-spacer { flex: 1; }
    .dsl-sheet-actions .dsl-btn { width: auto; }
    .dsl-history-sheet { width: min(860px, 100%); max-height: min(760px, calc(100vh - 80px)); }
    .dsl-history-layout {
      display: grid;
      grid-template-columns: 240px minmax(0, 1fr);
      gap: 10px;
      height: min(60vh, 600px);
      min-height: 320px;
    }
    .dsl-history-detail {
      display: flex;
      flex-direction: column;
      gap: 6px;
      min-width: 0;
      min-height: 0;
    }
    .dsl-history-detail-head {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
      min-height: 24px;
    }
    .dsl-history-detail-title {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: var(--dsl-heading-muted);
      font: 400 11px/14px var(--dsl-font-heading);
    }
    .dsl-switch-field { display: flex; align-items: center; gap: 6px; flex: none; }
    .dsl-switch-label { color: var(--dsl-muted); font-size: 11px; }
    .dsl-history-list {
      overflow: auto;
      min-height: 0;
      background: var(--dsl-layer);
      border: var(--dsl-hairline) solid var(--dsl-border);
      border-radius: var(--dsl-radius-md);
    }
    .dsl-history-entry {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 6px 8px;
      border-bottom: var(--dsl-hairline) solid var(--dsl-line);
      cursor: pointer;
    }
    .dsl-history-entry:last-child { border-bottom: 0; }
    .dsl-history-entry:hover { background: var(--dsl-hover); }
    .dsl-history-entry.dsl-active {
      background: color-mix(in srgb, var(--dsl-primary) 10%, var(--dsl-layer));
      box-shadow: inset 2px 0 0 var(--dsl-primary);
    }
    /* The tinted row would otherwise drop the muted secondary text below 4.5:1. */
    .dsl-history-entry.dsl-active .dsl-history-entry-main span,
    .dsl-history-entry.dsl-active .dsl-history-badge { color: var(--dsl-text); }
    .dsl-history-entry.dsl-active .dsl-icon-btn { color: var(--dsl-text); }
    .dsl-history-group + .dsl-history-group { border-top: var(--dsl-hairline) solid var(--dsl-line); }
    .dsl-history-group-head {
      position: sticky;
      top: 0;
      z-index: 1;
      padding: 4px 8px;
      background: var(--dsl-layer);
      border-bottom: var(--dsl-hairline) solid var(--dsl-line);
      color: var(--dsl-heading-muted);
      font: var(--dsl-font-label);
    }
    /* Sliding switch. The button is a 26x24 hit target; the track is drawn by
       ::before at 26x16 so the control stays visually small without being a
       sub-24px tap target. */
    .dsl-switch {
      position: relative;
      flex: 0 0 auto;
      width: 26px;
      height: 24px;
      padding: 0;
      border: 0;
      background: transparent;
    }
    .dsl-switch::before {
      content: '';
      position: absolute;
      top: 4px;
      left: 0;
      width: 26px;
      height: 16px;
      border: var(--dsl-hairline) solid var(--dsl-border-strong);
      border-radius: 999px;
      background: var(--dsl-surface);
      transition: background .15s ease, border-color .15s ease;
    }
    .dsl-switch-knob {
      position: absolute;
      top: 7px;
      left: 3px;
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: var(--dsl-muted);
      transition: transform .15s ease, background .15s ease;
    }
    .dsl-switch-on::before {
      background: color-mix(in srgb, var(--dsl-primary) 20%, var(--dsl-surface));
      border-color: var(--dsl-primary);
    }
    .dsl-switch-on .dsl-switch-knob { transform: translateX(11px); background: var(--dsl-primary); }
    .dsl-history-entry-main { display: flex; flex-direction: column; min-width: 0; flex: 1; gap: 1px; }
    .dsl-history-entry-main b,
    .dsl-history-entry-main span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .dsl-history-entry-main b { font: var(--dsl-font-item-mono); color: var(--dsl-heading); }
    .dsl-history-entry-main span { color: var(--dsl-muted); font-size: 10px; }
    .dsl-history-badge {
      flex: 0 0 auto;
      color: var(--dsl-muted);
      border: var(--dsl-hairline) solid var(--dsl-line);
      border-radius: 4px;
      padding: 1px 5px;
      font: 10px/1.4 var(--dsl-font-mono);
      white-space: nowrap;
    }
    .dsl-history-content {
      overflow: auto;
      margin: 0;
      padding: 8px;
      background: var(--dsl-surface);
      border: var(--dsl-hairline) solid var(--dsl-border);
      border-radius: var(--dsl-radius-md);
      font: 11px/1.6 var(--dsl-font-mono);
      white-space: pre-wrap;
      word-break: break-all;
    }
    .dsl-history-viewport {
      min-width: 0;
      min-height: 0;
      flex: 1 1 auto;
      overflow: auto;
      border: var(--dsl-hairline) solid var(--dsl-border);
      border-radius: var(--dsl-radius-md);
      background: var(--dsl-surface);
    }
    .dsl-history-viewport .dsl-archive-body { border: 0; min-height: 0; max-height: none; }
    .dsl-history-log .dsl-log-row {
      display: grid;
      grid-template-columns: 84px minmax(0, 1fr);
      gap: 8px;
      padding: 1px 8px;
    }
    .dsl-history-log .dsl-log-msg { display: block; white-space: pre-wrap; overflow-wrap: anywhere; }
    /* Device output reads green, matching the RX marker in the live view. */
    .dsl-history-log .dsl-log-msg-rx { color: var(--dsl-success-ink); }
    /* ──── 落盘状态与只读查看器（item 27）─────────────────────────────────────── */
    .dsl-log-status-rows { display: flex; flex-direction: column; gap: 1px; margin-top: 2px; }
    .dsl-log-status-row { display: flex; align-items: center; gap: 6px; min-width: 0; }
    .dsl-log-status {
      flex: 0 0 auto;
      font: 10px/1.5 var(--dsl-font-mono);
      padding: 0 4px;
      border-radius: 3px;
      white-space: nowrap;
    }
    .dsl-log-status-archived { color: var(--dsl-success-ink); background: var(--dsl-surface-muted); }
    .dsl-log-status-none { color: var(--dsl-muted); background: var(--dsl-surface-muted); }
    .dsl-log-status-deleted { color: var(--dsl-warn-ink); background: var(--dsl-warn-soft); }
    /* 「无记录」必须和「无文件」长得不一样：一个是「会话没产生内容」，一个是「不知道
       为什么没有」。用虚线边框 + 更淡的底色，一眼能分。 */
    .dsl-log-status-unrecorded {
      color: var(--dsl-faint);
      background: transparent;
      border: 1px dashed var(--dsl-border);
    }
    /* 查看器的覆盖范围提示：常驻、显眼，不许只进控制台。 */
    .dsl-log-viewer-warning {
      margin: 2px 0 4px;
      padding: 3px 8px;
      border-left: 3px solid var(--dsl-warn);
      background: var(--dsl-warn-soft);
      color: var(--dsl-warn-ink);
      font-size: 11px;
      line-height: 1.5;
    }
    .dsl-log-status-dir {
      color: var(--dsl-muted);
      font: 10px/1.5 var(--dsl-font-mono);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .dsl-prune-notice {
      margin: 4px 0 0;
      padding: 2px 0;
      color: var(--dsl-muted);
      font-size: 11px;
    }
    .dsl-prune-notice.dsl-sheet-error { color: var(--dsl-danger); }
    .dsl-field-hint { margin: 2px 0 0; color: var(--dsl-muted); font-size: 11px; }
    .dsl-log-viewer-sheet { width: min(980px, calc(100vw - 40px)); max-height: min(780px, calc(100vh - 70px)); }
    .dsl-log-viewer-filters { display: flex; flex-wrap: wrap; gap: 10px; align-items: flex-end; }
    .dsl-log-viewer-filters .dsl-field { flex: 1 1 200px; }
    .dsl-log-viewer-range { display: flex; align-items: center; gap: 6px; }
    .dsl-log-viewer-range .dsl-input { width: 90px; }
    .dsl-log-viewer-sep { color: var(--dsl-muted); }
    .dsl-log-viewer-meta { color: var(--dsl-muted); font-size: 11px; margin: 4px 0; }
    .dsl-log-viewer-body {
      min-height: 200px;
      max-height: min(520px, calc(100vh - 280px));
      overflow: auto;
      border: var(--dsl-hairline) solid var(--dsl-border);
      border-radius: var(--dsl-radius-md);
      background: var(--dsl-surface);
    }
    /* 查看器里每行是「行号 · 时间 · 来源 · 正文」；正文与实时日志同款 nowrap + 省略号，
       DOM 里仍是全文（复制拿原文）。 */
    .dsl-log-viewer-body .dsl-log-row {
      display: grid;
      grid-template-columns: 56px 88px 42px minmax(0, 1fr);
      gap: 8px;
      padding: 1px 8px;
    }
    .dsl-log-viewer-body .dsl-log-index {
      color: var(--dsl-faint);
      font: 11px/1.6 var(--dsl-font-mono);
      text-align: right;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .dsl-archive-sheet { width: min(920px, calc(100vw - 40px)); max-height: min(760px, calc(100vh - 80px)); }
    .dsl-archive-meta { color: var(--dsl-muted); font-size: 11px; margin: 2px 0 8px; }
    .dsl-archive-body {
      min-height: 180px;
      max-height: min(560px, calc(100vh - 230px));
      overflow: auto;
      border: var(--dsl-hairline) solid var(--dsl-border);
      border-radius: var(--dsl-radius-md);
      background: var(--dsl-surface-muted);
    }
    .dsl-archive-terminal {
      height: min(480px, calc(100vh - 270px));
      min-height: 200px;
      padding: 4px 6px;
      background: var(--dsl-surface-muted);
    }
    .dsl-archive-terminal .xterm { height: 100%; }
    .dsl-archive-lines {
      margin: 0;
      padding: 8px 10px;
      color: var(--dsl-text);
      font: 12px/1.5 var(--dsl-font-mono);
      white-space: pre;
      tab-size: 4;
    }
    .dsl-archive-line {
      min-height: 1.5em;
      padding: 0 5px;
      border-radius: 3px;
      white-space: pre;
    }
    .dsl-archive-line-agent {
      background: var(--dsl-ai-soft);
      color: var(--dsl-ai-ink);
    }
    .dsl-archive-line-human {
      background: var(--dsl-warn-soft);
      color: var(--dsl-warn);
    }
    .dsl-archive-terminal-wrap {
      position: relative;
      height: min(560px, calc(100vh - 230px));
      min-height: 180px;
      background: var(--dsl-bg);
    }
    .dsl-archive-terminal {
      position: absolute;
      inset: 0;
      padding: 4px 6px;
      overflow: hidden;
    }
    .dsl-archive-terminal .xterm { height: 100%; }
    .dsl-archive-fallback {
      position: absolute;
      inset: 0;
      margin: 0;
      overflow: auto;
      background: var(--dsl-bg);
      color: var(--dsl-text);
      font: 12px/1.5 var(--dsl-font-mono);
      white-space: pre;
    }
    .dsl-archive-empty { padding: 24px 14px; color: var(--dsl-muted); font-size: 12px; }
    .dsl-level-row { display: flex; gap: 12px; flex-wrap: wrap; }
    .dsl-level-check { display: inline-flex; align-items: center; gap: 5px; color: var(--dsl-muted); font-size: 12px; }
    .dsl-level-check input { accent-color: var(--dsl-primary); }
    .dsl-source-agent { color: var(--dsw-alias-json-tree-keyword); }
    .dsl-source-human { color: var(--dsw-alias-state-warn-primary); }
    /* TX attribution matches the SSH input colours: purple for AI, amber for human. */
    .dsl-log-row.dsl-source-agent { background: color-mix(in srgb, var(--dsw-alias-json-tree-keyword) 9%, transparent); }
    .dsl-log-row.dsl-source-human { background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 10%, transparent); }
    .dsl-log-row.dsl-source-agent .dsl-log-msg { color: var(--dsw-alias-json-tree-keyword); }
    .dsl-log-row.dsl-source-human .dsl-log-msg { color: var(--dsl-warn-ink); }
    .dsl-new-session-summary { cursor: default; }
    .dsl-new-session-body { display: flex; flex-direction: column; gap: 6px; }
    .dsl-new-session-choices {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      gap: 6px;
    }
    .dsl-new-session-choice {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 4px;
      min-width: 0;
      padding: 9px;
      border: var(--dsl-hairline) solid var(--dsl-border);
      border-radius: var(--dsl-radius-md);
      background: var(--dsl-surface-muted);
      color: var(--dsl-text);
      text-align: left;
    }
    .dsl-new-session-choice:hover {
      border-color: var(--dsl-primary);
      background: color-mix(in srgb, var(--dsl-primary) 8%, var(--dsl-surface));
    }
    .dsl-new-session-choice b { font: var(--dsw-font-xxs-strong-12, 500 12px/18px var(--dsl-font-heading)); color: var(--dsl-heading); }
    .dsl-new-session-choice-icon { display: flex; color: var(--dsl-primary); }
    .dsl-new-session-actions { display: flex; justify-content: flex-end; gap: 6px; margin-top: 2px; }
    .dsl-ssh-form {
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding: 9px;
      border: var(--dsl-hairline) solid var(--dsl-border);
      border-radius: var(--dsl-radius-md);
      background: var(--dsl-surface);
    }
    .dsl-ssh-form-head { display: flex; align-items: center; gap: 6px; }
    .dsl-ssh-form-title { font: var(--dsw-font-xs-strong-13, 500 13px/20px var(--dsl-font-heading)); color: var(--dsl-heading); white-space: nowrap; }
    .dsl-ssh-form-head .dsl-spacer { flex: 1; }
    .dsl-ssh-form .dsl-field { grid-template-columns: 64px minmax(0, 1fr); margin-bottom: 2px; }
    .dsl-ssh-form-actions { display: flex; align-items: center; justify-content: flex-end; gap: 6px; }
    .dsl-ssh-draft-body { display: flex; flex-direction: column; gap: 6px; padding: 9px 10px 10px; }
    .dsl-ssh-draft-body .dsl-field { grid-template-columns: 96px minmax(0, 1fr); margin-bottom: 2px; }
    .dsl-ssh-draft-body .dsl-ssh-form-actions { margin-top: 2px; }
    .dsl-ssh-draft-body .dsl-btn { width: auto; }
    .dsl-ssh-form-actions .dsl-btn { width: auto; }
    .dsl-ssh-error { color: var(--dsl-danger); font-size: 11px; line-height: 1.45; }
    .dsl-ssh-error code { color: var(--dsl-muted); font-size: 10.5px; }
    .dsl-key-status {
      display: inline-flex;
      align-items: center;
      height: 18px;
      padding: 0 6px;
      border-radius: 4px;
      font-size: 10.5px;
      white-space: nowrap;
      color: var(--dsl-muted);
      background: var(--dsl-surface-muted);
    }
    .dsl-key-status-managed { color: var(--dsl-success-ink); background: var(--dsl-success-soft); }
    .dsl-key-status-external { color: var(--dsl-ai-ink); background: var(--dsl-ai-soft); }
    .dsl-key-status-warn { color: var(--dsl-warn); background: var(--dsl-warn-soft); }
    .dsl-ssh-hostkey-notice {
      border: var(--dsl-hairline) solid color-mix(in srgb, var(--dsl-warn) 38%, transparent);
      background: var(--dsl-warn-soft);
      color: var(--dsl-muted);
      border-radius: var(--dsl-radius-sm);
      padding: 7px 8px;
      font-size: 11px;
      line-height: 1.5;
    }
    .dsl-ssh-hostkey-notice b { color: var(--dsl-warn); font-weight: 600; }
    .dsl-ssh-hostkey-values { display: flex; flex-direction: column; gap: 2px; margin-top: 3px; }
    .dsl-ssh-hostkey-values code { font-family: var(--dsl-font-mono); font-size: 10px; word-break: break-all; }
    .dsl-ssh-repair-hint { color: var(--dsl-warn); font-size: 11px; line-height: 1.45; }
    .dsl-ssh-hostkey-dot {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 16px;
      height: 16px;
      border-radius: 50%;
      font-size: 10px;
      font-weight: 700;
      color: var(--dsl-warn);
      background: var(--dsl-warn-soft);
      border: var(--dsl-hairline) solid color-mix(in srgb, var(--dsl-warn) 42%, transparent);
    }
    .dsl-field code,
    .dsl-ssh-body code {
      display: block;
      min-width: 0;
      padding: 3px 7px;
      border: var(--dsl-hairline) solid var(--dsl-border-control);
      border-radius: var(--dsl-radius-sm);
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
      .dsl-sidebar-collapsed .dsl-workspace { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); }
      .dsl-sidebar-collapsed .dsl-rail { display: none; }
      .dsl-sidebar-collapsed .dsl-terminal-card { min-height: 0; }
    }
    @container dsl (max-width: 560px) {
      .dsl-appbar { gap: 8px; }
      .dsl-rail-count { font-size: 12px; }
      .dsl-scrim { padding: 12px 8px; }
    }
    @container dsl-terminal (max-width: 620px) {
      .dsl-tab-scroll { min-height: 30px; }
    }
    @container dsl-terminal (max-width: 560px) {
      .dsl-terminal-tabs { flex-wrap: wrap; min-height: 0; row-gap: 5px; }
      .dsl-tab-scroll { flex-basis: 100%; order: 1; }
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
    /* 这一排什么时候换行，按它单行实际要多宽来定：英文语言包的 Auto-scroll / Filter / rows 比中文宽，
       分栏布局的窄栏又落在另一套图标与间距里——实测同一条 360px 容器，中文单行 359.33px 就够、英文
       要 399.97px，一个固定阈值盖不住两个量集。ui/terminal-view.js 单行时量一次 scrollWidth，装不下就挂
       这个标记，这里只按标记换行：宁可多占一行，也不让 overflow:hidden 把按钮裁掉。 */
    .dsl-pane-actions[data-dsl-pane-actions-wrap="true"] {
      flex-wrap: wrap;
      height: auto;
    }
    /* 单栏、中文、卡片 ≤560px 的窄度量集：指标、过滤与三个 flex:none 的图标按钮不收缩，搜索框最窄
       110px，两个开关被挤窄时只会把文字压成两行——压到极限是 351.33px 内容宽 + 两侧 4px 内边距 =
       359.33px，所以容器 ≤359 一定装不下（320px 下 clear 按钮 337.33..361.33，右边界越出视口
       41.33px），360px 是第一个能单行装下、但余量为 0 的容器。
       注意这条是 ≤359 的**实际判据**，不是兜底：容器查询先换行，JS 量到的是换行后的布局、
       scrollWidth 与 clientWidth 都等于容器宽，所以在 ≤359 永远不会挂标记——这一段的换行由 CSS 定，
       JS 只负责 360 以上（脚本禁用时面板整体不渲染，这条规则也就没有作用对象）。 */
    @container dsl-pane (max-width: 359px) {
      .dsl-pane-actions { flex-wrap: wrap; height: auto; }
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
    // @client-src:end

    // @client-src:ui/glyphs
    // Presentational SVG glyphs for the panel chrome.
    //
    // Pure render functions: no state, no model, no side effects. They read `h`
    // from the `lib/ui-runtime` region, so they can live in a region themselves
    // (docs/ARCHITECTURE.md: regions may read other regions).

    function SerialLogIcon({ size = 16, active = false } = {}) {
      return h('svg', {
        viewBox: '0 0 24 24',
        width: size,
        height: size,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.5,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        focusable: false,
        style: { display: 'block', flex: '0 0 auto', opacity: active ? 1 : 0.85 },
      },
        // dsh-pane: a pane of glass with a signal on one side and a human cursor
        // on the other. The plugin icon carries the fine scale marks; at tab size
        // they would only turn into noise.
        h('rect', { x: 2.6, y: 4.2, width: 18.8, height: 15.6, rx: 3.2, fill: 'none' }),
        h('path', { d: 'M4.8 14.6h1.8l1.1-2.7 1.6 4.6 1.4-3.3 1 1.4h1.6', fill: 'none' }),
        h('path', { d: 'M15.4 9.6v7.5l1.9-1.7 1.1 2.4 1.4-.6-1.1-2.4h2.3z', fill: 'currentColor', stroke: 'none' }),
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

    function PasteGlyph({ size = 15 } = {}) {
      return ToolGlyph({ size }, [
        h('rect', { x: 4.5, y: 5.5, width: 15, height: 15, rx: 2, key: 'board' }),
        h('path', { d: 'M9 5.5V4a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 4v1.5', key: 'clip' }),
        h('path', { d: 'M12 10v5m-2.5-2.5L12 15l2.5-2.5', key: 'arrow' }),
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

    function HistoryGlyph({ size = 15 } = {}) {
      return ToolGlyph({ size }, [
        h('path', { d: 'M4 12a8 8 0 1 0 2.3-5.7L4 8', key: 'arc' }),
        h('path', { d: 'M4 4v4h4', key: 'arrow' }),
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
    // @client-src:end

    // @client-src:ui/log-view
    // Formatting helpers and the log-line renderer.
    //
    // Everything that turns a log line, a presence state, or a rate into the
    // nodes the panel paints. Takes the translator and the model as parameters.
    //
    // `h` and `KIND_LABEL_KEY` arrive from the `lib/ui-runtime` region and stay
    // free variables here: that module is the loader boundary and cannot be
    // imported as an ES module, so importing it would make this file unloadable
    // on its own.

    /**
     * 上面还有多少行。
     *
     * 视口渲染里行没有「折叠」，只是画不到；这条提示仍然要留（review S5）：用户需要
     * 知道屏幕外还有多少。它现在是滚动容器**外面**的一条窄条，不是浮在行上的药丸——
     * 浮动药丸会压住 27px 行上的文字、还吞掉那一行的点击（review N5）。
     */
    function renderHiddenAbove(t, hiddenAbove) {
      return h('div', {
        className: 'dsl-log-hint dsl-log-hint-top',
        key: 'hint-above',
        'data-dsl-folded-lines': hiddenAbove,
      }, t('logFoldedEarlier', { hidden: hiddenAbove }));
    }

    /**
     * 底部提示与「跳到底部」：读者上滚后，新行只会增加这个数字。
     *
     * 同样在滚动容器外面（不遮行）；它是个真按钮，高度非零，键盘焦点看得见。
     */
    function renderHiddenBelow(t, logModel, session, hiddenBelow, logRefs) {
      return h('button', {
        type: 'button',
        className: 'dsl-log-hint dsl-log-hint-bottom',
        key: 'hint-below',
        'data-dsl-follow-lines': hiddenBelow,
        'data-dsl-action': 'follow-tail',
        onClick: () => {
          const element = logRefs instanceof Map ? logRefs.get(session.id) : null;
          if (element !== null && element !== undefined && typeof element.scrollTop === 'number') {
            // 先放到尾，再把新位置报回去：等浏览器下一次 scroll 事件的话，中间那一帧
            // 仍按旧位置画（关掉自动滚动时尤其明显）。
            element.scrollTop = element.scrollHeight;
            logModel.setLogViewport(session.id, {
              scrollTop: element.scrollTop,
              height: element.clientHeight,
              following: true,
            });
            return;
          }
          logModel.setLogViewport(session.id, { following: true });
        },
      }, t('logFoldedBelow', { hidden: hiddenBelow }));
    }

    /**
     * 占位的上下垫块：用它把「整条缓冲有多长」交给滚动条，而不用真把行画出来。
     */
    function renderSpacer(height, key) {
      return h('div', {
        className: 'dsl-log-spacer',
        key,
        'aria-hidden': 'true',
        style: { height: `${height}px` },
      });
    }

    /**
     * 量一次真实行高。
     *
     * 行高是几何的地基（`scrollTop ÷ 行高 = 首行`）：主题覆盖或用户样式一旦改大
     * `.dsl-log-row` 的高度，常量和 CSS 就不一致，滚动位置会按行累积错位。这里量到
     * 偏差就报给模型，让几何跟着实测值走，而不是相信常量。
     */
    function measureRowHeight(element) {
      if (element === null || element === undefined || typeof element.querySelector !== 'function') return null;
      let row = null;
      try {
        row = element.querySelector('.dsl-log-row[data-dsl-line]');
      } catch {
        return null;
      }
      if (row === null || typeof row.getBoundingClientRect !== 'function') return null;
      const height = row.getBoundingClientRect().height;
      return Number.isFinite(height) && height > 0 ? height : null;
    }

    /**
     * 给日志区挂尺寸观察器；没有 ResizeObserver 的宿主返回 null。
     *
     * 拖分栏、拖窗口、收起侧栏都不产生 scroll 事件——视口高度只能靠它更新，不更新的
     * 后果是变高之后底部一截没有节点（空白），变矮则多画几行。
     */
    function observeLogResize(onResize) {
      if (typeof ResizeObserver !== 'function') return null;
      const observer = new ResizeObserver((entries) => {
        for (const entry of entries) onResize(entry.target);
      });
      return observer;
    }

    /**
     * 把「缓冲裁行后修正过的滚动位置」写回 DOM；返回是否写了。
     *
     * 浏览器不会因为内容变短就动滚动条，模型算好的新位置必须显式写回；但只在真裁掉
     * 行时写（trim token 变了），平时一次都不碰，免得和用户自己的滚动抢。
     */
    function applyLogScrollWriteBack(element, previousToken, view) {
      if (view === null || view === undefined || typeof view !== 'object') return false;
      const token = Number.isFinite(view.logTrimToken) ? view.logTrimToken : 0;
      const previous = Number.isFinite(previousToken) ? previousToken : 0;
      if (token === previous) return false;
      // 跟随时窗口由「贴尾」决定，滚动条本来就要到底，不需要裁行补偿。
      if (view.logFollow !== false) return false;
      const target = Number.isFinite(view.logScrollTop) ? Math.max(0, view.logScrollTop) : null;
      if (target === null) return false;
      if (element === null || element === undefined || typeof element.scrollTop !== 'number') return false;
      element.scrollTop = target;
      return true;
    }

    /**
     * 把裁行补偿写回 DOM——面板 layout effect 的整个接线就是这一句。
     *
     * 抽出来是为了可测：harness 不跑 effect，接线本身没法在渲染里验证。这里给出一个
     * 普通函数入口（session 列表 + 元素表 + token 表），用例直接喂假对象。
     *
     * 返回实际写过的 session id。元素还没挂载（后台 pane）时不记账，等它挂上来再补。
     */
    function syncLogScrollWriteBacks(sessions, logRefs, trimTokens) {
      const written = [];
      if (!Array.isArray(sessions) || !(logRefs instanceof Map) || !(trimTokens instanceof Map)) return written;
      for (const session of sessions) {
        const previous = trimTokens.get(session.id);
        if (previous === session.logTrimToken) continue;
        const element = logRefs.get(session.id);
        if (element === null || element === undefined) continue;
        trimTokens.set(session.id, session.logTrimToken);
        if (applyLogScrollWriteBack(element, previous, session)) written.push(session.id);
      }
      return written;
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

    function renderPresenceEventLine(t, session, line, index, display = {}) {
      const info = presenceEventInfo(t, line);
      if (info === null) return null;
      const lineKey = Number.isInteger(line.id) ? line.id : index;
      const pieces = [];
      if (info.tag !== null) {
        pieces.push(h('span', { className: presenceEventClass(info.event), key: 'event-tag' }, info.tag));
      }
      if (info.text !== '') pieces.push(info.text);
      const cells = [];
      if (display.showTime === true) cells.push(h('span', { className: 'dsl-log-time' }, formatHostTime(line.hostTime, t('timeUnavailable'))));
      if (display.showDirection === true) cells.push(h('span', { className: 'dsl-log-dir dsl-sys' }, 'SYS'));
      if (display.showLevel === true) cells.push(h('span', { className: 'dsl-log-level' }, '\u00b7'));
      cells.push(h('span', { className: 'dsl-log-msg', 'data-dsl-msg': 'true' }, pieces));
      return h('div', {
        className: 'dsl-log-row dsl-log-event',
        key: lineKey,
        'data-dsl-line': lineKey,
        'data-dsl-index': index,
        'data-dsl-direction': 'sys',
        'data-dsl-source': 'device',
        'data-dsl-event': info.event,
        title: line.text,
        style: display.rowStyle,
        onClick: () => {},
      }, ...cells);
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

    /**
     * True when a key event originates from the xterm host or the terminal's
     * own search/copy controls. Panel-wide shortcuts must not steal those keys
     * from the terminal: Ctrl+S/F/K/C etc. have terminal meanings.
     */
    function eventTargetIsTerminal(target) {
      if (target === null || typeof target !== 'object' || typeof target.closest !== 'function') return false;
      try {
        return target.closest('[data-dsl-terminal-host]') !== null
          || target.closest('[data-dsl-terminal-controls]') !== null;
      } catch {
        return false;
      }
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
      // The common case (plain output, one uncoloured run) needs no wrapper
      // element: one span of props per row is what a 200-row repaint cannot afford.
      if (segments.length === 1 && segments[0].color === null) {
        return renderHighlightedText(segments[0].text, search, `${keyPrefix}-0`);
      }
      return segments.map((segment, index) => {
        const content = renderHighlightedText(segment.text, search, `${keyPrefix}-${index}`);
        if (segment.color === null) return h('span', { key: `${keyPrefix}-${index}` }, content);
        return h('span', { className: `dsl-ansi-${segment.color}`, key: `${keyPrefix}-${index}` }, content);
      });
    }

    function formatHexBytes(text) {
      const bytes = typeof TextEncoder === 'function' ? new TextEncoder().encode(String(text ?? '')) : null;
      if (bytes === null) return String(text ?? '');
      const limit = Math.min(bytes.length, 2048);
      let out = '';
      for (let index = 0; index < limit; index += 1) {
        out += bytes[index].toString(16).padStart(2, '0');
        if (index !== limit - 1) out += ' ';
      }
      return bytes.length > limit ? `${out} …` : out;
    }

    /**
     * The column layout is a session-level fact, not a row-level one. It used to be
     * rebuilt per row (with a `getSettings()` call and a fresh style object each
     * time), which is 200 redundant rebuilds per repaint of a 200-row viewport.
     */
    function logDisplayState(logModel) {
      const display = typeof logModel.getSettings === 'function' ? logModel.getSettings() : {};
      const showTime = display.showTimestamps === true;
      // Direction is carried by colour (RX green, TX by source), so the RX/TX text
      // column is gone.
      const showDirection = false;
      const showLevel = display.showLevel === true;
      const columns = [
        showTime ? '96px' : null,
        showDirection ? '42px' : null,
        showLevel ? '42px' : null,
        'minmax(0, 1fr)',
      ].filter(Boolean).join(' ');
      return { showTime, showDirection, showLevel, rowStyle: { gridTemplateColumns: columns } };
    }

    function renderLogLine(t, logModel, session, line, index, display) {
      if (isPresenceEventLine(line)) {
        return renderPresenceEventLine(t, session, line, index, display);
      }
      const { showTime, showDirection, showLevel } = display;
      const rawText = typeof line.text === 'string' ? line.text : String(line.text ?? '');
      // Every character stays in the DOM, so the clipboard path can rebuild any range
      // from the model (see lib/log-copy). 视口把每一行钉成固定高度（27px），所以
      // 不折行：视口里的行一律 nowrap + 省略号——「截断」必须看得见（review N7），
      // 以前只有 >320 字符的行才加省略号，窄屏短行是静默截断。
      // hex 视图走另一条路：字节按行内横向滚动读完，行高仍是一行。
      const clip = session.hexView !== true;
      const displayText = rawText;
      const parsed = session.rawMode ? null : parseEspLogLine(displayText);
      const isTx = line.direction === 'tx' || line.kind === 'tx';
      const source = normalizeSource(line.source) || (isTx ? 'human' : null);
      const direction = isTx ? 'tx' : (source === 'agent' || source === 'flash' ? 'sys' : 'rx');
      const level = parsed !== null && parsed.parsed
        ? parsed.level
        : (source === 'agent' || source === 'flash' ? 'V' : (source === 'human' ? 'W' : ''));
      const selected = session.selectedLineIds.includes(line.id);
      let classes = 'dsl-log-row';
      if (selected) classes += ' dsl-selected';
      if (source === 'agent') classes += ' dsl-source-agent';
      if (source === 'flash') classes += ' dsl-source-flash';
      if (source === 'human') classes += ' dsl-source-human dsl-log-line-human';
      const pieces = [];
      if (source === 'flash') pieces.push(h('span', { className: 'dsl-tag dsl-tag-flash', key: 'source' }, t('flashSource')));
      if (session.hexView === true) {
        pieces.push(h('span', { className: 'dsl-log-hex', key: 'hex' }, formatHexBytes(displayText)));
      } else if (parsed !== null && parsed.parsed) {
        pieces.push(h('span', { className: 'dsl-tag', key: 'time-tag' }, `(${parsed.deviceTime})`));
        pieces.push(h('span', { className: 'dsl-log-tag-name', key: 'tag-name' },
          ...renderHighlightedText(`${parsed.tag}: `, session.search, 'tag')));
        pieces.push(...renderAnsiText(parsed.message, session.search, 'msg'));
      } else {
        pieces.push(...renderAnsiText(displayText, session.search, session.rawMode ? 'raw' : 'text'));
      }
      const lineKey = Number.isInteger(line.id) ? line.id : index;
      const cells = [];
      if (showTime) cells.push(h('span', { className: 'dsl-log-time' }, formatHostTime(line.hostTime, t('timeUnavailable'))));
      if (showDirection) cells.push(h('span', { className: `dsl-log-dir dsl-${direction}` }, direction.toUpperCase()));
      if (showLevel) cells.push(h('span', { className: `dsl-log-level${level ? ` dsl-lv-${level.toLowerCase()}` : ''}` }, level || '\u00b7'));
      cells.push(h('span', {
        className: clip ? 'dsl-log-msg dsl-log-clip' : 'dsl-log-msg',
        // 复制映射要用「消息单元格」内的字符偏移来切模型文本（DOM 行还有时间/级别
        // 两列，模型文本没有），所以给它一个稳定的锚点。
        'data-dsl-msg': 'true',
        // hex 视图里单元格是字节展开（`41 42 …`），与模型字符没有一一对应：标出来，
        // 让复制按整行处理，别拿字节偏移去切模型文本。
        'data-dsl-hex': session.hexView === true ? 'true' : undefined,
      }, pieces));
      return h('div', {
        className: classes,
        key: lineKey,
        'data-dsl-line': lineKey,
        // 选区端点 → 缓冲里的绝对行号：行 id 是模型的，行号才是行区间的一端。
        'data-dsl-index': index,
        'data-dsl-direction': direction,
        'data-dsl-source': source ?? 'device',
        style: display.rowStyle,
        onClick: () => {
          const selection = typeof window !== 'undefined' && typeof window.getSelection === 'function'
            ? window.getSelection()
            : null;
          if (selection !== null && typeof selection.toString === 'function' && selection.toString().trim() !== '') return;
          logModel.toggleLine(line, session.id);
        },
      }, ...cells);
    }

    function renderLogViewport({ t, logModel, session, emptyNode, children, logRefs }) {
      const visible = Array.isArray(session.visibleLines) ? session.visibleLines : [];
      const lineCount = visible.length;
      const display = logDisplayState(logModel);
      // 窗口只有一个真相：真实滚动位置。`logFollowing` 只表示「新行到达时面板会不会
      // 把滚动条钉到底部」——面板与这里读的是同一个派生值，不会出现「按跟随画、却
      // 没人贴尾」的整屏空白（review B1）。
      const following = session.logFollowing === undefined
        ? session.logFollow !== false && session.autoScroll !== false
        : session.logFollowing === true;
      // 每帧只画「可视区 + overscan」，上下用占位块撑出整条缓冲的高度：重绘成本
      // 因此是屏幕能看见几行，而不是缓冲里有多少行（XCOM/PuTTY 的做法）。
      const viewport = computeLogViewport({
        lineCount,
        viewportHeight: session.logViewportHeight,
        scrollTop: session.logScrollTop,
        rowHeight: session.logRowHeight,
        following,
      });
      const painted = visible.slice(viewport.start, viewport.end);
      const selectionText = (container) => {
        const selection = typeof window !== 'undefined' && typeof window.getSelection === 'function'
          ? window.getSelection()
          : null;
        return logSelectionText(selection, container, visible);
      };
      const handleMouseUp = (event) => {
        // 拖选结束时自动复制：以前写 `selection.toString()`（只有画出来的几十行），
        // 现在同一套映射回模型全文，和 onCopy 一条路径。
        const container = event !== null && typeof event === 'object' ? event.currentTarget : null;
        const text = selectionText(container);
        if (text === null || text.trim() === '') return;
        const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : null;
        if (clipboard === null || typeof clipboard.writeText !== 'function') return;
        void clipboard.writeText(text)
          .then(() => logModel.setCopyStatus('copied', session.id))
          .catch(() => logModel.setCopyStatus('failed', session.id));
      };
      const handleCopy = (event) => {
        const container = event !== null && typeof event === 'object' ? event.currentTarget : null;
        const text = selectionText(container);
        // 空文本绝不接管：宁可不处理，也不许用空串把用户原有剪贴板冲掉。
        if (text === null || text === '') return;
        if (event !== null && typeof event === 'object'
          && event.clipboardData !== null && event.clipboardData !== undefined
          && typeof event.clipboardData.setData === 'function') {
          event.preventDefault();
          event.clipboardData.setData('text/plain', text);
          return;
        }
        const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : null;
        if (clipboard === null || clipboard === undefined || typeof clipboard.writeText !== 'function') return;
        if (typeof event.preventDefault === 'function') event.preventDefault();
        void clipboard.writeText(text)
          .then(() => logModel.setCopyStatus('copied', session.id))
          .catch(() => logModel.setCopyStatus('failed', session.id));
      };
      const handleContextMenu = (event) => {
        if (event !== null && typeof event.preventDefault === 'function') event.preventDefault();
        const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : null;
        if (clipboard === null || typeof clipboard.readText !== 'function') return;
        void clipboard.readText()
          .then((text) => {
            if (typeof text === 'string' && text !== '') {
              logModel.updateSendDraft(session.id, { text });
            }
          })
          .catch(() => {});
      };
      const attachLog = element => {
        if (!(logRefs instanceof Map)) return;
        if (element) logRefs.set(session.id, element);
        else logRefs.delete(session.id);
      };
      return h('div', { className: 'dsl-log-frame' },
        lineCount === 0 ? null : (viewport.hiddenAbove > 0 ? renderHiddenAbove(t, viewport.hiddenAbove) : null),
        h('div', {
          // `dsl-log-virtual` 是固定行高的开关：CSS 只在这个类下把行钉成 27px，
          // 历史记录浏览器（`dsl-history-log`）照旧按内容换行。
          className: 'dsl-log dsl-log-virtual',
          role: 'log',
          'aria-label': `${session.path} ${t('logHeading')}`,
          'data-dsl-log-session': session.id,
          ref: attachLog,
          onMouseUp: handleMouseUp,
          onCopy: handleCopy,
          onContextMenu: handleContextMenu,
          onScroll: event => {
            const element = event !== null && typeof event === 'object' ? event.currentTarget : null;
            if (element === null || typeof element !== 'object') return;
            const top = Number.isFinite(element.scrollTop) ? Math.max(0, Math.round(element.scrollTop)) : 0;
            const height = Number.isFinite(element.clientHeight) ? Math.max(0, Math.round(element.clientHeight)) : 0;
            const distance = element.scrollHeight - element.scrollTop - element.clientHeight;
            const followingNow = !(distance > 24);
            if (element.dataset !== undefined) element.dataset.dslFollow = followingNow ? 'true' : 'false';
            // 视口渲染要知道「现在滚到第几行」才画得动：行高是常数，滚顶 ÷ 行高就是
            // 屏幕首行（行高按真实 DOM 复核，CSS 被改大也不会错行）。
            logModel.setLogViewport(session.id, {
              scrollTop: top,
              height,
              rowHeight: measureRowHeight(element),
              following: followingNow,
            });
          },
        },
          lineCount === 0
            ? emptyNode
            : [
              viewport.padTop > 0 ? renderSpacer(viewport.padTop, 'pad-top') : null,
              // 行号用绝对下标：滚动时窗口平移，占位的 key 不能跟着平移，否则整块
              // 行都会被当成新节点重建（增量追加就白做了）。
              ...painted.map((line, index) => renderLogLine(t, logModel, session, line, viewport.start + index, display)),
              viewport.padBottom > 0 ? renderSpacer(viewport.padBottom, 'pad-bottom') : null,
            ],
          children,
        ),
        lineCount === 0 ? null : (viewport.hiddenBelow > 0 ? renderHiddenBelow(t, logModel, session, viewport.hiddenBelow, logRefs) : null),
      );
    }

    const SSH_TERMINAL_CSS = `
    .dsl-ssh-terminal {
      display: flex;
      flex: 1 1 auto;
      flex-direction: column;
      min-height: 0;
      min-width: 0;
      position: relative;
      background: var(--dsw-alias-bg-layer-1);
    }
    .dsl-ssh-terminal[data-dsl-terminal-input-owner="human"]::before {
      content: "";
      position: absolute;
      inset: 0 auto 0 0;
      width: 3px;
      z-index: 3;
      background: #f59e0b;
      pointer-events: none;
    }
    .dsl-ssh-terminal-controls {
      display: flex;
      flex: none;
      flex-direction: column;
      min-width: 0;
    }
    .dsl-ssh-terminal-blocked {
      display: flex;
      align-items: center;
      gap: 6px;
      min-height: 28px;
      padding: 3px 8px;
      border-bottom: var(--dsl-hairline) solid color-mix(in srgb, var(--dsl-danger) 28%, transparent);
      background: var(--dsl-danger-soft);
      color: var(--dsl-danger);
      font-size: 12px;
    }
    .dsl-ssh-terminal-blocked b { flex: none; font-weight: 500; }
    .dsl-ssh-terminal-blocked span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .dsl-ssh-terminal-bar {
      display: flex;
      align-items: center;
      gap: 3px;
      flex: none;
      min-width: 0;
      min-height: 30px;
      height: 30px;
      padding: 0 6px;
      border-bottom: 1px solid var(--dsw-alias-border-l1);
      background: var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-layer-1));
      color: var(--dsw-alias-label-secondary);
      font-size: 12px;
      overflow: hidden;
    }
    .dsl-ssh-terminal-bar .dsl-icon-btn {
      width: 26px;
      height: 26px;
      color: var(--dsw-alias-label-secondary);
    }
    .dsl-ssh-terminal-bar .dsl-icon-btn:hover {
      background: var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-layer-2));
      color: var(--dsw-alias-label-primary);
    }
    .dsl-ssh-terminal-bar .dsl-icon-btn[aria-pressed="true"] {
      background: var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-layer-2));
      color: var(--dsw-alias-state-business-primary);
    }
    .dsl-ssh-terminal-bar .dsl-spacer { flex: 1; min-width: 0; }
    .dsl-ssh-terminal-bar-status {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-size: 11px;
    }
    .dsl-ssh-terminal-input-status {
      flex: none;
      max-width: 60%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-size: 11px;
      color: var(--dsw-alias-state-business-primary);
    }
    .dsl-ssh-terminal-input-status[data-dsl-terminal-input-owner="human"] {
      color: var(--dsw-alias-state-warning-primary, var(--dsw-alias-label-secondary));
    }
    .dsl-ssh-terminal-events {
      display: flex;
      flex: 0 0 auto;
      gap: 4px;
      min-width: 0;
      min-height: 24px;
      padding: 3px 6px;
      overflow-x: auto;
      border-bottom: 1px solid var(--dsw-alias-border-l1);
      background: var(--dsw-alias-bg-layer-1);
      scrollbar-width: thin;
    }
    .dsl-ssh-terminal-events-latest {
      animation: dsl-ssh-terminal-event-dismiss 4s ease forwards;
    }
    @keyframes dsl-ssh-terminal-event-dismiss {
      0%, 82% { max-height: 32px; opacity: 1; }
      100% { max-height: 0; min-height: 0; opacity: 0; padding-top: 0; padding-bottom: 0; border-bottom-width: 0; overflow: hidden; }
    }
    .dsl-ssh-terminal-event {
      display: inline-flex;
      flex: none;
      gap: 4px;
      align-items: baseline;
      max-width: 320px;
      padding: 1px 6px;
      border-radius: 4px;
      font-size: 11px;
      line-height: 18px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .dsl-ssh-terminal-event b {
      flex: none;
      font-size: 10px;
      font-weight: 600;
      letter-spacing: .02em;
      text-transform: uppercase;
    }
    .dsl-ssh-terminal-event-text {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
    }
    .dsl-ssh-terminal-event-agent {
      background: var(--dsl-ai-soft);
      color: var(--dsl-ai-ink);
    }
    .dsl-ssh-terminal-event-human {
      background: var(--dsl-warn-soft);
      color: var(--dsl-warn);
    }
    .dsl-ssh-terminal-bar .dsl-origin-badge {
      flex: none;
      margin-left: 4px;
    }
    .dsl-ssh-terminal-legend {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      flex: none;
      margin-left: 4px;
      color: var(--dsw-alias-label-secondary);
      font-size: 10px;
      white-space: nowrap;
    }
    .dsl-ssh-terminal-legend-swatch {
      display: inline-block;
      width: 8px;
      height: 8px;
      border-radius: 2px;
      background: #ede9fe;
      border: 1px solid #5b21b6;
    }
    .dsl-ssh-terminal-legend-human .dsl-ssh-terminal-legend-swatch {
      background: #f59e0b;
      border-color: #d97706;
    }
    .dsl-ssh-terminal-search {
      display: flex;
      align-items: center;
      gap: 2px;
      flex: none;
      min-width: 0;
      padding: 4px 6px;
      border-bottom: 1px solid var(--dsw-alias-border-l1);
      background: var(--dsw-alias-bg-layer-1);
    }
    .dsl-ssh-terminal-search .dsl-search {
      flex: 1 1 auto;
      min-width: 0;
      max-width: none;
    }
    .dsl-ssh-terminal-search .dsl-search input {
      height: 26px;
      padding: 0 8px 0 26px;
      border-color: var(--dsw-alias-border-l1);
      background: var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-layer-1));
      color: var(--dsw-alias-label-primary);
    }
    .dsl-ssh-terminal-search .dsl-search svg {
      top: 6px;
      left: 7px;
      width: 13px;
      height: 13px;
    }
    .dsl-ssh-terminal-search .dsl-icon-btn { width: 24px; height: 24px; }
    .dsl-ssh-terminal-search .dsl-icon-btn:disabled { opacity: .4; cursor: default; }
    .dsl-ssh-terminal-bar .dsl-icon-btn:focus-visible,
    .dsl-ssh-terminal-search .dsl-icon-btn:focus-visible {
      outline: 2px solid var(--dsw-alias-state-business-primary);
      outline-offset: 1px;
    }
    .dsl-ssh-terminal-search-count {
      flex: none;
      max-width: 72px;
      overflow: hidden;
      color: var(--dsw-alias-label-secondary);
      font-size: 11px;
      font-variant-numeric: tabular-nums;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .dsl-ssh-terminal-host {
      flex: 1 1 0;
      min-height: 0;
      min-width: 0;
      padding: 0;
      overflow: hidden;
      background: var(--dsw-alias-bg-layer-1);
    }
    body[data-ds-dark-theme] .dsl-ssh-terminal,
    body[data-ds-dark-theme] .dsl-ssh-terminal-host {
      background: #0f1115 !important;
    }
    .dsl-ssh-terminal-host .xterm {
      width: 100%;
      height: 100%;
      box-sizing: border-box;
      padding: 4px 6px 2px;
    }
    .dsl-ssh-terminal-host .xterm-viewport {
      background-color: transparent !important;
      scrollbar-width: thin;
    }
    .dsl-ssh-terminal-host .xterm-viewport::-webkit-scrollbar { width: 8px; height: 8px; }
    .dsl-ssh-terminal-host .xterm-viewport::-webkit-scrollbar-track { background: transparent; }
    .dsl-ssh-ai-input {
      border-radius: 2px;
    }
    .dsl-ssh-terminal-banner {
      display: flex;
      gap: 6px;
      align-items: baseline;
      padding: 8px 10px;
      color: var(--dsw-alias-label-secondary);
      font-size: 12px;
      border-bottom: 1px solid var(--dsw-alias-border-l1);
    }
    .dsl-ssh-terminal-banner code {
      font-size: 11px;
      opacity: 0.8;
    }
    .dsl-ssh-raw-input {
      margin: 8px;
      padding: 7px 9px;
      border: 1px solid var(--dsw-alias-border-l1);
      border-radius: 8px;
      background: var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-layer-1));
      color: var(--dsw-alias-label-primary);
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      font-size: 12px;
    }
    .dsl-ssh-raw-input:focus-visible {
      outline: 2px solid var(--dsw-alias-state-business-primary);
      outline-offset: 1px;
    }
    @container dsl-pane (max-width: 340px) {
      .dsl-ssh-terminal-bar { gap: 1px; padding: 0 3px; }
      .dsl-ssh-terminal-bar .dsl-icon-btn { width: 24px; height: 24px; }
      .dsl-ssh-terminal-search { padding: 3px 4px; }
      .dsl-ssh-terminal-search-count { max-width: 54px; }
    }
    `;

    /**
     * Translate one DOM keyboard event to the bytes a terminal would send.
     * Used only by the raw-key fallback when xterm.js cannot load; the normal
     * xterm path forwards `terminal.onData` unchanged and never inspects keys.
     */

    // Tag class for a session state, used by the card chrome.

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
    // @client-src:end

    // @client-src:host/terminal-keys
    /**
     * Canonical key encodings shared by the SSH terminal tool (Host) and the
     * xterm.js key handler (Client).
     *
     * `KEY_DEFINITIONS` is the single source of truth for named keys: the bytes are
     * the standard xterm encodings a local terminal sends to a remote shell. The
     * Host exposes the names through `ssh_terminal keys`; the Client maps
     * KeyboardEvents onto the same table so human and agent input cannot drift.
     *
     * This module is browser-safe: it must not import Node built-ins. `keysToBytes`
     * (which needs Buffer) lives in `ssh-tool.js`.
     */
    const KEY_DEFINITIONS = Object.freeze([
      ['Tab', '\t'],
      ['Enter', '\r'],
      ['Escape', '\x1b'],
      ['Up', '\x1b[A'],
      ['Down', '\x1b[B'],
      ['Left', '\x1b[D'],
      ['Right', '\x1b[C'],
      ['Home', '\x1b[H'],
      ['End', '\x1b[F'],
      ['PageUp', '\x1b[5~'],
      ['PageDown', '\x1b[6~'],
      ['Delete', '\x1b[3~'],
      ['Backspace', '\x7f'],
      ['Ctrl+C', '\x03'],
      ['Ctrl+D', '\x04'],
      ['Ctrl+Z', '\x1a'],
      ['Ctrl+L', '\x0c'],
    ]);

    const KEY_BY_LOWER = new Map(KEY_DEFINITIONS.map(([name, bytes]) => [name.toLowerCase(), { name, bytes }]));

    const KEY_NAMES = KEY_DEFINITIONS.map(([name]) => name);

    /** KeyboardEvent.key values that differ from the canonical key names. */
    const EVENT_KEY_ALIASES = Object.freeze({
      arrowup: 'Up',
      arrowdown: 'Down',
      arrowleft: 'Left',
      arrowright: 'Right',
      tab: 'Tab',
      enter: 'Enter',
      escape: 'Escape',
      backspace: 'Backspace',
      delete: 'Delete',
      home: 'Home',
      end: 'End',
      pageup: 'PageUp',
      pagedown: 'PageDown',
    });

    /**
     * Resolve a user-supplied key name to its canonical name and bytes.
     *
     * @param {unknown} value
     * @returns {{ name: string, bytes: string } | null}
     */
    function normalizeKeyName(value) {
      if (typeof value !== 'string') return null;
      const entry = KEY_BY_LOWER.get(value.trim().toLowerCase());
      return entry === undefined ? null : entry;
    }

    /**
     * Translate a KeyboardEvent-like object into the bytes xterm would send.
     * Returns null when the event is not a terminal-local key that should be
     * translated (modified keys other than Ctrl+letter, non-string keys, etc.).
     *
     * @param {{ key?: unknown, ctrlKey?: boolean, altKey?: boolean, metaKey?: boolean, shiftKey?: boolean } | null} event
     * @returns {string | null}
     */
    function keyEventToBytes(event) {
      if (event === null || typeof event !== 'object' || typeof event.key !== 'string') return null;
      const key = event.key;
      const ctrl = event.ctrlKey === true;
      const alt = event.altKey === true;
      const meta = event.metaKey === true;
      const shift = event.shiftKey === true;
      if (ctrl && !alt && !meta && !shift && /^[a-zA-Z]$/.test(key)) {
        return String.fromCharCode(key.toUpperCase().charCodeAt(0) - 64);
      }
      const canonical = EVENT_KEY_ALIASES[key.toLowerCase()];
      if (canonical !== undefined) return normalizeKeyName(canonical)?.bytes ?? null;
      if (!ctrl && !alt && !meta && key.length === 1) return key;
      return null;
    }
    // @client-src:end
    // @client-src:ui/terminal-runtime
    // xterm.js module loading, terminal theme derivation, and clipboard access.
    //
    // The only place that touches the vendored xterm modules and the browser
    // clipboard. `SshTerminalView` receives `loadXterm` from here.

    let xtermModulePromise = null;

    function readSshTerminalTheme(element = null) {
      const fallback = { foreground: '#1f2328', background: '#ffffff' };
      if (typeof document === 'undefined' || typeof getComputedStyle !== 'function') return fallback;
      const transparent = (value) => {
        if (typeof value !== 'string') return true;
        const text = value.trim().toLowerCase();
        return text === '' || text === 'transparent'
          || /^rgba?\(\s*0\s*,\s*0\s*,\s*0\s*,\s*0\s*\)$/.test(text);
      };
      const firstColor = (values) => {
        for (const value of values) {
          if (typeof value === 'string' && value.trim() !== '') return value.trim();
        }
        return '';
      };
      const readNodeTheme = (node) => {
        if (node === null || node === undefined) return null;
        try {
          const styles = getComputedStyle(node);
          return {
            foreground: firstColor([
              styles.getPropertyValue('--dsw-alias-label-primary'),
              styles.getPropertyValue('--dsw-alias-label-secondary'),
              styles.color,
            ]),
            background: firstColor([
              styles.getPropertyValue('--dsw-alias-bg-primary'),
              styles.getPropertyValue('--dsw-alias-bg-layer-1'),
              styles.getPropertyValue('--dsw-alias-bg-layer-2'),
              styles.backgroundColor,
            ]),
          };
        } catch {
          return null;
        }
      };
      const isDark = (value) => {
        if (typeof value !== 'string') return false;
        const rgb = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(value);
        if (rgb !== null) {
          return (Number(rgb[1]) + Number(rgb[2]) + Number(rgb[3])) / 3 < 128;
        }
        const hex = /^#([0-9a-f]{6})$/i.exec(value.trim());
        if (hex !== null) {
          const valueInt = Number.parseInt(hex[1], 16);
          return ((valueInt >> 16) + ((valueInt >> 8) & 0xff) + (valueInt & 0xff)) / 3 < 128;
        }
        return false;
      };
      // DSH can render the plugin inside a light-colored pane inside a dark
      // application shell. The application body is the authoritative theme
      // surface; use its dark background instead of the pane's stale token.
      const body = typeof document.querySelector === 'function' ? document.querySelector('body') : null;
      const bodyTheme = readNodeTheme(body);
      const bodyIsDark = body !== null
        && (body.hasAttribute?.('data-ds-dark-theme') === true
          || (typeof document.documentElement !== 'undefined'
            && getComputedStyle(document.documentElement).colorScheme === 'dark'));
      if (bodyIsDark) {
        return {
          foreground: bodyTheme?.foreground || '#e6edf3',
          background: bodyTheme !== null && isDark(bodyTheme.background) ? bodyTheme.background : '#0f1115',
        };
      }
      if (bodyTheme !== null && !transparent(bodyTheme.background) && isDark(bodyTheme.background)) {
        return {
          foreground: bodyTheme.foreground || '#f0f0f0',
          background: bodyTheme.background,
        };
      }
      let foreground = '';
      let background = '';
      let nearest = null;
      let node = element !== null && typeof element === 'object' && element.nodeType === 1
        ? element
        : document.documentElement;
      while (node !== null && node !== undefined) {
        const stylesTheme = readNodeTheme(node);
        if (stylesTheme !== null) {
          if (nearest === null && !transparent(stylesTheme.background)) nearest = stylesTheme;
          // A dark application shell can surround a light-colored plugin pane.
          // Prefer the dark ancestor instead of the pane's stale light token.
          if (!transparent(stylesTheme.background) && isDark(stylesTheme.background)) {
            return {
              foreground: stylesTheme.foreground || '#f0f0f0',
              background: stylesTheme.background,
            };
          }
          if (foreground === '') foreground = stylesTheme.foreground;
          if (transparent(background) && !transparent(stylesTheme.background)) background = stylesTheme.background;
        }
        node = node.parentElement ?? null;
      }
      return {
        foreground: foreground || nearest?.foreground || fallback.foreground,
        background: !transparent(background)
          ? background
          : (nearest?.background ?? fallback.background),
      };
    }

    function createSshTerminalOptions(terminalTheme = null) {
      const theme = terminalTheme ?? readSshTerminalTheme();
      return {
        cursorBlink: true,
        convertEol: false,
        scrollback: SSH_TERMINAL_SCROLLBACK,
        scrollOnUserInput: true,
        scrollOnEraseInDisplay: true,
        scrollSensitivity: 1,
        fastScrollSensitivity: 5,
        smoothScrollDuration: 0,
        macOptionIsMeta: true,
        rightClickSelectsWord: true,
        // @xterm/addon-search highlights matches through Terminal.registerDecoration.
        allowProposedApi: true,
        fontFamily: 'ui-monospace, SFMono-Regular, Consolas, "Liberation Mono", monospace',
        fontSize: 13,
        theme: {
          // xterm defaults to white text; on the light DSH surface that makes
          // every prompt and command invisible until a foreground is set.
          foreground: theme.foreground,
          background: theme.background,
          cursor: theme.foreground,
          cursorAccent: theme.background,
          selectionBackground: '#3b82f680',
          scrollbarSliderBackground: '#8a8a8a66',
          scrollbarSliderHoverBackground: '#8a8a8a99',
          scrollbarSliderActiveBackground: '#8a8a8ab3',
        },
        overviewRuler: { width: 10, showTopBorder: false, showBottomBorder: false },
      };
    }

    function defaultLoadXterm() {
      if (xtermModulePromise === null) {
        xtermModulePromise = Promise.all([
          import(XTERM_MODULE_PATH),
          import(XTERM_FIT_MODULE_PATH),
          // Search is an enhancement: an older Host without the vendor route
          // must not take the whole terminal view down.
          import(XTERM_SEARCH_MODULE_PATH).catch(() => null),
        ]).then(([xterm, fitModule, searchModule]) => {
          const Terminal = xterm.Terminal ?? xterm.default?.Terminal;
          const FitAddon = fitModule.FitAddon ?? fitModule.default?.FitAddon;
          if (typeof Terminal !== 'function' || typeof FitAddon !== 'function') {
            throw new Error('xterm module did not expose Terminal/FitAddon');
          }
          const SearchAddon = searchModule === null
            ? null
            : (searchModule.SearchAddon ?? searchModule.default?.SearchAddon ?? null);
          return {
            Terminal,
            FitAddon,
            SearchAddon: typeof SearchAddon === 'function' ? SearchAddon : null,
          };
        });
      }
      return xtermModulePromise;
    }
    // @client-src:end
    // @client-src:model/ssh-terminal-viewport

    /** Highlight colours for human/AI input attribution, keyed off the shared theme. */
    function sshAttributionColors() {
      return isDshDarkTheme()
        ? { humanBg: '#3b2a12', humanFg: '#fbbf24', agentBg: '#2c2350', agentFg: '#c4b5fd' }
        : { humanBg: '#fffbeb', humanFg: '#b45309', agentBg: '#ede9fe', agentFg: '#5b21b6' };
    }
    const EMPTY_TERMINAL_VIEW_STATE = Object.freeze({
      searchOpen: false,
      query: '',
      resultIndex: -1,
      resultCount: 0,
      searchStatus: 'idle',
      copyStatus: '',
      canSearch: false,
    });
    const EMPTY_TERMINAL_VIEW_STORE = Object.freeze({
      subscribe() {
        return () => {};
      },
      getSnapshot() {
        return EMPTY_TERMINAL_VIEW_STATE;
      },
    });

    function defaultWriteClipboard(text) {
      try {
        if (typeof navigator === 'undefined'
          || !navigator.clipboard
          || typeof navigator.clipboard.writeText !== 'function') return false;
        const result = navigator.clipboard.writeText(String(text ?? ''));
        if (result && typeof result.catch === 'function') result.catch(() => {});
        return true;
      } catch {
        return false;
      }
    }

    function defaultReadClipboard() {
      try {
        if (typeof navigator === 'undefined'
          || !navigator.clipboard
          || typeof navigator.clipboard.readText !== 'function') return Promise.resolve('');
        return Promise.resolve(navigator.clipboard.readText()).then(
          (text) => typeof text === 'string' ? text : '',
          () => '',
        );
      } catch {
        return Promise.resolve('');
      }
    }

    /**
     * Owns the browser-side terminal viewport behaviour that is independent of
     * React and of xterm internals:
     *  - observe the terminal container and coalesce panel/split/window resizes
     *    into `fitAddon.fit()` calls (the resulting `terminal.onResize` is what
     *    `SshTerminalModel` forwards to the remote terminal);
     *  - search the scrollback through an injected search adapter;
     *  - copy/paste via terminal selection and the clipboard, with no implicit
     *    Enter or `[input]` marker;
     *  - map only terminal-local shortcuts (Ctrl+Shift+C/V/F) while every
     *    ordinary key, Tab, and Ctrl+C/D/Z stays untouched.
     *
     * All dependencies are injected so tests can drive a fake xterm adapter and
     * fake search adapter and assert only observable traffic/state.
     */
    class SshTerminalViewport {
      #terminal;
      #fitAddon;
      #searchAddon;
      #model;
      #container = null;
      #resizeObserver = null;
      #onMouseUp = null;
      #onContextMenu = null;
      #fitTimer = null;
      #searchInput = null;
      #disposed = false;
      #listeners = new Set();
      #state = EMPTY_TERMINAL_VIEW_STATE;
      #scheduleFit;
      #cancelFit;
      #writeClipboard;
      #readClipboard;
      #copyStatusTimer = null;
      #unsubscribeSearchResults = null;
      #searchOptions;
      #onWindowResize = () => this.scheduleFit();
      #writeParsedDisposable = null;
      #attributionKeys = new Set();
      #pendingAttribution = [];
      #attributionDecorations = [];

      constructor({
        terminal,
        fitAddon = null,
        searchAddon = null,
        model,
        scheduleFit,
        cancelFit,
        writeClipboard,
        readClipboard,
        searchOptions,
      } = {}) {
        if (terminal === null || typeof terminal !== 'object') {
          throw new TypeError('SshTerminalViewport requires an xterm-compatible terminal');
        }
        if (model === null || typeof model !== 'object' || typeof model.resize !== 'function') {
          throw new TypeError('SshTerminalViewport requires a model with resize()');
        }
        this.#terminal = terminal;
        this.#fitAddon = fitAddon !== null && typeof fitAddon === 'object' && typeof fitAddon.fit === 'function'
          ? fitAddon
          : null;
        this.#searchAddon = searchAddon !== null && typeof searchAddon === 'object' ? searchAddon : null;
        this.#model = model;
        this.#scheduleFit = typeof scheduleFit === 'function'
          ? scheduleFit
          : (callback) => setTimeout(callback, SSH_TERMINAL_FIT_DELAY_MS);
        this.#cancelFit = typeof cancelFit === 'function'
          ? cancelFit
          : (timer) => clearTimeout(timer);
        this.#writeClipboard = typeof writeClipboard === 'function' ? writeClipboard : defaultWriteClipboard;
        this.#readClipboard = typeof readClipboard === 'function' ? readClipboard : defaultReadClipboard;
        this.#searchOptions = searchOptions !== null && typeof searchOptions === 'object'
          ? { ...searchOptions }
          : { ...SSH_TERMINAL_SEARCH_DECORATIONS };
        this.#state = Object.freeze({
          ...EMPTY_TERMINAL_VIEW_STATE,
          canSearch: this.#searchAddon !== null && typeof this.#searchAddon.findNext === 'function',
        });
        const results = this.#searchAddon?.onDidChangeResults;
        if (results !== null && typeof results === 'function') {
          this.#unsubscribeSearchResults = results((event) => this.#handleSearchResults(event));
        }
        if (typeof this.#terminal.onWriteParsed === 'function') {
          try {
            this.#writeParsedDisposable = this.#terminal.onWriteParsed(() => this.#applyPendingAttribution());
          } catch {
            this.#writeParsedDisposable = null;
          }
        }
      }

      getSnapshot = () => this.#state;

      subscribe = (listener) => {
        if (this.#disposed || typeof listener !== 'function') return () => {};
        this.#listeners.add(listener);
        return () => {
          this.#listeners.delete(listener);
        };
      };

      get canSearch() {
        return this.#state.canSearch;
      }

      /** Bind the DOM container that determines the terminal size. */
      attachContainer(container, { ResizeObserver: ResizeObserverCtor } = {}) {
        if (this.#disposed) return this;
        this.#container = container !== null && typeof container === 'object' ? container : null;
        const Ctor = ResizeObserverCtor !== undefined
          ? ResizeObserverCtor
          : (typeof ResizeObserver === 'function' ? ResizeObserver : null);
        if (this.#container !== null && typeof Ctor === 'function') {
          try {
            this.#resizeObserver = new Ctor(() => this.scheduleFit());
            this.#resizeObserver.observe(this.#container);
          } catch {
            this.#resizeObserver = null;
          }
        }
        if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
          window.addEventListener('resize', this.#onWindowResize);
        }
        if (this.#container !== null && typeof this.#container.addEventListener === 'function') {
          // Terminal-standard clipboard: selecting text copies it, right-click pastes.
          this.#onMouseUp = () => {
            const terminal = this.#terminal;
            const selected = typeof terminal?.hasSelection === 'function' ? terminal.hasSelection() : true;
            if (selected) this.copySelection();
          };
          this.#onContextMenu = (event) => {
            try {
              event.preventDefault();
            } catch {
              // Some hosts freeze the event object.
            }
            void this.pasteFromClipboard();
          };
          this.#container.addEventListener('mouseup', this.#onMouseUp);
          this.#container.addEventListener('contextmenu', this.#onContextMenu);
        }
        if (typeof document !== 'undefined'
          && document.fonts !== null
          && typeof document.fonts?.ready?.then === 'function') {
          document.fonts.ready.then(() => {
            if (!this.#disposed) this.scheduleFit();
          }, () => {});
        }
        this.scheduleFit();
        return this;
      }

      highlightInputEvent(event) {
        if (event === null || typeof event !== 'object') return;
        this.highlightInputEvents([event]);
      }

      /**
       * Attribute the echo of a new agent input event to the terminal line.
       *
       * The Host sends the event before it writes the bytes to the remote shell. We
       * anchor a marker at the current cursor, then on the next parsed write
       * look for the exact command text in the rows that appeared after the
       * anchor. This is deliberately a marker/diff, not a whole-screen text
       * search: output may legitimately contain the same text later.
       *
       * @param {object[]} events
       */
      highlightInputEvents(events, { fromTop = false } = {}) {
        if (this.#disposed || !Array.isArray(events)) return;
        for (const event of events) {
          if (event === null || typeof event !== 'object') continue;
          const actor = event.actor === 'agent' ? 'agent' : (event.actor === 'human' ? 'human' : null);
          if (actor === null) continue;
          if (typeof event.text !== 'string' || event.text.length === 0) continue;
          const buffer = this.#terminal?.buffer?.active;
          const column = fromTop ? 0 : (Number.isInteger(buffer?.cursorX) && buffer.cursorX >= 0 ? buffer.cursorX : 0);
          const text = (typeof event.inputText === 'string' && event.inputText.length > 0
            ? event.inputText
            : event.text.replace(/^\[AI\]\s*/u, ''))
            .replace(/[\r\n]+/gu, ' ')
            .trim();
          if (text.length === 0 || text.startsWith('[redacted')) continue;
          const key = `${actor}:${event.at ?? ''}\u0000${text}`;
          if (this.#attributionKeys.has(key)) continue;
          let marker = null;
          try {
            marker = typeof this.#terminal.registerMarker === 'function'
              ? this.#terminal.registerMarker(0)
              : null;
          } catch {
            marker = null;
          }
          if (marker === null || typeof marker !== 'object') continue;
          this.#attributionKeys.add(key);
          this.#pendingAttribution.push({ key, text, marker, attempts: 0, actor, fromTop, column });
        }
        this.#applyPendingAttribution();
      }

      /** Highlight locally typed human input as it is echoed by the remote shell. */
      highlightHumanInput(data) {
        if (this.#disposed || typeof data !== 'string') return;
        const text = data.replace(/[\r\n]+/gu, '');
        if (text.length === 0 || /[\u0000-\u001f\u007f]/u.test(text)) return;
        this.highlightInputEvents([{
          actor: 'human',
          text,
          inputText: text,
          at: Date.now(),
        }]);
      }

      #applyPendingAttribution() {
        if (this.#disposed || this.#pendingAttribution.length === 0) return;
        const buffer = this.#terminal?.buffer?.active;
        if (buffer === null || typeof buffer !== 'object'
          || !Number.isInteger(buffer.length) || typeof buffer.getLine !== 'function') return;
        const cursorLine = Number.isInteger(buffer.baseY) && Number.isInteger(buffer.cursorY)
          ? buffer.baseY + buffer.cursorY
          : null;
        for (const item of [...this.#pendingAttribution]) {
          item.attempts += 1;
          const markerLine = item.fromTop ? 0 : (Number.isInteger(item.marker.line) ? item.marker.line : cursorLine);
          if (markerLine === null) {
            this.#removePendingAttribution(item);
            continue;
          }
          const start = Math.max(0, Math.min(markerLine, buffer.length - 1));
          const end = item.fromTop
            ? Math.min(buffer.length - 1, start + 2000)
            : Math.min(buffer.length - 1, start + 20);
          const rows = [];
          let combined = '';
          for (let y = start; y <= end; y += 1) {
            const line = buffer.getLine(y);
            const text = typeof line?.translateToString === 'function' ? line.translateToString(true) : '';
            rows.push({ y, start: combined.length, end: combined.length + text.length, text });
            combined += text;
          }
          const foundAt = combined.indexOf(item.text, item.column ?? 0);
          if (foundAt < 0) {
            if (item.attempts > 40) this.#removePendingAttribution(item);
            continue;
          }
          const foundEnd = foundAt + item.text.length;
          let decorated = false;
          for (const row of rows) {
            const from = Math.max(foundAt, row.start);
            const to = Math.min(foundEnd, row.end);
            if (to <= from) continue;
            const x = from - row.start;
            const width = Math.max(1, to - from);
            let marker = item.marker;
            if (cursorLine !== null && typeof this.#terminal.registerMarker === 'function') {
              try {
                marker = this.#terminal.registerMarker(row.y - cursorLine);
              } catch {
                marker = item.marker;
              }
            }
            if (marker === null || typeof this.#terminal.registerDecoration !== 'function') continue;
            let decoration = null;
            try {
              decoration = this.#terminal.registerDecoration({
                marker,
                x,
                width,
                backgroundColor: item.actor === 'human' ? sshAttributionColors().humanBg : sshAttributionColors().agentBg,
                foregroundColor: item.actor === 'human' ? sshAttributionColors().humanFg : sshAttributionColors().agentFg,
                layer: 'top',
              });
            } catch {
              decoration = null;
            }
            if (decoration !== null && typeof decoration === 'object') {
              try {
                decoration.onRender?.((element) => element.classList.add('dsl-ssh-ai-input'));
              } catch {
                // Decoration rendering is best effort.
              }
              this.#attributionDecorations.push(decoration);
              decorated = true;
            }
          }
          if (!decorated && item.attempts <= 40) continue;
          this.#removePendingAttribution(item);
        }
      }

      #removePendingAttribution(item) {
        const index = this.#pendingAttribution.indexOf(item);
        if (index >= 0) this.#pendingAttribution.splice(index, 1);
        try {
          item.marker?.dispose?.();
        } catch {
          // Marker cleanup is best effort.
        }
      }

      /** Coalesce ResizeObserver bursts into one fit on the next frame/timer. */
      scheduleFit() {
        if (this.#disposed || this.#fitTimer !== null) return;
        this.#fitTimer = this.#scheduleFit(() => {
          this.#fitTimer = null;
          this.fit();
        });
      }

      /** Fit once; skip hidden or zero-size panes so split transitions do not shrink the remote terminal. */
      fit() {
        if (this.#disposed || this.#fitAddon === null || this.#container === null) return false;
        if (!this.#containerHasUsableSize()) return false;
        try {
          this.#fitAddon.fit();
          return true;
        } catch {
          return false;
        }
      }

      #containerHasUsableSize() {
        const container = this.#container;
        if (container === null) return false;
        let width = 0;
        let height = 0;
        try {
          if (typeof container.getBoundingClientRect === 'function') {
            const rect = container.getBoundingClientRect();
            width = Number(rect?.width) || 0;
            height = Number(rect?.height) || 0;
          }
          if (width <= 0) width = Number(container.clientWidth) || 0;
          if (height <= 0) height = Number(container.clientHeight) || 0;
        } catch {
          return false;
        }
        return width >= SSH_TERMINAL_FIT_MIN_WIDTH && height >= SSH_TERMINAL_FIT_MIN_HEIGHT;
      }

      openSearch() {
        this.setSearchOpen(true);
      }

      closeSearch() {
        this.setSearchOpen(false);
      }

      toggleSearch() {
        this.setSearchOpen(!this.#state.searchOpen);
      }

      setSearchOpen(open) {
        if (this.#disposed) return;
        const next = open === true;
        if (next === this.#state.searchOpen) {
          if (next) this.#focusSearchInput();
          return;
        }
        this.#update({ searchOpen: next });
        if (next) this.#focusSearchInput();
        else {
          this.#resetSearch();
          this.focus();
        }
      }

      /** Register the search input so opening search can focus it. */
      setSearchInput(element) {
        this.#searchInput = element !== null && typeof element === 'object' ? element : null;
      }

      #focusSearchInput() {
        const input = this.#searchInput;
        if (input === null) return;
        try {
          if (typeof input.focus === 'function') input.focus();
          if (typeof input.select === 'function') input.select();
        } catch {
          // Focus is best effort while the search row mounts.
        }
      }

      setQuery(query) {
        if (this.#disposed) return;
        const value = typeof query === 'string' ? query : '';
        if (value === this.#state.query) return;
        this.#update({
          query: value,
          resultIndex: -1,
          resultCount: 0,
          searchStatus: value === '' ? 'idle' : this.#state.searchStatus,
        });
        if (value === '') {
          this.#clearSearchDecorations();
          return;
        }
        this.#runSearch('next', true);
      }

      findNext() {
        return this.#runSearch('next', false);
      }

      findPrevious() {
        return this.#runSearch('previous', false);
      }

      #runSearch(direction, incremental) {
        if (this.#disposed) return false;
        if (this.#state.query === '') return false;
        const addon = this.#searchAddon;
        if (addon === null || typeof addon.findNext !== 'function') {
          this.#update({ searchStatus: 'unavailable' });
          return false;
        }
        let matched = false;
        try {
          const options = { ...this.#searchOptions, incremental: incremental === true };
          matched = direction === 'previous'
            ? addon.findPrevious(this.#state.query, options) === true
            : addon.findNext(this.#state.query, options) === true;
        } catch {
          this.#update({ searchStatus: 'error' });
          return false;
        }
        this.#update({
          searchStatus: matched ? 'ok' : 'no-results',
          ...matched ? {} : { resultIndex: -1, resultCount: 0 },
        });
        return matched;
      }

      #handleSearchResults(event) {
        if (this.#disposed) return;
        const resultCount = Number.isInteger(event?.resultCount) && event.resultCount > 0 ? event.resultCount : 0;
        const resultIndex = Number.isInteger(event?.resultIndex) && event.resultIndex >= 0 ? event.resultIndex : -1;
        this.#update({
          resultCount,
          resultIndex: resultCount === 0 ? -1 : resultIndex,
          searchStatus: resultCount === 0 ? 'no-results' : 'ok',
        });
      }

      #resetSearch() {
        this.#update({ query: '', resultIndex: -1, resultCount: 0, searchStatus: 'idle' });
        this.#clearSearchDecorations();
      }

      #clearSearchDecorations() {
        try {
          this.#searchAddon?.clearActiveDecoration?.();
          this.#searchAddon?.clearDecorations?.();
        } catch {
          // Clearing decorations on a disposed terminal is harmless.
        }
      }

      /** Copy the current xterm selection; never sends bytes to the remote terminal. */
      copySelection() {
        if (this.#disposed) return false;
        let text = '';
        try {
          if (typeof this.#terminal.getSelection === 'function') text = this.#terminal.getSelection();
        } catch {
          text = '';
        }
        if (typeof text !== 'string' || text.length === 0) {
          this.#setCopyStatus('');
          return false;
        }
        const copied = this.#writeClipboard(text) === true;
        this.#setCopyStatus(copied ? 'copied' : 'failed');
        return copied;
      }

      /** Paste text through xterm so it uses the terminal's bracketed-paste path. */
      pasteText(text) {
        if (this.#disposed || typeof text !== 'string' || text.length === 0) return false;
        try {
          if (typeof this.#terminal.paste === 'function') {
            this.#terminal.paste(text);
          } else {
            void this.#model.send(text);
          }
          // Bracketed-paste markers contain control characters, so the generic
          // onData path drops the attribution. Highlight the pasted text directly.
          this.highlightHumanInput(text);
          return true;
        } catch {
          return false;
        }
      }

      async pasteFromClipboard() {
        if (this.#disposed) return false;
        let text = '';
        try {
          text = await this.#readClipboard();
        } catch {
          text = '';
        }
        if (typeof text !== 'string' || text.length === 0) {
          this.#setCopyStatus('failed');
          return false;
        }
        return this.pasteText(text);
      }

      #setCopyStatus(status) {
        this.#update({ copyStatus: typeof status === 'string' ? status : '' });
        if (this.#copyStatusTimer !== null) {
          clearTimeout(this.#copyStatusTimer);
          this.#copyStatusTimer = null;
        }
        if (this.#state.copyStatus !== '') {
          this.#copyStatusTimer = setTimeout(() => {
            this.#copyStatusTimer = null;
            if (!this.#disposed) this.#update({ copyStatus: '' });
          }, 1800);
          this.#copyStatusTimer.unref?.();
        }
      }

      /**
       * Terminal-local shortcut policy. Returns true only when the event was
       * consumed; returning false leaves xterm's normal raw key encoding alone
       * (Tab, arrows, Enter, Ctrl+C/D/Z, plain text).
       */
      handleKeyDown(event) {
        if (this.#disposed || event === null || typeof event !== 'object' || typeof event.key !== 'string') {
          return false;
        }
        const key = event.key.toLowerCase();
        const ctrl = event.ctrlKey === true;
        const meta = event.metaKey === true;
        const shift = event.shiftKey === true;
        const prevent = () => {
          if (typeof event.preventDefault === 'function') event.preventDefault();
        };
        if (key === 'escape' && this.#state.searchOpen) {
          prevent();
          this.closeSearch();
          return true;
        }
        if (ctrl && shift) {
          if (key === 'f') {
            prevent();
            this.openSearch();
            return true;
          }
          return false;
        }
        if (meta && !ctrl && !shift) {
          if (key === 'f') {
            prevent();
            this.openSearch();
            return true;
          }
        }
        return false;
      }

      focus() {
        if (this.#disposed) return;
        try {
          this.#terminal.focus?.();
        } catch {
          // Focusing a terminal that is not mounted yet is harmless.
        }
      }

      dispose() {
        if (this.#disposed) return;
        this.#disposed = true;
        if (this.#fitTimer !== null) {
          try {
            this.#cancelFit(this.#fitTimer);
          } catch {
            // Timer cancellation is best effort.
          }
          this.#fitTimer = null;
        }
        try {
          this.#resizeObserver?.disconnect?.();
        } catch {
          // Disconnect on a disposed observer is harmless.
        }
        this.#resizeObserver = null;
        if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
          window.removeEventListener('resize', this.#onWindowResize);
        }
        if (this.#copyStatusTimer !== null) {
          clearTimeout(this.#copyStatusTimer);
          this.#copyStatusTimer = null;
        }
        try {
          this.#unsubscribeSearchResults?.();
        } catch {
          // Search adapter cleanup is best effort.
        }
        this.#unsubscribeSearchResults = null;
        try {
          this.#writeParsedDisposable?.dispose?.();
        } catch {
          // Write-parsed listener cleanup is best effort.
        }
        this.#writeParsedDisposable = null;
        for (const item of this.#pendingAttribution.splice(0)) {
          try {
            item.marker?.dispose?.();
          } catch {
            // Marker cleanup is best effort.
          }
        }
        for (const decoration of this.#attributionDecorations.splice(0)) {
          try {
            decoration?.dispose?.();
          } catch {
            // Decoration cleanup is best effort.
          }
        }
        this.#attributionKeys.clear();
        this.#clearSearchDecorations();
        this.#searchInput = null;
        if (this.#container !== null && typeof this.#container.removeEventListener === 'function') {
          if (this.#onMouseUp !== null) this.#container.removeEventListener('mouseup', this.#onMouseUp);
          if (this.#onContextMenu !== null) this.#container.removeEventListener('contextmenu', this.#onContextMenu);
        }
        this.#onMouseUp = null;
        this.#onContextMenu = null;
        this.#container = null;
        this.#listeners.clear();
      }

      #update(patch) {
        if (this.#disposed) return;
        this.#state = Object.freeze({ ...this.#state, ...patch });
        for (const listener of [...this.#listeners]) {
          try {
            listener();
          } catch {
            // One subscriber must not break terminal resize/search handling.
          }
        }
      }
    }
    // @client-src:end
    // @client-src:ui/terminal-input
    // Copy for the terminal input arbitration status bar.
    //
    // Turns the Host's `input` state (owner, waiting count, lease) and the
    // input-event frames into the labels the status bar shows.

    /** Human-readable owner/waiting label for the terminal status bar. */
    function terminalInputStatusLabel(t, input) {
      if (input === null || typeof input !== 'object') return '';
      const waiting = Array.isArray(input.waiting) ? input.waiting.length : 0;
      if (input.owner === 'agent') {
        const operation = input.active?.operation !== undefined && input.active.operation !== ''
          ? input.active.operation
          : 'input';
        return waiting > 0
          ? t('sshTerminalInputAgentWaiting', { operation, count: waiting })
          : t('sshTerminalInputAgent', { operation });
      }
      if (input.owner === 'human' || input.humanActive === true) {
        return waiting > 0
          ? t('sshTerminalInputHumanWaiting', { count: waiting })
          : t('sshTerminalInputHuman');
      }
      if (waiting > 0) return t('sshTerminalInputWaiting', { count: waiting });
      return '';
    }

    function terminalInputEventLabel(t, event) {
      if (event === null || typeof event !== 'object') return '';
      if (typeof event.inputText === 'string' && event.inputText.length > 0) {
        return event.inputText;
      }
      if (typeof event.text === 'string' && event.text.length > 0) {
        return event.text.replace(/^\[AI\]\s*/u, '');
      }
      if (Array.isArray(event.keys) && event.keys.length > 0) {
        return t('sshTerminalInputEventKeys', { keys: event.keys.join(' ') });
      }
      return t('sshTerminalInputEventBytes', { bytes: event.bytes });
    }

    /**
     * Terminal-local toolbar/search row. It lives outside the xterm host so it
     * never covers terminal rows or the pane action bar.
     */
    function SshTerminalControls({ t, viewport = null, input = null, events = [], blocked = [], origin = 'unknown', onArchive = null }) {
      const store = viewport !== null && typeof viewport.subscribe === 'function'
        ? viewport
        : EMPTY_TERMINAL_VIEW_STORE;
      const useSync = typeof React.useSyncExternalStore === 'function'
        ? React.useSyncExternalStore
        : null;
      const state = useSync !== null ? useSync(store.subscribe, store.getSnapshot) : store.getSnapshot();
      const disabled = viewport === null;
      const canSearch = state.canSearch === true;
      const countLabel = (() => {
        if (state.query === '') return '';
        if (state.resultCount > 0) {
          return t('sshTerminalSearchResults', {
            current: Math.max(1, state.resultIndex + 1),
            total: state.resultCount,
          });
        }
        if (state.searchStatus === 'no-results') return t('sshTerminalSearchNoResults');
        return '';
      })();
      const copyLabel = state.copyStatus === 'copied'
        ? t('sshTerminalCopied')
        : (state.copyStatus === 'failed' ? t('sshTerminalClipboardFailed') : '');
      const inputLabel = terminalInputStatusLabel(t, input);
      const inputWaiting = input !== null && Array.isArray(input.waiting) ? input.waiting.length : 0;
      // Human typing generates one event per key; do not turn that into a
      // meaningless wall of "人工 1 字节" chips. Human input is represented by
      // the amber terminal highlight and the input-owner status instead.
      const visibleEvents = events.filter(event => event !== null && event.actor === 'agent');
      const latestEvent = visibleEvents.length > 0 ? visibleEvents[visibleEvents.length - 1] : null;
      const latestBlocked = Array.isArray(blocked) && blocked.length > 0 ? blocked[blocked.length - 1] : null;
      const bindSearch = (element) => {
        viewport?.setSearchInput?.(element);
      };
      const onSearchKeyDown = (event) => {
        if (viewport === null || event === null || typeof event !== 'object') return;
        if (event.key === 'Enter') {
          if (typeof event.preventDefault === 'function') event.preventDefault();
          if (event.shiftKey === true) viewport.findPrevious();
          else viewport.findNext();
        } else if (event.key === 'Escape') {
          if (typeof event.preventDefault === 'function') event.preventDefault();
          viewport.closeSearch();
        }
      };
      return h('div', {
        className: 'dsl-ssh-terminal-controls',
        'data-dsl-terminal-controls': 'true',
      },
        latestBlocked === null
          ? null
          : h('div', {
            className: 'dsl-ssh-terminal-blocked',
            role: 'status',
            'data-dsl-terminal-blocked': 'true',
          },
            h('b', null, t('sshTerminalBlocked')),
            h('span', null, `${latestBlocked.text ?? ''}${latestBlocked.rule?.title === undefined ? '' : ` — ${latestBlocked.rule.title}`}`),
          ),
        latestEvent === null
          ? null
          : h('div', {
            key: `latest-${latestEvent.at ?? ''}-${latestEvent.text ?? ''}`,
            className: 'dsl-ssh-terminal-events dsl-ssh-terminal-events-latest',
            role: 'list',
            'aria-label': t('sshTerminalEventsTitle'),
            'data-dsl-terminal-events': 'true',
          }, h('span', {
            className: `dsl-ssh-terminal-event dsl-ssh-terminal-event-${latestEvent.actor}`,
            role: 'listitem',
            title: terminalInputEventLabel(t, latestEvent),
            'data-dsl-terminal-event-actor': latestEvent.actor,
          },
            h('b', null, t('sshTerminalInputEventAgent')),
            h('span', { className: 'dsl-ssh-terminal-event-text' }, terminalInputEventLabel(t, latestEvent)),
          )),
        state.searchOpen === true
          ? h('div', { className: 'dsl-ssh-terminal-search', role: 'search' },
            h('div', { className: 'dsl-search' },
              SearchGlyph({ size: 13 }),
              h('input', {
                type: 'search',
                ref: bindSearch,
                value: state.query,
                placeholder: t('sshTerminalSearchPlaceholder'),
                'aria-label': t('sshTerminalSearch'),
                'data-dsl-terminal-search': 'true',
                spellCheck: false,
                autoComplete: 'off',
                onChange: event => viewport?.setQuery(event?.target?.value ?? ''),
                onKeyDown: onSearchKeyDown,
              }),
            ),
            h('span', {
              className: 'dsl-ssh-terminal-search-count',
              'aria-live': 'polite',
              'data-dsl-terminal-search-count': 'true',
            }, countLabel),
            h('button', {
              type: 'button',
              className: 'dsl-icon-btn',
              title: t('sshTerminalSearchPrevious'),
              'aria-label': t('sshTerminalSearchPrevious'),
              'data-dsl-terminal-action': 'search-previous',
              disabled: disabled || state.query === '',
              onClick: () => viewport?.findPrevious(),
            }, h('span', { 'aria-hidden': true }, '↑')),
            h('button', {
              type: 'button',
              className: 'dsl-icon-btn',
              title: t('sshTerminalSearchNext'),
              'aria-label': t('sshTerminalSearchNext'),
              'data-dsl-terminal-action': 'search-next',
              disabled: disabled || state.query === '',
              onClick: () => viewport?.findNext(),
            }, h('span', { 'aria-hidden': true }, '↓')),
            h('button', {
              type: 'button',
              className: 'dsl-icon-btn',
              title: t('sshTerminalSearchClose'),
              'aria-label': t('sshTerminalSearchClose'),
              'data-dsl-terminal-action': 'search-close',
              disabled,
              onClick: () => viewport?.closeSearch(),
            }, h('span', { 'aria-hidden': true }, '✕')),
          )
          : null,
      );
    }

    /**
     * Client-side terminal state: owns the terminal WebSocket and the xterm
     * adapter, forwards raw data with no local editing or interception, and
     * exposes RPC calls for input and resize. A transient socket close is
     * retried against the same Host session id, so reconnect restores the
     * existing terminal screen instead of opening a second SSH connection.
     */
    // @client-src:end
    // @client-src:model/ssh-terminal-model

    class SshTerminalModel {
      #sessionId;
      #openSocket;
      #sendInput;
      #resize;
      #socket = null;
      #adapter = null;
      #unsubscribeData = null;
      #unsubscribeResize = null;
      #listeners = new Set();
      #pendingBytes = [];
      #flushHandle = null;
      #disposed = false;
      #lastInput = '';
      #lastScreenSnapshot = null;
      #snapshot;
      #reconnectTimer = null;
      #reconnectAttempts = 0;
      #exitReceived = false;
      #reconnectDelayMs;
      #reconnectMaxAttempts;
      #onInputEvent = null;
      #onHumanInput = null;

      constructor({
        sessionId,
        openSocket,
        sendInput,
        resize,
        cols,
        rows,
        input = null,
        reconnectDelayMs = SSH_TERMINAL_RECONNECT_DELAY_MS,
        reconnectMaxAttempts = SSH_TERMINAL_RECONNECT_MAX_ATTEMPTS,
      } = {}) {
        if (typeof sessionId !== 'string' || sessionId.length === 0) {
          throw new TypeError('SshTerminalModel requires a non-empty sessionId');
        }
        if (typeof openSocket !== 'function') {
          throw new TypeError('SshTerminalModel requires an openSocket function');
        }
        this.#sessionId = sessionId;
        this.#openSocket = openSocket;
        this.#sendInput = typeof sendInput === 'function' ? sendInput : () => Promise.resolve(null);
        this.#resize = typeof resize === 'function' ? resize : () => Promise.resolve(null);
        this.#reconnectDelayMs = Number.isFinite(reconnectDelayMs) && reconnectDelayMs >= 0
          ? reconnectDelayMs
          : SSH_TERMINAL_RECONNECT_DELAY_MS;
        this.#reconnectMaxAttempts = Number.isInteger(reconnectMaxAttempts) && reconnectMaxAttempts > 0
          ? reconnectMaxAttempts
          : SSH_TERMINAL_RECONNECT_MAX_ATTEMPTS;
        this.#snapshot = Object.freeze({
          status: 'loading',
          connected: false,
          error: null,
          cols: Number.isInteger(cols) && cols > 0 ? cols : SSH_TERMINAL_DEFAULT_COLS,
          rows: Number.isInteger(rows) && rows > 0 ? rows : SSH_TERMINAL_DEFAULT_ROWS,
          title: '',
          exitCode: null,
          input: normalizeTerminalInputState(input),
          inputEvents: Object.freeze([]),
          blocked: Object.freeze([]),
          stats: null,
        });
      }

      getSnapshot = () => this.#snapshot;

      subscribe = (listener) => {
        if (this.#disposed || typeof listener !== 'function') return () => {};
        this.#listeners.add(listener);
        return () => {
          this.#listeners.delete(listener);
        };
      };

      get lastInput() {
        return this.#lastInput;
      }

      /** Last ANSI screen snapshot applied to the xterm adapter, if any. */
      get lastScreenSnapshot() {
        return this.#lastScreenSnapshot;
      }

      /** Observe agent input events synchronously, before echoed bytes arrive. */
      setInputEventHandler(handler) {
        this.#onInputEvent = typeof handler === 'function' ? handler : null;
        return this;
      }

      /** Observe locally typed human input before it is sent to the Host. */
      setHumanInputHandler(handler) {
        this.#onHumanInput = typeof handler === 'function' ? handler : null;
        return this;
      }

      /** Attach an xterm-compatible adapter and open the terminal stream. */
      attach(adapter) {
        if (this.#disposed) return this;
        if (adapter === null || typeof adapter !== 'object' || typeof adapter.onData !== 'function') {
          throw new TypeError('SshTerminalModel.attach requires an adapter with onData');
        }
        this.#adapter = adapter;
        this.#unsubscribeData = adapter.onData((data) => {
          try {
            this.#onHumanInput?.(data);
          } catch {
            // Human attribution is a visual aid; never break raw input.
          }
          void this.send(data);
        });
        if (typeof adapter.onResize === 'function') {
          this.#unsubscribeResize = adapter.onResize(({ cols, rows } = {}) => {
            void this.resize(cols, rows);
          });
        }
        this.#openConnection();
        return this;
      }

      #openConnection() {
        let socket;
        try {
          socket = this.#openSocket();
        } catch (error) {
          this.fail('ssh/terminal-stream-open-failed', errorMessage(error));
          return;
        }
        if (!socket
          || typeof socket.addEventListener !== 'function'
          || typeof socket.close !== 'function') {
          this.fail('ssh/terminal-stream-invalid', 'terminal stream is unavailable');
          return;
        }
        this.#socket = socket;
        try {
          socket.binaryType = 'arraybuffer';
        } catch {
          // Some hosts expose a read-only binaryType; ArrayBuffer handling
          // below also accepts typed arrays and Blobs.
        }
        socket.addEventListener('open', () => {
          if (this.#disposed || this.#socket !== socket) return;
          this.#reconnectAttempts = 0;
          this.#update({ status: 'connected', connected: true, error: null });
        });
        socket.addEventListener('message', (event) => {
          if (this.#disposed || this.#socket !== socket) return;
          this.handleSocketMessage(event !== null && typeof event === 'object' ? event.data : event);
        });
        socket.addEventListener('error', () => {
          if (this.#disposed || this.#socket !== socket) return;
          this.#update({
            status: 'error',
            error: { code: 'ssh/terminal-stream-error', message: 'terminal stream error' },
          });
        });
        socket.addEventListener('close', (event) => {
          if (this.#disposed || this.#socket !== socket) return;
          this.#socket = null;
          if (this.#exitReceived) {
            // The SSH process is gone; there is nothing to reattach to. Keep
            // the final screen visible and the explicit terminal state.
            this.#update({
              status: this.#snapshot.status === 'error' ? 'error' : 'disconnected',
              connected: false,
            });
            return;
          }
          this.#update({ status: 'disconnected', connected: false });
          if (event !== null && typeof event === 'object' && event.code === 1008) return;
          this.#scheduleReconnect();
        });
      }

      #scheduleReconnect() {
        if (this.#disposed || this.#exitReceived || this.#reconnectTimer !== null) return;
        if (this.#reconnectAttempts >= this.#reconnectMaxAttempts) return;
        this.#reconnectAttempts += 1;
        const timer = setTimeout(() => {
          if (this.#reconnectTimer !== timer) return;
          this.#reconnectTimer = null;
          if (this.#disposed || this.#exitReceived || this.#socket !== null) return;
          this.#openConnection();
        }, this.#reconnectDelayMs);
        timer.unref?.();
        this.#reconnectTimer = timer;
      }

      #cancelReconnect() {
        if (this.#reconnectTimer === null) return;
        clearTimeout(this.#reconnectTimer);
        this.#reconnectTimer = null;
      }

      /** Handle one WebSocket payload: JSON control frame or raw binary bytes. */
      handleSocketMessage(data) {
        if (this.#disposed) return;
        if (typeof data === 'string') {
          let frame;
          try {
            frame = JSON.parse(data);
          } catch {
            return;
          }
          if (frame === null || typeof frame !== 'object') return;
          if (frame.type === 'ready') {
            this.#exitReceived = false;
            this.#reconnectAttempts = 0;
            this.#cancelReconnect();
            const session = frame.session !== null && typeof frame.session === 'object' ? frame.session : {};
            // A retained session can be reattached after its SSH process
            // exited. `ready` must reflect that terminal state instead of
            // pretending a dead shell is connected; the screen frame still
            // restores the final view for inspection.
            const sessionState = typeof session.state === 'string' ? session.state : null;
            if (sessionState === 'error' || sessionState === 'disconnected') this.#exitReceived = true;
            const failed = sessionState === 'error';
            const disconnected = sessionState === 'disconnected';
            const sessionError = failed
              ? normalizeError(session.error, 'ssh/terminal-failed')
              : null;
            this.#update({
              status: failed ? 'error' : disconnected ? 'disconnected' : 'connected',
              connected: !failed && !disconnected,
              error: sessionError,
              cols: Number.isInteger(frame.cols) ? frame.cols : this.#snapshot.cols,
              rows: Number.isInteger(frame.rows) ? frame.rows : this.#snapshot.rows,
              title: typeof session.title === 'string' ? session.title : this.#snapshot.title,
              input: normalizeTerminalInputState(session.input) ?? this.#snapshot.input,
              blocked: Array.isArray(frame.blocked)
                ? Object.freeze(frame.blocked.filter((notice) => notice !== null && typeof notice === 'object').slice(-20))
                : this.#snapshot.blocked,
              stats: normalizeTerminalStats(frame.stats) ?? normalizeTerminalStats(session.stats) ?? this.#snapshot.stats,
            });
            // A Host with an idle screen can fold the snapshot into `ready`;
            // otherwise a separate `screen` frame follows before live bytes.
            if (typeof frame.snapshot === 'string') {
              this.#applyScreenSnapshot({ ...frame, session });
            }
            return;
          }
          if (frame.type === 'screen' || frame.type === 'screen-snapshot') {
            this.#applyScreenSnapshot(frame);
            this.#update({
              cols: Number.isInteger(frame.cols) ? frame.cols : this.#snapshot.cols,
              rows: Number.isInteger(frame.rows) ? frame.rows : this.#snapshot.rows,
              title: typeof frame.title === 'string' ? frame.title : this.#snapshot.title,
            });
            return;
          }
          if (frame.type === 'input-state') {
            this.#update({ input: normalizeTerminalInputState(frame) });
            return;
          }
          if (frame.type === 'input-event') {
            const event = normalizeTerminalInputEvent(frame);
            if (event !== null) {
              try {
                this.#onInputEvent?.(event);
              } catch {
                // Attribution is a visual aid; never break the stream.
              }
              const events = [...(this.#snapshot.inputEvents ?? []), event].slice(-8);
              const blocked = event.kind === 'blocked'
                ? Object.freeze([...(this.#snapshot.blocked ?? []), { text: event.text, rule: null, at: event.at }].slice(-20))
                : this.#snapshot.blocked;
              this.#update({ inputEvents: Object.freeze(events), blocked });
            }
            return;
          }
          if (frame.type === 'stats') {
            this.#update({
              stats: normalizeTerminalStats(frame.stats, frame.connection ?? frame) ?? this.#snapshot.stats,
            });
            return;
          }
          if (frame.type === 'resize') {
            this.#update({
              cols: Number.isInteger(frame.cols) ? frame.cols : this.#snapshot.cols,
              rows: Number.isInteger(frame.rows) ? frame.rows : this.#snapshot.rows,
            });
            return;
          }
          if (frame.type === 'exit') {
            this.#exitReceived = true;
            this.#cancelReconnect();
            // A shell exit is a normal end of the terminal session. Windows OpenSSH
            // reports 127 for a bare `exit`, so 0 and 127 are both treated as a
            // clean close; other codes and explicit transport messages stay errors.
            const code = Number.isInteger(frame.code) ? frame.code : null;
            const failed = (typeof frame.message === 'string' && frame.message !== '')
              || (code !== null && code !== 0 && code !== 127);
            this.#update({
              status: failed ? 'error' : 'disconnected',
              connected: false,
              exitCode: Number.isInteger(frame.code) ? frame.code : null,
              ...failed
                ? { error: { code: 'ssh/terminal-exit', message: typeof frame.message === 'string' ? frame.message : 'terminal exited' } }
                : {},
            });
            return;
          }
          if (frame.type === 'state') {
            if (frame.state === 'connected') this.#update({ status: 'connected', connected: true, error: null });
            else if (frame.state === 'disconnected') this.#update({ status: 'disconnected', connected: false });
            else if (frame.state === 'error') {
              this.#update({
                status: 'error',
                connected: false,
                error: {
                  code: typeof frame.code === 'string' ? frame.code : 'ssh/terminal-failed',
                  message: typeof frame.message === 'string' ? frame.message : 'terminal failed',
                },
              });
            }
          }
          return;
        }
        if (data instanceof ArrayBuffer) {
          this.#writeRaw(new Uint8Array(data));
          return;
        }
        if (ArrayBuffer.isView(data)) {
          this.#writeRaw(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
          return;
        }
        if (data !== null && typeof data === 'object' && typeof data.arrayBuffer === 'function') {
          void data.arrayBuffer().then((buffer) => {
            if (!this.#disposed) this.#writeRaw(new Uint8Array(buffer));
          });
        }
      }

      /**
       * Rebuild the local xterm screen from a Host screen snapshot.
       *
       * The adapter is reset (or cleared) first so bytes from the legacy raw
       * replay that may have arrived earlier cannot survive as duplicate
       * history. Resizing before the write keeps wrapped rows and the cursor
       * identical to the Host screen, then the serialized ANSI text restores
       * content, styles, scrollback and the cursor position.
       */
      #applyScreenSnapshot(frame) {
        const snapshot = frame !== null && typeof frame === 'object' && typeof frame.snapshot === 'string'
          ? frame.snapshot
          : null;
        const adapter = this.#adapter;
        if (snapshot === null || adapter === null) return false;
        let cleared = false;
        try {
          if (typeof adapter.reset === 'function') {
            adapter.reset();
            cleared = true;
          } else if (typeof adapter.clear === 'function') {
            adapter.clear();
            cleared = true;
          }
        } catch {
          cleared = false;
        }
        if (!cleared && typeof adapter.write === 'function') {
          try {
            adapter.write('\x1b[2J\x1b[H');
          } catch {
            // Fall through to the snapshot write; xterm may already be gone.
          }
        }
        if (Number.isInteger(frame.cols) && frame.cols > 0
          && Number.isInteger(frame.rows) && frame.rows > 0
          && typeof adapter.resize === 'function') {
          try {
            adapter.resize(frame.cols, frame.rows);
          } catch {
            // A failed resize must not prevent restoring the screen text.
          }
        }
        if (typeof adapter.write === 'function') {
          try {
            adapter.write(snapshot);
          } catch {
            return false;
          }
        }
        this.#lastScreenSnapshot = snapshot;
        return true;
      }

      #writeRaw(bytes) {
        if (this.#adapter === null || typeof this.#adapter.write !== 'function' || bytes.length === 0) return;
        if (typeof requestAnimationFrame !== 'function') {
          this.#adapter.write(bytes);
          return;
        }
        this.#pendingBytes.push(bytes);
        if (this.#flushHandle !== null) return;
        this.#flushHandle = requestAnimationFrame(() => {
          this.#flushHandle = null;
          this.#flushPendingBytes();
        });
      }

      #flushPendingBytes() {
        if (this.#pendingBytes.length === 0) return;
        let total = 0;
        for (const chunk of this.#pendingBytes) total += chunk.length;
        const merged = new Uint8Array(total);
        let offset = 0;
        for (const chunk of this.#pendingBytes) {
          merged.set(chunk, offset);
          offset += chunk.length;
        }
        this.#pendingBytes = [];
        try {
          this.#adapter?.write?.(merged);
        } catch {
          // A disposed xterm must not break the stream reader.
        }
      }

      /** Send raw input text; no local echo, marker, or key filtering. */
      send(data) {
        if (this.#disposed) return Promise.resolve(null);
        if (typeof data !== 'string' || data.length === 0) return Promise.resolve(null);
        this.#lastInput = data;
        let request;
        try {
          request = this.#sendInput({
            sessionId: this.#sessionId,
            data,
            encoding: 'utf8',
          });
        } catch (error) {
          request = Promise.reject(error);
        }
        return Promise.resolve(request).then((result) => {
          if (this.#disposed) return result;
          if (result !== null && typeof result === 'object' && result.ok === false) {
            this.#update({
              error: normalizeError(result.error, 'ssh/terminal-input-failed'),
            });
          }
          return result;
        }, (error) => {
          if (!this.#disposed) {
            this.#update({ error: normalizeError(errorFromThrow(error), 'ssh/terminal-input-failed') });
          }
          return null;
        });
      }

      /** Ask the Host to resize the remote terminal. */
      resize(cols, rows) {
        if (this.#disposed || !Number.isInteger(cols) || !Number.isInteger(rows)) return Promise.resolve(null);
        this.#update({ cols, rows });
        let request;
        try {
          request = this.#resize(cols, rows);
        } catch (error) {
          request = Promise.reject(error);
        }
        return Promise.resolve(request).then(
          (result) => result,
          () => null, // A transient resize failure must not surface as an unhandled rejection.
        );
      }

      fail(code, message) {
        if (this.#disposed) return;
        this.#update({
          status: 'error',
          connected: false,
          error: normalizeError({ code, message }, 'ssh/terminal-load-failed'),
        });
      }

      dispose() {
        if (this.#disposed) return;
        this.#disposed = true;
        this.#cancelReconnect();
        try {
          this.#unsubscribeData?.();
        } catch {
          // Adapter cleanup is best effort.
        }
        try {
          this.#unsubscribeResize?.();
        } catch {
          // Adapter cleanup is best effort.
        }
        this.#unsubscribeData = null;
        this.#unsubscribeResize = null;
        if (this.#flushHandle !== null && typeof cancelAnimationFrame === 'function') {
          cancelAnimationFrame(this.#flushHandle);
        }
        this.#flushHandle = null;
        this.#pendingBytes = [];
        const socket = this.#socket;
        this.#socket = null;
        try {
          socket?.close?.();
        } catch {
          // A socket that already closed ignores close().
        }
        this.#adapter = null;
        this.#listeners.clear();
      }

      #update(patch) {
        if (this.#disposed) return;
        const next = { ...this.#snapshot, ...patch };
        this.#snapshot = Object.freeze(next);
        for (const listener of [...this.#listeners]) {
          try {
            listener();
          } catch {
            // One listener must not break the terminal stream reader.
          }
        }
      }
    }
    // @client-src:end

    /** Raw-key fallback used only when the xterm.js module cannot load. */
    // @client-src:ui/terminal-view
    // The SSH terminal pane: xterm.js host, raw-key fallback, and the pane chrome.
    //
    // `renderTerminalPane` is the entry point the workbench calls. The view owns
    // no connection state: it renders the session the model already adopted and
    // forwards input through `logModel`.

    function SshRawKeyInput({ t, model }) {
      const onKeyDown = (event) => {
        const bytes = keyEventToBytes(event);
        if (bytes === null) return;
        if (typeof event.preventDefault === 'function') event.preventDefault();
        void model.send(bytes);
      };
      const onPaste = (event) => {
        const text = event?.clipboardData?.getData?.('text');
        if (typeof text !== 'string' || text.length === 0) return;
        if (typeof event.preventDefault === 'function') event.preventDefault();
        void model.send(text);
      };
      return h('input', {
        className: 'dsl-ssh-raw-input',
        type: 'text',
        placeholder: t('sshTerminalRawPlaceholder'),
        'aria-label': t('sshTerminalRawHint'),
        'data-dsl-terminal-raw-input': 'true',
        spellCheck: false,
        autoComplete: 'off',
        onKeyDown,
        onPaste,
      });
    }

    /**
     * React view for one SSH terminal session. Loads xterm.js from the Host's
     * static routes, attaches a fit addon once, and delegates all input to the
     * model without intercepting Tab, arrows, Enter or Ctrl combinations.
     */
    const SSH_TERMINAL_ATTRIBUTION_LIMIT = 200;
    const sshTerminalAttributionHistory = new Map();
    function rememberTerminalAttribution(sessionId, event) {
      if (typeof sessionId !== 'string' || sessionId === '') return;
      if (event === null || typeof event !== 'object') return;
      const list = sshTerminalAttributionHistory.get(sessionId) ?? [];
      list.push(event);
      if (list.length > SSH_TERMINAL_ATTRIBUTION_LIMIT) list.splice(0, list.length - SSH_TERMINAL_ATTRIBUTION_LIMIT);
      sshTerminalAttributionHistory.set(sessionId, list);
    }

    function coalesceTerminalAttribution(events) {
      const merged = [];
      for (const event of events) {
        if (event === null || typeof event !== 'object') continue;
        const raw = typeof event.inputText === 'string' && event.inputText.length > 0 ? event.inputText : event.text;
        const text = typeof raw === 'string' ? raw : '';
        if (text.length === 0) continue;
        const previous = merged[merged.length - 1];
        const close = previous !== undefined
          && previous.actor === event.actor
          && Math.abs((event.at ?? 0) - (previous.at ?? 0)) < 2000
          && !/[\r\n]/u.test(text);
        if (close) {
          previous.text += text;
          previous.inputText = previous.text;
          previous.at = event.at ?? previous.at;
        } else {
          merged.push({ ...event, text, inputText: text });
        }
      }
      return merged;
    }

    function SshTerminalView({ t, session, logModel, loadXterm = defaultLoadXterm }) {
      const containerRef = useRefSafe(null);
      const modelRef = useRefSafe(null);
      const viewportRef = useRefSafe(null);
      const [viewport, setViewport] = useStateSafe(null);
      if (modelRef.current === null) {
        modelRef.current = new SshTerminalModel({
          sessionId: session.id,
          cols: session.cols,
          rows: session.rows,
          input: session.input ?? null,
          openSocket: () => logModel.openTerminalStream(session.id),
          sendInput: (payload) => logModel.sendTerminalInput(session.id, payload.data),
          resize: (cols, rows) => logModel.resizeTerminal(session.id, cols, rows),
        });
      }
      const model = modelRef.current;
      const useSync = typeof React.useSyncExternalStore === 'function'
        ? React.useSyncExternalStore
        : null;
      const snapshot = useSync !== null ? useSync(model.subscribe, model.getSnapshot) : model.getSnapshot();
      useEffectSafe(() => {
        let cancelled = false;
        let terminal = null;
        let themeObserver = null;
        let documentKeyDownCleanup = null;
        Promise.resolve()
          .then(() => loadXterm())
          .then(({ Terminal, FitAddon, SearchAddon = null }) => {
            if (cancelled || model.getSnapshot().status === 'error') return;
            const terminalTheme = isDshDarkTheme()
              ? { foreground: '#e6edf3', background: '#0f1115' }
              : readSshTerminalTheme(containerRef.current);
            terminal = new Terminal(createSshTerminalOptions(terminalTheme));
            if (containerRef.current !== null) containerRef.current.style.background = terminalTheme.background;
            const applyTheme = () => {
              if (cancelled || terminal === null) return;
              const next = isDshDarkTheme()
                ? { foreground: '#e6edf3', background: '#0f1115' }
                : readSshTerminalTheme(containerRef.current);
              if (terminal.options !== null && typeof terminal.options === 'object') {
                terminal.options.theme = {
                  ...terminal.options.theme,
                  foreground: next.foreground,
                  background: next.background,
                  cursor: next.foreground,
                  cursorAccent: next.background,
                };
              }
              if (containerRef.current !== null) containerRef.current.style.background = next.background;
            };
            if (typeof MutationObserver === 'function' && typeof document !== 'undefined') {
              try {
                themeObserver = new MutationObserver(applyTheme);
                themeObserver.observe(document.documentElement, {
                  attributes: true,
                  attributeFilter: ['class', 'style', 'data-theme', 'data-color-scheme', 'data-ds-dark-theme'],
                });
                const body = document.querySelector('body');
                if (body !== null) {
                  themeObserver.observe(body, {
                    attributes: true,
                    attributeFilter: ['class', 'style', 'data-theme', 'data-color-scheme', 'data-ds-dark-theme'],
                  });
                }
              } catch {
                themeObserver = null;
              }
            }
            const fitAddon = new FitAddon();
            terminal.loadAddon(fitAddon);
            let searchAddon = null;
            if (typeof SearchAddon === 'function') {
              try {
                searchAddon = new SearchAddon();
                terminal.loadAddon(searchAddon);
              } catch {
                searchAddon = null;
              }
            }
            if (containerRef.current !== null) terminal.open(containerRef.current);
            if (typeof terminal.focus === 'function') terminal.focus();
            model.attach(terminal);
            const controller = new SshTerminalViewport({
              terminal,
              fitAddon,
              searchAddon,
              model,
            });
            viewportRef.current = controller;
            model.setInputEventHandler?.((event) => {
              rememberTerminalAttribution(session.id, event);
              controller.highlightInputEvent(event);
            });
            model.setHumanInputHandler?.((data) => {
              const event = { actor: 'human', text: data, inputText: data, at: Date.now() };
              rememberTerminalAttribution(session.id, event);
              controller.highlightHumanInput(data);
            });
            // Replay attribution captured before this view was (re)mounted.
            const attribution = coalesceTerminalAttribution(sshTerminalAttributionHistory.get(session.id) ?? []);
            if (attribution.length > 0) controller.highlightInputEvents(attribution, { fromTop: true });
            if (typeof terminal.attachCustomKeyEventHandler === 'function') {
              terminal.attachCustomKeyEventHandler((event) => !controller.handleKeyDown(event));
            }
            // Capture-phase listener so Ctrl+Shift+F/C/V still work when the
            // host shell or DSH chrome swallows the key before xterm sees it.
            const onDocumentKeyDown = (event) => {
              const container = containerRef.current;
              if (container === null || event === null) return;
              const active = typeof document === 'undefined' ? null : document.activeElement;
              if (active !== container && !(container.contains && active !== null && container.contains(active))) return;
              if (controller.handleKeyDown(event)) {
                event.stopPropagation();
              }
            };
            if (typeof document !== 'undefined') document.addEventListener('keydown', onDocumentKeyDown, true);
            documentKeyDownCleanup = () => document.removeEventListener('keydown', onDocumentKeyDown, true);
            if (containerRef.current !== null) controller.attachContainer(containerRef.current);
            // Fit synchronously once the DOM container exists, then let the
            // ResizeObserver/retry timer pick up later layout and font changes.
            controller.fit();
            setViewport(controller);
          })
          .catch((error) => {
            if (!cancelled) model.fail('ssh/terminal-load-failed', errorMessage(error));
          });
        return () => {
          cancelled = true;
          try {
            documentKeyDownCleanup?.();
          } catch {
            // Key listener cleanup is best effort.
          }
          documentKeyDownCleanup = null;
          try {
            viewportRef.current?.dispose();
          } catch {
            // Viewport cleanup is best effort.
          }
          viewportRef.current = null;
          try {
            themeObserver?.disconnect?.();
          } catch {
            // Theme observer cleanup is best effort.
          }
          themeObserver = null;
          model.dispose();
          try {
            terminal?.dispose?.();
          } catch {
            // xterm disposal is best effort.
          }
        };
      }, [session.id]);
      useEffectSafe(() => {
        viewport?.highlightInputEvents(snapshot.inputEvents);
      }, [viewport, snapshot.inputEvents]);
      const showBanner = snapshot.status === 'error';
      return h('div', {
        className: 'dsl-ssh-terminal',
        'data-dsl-terminal-session': session.id,
        'data-dsl-terminal-input-owner': snapshot.input?.owner ?? (snapshot.input?.humanActive === true ? 'human' : 'idle'),
        'data-dsl-terminal-input-waiting': snapshot.input !== null && Array.isArray(snapshot.input.waiting)
          ? snapshot.input.waiting.length
          : 0,
      },
        h('link', { rel: 'stylesheet', href: XTERM_STYLESHEET_PATH }),
        h('style', null, SSH_TERMINAL_CSS),
        showBanner
          ? h('div', { className: 'dsl-ssh-terminal-banner', role: 'alert' },
            t('sshTerminalLoadFailed'), ' ',
            h('code', null, snapshot.error?.code ?? ''))
          : null,
        h(SshTerminalControls, {
          t,
          viewport,
          input: snapshot.input,
          events: snapshot.inputEvents,
          blocked: snapshot.blocked,
          origin: session.origin,
          onArchive: () => logModel.archiveActiveSession(),
        }),
        h('div', {
          className: 'dsl-ssh-terminal-host',
          ref: containerRef,
          'data-dsl-terminal-host': session.id,
          'aria-label': t('sshSession'),
        }),
        showBanner ? h(SshRawKeyInput, { t, model }) : null,
      );
    }

    // 工具栏这一排换不换行，不按固定容器宽猜，按它单行实际要多宽：英文语言包的 Auto-scroll /
    // Filter / rows 比中文宽，分栏布局的窄栏又落在另一套图标与间距里——实测同一条 360px 容器，
    // 中文单行 359.33px 就够、英文要 399.97px，一个阈值盖不住两个量集（中文的 359/360 临界还得保住）。
    // 所以单行时量一次 scrollWidth，装不下才挂标记让 CSS 换行。
    const ACTION_ROW_WRAP = 'data-dsl-pane-actions-wrap';
    const actionRowWatch = new WeakMap();

    function measurePaneActionRow(node) {
      if (node === null || node === undefined || typeof node.removeAttribute !== 'function') return;
      // 量之前必须先摘掉标记：带着标记量到的是换行后的宽，永远「装得下」，会和换行状态来回抖。
      if (node.hasAttribute(ACTION_ROW_WRAP)) node.removeAttribute(ACTION_ROW_WRAP);
      if (node.scrollWidth > node.clientWidth) node.setAttribute(ACTION_ROW_WRAP, 'true');
    }

    // pane 宽度有三条变化路径：窗口 resize（不触发 React 渲染）、宿主拖侧栏、收起 rail / 切分栏
    // （触发渲染）。前者靠 ResizeObserver，后者靠 panel 每次渲染后的 syncPaneActionRows；宿主没有
    // ResizeObserver 时只剩渲染路径（拖动侧栏期间不重量，见自测记录「已知限制」）。
    // 返回 React 19 的 ref cleanup：卸载时先 disconnect、再从表里删掉，否则观察器会一直强持有已卸载
    // 的动作栏（评审 B1 实测：4 轮「关会话→重拉」累积 5 个观察器、离断数恒 0）。
    function watchPaneActionRow(node) {
      if (node === null || node === undefined) return undefined;
      measurePaneActionRow(node);
      const known = actionRowWatch.get(node);
      if (known !== undefined) return known;
      if (typeof ResizeObserver !== 'function') return undefined;
      const state = { width: node.clientWidth, observer: null };
      const cleanup = () => {
        state.observer.disconnect();
        actionRowWatch.delete(node);
      };
      state.observer = new ResizeObserver(() => {
        // 换行只改高度、不改宽度：宽度没变就别重算，否则刚换的行会被自己当成一次尺寸变化。
        if (Math.abs(node.clientWidth - state.width) < 0.5) return;
        state.width = node.clientWidth;
        measurePaneActionRow(node);
      });
      state.observer.observe(node);
      actionRowWatch.set(node, cleanup);
      return cleanup;
    }

    function syncPaneActionRows(root) {
      if (root === null || root === undefined || typeof root.querySelectorAll !== 'function') return;
      for (const node of root.querySelectorAll('[data-dsl-pane-actions]')) watchPaneActionRow(node);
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
      hidden = false,
      order = undefined,
    }) {
      const activate = () => {
        if (!active) logModel.activateSession(session.id);
      };
      const isSsh = session.transport === 'ssh';
      const isTerminal = isSsh && session.terminal === true;
      const paneSendMode = isSsh ? 'cli' : sendMode;
      const sendError = sendErrorLabel(t, session);
      const sendBlocked = session.sendDisabled === true;
      const blockedTitle = action => (session.state === 'ambiguous'
        ? t('presenceAmbiguousBlocked')
        : t('offlineActionBlocked', { action }));
      const sendBlockedTitle = sendBlocked ? blockedTitle(t('offlineActionSend')) : '';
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
        if (event && (event.key === 'Enter' || event.keyCode === 13) && event.shiftKey !== true) {
          if (typeof event.preventDefault === 'function') event.preventDefault();
          submitSend();
        }
      };
      const closeExportMenu = event => {
        const details = event !== null && typeof event?.currentTarget?.closest === 'function'
          ? event.currentTarget.closest('details')
          : null;
        details?.removeAttribute?.('open');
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
      // 三条流提示语义不同，各自常驻、可以同时出现（评审 B1/S1/S2）：
      //   断流（一帧都收不到）、丢行（收到帧但中间少了行）、永久丢失（Host 缓冲溢出）。
      // 都不做成会自己消失的 toast，也不按帧往日志里追加行。
      const streamRecoveryButton = () => h('button', {
        type: 'button',
        className: 'dsl-btn dsl-small',
        'data-dsl-action': 'reload-stream',
        'data-dsl-session-id': session.id,
        // 冻结期间重载会把新快照整段换进面板，等于解冻刷新；按钮直接禁用，
        // 而不是看起来能点、点下去什么也没发生。
        disabled: session.streamFrozen === true,
        onClick: () => logModel.reloadStream(session.id),
      }, t('streamGapAction'));
      const streamSilentSeconds = Math.floor((session.streamSilentMs ?? 0) / 1000);
      const streamSilentNode = streamSilentSeconds > 0
        ? h('div', {
          className: 'dsl-presence dsl-presence-stream-silent',
          role: 'status',
          'aria-live': 'polite',
          'data-dsl-stream-silent': session.id,
          'data-dsl-stream-silent-seconds': streamSilentSeconds,
          'data-dsl-session-id': session.id,
        },
          h('span', { className: 'dsl-dot dsl-dot-red' }),
          h('div', { className: 'dsl-presence-main' },
            h('b', null, t('streamSilentTitle', { seconds: streamSilentSeconds })),
            h('span', { className: 'dsl-presence-sub' }, t('streamSilentBody')),
          ),
          streamRecoveryButton(),
        )
        : null;
      const streamGapNode = session.streamGapLines > 0
        ? h('div', {
          className: 'dsl-presence dsl-presence-stream-gap',
          role: 'status',
          'aria-live': 'polite',
          'data-dsl-stream-gap': session.id,
          'data-dsl-stream-gap-lines': session.streamGapLines,
          'data-dsl-session-id': session.id,
        },
          h('span', { className: 'dsl-dot dsl-dot-amber' }),
          h('div', { className: 'dsl-presence-main' },
            h('b', null, t('streamGapTitle', { count: session.streamGapLines })),
            h('span', { className: 'dsl-presence-sub' }, t('streamGapBody')),
            session.streamStateStale === true
              ? h('span', {
                className: 'dsl-presence-sub dsl-presence-stream-stale',
                'data-dsl-stream-stale': 'true',
              }, t('streamStateStaleHint'))
              : null,
          ),
          streamRecoveryButton(),
        )
        : null;
      // `droppedLines` 是 Host 环形缓冲的累计溢出（既有字段）：这些行重载也补不回，
      // 所以它单独成一条，重载后仍然在原地可见（评审 S1）。
      const streamLostLines = Math.max(0, Math.round(Number(session.droppedLines) || 0));
      const streamLostNode = streamLostLines > 0
        ? h('div', {
          className: 'dsl-presence dsl-presence-stream-lost',
          role: 'status',
          'aria-live': 'polite',
          'data-dsl-stream-lost': session.id,
          'data-dsl-stream-lost-lines': streamLostLines,
          'data-dsl-session-id': session.id,
        },
          h('span', { className: 'dsl-dot dsl-dot-amber' }),
          h('div', { className: 'dsl-presence-main' },
            h('b', null, t('streamLostTitle', { count: streamLostLines })),
            h('span', { className: 'dsl-presence-sub' }, t('streamLostBody')),
          ),
        )
        : null;
      // 冻结与「恢复结果」是附加提示，不是替换：宿主不回话时冻结可能无限期，此时
      // 歧义/离线/重连这些需要用户处置的状态必须仍然可见（评审 F1）。
      const frozenSkippedFrames = Math.max(0, Math.round(Number(session.frozenSkippedFrames) || 0));
      const frozenNode = session.streamFrozen === true
        ? h('div', {
          className: 'dsl-presence dsl-presence-frozen',
          role: 'status',
          'aria-live': 'polite',
          'data-dsl-stream-frozen': session.id,
          'data-dsl-session-id': session.id,
        },
          h('span', { className: 'dsl-dot dsl-dot-amber' }),
          h('div', { className: 'dsl-presence-main' },
            h('b', null, t('disconnectingFrozen')),
            h('span', { className: 'dsl-presence-sub' }, t('disconnectFrozenBody')),
            // 帧数是「到达但没显示」的事实，不是「丢了」：数字限定在这个口径内。
            frozenSkippedFrames > 0
              ? h('span', {
                className: 'dsl-presence-sub dsl-presence-skipped',
                'data-dsl-frozen-skipped': frozenSkippedFrames,
              }, t('disconnectFrozenSkipped', { count: frozenSkippedFrames }))
              : null,
          ),
        )
        : null;
      // 断开失败按**原因的 code** 说事：同样是「没断成」，驱动还握着句柄（重试即可）与
      // 读端子进程没退出（要重启宿主）是两句话。code 不是新协议——它本来就在这次 close 的
      // 错误对象里，模型存进 closeFailure，这里只是终于用它选文案；文案表里没有的 code
      // （例如客户端兜底超时、旧 Host）才退回「恢复结果」那句。
      // message 不再贴在这个节点上：它可能是 Host 的中文（zh 正文），英文界面里不许露出来。
      const closeFailureNode = session.closeFailure !== null && session.closeFailure !== undefined
        ? (() => {
          const recovery = session.closeFailure.recovery;
          const code = typeof session.closeFailure.code === 'string' ? session.closeFailure.code : '';
          const known = code !== '' && Object.prototype.hasOwnProperty.call(CONNECTION_ERROR_INFO, code);
          const copy = known ? connectionErrorInfo(t, code) : null;
          const title = recovery === 'recovery-failed'
            ? 'disconnectResumeFailedTitle'
            : (recovery === 'timeout' ? 'disconnectTimeoutTitle' : 'disconnectFailedTitle');
          const body = recovery === 'recovery-failed'
            ? 'disconnectResumeFailedBody'
            : (recovery === 'timeout' ? 'disconnectTimeoutBody' : 'disconnectFailedBody');
          const state = recovery === 'recovery-failed'
            ? 'recovery-failed'
            : (recovery === 'timeout' ? 'timeout' : 'resumed');
          // 已知 code 用 code 的标题/正文；重开流失败仍要说出来，否则「刷新没恢复」被吃掉。
          const note = copy !== null && recovery === 'recovery-failed'
            ? h('span', { className: 'dsl-presence-sub' }, t('disconnectResumeFailedTitle'))
            : null;
          return h('div', {
            className: 'dsl-presence dsl-presence-close-failed',
            role: 'alert',
            'data-dsl-close-failed': state,
            'data-dsl-close-failure-code': code === '' ? undefined : code,
            'data-dsl-close-failure-copy': copy === null ? 'fallback' : 'code',
            'data-dsl-session-id': session.id,
          },
            h('span', { className: 'dsl-dot dsl-dot-amber' }),
            h('div', { className: 'dsl-presence-main' },
              h('b', null, copy === null ? t(title) : copy.title),
              h('span', { className: 'dsl-presence-sub' }, copy === null ? t(body) : copy.body),
              note,
              code === '' ? null : h('code', null, code),
              h('button', {
                type: 'button',
                className: 'dsl-btn dsl-small',
                'data-dsl-action': 'retry-close',
                'data-dsl-session-id': session.id,
                onClick: () => { void logModel.closeSession(session.id); },
              }, t('retry')),
            ),
          );
        })()
        : null;
      // 冻结窗口对账决断不了时只说「可能有」，绝不编一个「已丢弃 N 行」出来。
      const frozenUnshownNode = session.frozenReconcile === 'unknown'
        ? h('div', {
          className: 'dsl-presence dsl-presence-frozen-unshown',
          role: 'status',
          'aria-live': 'polite',
          'data-dsl-frozen-unshown': session.id,
          'data-dsl-session-id': session.id,
        },
          h('span', { className: 'dsl-dot dsl-dot-gray' }),
          h('div', { className: 'dsl-presence-main' },
            h('b', null, t('frozenWindowUnknownTitle')),
            h('span', { className: 'dsl-presence-sub' }, t('frozenWindowUnknownBody')),
          ),
          streamRecoveryButton(),
        )
        : null;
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
        session.sendStatus === 'error'
          ? h('span', { className: 'dsl-error dsl-tc-status', role: 'alert' },
            session.sendError !== '' ? session.sendError : t('send'))
          : null,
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
      const terminalView = isTerminal
        ? h(SshTerminalView, { key: `terminal-${session.id}`, t, session, logModel })
        : null;
      return h('div', {
        className: classes.join(' '),
        key: session.id,
        'data-dsl-pane': session.id,
        'data-dsl-transport': isSsh ? 'ssh' : 'serial',
        'data-dsl-active': active ? 'true' : 'false',
        'data-dsl-hidden': hidden ? 'true' : undefined,
        style: hidden || order !== undefined
          ? {
            ...hidden
              ? { position: 'absolute', inset: 0, visibility: 'hidden', pointerEvents: 'none', zIndex: -1 }
              : {},
            ...order !== undefined ? { order } : {},
          }
          : undefined,
        'data-dsl-presence': session.offlineExpected ? session.state : (session.restoredAt !== null ? 'restored' : 'online'),
        onPointerDown,
      },
        presenceNode,
        closeFailureNode,
        frozenNode,
        frozenUnshownNode,
        errorNode,
        streamSilentNode,
        streamGapNode,
        streamLostNode,
        h('div', {
          className: 'dsl-pane-actions',
          'data-dsl-pane-actions': session.id,
          // 挂观察器并立刻按「单行是否装得下」决定换行；ref 返回的 cleanup 负责卸载时 disconnect。
          ref: watchPaneActionRow,
        },
          h('span', { className: 'dsl-pane-metric dsl-pane-metric-rate' },
            'RX ', h('b', null, formatRate(session.bytesPerSecond))),
          h('span', { className: 'dsl-pane-metric' },
            h('b', null, formatCount(session.lineCount)), ' ', t('rowsUnit')),
          // The xterm view follows output by itself and renders no hex, so both
          // toggles only make sense for the log-list panes. Rendering them on an SSH
          // pane would be a control that cannot do anything.
          isTerminal
            ? null
            : h('button', {
              type: 'button',
              className: 'dsl-autoscroll-toggle',
              title: t('autoScroll'),
              'aria-label': t('autoScroll'),
              'aria-pressed': session.autoScroll === false ? 'false' : 'true',
              'data-dsl-action': 'autoscroll',
              'data-dsl-session-id': session.id,
              onClick: () => logModel.toggleAutoScroll(session.id),
            }, t('autoScroll')),
          isTerminal
            ? null
            : h('button', {
              type: 'button',
              className: 'dsl-autoscroll-toggle',
              title: t('hexMode'),
              'aria-label': t('hexMode'),
              'aria-pressed': session.hexView === true ? 'true' : 'false',
              'data-dsl-action': 'hex-view',
              'data-dsl-session-id': session.id,
              onClick: () => logModel.toggleHexView(session.id),
            }, t('hexMode')),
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
          isTerminal
            ? null
            : h('div', { className: 'dsl-search dsl-pane-search' },
              SearchGlyph({ size: 14 }),
              h('input', {
                type: 'search',
                ref: element => { if (active && element) activeSearchInput = element; },
                value: session.search,
                placeholder: t('searchPlaceholder'),
                'aria-label': t('search'),
                'data-dsl-search': 'true',
                onChange: event => logModel.setSearch(event.target.value, session.id),
              }),
            ),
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
          // 三个动作按钮固定成一组：工具栏在极窄面板下换行时，它们要整组落到下一行。
          h('span', { className: 'dsl-pane-action-group' },
            actionButton('copy-log', `${t('copyVisible')} ${session.path}`, h(CopyGlyph, { size: 14 }), {
              onClick: () => {
                const copied = copyLogText(logModel.copyTimestampedText(session.id));
                logModel.setCopyStatus(copied ? 'copied' : 'failed', session.id);
              },
            }),
            actionButton(
              'pause',
              `${session.paused ? t('resume') : t('pause')} ${session.path}`,
              session.paused ? h(PlayGlyph, { size: 14 }) : h(PauseGlyph, { size: 14 }),
              { onClick: () => logModel.togglePause(session.id), pressed: session.paused },
            ),
            actionButton('clear', `${t('clear')} ${session.path}`, h(ClearGlyph, { size: 14 }), {
              onClick: () => logModel.clear(session.id),
            }),
          ),
        ),
        terminalView !== null
          ? terminalView
          : renderLogViewport({ t, logModel, session, emptyNode, children: cliNode, logRefs }),
        composerNode,
      );
    }
    // @client-src:end

    // @client-src:ui/sheets
    // The panel sheets: settings, filters, the terminal archive, and history.
    //
    // Every sheet is a pure render function over the snapshot it is given. They
    // never mutate the model directly; the handlers they build call it.

    /** 字节数 → 「1.5 KB / 2.0 MB」：提示里只给量级，不给一串数字。 */
    function formatByteSize(value) {
      const bytes = Number.isFinite(value) && value > 0 ? value : 0;
      if (bytes < 1024) return `${bytes} B`;
      if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
      if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
      return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
    }

    /** 保留天数的来源：user（用户设过）/ unset / invalid / unreadable。 */
    function retentionSourceOf(snapshot) {
      const source = snapshot?.logRetentionDaysSource;
      return source === 'user' || source === 'invalid' || source === 'unreadable' ? source : 'unset';
    }

    /** 「跟随 Host」那句话：N 一律来自 logs/settings，读不到就明说，不写死 3。 */
    function retentionFollowsHostText(t, source, hostSettings) {
      const days = hostSettings !== null && hostSettings !== undefined && Number.isInteger(hostSettings.retentionDays)
        ? hostSettings.retentionDays
        : null;
      if (source === 'invalid') {
        return days === null ? t('settingsLogRetentionInvalidUnknown') : t('settingsLogRetentionInvalid', { days });
      }
      if (source === 'unreadable') {
        return days === null ? t('settingsLogRetentionUnreadableUnknown') : t('settingsLogRetentionUnreadable', { days });
      }
      return days === null ? t('settingsLogRetentionUnsetUnknown') : t('settingsLogRetentionUnset', { days });
    }

    function renderSettingsSheet(t, snapshot, logModel) {
      if (snapshot.settingsOpen !== true) return null;
      // 没有快照草稿时（no-model）：保留天数按「未设置」渲染，绝不拿前端默认 3 冒充。
      const draft = snapshot.settingsDraft ?? { ...SETTINGS_DEFAULTS, logRetentionDays: null };
      const status = snapshot.settingsStatus ?? { type: 'idle', message: '' };
      const loadErrors = Array.isArray(snapshot.settingsLoadErrors) ? snapshot.settingsLoadErrors : [];
      const logArchiveSettings = snapshot.logArchiveSettings ?? null;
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
            renderGuardSection(t, snapshot, logModel),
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
              h('label', { htmlFor: 'dsl-settings-scope-level' }, t('settingsScopeLevel')),
              h('select', {
                id: 'dsl-settings-scope-level',
                className: 'dsl-select',
                value: draft.scopeLevel === 'global' || draft.scopeLevel === 'session' ? draft.scopeLevel : 'project',
                onChange: event => update({ scopeLevel: event.target.value }),
              },
                h('option', { value: 'global' }, t('settingsScopeGlobal')),
                h('option', { value: 'project' }, t('settingsScopeProject')),
                h('option', { value: 'session' }, t('settingsScopeSession')),
              ),
            ),
            h('div', { className: 'dsl-field' },
              h('label', { htmlFor: 'dsl-settings-send-mode' }, t('sendModeLabel')),
              h('select', {
                id: 'dsl-settings-send-mode',
                className: 'dsl-select',
                value: draft.sendMode === 'cli' ? 'cli' : 'composer',
                onChange: event => update({ sendMode: event.target.value }),
              },
                h('option', { value: 'composer' }, t('sendComposer')),
                h('option', { value: 'cli' }, t('sendCli')),
              ),
            ),
            h('div', { className: 'dsl-field' },
              h('label', { htmlFor: 'dsl-settings-parsed' }, t('parsedMode')),
              h('input', {
                id: 'dsl-settings-parsed',
                type: 'checkbox',
                checked: draft.defaultRawMode !== true,
                onChange: event => update({ defaultRawMode: !event.target.checked }),
              }),
            ),
            h('div', { className: 'dsl-field' },
              h('label', { htmlFor: 'dsl-settings-timestamps' }, t('timestamps')),
              h('input', {
                id: 'dsl-settings-timestamps',
                type: 'checkbox',
                checked: draft.showTimestamps === true,
                onChange: event => update({ showTimestamps: event.target.checked }),
              }),
            ),
            h('div', { className: 'dsl-field' },
              h('label', { htmlFor: 'dsl-settings-level' }, t('level')),
              h('input', {
                id: 'dsl-settings-level',
                type: 'checkbox',
                checked: draft.showLevel === true,
                onChange: event => update({ showLevel: event.target.checked }),
              }),
            ),
            h('div', { className: 'dsl-field' },
              h('label', { htmlFor: 'dsl-settings-retention' }, t('settingsLogRetentionDays')),
              h('input', {
                id: 'dsl-settings-retention',
                className: 'dsl-input',
                type: 'number',
                min: 0,
                max: 36500,
                // 未设置就是空框（下面有「未设置」提示），不许显示成一个用户没设过的 3。
                value: draft.logRetentionDays === null || draft.logRetentionDays === undefined ? '' : draft.logRetentionDays,
                placeholder: t('settingsLogRetentionPlaceholder'),
                'data-dsl-log-retention': 'true',
                onChange: event => update({ logRetentionDays: event.target.value }),
              }),
            ),
            // 未设置 / 非法 / 读不到：都要说清「跟随 Host 生效值」，N 来自 logs/settings。
            retentionSourceOf(snapshot) === 'user'
              ? null
              : h('p', {
                className: 'dsl-field-hint',
                'data-dsl-log-retention-follows-host': 'true',
              }, retentionFollowsHostText(t, retentionSourceOf(snapshot), logArchiveSettings)),
            // 生效值只认 Host：读不到就写「读不到」，绝不显示前端默认值。
            h('p', { className: 'dsl-field-hint', 'data-dsl-log-retention-effective': 'true' },
              logArchiveSettings !== null && Number.isInteger(logArchiveSettings.retentionDays)
                ? t('settingsLogRetentionEffective', { days: logArchiveSettings.retentionDays })
                : t('settingsLogRetentionUnknown')),
            h('p', { className: 'dsl-field-hint' }, t('settingsLogRetentionNextOpen')),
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
        renderGuardCard(t, snapshot, logModel),
      );
    }

    const GUARD_CLASSES = ['A', 'B', 'C', 'custom'];

    function guardLabelKey(cls) {
      return cls === 'custom' ? 'guardClassCustom' : `guardClass${cls}`;
    }

    function guardTitleKey(cls) {
      return cls === 'custom' ? 'guardClassCustomTitle' : `guardClass${cls}Title`;
    }

    function renderGuardSection(t, snapshot, logModel) {
      const guard = snapshot.guard ?? {};
      const enabled = guard.enabled ?? {};
      return h('div', { className: 'dsl-guard' },
        h('div', { className: 'dsl-guard-title' }, t('guardHeading')),
        h('div', { className: 'dsl-guard-options' },
          GUARD_CLASSES.map((cls) => h('label', { className: 'dsl-guard-option', key: cls },
            h('button', {
              type: 'button',
              className: 'dsl-guard-link',
              'data-dsl-guard-open': cls,
              onClick: () => logModel.openGuardClass(cls),
            }, t(guardLabelKey(cls))),
            h('input', {
              type: 'checkbox',
              checked: enabled[cls] === true,
              'data-dsl-guard-class': cls,
              onChange: event => { void logModel.setGuardEnabled(cls, event.target.checked); },
            }),
          )),
        ),
      );
    }

    function renderGuardCard(t, snapshot, logModel) {
      const cls = snapshot.guardClass;
      if (cls === null || cls === undefined) return null;
      const guard = snapshot.guard ?? {};
      const counts = guard.counts ?? {};
      const close = () => logModel.closeGuardClass();
      const custom = Array.isArray(guard.custom) ? guard.custom : [];
      const rules = Array.isArray(guard.rules) ? guard.rules.filter((rule) => rule.class === cls) : [];
      const addCustom = () => {
        const input = typeof document === 'undefined' ? null : document.getElementById('dsl-guard-custom-input');
        const value = input !== null && typeof input === 'object' ? String(input.value ?? '') : '';
        void logModel.addGuardCustom(value).then(() => {
          if (input !== null && typeof input === 'object') input.value = '';
        });
      };
      return h('div', {
        className: 'dsl-scrim dsl-guard-scrim',
        onClick: (event) => {
          event.stopPropagation();
          close();
        },
        'data-dsl-guard-scrim': 'true',
      },
        h('div', {
          className: 'dsl-sheet dsl-guard-sheet',
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': t(guardTitleKey(cls)),
          onClick: event => event.stopPropagation(),
        },
          h('div', { className: 'dsl-sheet-head' },
            h('span', { className: 'dsl-sheet-title' }, t(guardTitleKey(cls))),
            h('span', { className: 'dsl-spacer' }),
            h('button', {
              type: 'button',
              className: 'dsl-icon-btn',
              title: t('guardClose'),
              'aria-label': t('guardClose'),
              onClick: close,
            }, h(CloseGlyph, { size: 13 })),
          ),
          cls === 'custom'
            ? h('div', { className: 'dsl-guard-body' },
              custom.length === 0
                ? h('p', { className: 'dsl-guard-empty' }, t('guardCustomEmpty'))
                : h('div', { className: 'dsl-guard-custom-list' },
                  custom.map((command) => h('div', { className: 'dsl-guard-custom-item', key: command },
                    h('code', { className: 'dsl-guard-rule' }, command),
                    h('span', { className: 'dsl-guard-count' }, String(counts[`custom:${command}`] ?? 0)),
                    h('button', {
                      type: 'button',
                      className: 'dsl-btn dsl-small',
                      onClick: () => { void logModel.removeGuardCustom(command); },
                    }, t('guardCustomRemove')),
                  )),
                ),
              h('div', { className: 'dsl-guard-custom-row' },
                h('input', {
                  id: 'dsl-guard-custom-input',
                  className: 'dsl-input',
                  placeholder: t('guardCustomHint'),
                  onKeyDown: (event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      addCustom();
                    }
                  },
                }),
                h('button', { type: 'button', className: 'dsl-btn dsl-small', onClick: addCustom }, t('guardCustomAdd')),
              ),
            )
            : h('div', { className: 'dsl-guard-body' },
              h('table', { className: 'dsl-guard-table' },
                h('thead', null,
                  h('tr', null,
                    h('th', null, t('guardRuleTitle')),
                    h('th', null, t('guardRuleUsage')),
                    h('th', { className: 'dsl-guard-count' }, t('guardRuleCount')),
                  ),
                ),
                h('tbody', null,
                  rules.map((rule) => h('tr', { key: rule.id },
                    h('td', null, h('code', { className: 'dsl-guard-rule' }, rule.title)),
                    h('td', null, rule.usage),
                    h('td', { className: 'dsl-guard-count' }, String(counts[rule.id] ?? 0)),
                  )),
                ),
              ),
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
    function plainAnsiText(value) {
      return parseAnsiSegments(value).map(segment => segment.text).join('');
    }

    function renderArchiveAnsiLines(archive, keyPrefix = 'archive') {
      const ansi = typeof archive?.ansi === 'string' ? archive.ansi.replace(/\r\n?/gu, '\n') : '';
      const sourceLines = ansi.split('\n');
      const pendingEvents = (Array.isArray(archive?.inputEvents) ? archive.inputEvents : [])
        .filter(event => event !== null && typeof event === 'object' && typeof event.text === 'string')
        .map(event => ({ ...event, text: event.text.replace(/[\r\n]+/gu, ' ').trim() }))
        .filter(event => event.text !== '');
      const actorsByLine = new Map();
      for (let index = 0; index < sourceLines.length; index += 1) {
        const plain = plainAnsiText(sourceLines[index]);
        const eventIndex = pendingEvents.findIndex(event => event.text !== ''
          && (plain.includes(event.text)
            || (event.text.length >= 16 && plain.includes(event.text.slice(0, 48)))
            || (event.text.split(/\s+/u)[0]?.length >= 3 && plain.includes(event.text.split(/\s+/u)[0]))));
        if (eventIndex >= 0) {
          actorsByLine.set(index, pendingEvents[eventIndex].actor);
          pendingEvents.splice(eventIndex, 1);
        }
      }
      return sourceLines.map((raw, index) => {
        const actor = actorsByLine.get(index) ?? null;
        const className = actor === 'agent'
          ? 'dsl-archive-line dsl-archive-line-agent'
          : (actor === 'human' ? 'dsl-archive-line dsl-archive-line-human' : 'dsl-archive-line');
        return h('div', { key: `${keyPrefix}-ansi-${index}`, className },
          raw === '' ? ' ' : renderAnsiText(raw, '', `${keyPrefix}-ansi-${index}`));
      });
    }

    function renderArchiveLines(archive, keyPrefix = 'archive') {
      const sourceLines = Array.isArray(archive?.lines) ? archive.lines : [];
      const inputEvents = Array.isArray(archive?.inputEvents) ? archive.inputEvents : [];
      const pendingEvents = inputEvents
        .filter(event => event !== null && typeof event === 'object' && typeof event.text === 'string')
        .map(event => ({ ...event }));
      const actorsByLine = new Map();
      for (let index = 0; index < sourceLines.length; index += 1) {
        const raw = typeof sourceLines[index] === 'string' ? sourceLines[index] : '';
        if (/^\[(?:AI|Human)\]/u.test(raw)) continue;
        const text = raw.replace(/\r/gu, '');
        const eventIndex = pendingEvents.findIndex(event => event.text !== ''
          && (text.includes(event.text) || text.includes(event.text.replace(/[\r\n]+/gu, ' '))));
        if (eventIndex >= 0) {
          actorsByLine.set(index, pendingEvents[eventIndex].actor);
          pendingEvents.splice(eventIndex, 1);
        }
      }
      return sourceLines.map((line, index) => {
        const raw = typeof line === 'string' ? line : String(line ?? '');
        const synthetic = /^\[(?:AI|Human)\]/u.test(raw);
        if (synthetic && actorsByLine.size > 0) return null;
        const text = raw
          .replace(/\r/gu, '')
          .replace(/^\[Human\]\s?/u, '[Human] ')
          .replace(/^\[AI\]\s?/u, '[AI] ');
        const actor = actorsByLine.get(index) ?? (synthetic ? (/^\[AI\]/u.test(text) ? 'agent' : 'human') : null);
        const className = actor === 'agent'
          ? 'dsl-archive-line dsl-archive-line-agent'
          : (actor === 'human' ? 'dsl-archive-line dsl-archive-line-human' : 'dsl-archive-line');
        const style = actor === 'agent' || actor === 'human'
          ? (() => {
            const colors = sshAttributionColors();
            return {
              background: actor === 'agent' ? colors.agentBg : colors.humanBg,
              color: actor === 'agent' ? colors.agentFg : colors.humanFg,
            };
          })()
          : undefined;
        return h('div', { key: `${keyPrefix}-${index}-${text.slice(0, 24)}`, className, style },
          text === '' ? ' ' : (text.includes('\x1b') ? renderAnsiText(text, '', `${keyPrefix}-${index}`) : text));
      }).filter(Boolean);
    }

    function SshTerminalArchiveView({ archive }) {
      if (typeof archive?.ansi === 'string' && archive.ansi.length > 0) {
        return h('div', { className: 'dsl-archive-lines dsl-archive-ansi-lines' },
          renderArchiveAnsiLines(archive, 'archive'));
      }
      return h('div', { className: 'dsl-archive-lines' }, renderArchiveLines(archive, 'archive'));
    }

    function renderArchiveSheet(t, snapshot, logModel) {
      const view = snapshot.archiveView;
      if (view === null || typeof view !== 'object' || view.open !== true) return null;
      const entry = view.entry ?? {};
      const archive = view.archive ?? null;
      const title = archive?.name || archive?.label || entry.name || entry.label || archive?.host || entry.host || t('sessionRecord');
      const close = () => logModel.closeHistoryRecord();
      return h('div', {
        className: 'dsl-scrim',
        onClick: close,
        'data-dsl-archive-scrim': 'true',
      },
        h('div', {
          className: 'dsl-sheet dsl-archive-sheet',
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': t('sessionRecord'),
          'data-dsl-archive': 'true',
          onClick: event => event.stopPropagation(),
        },
          h('div', { className: 'dsl-sheet-head' },
            h(HistoryGlyph, { size: 16 }),
            h('span', { className: 'dsl-sheet-title' }, `${t('sessionRecord')} · ${title}`),
            h('span', { className: 'dsl-spacer' }),
            h('button', {
              type: 'button',
              className: 'dsl-icon-btn',
              title: t('recordClose'),
              'aria-label': t('recordClose'),
              onClick: close,
            }, h(CloseGlyph, { size: 13 })),
          ),
          h('div', { className: 'dsl-archive-meta' },
            archive === null ? null : `${archive.user ?? ''}@${archive.host ?? ''}:${archive.port ?? ''}`,
            archive?.closedAt ? ` · ${new Date(archive.closedAt).toLocaleString()}` : '',
          ),
          h('div', { className: 'dsl-archive-body' },
            view.loading === true
              ? h('div', { className: 'dsl-archive-empty' }, '…')
              : (view.error !== null && view.error !== undefined
                ? h('div', { className: 'dsl-archive-empty' }, view.error || t('recordUnavailable'))
                : ((Array.isArray(archive?.lines) && archive.lines.length > 0)
                  || (typeof archive?.ansi === 'string' && archive.ansi.length > 0)
                  ? h(SshTerminalArchiveView, { archive, t })
                  : h('div', { className: 'dsl-archive-empty' }, t('recordEmpty')))),
          ),
          h('div', { className: 'dsl-sheet-actions' },
            h('span', { className: 'dsl-spacer' }),
            h('button', { type: 'button', className: 'dsl-btn', onClick: close }, t('recordClose')),
          ),
        ),
      );
    }

    function formatHistoryBadge(value) {
      if (!Number.isFinite(value)) return '';
      const date = new Date(value);
      const pad = number => String(number).padStart(2, '0');
      return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
    }

    /**
     * 落盘状态的一句话。
     *
     * 五种状态各说各的，**不许互相顶替**：
     * - `有文件`；
     * - `无文件`：目录在、但会话确实没产生内容；
     * - `已按保留期删除` / `已按容量淘汰` / `崩溃残留已清理`：台账记得原因；
     * - `无记录`：Host 里没有、台账里也没有——**如实说不知道**，不猜成上面任何一种。
     */
    function logStatusText(t, status) {
      if (status === null || status === undefined) return t('logStatusUnrecorded');
      if (status.state === 'archived') return t('logStatusArchived', { size: formatByteSize(status.bytes) });
      if (status.state === 'deleted') {
        const size = formatByteSize(status.bytes);
        if (status.reason === 'retention') return t('logStatusDeletedRetention', { size });
        if (status.reason === 'capacity') return t('logStatusDeletedCapacity', { size });
        if (status.reason === 'crash-residue' || status.reason === 'crash') return t('logStatusDeletedCrash', { size });
        // 台账里有这条、但原因记不清（旧台账/字段缺失）：只说删了，不编原因。
        return t('logStatusDeletedUnknown', { size });
      }
      if (status.state === 'none') return t('logStatusNone');
      return t('logStatusUnrecorded');
    }

    function logStatusClass(status) {
      if (status === null || status === undefined) return 'dsl-log-status dsl-log-status-unrecorded';
      if (status.state === 'archived') return 'dsl-log-status dsl-log-status-archived';
      if (status.state === 'deleted') return 'dsl-log-status dsl-log-status-deleted';
      if (status.state === 'none') return 'dsl-log-status dsl-log-status-none';
      return 'dsl-log-status dsl-log-status-unrecorded';
    }

    /**
     * 面板打开时那次清理的提示：一条汇总，失败也如实显示。
     *
     * 三种删除原因**分开列**：保留期到期 / 容量淘汰 / 崩溃残留清理。以前只报一个
     * `deleted` 总数，把崩溃残留也算成「过期删除」，那是错的。
     */
    function renderPruneNotice(t, browser) {
      const prune = browser.prune ?? null;
      if (browser.pruneRunning === true) {
        return h('p', { className: 'dsl-prune-notice', 'data-dsl-prune': 'running' }, t('pruneRunning'));
      }
      if (prune === null) return null;
      if (prune.ok !== true) {
        return h('p', {
          className: 'dsl-prune-notice dsl-sheet-error',
          'data-dsl-prune': 'failed',
        }, t('pruneFailed', { code: prune.code, message: prune.message }));
      }
      const parts = [];
      if (Number.isInteger(prune.expired) && prune.expired > 0) {
        parts.push(t('pruneReasonRetention', { count: prune.expired }));
      }
      if (prune.evicted > 0) parts.push(t('pruneReasonCapacity', { count: prune.evicted }));
      if (prune.crashed > 0) parts.push(t('pruneReasonCrash', { count: prune.crashed }));
      if (parts.length === 0) parts.push(t('pruneReasonNone'));
      // 界面下发的天数与 Host 实际用的天数不一致时要写清楚，否则「我设了 0 怎么还删了」
      // 没人解释得清。
      const days = Number.isInteger(prune.days) ? prune.days : null;
      const requested = Number.isInteger(prune.requestedDays) ? prune.requestedDays : null;
      const daysNote = days === null
        ? t('pruneDaysUnknown')
        // 0 / 负数 = 不按天删（仍受容量约束）：配置值不进句子，避免「按 -1 天保留」。
        : (days <= 0
          ? t('pruneDaysDisabled')
          : (requested === null
            // 没下发 days（未设置/读不到）：Host 用它自己的生效值，界面必须明说是哪个值，
            // 否则用户会以为「按前端默认 3 天」执行。
            ? t('pruneDaysUnset', { days })
            : (requested !== days
              ? t('pruneDaysMismatch', { requested, applied: days })
              : t('pruneDaysApplied', { days }))));
      return h('p', {
        className: 'dsl-prune-notice',
        'data-dsl-prune': 'done',
      }, t('pruneDone', {
        reasons: parts.join(t('pruneReasonSeparator')),
        size: formatByteSize(prune.freedBytes),
        daysNote,
      }));
    }

    /**
     * 一条会话在本项目磁盘上的每个目录（`~n` 各一行）。
     *
     * 同名会话重启一次就多一个目录，它们**是不同的一次记录**，必须分别显示、分别打开；
     * 只按 sessionId 合并会把旧的那份藏起来。
     */
    function renderLogStatusRows(t, rows, logModel) {
      if (!Array.isArray(rows) || rows.length === 0) return null;
      return h('div', { className: 'dsl-log-status-rows', 'data-dsl-log-rows': 'true' },
        rows.map((row) => {
          const canOpen = row.status.state === 'archived';
          return h('div', {
            key: row.directoryName,
            className: 'dsl-log-status-row',
            'data-dsl-log-row': row.directoryName,
            'data-dsl-log-state': row.status.state,
          },
            h('span', { className: logStatusClass(row.status), title: logStatusText(t, row.status) },
              logStatusText(t, row.status)),
            h('span', { className: 'dsl-log-status-dir' }, row.directoryName),
            h('span', { className: 'dsl-spacer' }),
            canOpen
              ? h('button', {
                type: 'button',
                className: 'dsl-btn dsl-small',
                'data-dsl-action': 'log-view-open',
                'data-dsl-log-dir': row.directoryName,
                onClick: () => { void logModel.openLogViewer({
                  sessionId: row.sessionId,
                  directoryName: row.directoryName,
                  title: row.directoryName,
                }); },
              }, t('logViewOpen'))
              : null,
          );
        }),
      );
    }

    function renderHistorySerialLog(entry, t, hex = false) {
      const lines = Array.isArray(entry.lines) ? entry.lines : [];
      if (lines.length === 0) return h('div', { className: 'dsl-history-empty' }, t('recordEmpty'));
      return h('div', { className: 'dsl-log dsl-history-log', 'data-dsl-history-log': 'true' },
        lines.map((line, index) => {
          const source = line.source === 'agent' || line.source === 'human' ? line.source : null;
          const classes = ['dsl-log-row'];
          if (source !== null) classes.push(`dsl-source-${source}`);
          const text = String(line.text ?? '')
            .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')
            .replace(/\[[0-9;?]*[A-Za-z]/g, '')
            .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
            .replace(/[\r\n]/g, ' ');
          return h('div', { key: `history-${index}`, className: classes.join(' ') },
            h('span', { className: 'dsl-log-time' }, formatHostTime(line.hostTime, t('timeUnavailable'))),
            h('span', {
              // Device output is the only line kind with no origin tint, so it takes
              // the green the live view uses for RX. Agent and human lines already
              // have their own colour and must not be repainted.
              className: hex
                ? 'dsl-log-hex'
                : (source === null ? 'dsl-log-msg dsl-log-msg-rx' : 'dsl-log-msg'),
            }, hex ? formatHexBytes(text) : text));
        }),
      );
    }

    function renderHistoryBrowser(t, snapshot, logModel) {
      const browser = snapshot.historyBrowser;
      if (browser === null || typeof browser !== 'object' || browser.open !== true) return null;
      const entries = Array.isArray(browser.entries) ? browser.entries : [];
      const selected = entries.find(entry => entry.key === browser.selectedKey) ?? null;
      const close = () => logModel.closeHistoryBrowser();
      const entryTitle = entry => entry.name || entry.label || entry.path || entry.host || entry.key;
      const entryMeta = entry => entry.transport === 'ssh'
        ? `${entry.user}@${entry.host}:${entry.port}`
        : entry.path;
      /** Short stamp for the badge, full local time on hover — used by the list and the detail head. */
      const entryStamp = entry => {
        const at = entry.archivedAt ?? entry.lastUsedAt;
        const full = entry.archivedAt !== null && entry.archivedAt !== undefined
          ? entry.archivedAt
          : (entry.lastUsedAt !== null && entry.lastUsedAt !== undefined ? entry.lastUsedAt : null);
        return {
          text: formatHistoryBadge(at),
          title: full === null ? '' : new Date(full).toLocaleString(),
        };
      };
      const transcript = selected === null
        ? ''
        : (Array.isArray(selected.lines) && selected.lines.length > 0
          ? selected.lines.map(line => line.text).join('\n')
          : '');
      const hexKeys = Array.isArray(browser.hexKeys) ? browser.hexKeys : [];
      const isHex = key => hexKeys.includes(key);
      const renderHistoryEntry = entry => h('div', {
        key: entry.key,
        className: `dsl-history-entry${entry.key === browser.selectedKey ? ' dsl-active' : ''}`,
        'data-dsl-history-entry': entry.key,
        onClick: () => logModel.selectHistoryEntry(entry.key),
      },
        h('div', { className: 'dsl-history-entry-main' },
          h('b', null, entryTitle(entry)),
          h('span', null, entryMeta(entry)),
          // 落盘状态直接挂在历史行上：每个目录一行，`~n` 不会被合并掉。
          renderLogStatusRows(t, logModel.archiveRowsFor?.(entry) ?? [], logModel),
        ),
        h('span', {
          className: 'dsl-history-badge',
          title: entryStamp(entry).title,
        }, entryStamp(entry).text),
        h('button', {
          type: 'button',
          className: 'dsl-icon-btn',
          title: t('deleteShort'),
          'aria-label': t('deleteShort'),
          'data-dsl-action': 'history-delete',
          onClick: event => {
            event.stopPropagation();
            logModel.deleteHistoryEntry(entry.key);
          },
        }, CloseGlyph({ size: 12 })),
      );
      const renderHistoryGroup = (label, list) => list.length === 0 ? null : h('div', {
        className: 'dsl-history-group',
        key: label,
        'data-dsl-history-group': label.toLowerCase(),
      },
        h('div', { className: 'dsl-history-group-head' }, label),
        list.map(renderHistoryEntry),
      );
      const isTerminalEntry = selected !== null && selected.transport === 'ssh' && selected.terminal === true;
      const rightPane = selected === null
        ? h('div', { className: 'dsl-history-empty' }, t('recordEmpty'))
        : isTerminalEntry
          ? (browser.loading === true
            ? h('div', { className: 'dsl-history-empty' }, '…')
            : (browser.archive !== null && browser.archive !== undefined
              ? h(SshTerminalArchiveView, { archive: browser.archive, t })
              : h('div', { className: 'dsl-history-empty' }, browser.error || t('recordEmpty'))))
          : (transcript !== ''
            ? renderHistorySerialLog(selected, t, isHex(selected.key))
            : h('div', { className: 'dsl-history-empty' }, t('recordEmpty')));
      return h('div', {
        className: 'dsl-scrim',
        onClick: close,
        'data-dsl-history-scrim': 'true',
      },
        h('div', {
          className: 'dsl-sheet dsl-history-sheet',
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': t('historyHeading'),
          onClick: event => event.stopPropagation(),
        },
          h('div', { className: 'dsl-sheet-head' },
            h(HistoryGlyph, { size: 16 }),
            h('span', { className: 'dsl-sheet-title' }, t('historyHeading')),
            h('span', { className: 'dsl-spacer' }),
            h('button', {
              type: 'button',
              className: 'dsl-icon-btn',
              title: t('recordClose'),
              'aria-label': t('recordClose'),
              onClick: close,
            }, h(CloseGlyph, { size: 13 })),
          ),
          // 面板打开时那次清理只留一条汇总（不刷屏）；失败如实显示错误。
          renderPruneNotice(t, browser),
          browser.logArchiveError === null || browser.logArchiveError === undefined
            ? null
            : h('p', { className: 'dsl-prune-notice dsl-sheet-error', 'data-dsl-log-index-error': 'true' },
              t('logStatusUnavailable', { message: browser.logArchiveError })),
          h('div', { className: 'dsl-history-layout' },
            h('div', { className: 'dsl-history-list' },
              entries.length === 0
                ? h('div', { className: 'dsl-history-empty' }, t('noArchivedSessions'))
                : [
                  renderHistoryGroup('COM', entries.filter(entry => entry.transport !== 'ssh')),
                  renderHistoryGroup('SSH', entries.filter(entry => entry.transport === 'ssh')),
                ],
            ),
            h('div', { className: 'dsl-history-detail' },
              h('div', { className: 'dsl-history-detail-head' },
                h('span', { className: 'dsl-history-detail-title' }, selected === null ? '' : entryTitle(selected)),
                h('span', { className: 'dsl-spacer' }),
                selected === null
                  ? null
                  : h('span', {
                    className: 'dsl-history-badge',
                    title: entryStamp(selected).title,
                  }, entryStamp(selected).text),
                selected === null || selected.transport === 'ssh'
                  ? null
                  : h('div', { className: 'dsl-switch-field' },
                    h('span', { className: 'dsl-switch-label' }, t('hexMode')),
                    h('button', {
                      type: 'button',
                      className: `dsl-switch${isHex(selected.key) ? ' dsl-switch-on' : ''}`,
                      role: 'switch',
                      'aria-checked': isHex(selected.key) ? 'true' : 'false',
                      title: t('hexMode'),
                      'aria-label': t('hexMode'),
                      'data-dsl-action': 'history-hex',
                      onClick: () => logModel.toggleHistoryHex(selected.key),
                    }, h('span', { className: 'dsl-switch-knob' })),
                  ),
              ),
              h('div', { className: 'dsl-history-viewport', 'data-dsl-history-content': 'true' }, rightPane),
            ),
          ),
          h('div', { className: 'dsl-sheet-actions' },
            h('span', { className: 'dsl-spacer' }),
            h('button', { type: 'button', className: 'dsl-btn', onClick: close }, t('recordClose')),
          ),
        ),
      );
    }

    /**
     * 只读查看器：分页拉 `logs/read`，按行号区间与来源过滤。
     *
     * 三条界面约束：
     * - 长行**不截断**（`nowrap` + 省略号，与实时日志同款），DOM 里始终是全文，拖选/
     *   Ctrl+A 复制拿到的就是原文；
     * - 行号与时间戳是两列，同一行的行号来自文件里的顺序，不随过滤重排；
     * - 滚动到底部才拉下一页，`eof` 之后不再请求——整份文件永远不在内存里。
     */
    function renderLogViewer(t, snapshot, logModel) {
      const view = snapshot.logViewer;
      if (view === null || typeof view !== 'object' || view.open !== true) return null;
      const target = view.target ?? {};
      const lines = Array.isArray(snapshot.logViewerLines) ? snapshot.logViewerLines : [];
      const range = view.lineRange ?? { from: 1, to: null };
      const close = () => logModel.closeLogViewer();
      const onScroll = (event) => {
        const element = event !== null && typeof event === 'object' ? event.currentTarget : null;
        if (element === null || typeof element !== 'object') return;
        const distance = element.scrollHeight - element.scrollTop - element.clientHeight;
        if (distance > 48) return;
        if (view.loading === true || view.eof === true) return;
        void logModel.loadMoreLogLines();
      };
      return h('div', {
        className: 'dsl-scrim',
        onClick: close,
        'data-dsl-log-viewer-scrim': 'true',
      },
        h('div', {
          className: 'dsl-sheet dsl-log-viewer-sheet',
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': t('logViewerHeading'),
          'data-dsl-log-viewer': target.directoryName ?? '',
          onClick: event => event.stopPropagation(),
        },
          h('div', { className: 'dsl-sheet-head' },
            h(HistoryGlyph, { size: 16 }),
            h('span', { className: 'dsl-sheet-title' }, `${t('logViewerHeading')} · ${target.title ?? ''}`),
            h('span', { className: 'dsl-spacer' }),
            h('span', { className: 'dsl-history-badge' },
              t('logViewerProgress', { pages: view.pagesLoaded, lines: lines.length })),
            h('button', {
              type: 'button',
              className: 'dsl-icon-btn',
              title: t('recordClose'),
              'aria-label': t('recordClose'),
              onClick: close,
            }, h(CloseGlyph, { size: 13 })),
          ),
          h('div', { className: 'dsl-log-viewer-filters' },
            h('div', { className: 'dsl-field' },
              h('label', { htmlFor: 'dsl-log-viewer-from' }, t('logViewerLineRange')),
              h('div', { className: 'dsl-log-viewer-range' },
                h('input', {
                  id: 'dsl-log-viewer-from',
                  className: 'dsl-input',
                  type: 'number',
                  min: 1,
                  value: range.from,
                  'data-dsl-log-range-from': 'true',
                  onChange: event => logModel.setLogLineRange(Number(event.target.value), range.to),
                }),
                h('span', { className: 'dsl-log-viewer-sep' }, '–'),
                h('input', {
                  id: 'dsl-log-viewer-to',
                  className: 'dsl-input',
                  type: 'number',
                  min: 1,
                  value: range.to ?? '',
                  'data-dsl-log-range-to': 'true',
                  onChange: event => logModel.setLogLineRange(range.from, Number(event.target.value)),
                }),
              ),
            ),
            h('div', { className: 'dsl-field' },
              h('label', { htmlFor: 'dsl-log-viewer-source' }, t('logViewerSource')),
              h('select', {
                id: 'dsl-log-viewer-source',
                className: 'dsl-select',
                value: view.sourceFilter ?? '',
                'data-dsl-log-source': 'true',
                onChange: event => logModel.setLogSourceFilter(event.target.value === '' ? null : event.target.value),
              },
                h('option', { value: '' }, t('logViewerSourceAll')),
                VIEWER_SOURCES.map(source => h('option', { key: source, value: source }, source.toUpperCase())),
              ),
            ),
          ),
          h('div', { className: 'dsl-log-viewer-meta' },
            view.settings !== null && view.settings !== undefined
              ? t('logViewerRetention', { days: view.settings.retentionDays })
              : t('logViewerRetentionUnknown'),
            view.badLines > 0 ? ` · ${t('logViewerBadLines', { count: view.badLines })}` : '',
          ),
          // 两条「覆盖范围」提示必须常驻可见，不许只写进控制台：让人以为滤了/看了整份
          // 文件，比不提供过滤更糟。
          view.filterActive === true
            ? h('p', {
              className: 'dsl-log-viewer-warning',
              'data-dsl-log-viewer-filter-scope': 'true',
            }, t('logViewerFilterScope', { lines: view.loadedLines }))
            : null,
          // 行数闸门与字节闸门共用这一条提示（同一个 key、同一句文案），`kept` 用真实
          // 驻留行数：字节闸门先触发时它小于 `residentLimit`，不拿上限冒充实际覆盖。
          view.coverageLimited === true
            ? h('p', {
              className: 'dsl-log-viewer-warning',
              'data-dsl-log-viewer-coverage': 'true',
            }, t('logViewerCoverageLimited', {
              kept: view.loadedLines,
              dropped: view.droppedOldest,
            }))
            : null,
          h('div', {
            className: 'dsl-log dsl-history-log dsl-log-viewer-body',
            'data-dsl-log-viewer-body': 'true',
            onScroll,
          },
            view.error !== null && view.error !== undefined
              ? h('div', { className: 'dsl-archive-empty dsl-sheet-error', 'data-dsl-log-viewer-error': 'true' }, view.error)
              : null,
            lines.length === 0
              ? h('div', { className: 'dsl-archive-empty' }, view.loading === true ? '…' : t('recordEmpty'))
              : lines.map(line => h('div', {
                key: `log-viewer-${line.index}`,
                className: `dsl-log-row dsl-log-row-source-${line.source}`,
                'data-dsl-line': line.index,
                'data-dsl-index': line.index,
                'data-dsl-source': line.source,
              },
                h('span', { className: 'dsl-log-index' }, String(line.index)),
                h('span', { className: 'dsl-log-time' }, formatHostTime(line.hostTime, t('timeUnavailable'))),
                h('span', { className: `dsl-log-dir dsl-${line.source}` }, line.source.toUpperCase()),
                // nowrap + 省略号：长行看得见被截（省略号），但 DOM 里是全文。
                h('span', { className: 'dsl-log-msg dsl-log-clip', 'data-dsl-msg': 'true' }, line.text),
              )),
          ),
          h('div', { className: 'dsl-sheet-actions' },
            h('button', {
              type: 'button',
              className: 'dsl-btn',
              'data-dsl-action': 'log-view-more',
              disabled: view.eof === true || view.loading === true,
              onClick: () => { void logModel.loadMoreLogLines(); },
            }, view.eof === true ? t('logViewerEof') : t('logViewerMore')),
            h('span', { className: 'dsl-spacer' }),
            h('button', { type: 'button', className: 'dsl-btn', onClick: close }, t('recordClose')),
          ),
        ),
      );
    }
    // @client-src:end

    // @client-src:ui/ui-state
    // Cross-view UI state that belongs to no model.
    //
    // `activeSearchInput` remembers the search box the panel last rendered so the
    // terminal pane can restore focus after a re-render. It is intentionally a
    // plain binding rather than a store: only two views touch it.

    let activeSearchInput = null;
    // @client-src:end

    // @client-src:ui/cards
    // The session cards and the small switches above them.
    //
    // Cards are pure renders over `snapshot` plus the model they are handed; the
    // drag handlers close over the model but never hold state of their own.

    function renderLayoutSwitch(t, snapshot, logModel) {
      return h('span', { className: 'dsl-layout-switch', role: 'group', 'aria-label': t('layoutLabel') },
        ['single', 'split-v', 'split-h'].map(layout => h('button', {
          type: 'button',
          className: `dsl-icon-btn${snapshot.layout === layout ? ' dsl-on' : ''}`,
          title: t(layout === 'single' ? 'layoutSingle' : (layout === 'split-v' ? 'layoutSplitV' : 'layoutSplitH')),
          'aria-label': t(layout === 'single' ? 'layoutSingle' : (layout === 'split-v' ? 'layoutSplitV' : 'layoutSplitH')),
          'aria-pressed': snapshot.layout === layout ? 'true' : 'false',
          'data-dsl-layout': layout,
          onClick: () => logModel.setLayout(layout),
        }, LayoutGlyph({ mode: layout, size: 15 }))),
      );
    }

    function renderAppbar(t, snapshot, logModel) {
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
        h('span', { className: 'dsl-appbar-spacer' }),
        h('div', { className: 'dsl-appbar-controls' },
          renderLayoutSwitch(t, snapshot, logModel),
        ),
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

    function renderSshSessionCard(t, logModel, card, canDrag = true) {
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
          ? t(card.streamFrozen === true ? 'disconnectingFrozen' : 'disconnecting')
          : (online ? t('disconnect') : t('sshConnect')));
      const connectAction = online ? 'ssh-disconnect' : 'ssh-connect';
      const fallbackLabel = card.label || (card.user !== '' || card.host !== ''
        ? `${card.user}@${card.host}`
        : t('sshSessionFallback'));
      const subtitle = draft
        ? t('sshLoginHeading')
        : `${t('sshPort')} ${card.port}`;
      const authMode = draft && SSH_AUTH_MODES.includes(card.authMode) ? card.authMode : 'legacy';
      const keyStatusLabel = card.keyStatus === undefined || card.keyStatus === ''
        ? ''
        : t(sshKeyStatusLabelKey(card.keyStatus));
      const keyStatusClass = card.keyStatus === 'needs-reauthorization'
        ? 'dsl-key-status-warn'
        : (card.keyStatus === 'external' ? 'dsl-key-status-external' : 'dsl-key-status-managed');
      const hostKeyNoticeNode = card.hostKeyNotice === null || card.hostKeyNotice === undefined
        ? null
        : h('div', {
          className: 'dsl-ssh-hostkey-notice',
          role: 'status',
          'data-dsl-host-key-notice': 'true',
        },
          h('b', null, t('sshHostKeyChanged')),
          h('div', { className: 'dsl-ssh-hostkey-values' },
            h('span', null, `${t('sshHostKeyOld')}: `, h('code', null, card.hostKeyNotice.oldFingerprint)),
            h('span', null, `${t('sshHostKeyNew')}: `, h('code', null, card.hostKeyNotice.newFingerprint)),
          ),
        );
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
      const draftSelect = (name, label, value, choices, onChange) => h('div', { className: 'dsl-field' },
        h('label', { htmlFor: `${idBase}-ssh-${name}` }, label),
        h('select', {
          id: `${idBase}-ssh-${name}`,
          className: 'dsl-input',
          value,
          disabled: connecting,
          'data-dsl-ssh-field': name,
          onChange,
        }, choices.map(choice => h('option', { key: choice.value, value: choice.value }, choice.label))),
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
        const profileChoices = [
          { value: '', label: t('sshProfileNew') },
          ...(Array.isArray(card.sshProfiles) ? card.sshProfiles : []).map(profile => ({
            value: profile.id,
            label: `${profile.alias} · ${t(sshKeyStatusLabelKey(profile.keyStatus))}`,
          })),
        ];
        body = h('div', {
          className: 'dsl-session-body dsl-ssh-body dsl-ssh-draft-body',
          id: `${idBase}-body`,
          'data-dsl-ssh-form': 'true',
        },
          draftSelect('authMode', t('sshAuthMode'), authMode, [
            { value: 'managed', label: t('sshAuthManaged') },
            { value: 'external', label: t('sshAuthExternal') },
            { value: 'legacy', label: t('sshAuthLegacy') },
          ], event => logModel.updateSshForm({ authMode: event.target.value, profileId: '' })),
          draftSelect('profileId', t('sshProfile'), card.profileId ?? '', profileChoices,
            event => logModel.selectSshProfile(event.target.value)),
          draftField('name', t('sessionName'), 'text', t('sessionNamePlaceholder')),
          draftField('host', t('sshHost'), 'text', t('sshHost')),
          draftField('user', t('sshUser'), 'text', t('sshUser')),
          draftField('port', t('sshPort'), 'number', String(SSH_DEFAULT_PORT), {
            min: SSH_PORT_MIN,
            max: SSH_PORT_MAX,
            inputMode: 'numeric',
          }),
          authMode === 'managed' ? null
            : draftField('identityFile', t('sshIdentityFileOptional'), 'text', t('sshIdentityPlaceholder')),
          draftField(
            'password',
            authMode === 'managed' ? t('sshPasswordOnce') : t('sshPasswordOptional'),
            'password',
            authMode === 'managed' ? t('sshPasswordOncePlaceholder') : t('sshPasswordPlaceholder'),
          ),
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
          card.profileId ? actualField('profileId', t('sshProfile'), card.profileId) : null,
          card.keyStatus === 'managed' || card.keyStatus === 'needs-reauthorization'
            ? actualField('keyStatus', t('sshAuthMode'), keyStatusLabel)
            : actualField('identityFile', t('sshIdentityFile'), card.identityFile || t('sshNoIdentity')),
          hostKeyNoticeNode,
          errorNode,
          card.keyStatus === 'needs-reauthorization' ? h('div', { className: 'dsl-ssh-repair-hint' },
            t('sshRepairNeeded'),
          ) : null,
          card.keyStatus === 'needs-reauthorization' ? h('button', {
            type: 'button',
            className: 'dsl-btn',
            'data-dsl-action': 'ssh-repair',
            'data-dsl-profile-id': card.profileId,
            onClick: () => {
              logModel.openSshLogin();
              logModel.selectSshProfile(card.profileId);
            },
          }, t('sshReinstallKey')) : null,
          h('button', {
            type: 'button',
            className: online ? 'dsl-btn' : 'dsl-btn dsl-primary',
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
        'data-dsl-origin': card.origin ?? 'unknown',
        'data-dsl-dsh-session-id': card.dshSessionId || undefined,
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
          onClick: () => {
            if (reorderClickSuppressed) return;
            logModel.toggleSession(card.cardId);
          },
        },
          canDrag ? h('span', {
            className: 'dsl-drag-handle',
            title: t('dragHandle'),
            'aria-label': t('dragHandle'),
            'data-dsl-drag-handle': 'true',
            onMouseDown: event => {
              event.preventDefault();
              event.stopPropagation();
              beginReorderDrag(event, card.sessionId ?? card.cardId, logModel);
            },
            onClick: event => event.stopPropagation(),
          }, '⠿') : null,
          h('span', {
            className: `dsl-dot ${dotClassForState(card.state)}`,
            title: stateLabel,
            'aria-label': stateLabel,
          }),
          h('span', { className: 'dsl-session-main' },
            h('b', null, fallbackLabel),
            h('span', null, subtitle),
          ),
          h('span', { className: 'dsl-session-aside' },
            card.hostKeyNotice === null || card.hostKeyNotice === undefined ? null : h('span', {
              className: 'dsl-ssh-hostkey-dot',
              title: t('sshHostKeyChanged'),
              'aria-label': t('sshHostKeyChanged'),
              'data-dsl-hostkey-warn': 'true',
            }, '!'),
            keyStatusLabel === '' ? null : h('span', {
              className: `dsl-key-status ${keyStatusClass}`,
              'data-dsl-key-status': card.keyStatus,
            }, keyStatusLabel),
            h('span', {
              className: `dsl-origin-badge dsl-origin-${card.origin ?? 'unknown'}`,
              title: originTitle(t, card.origin, card.dshSessionId),
            }, originLabel(t, card.origin)),
            card.state === 'connected' ? null : h('span', { className: tagClassForState(card.state) }, stateLabel),
            ChevronGlyph(),
          ),
        ),
        body,
      );
    }

    function renderNewSessionCard(t, logModel, card, portSnapshot) {
      const stage = card.stage === 'com' ? 'com' : 'choose';
      const ports = Array.isArray(portSnapshot.ports) ? portSnapshot.ports : [];
      const selectValue = card.path || '';
      const presencePolicy = normalizePresencePolicy(card.presencePolicy) ?? DEFAULT_PRESENCE_POLICY;
      const errorInfo = card.error === null || card.error === undefined
        ? null
        : connectionErrorInfo(t, card.error.code);
      const update = patch => logModel.updateNewSessionDraft(patch);
      const baudRates = BAUD_RATES.includes(card.baudRate)
        ? BAUD_RATES
        : [card.baudRate, ...BAUD_RATES];
      const errorNode = errorInfo === null ? null : h('div', { className: 'dsl-error', role: 'alert' },
        h('b', null, errorInfo.title),
        h('span', null, ` ${errorInfo.body}`),
        h('code', null, ` ${card.error.code}${card.error.message ? ` · ${card.error.message}` : ''}`),
      );
      let body;
      if (stage === 'choose') {
        body = h('div', { className: 'dsl-session-body dsl-new-session-body' },
          h('div', { className: 'dsl-new-session-choices' },
            h('button', {
              type: 'button',
              className: 'dsl-new-session-choice',
              'data-dsl-action': 'new-session-com',
              onClick: () => logModel.chooseNewSessionKind('com'),
            },
              h('span', { className: 'dsl-new-session-choice-icon' }, TerminalGlyph({ size: 18 })),
              h('b', null, t('newSessionCom')),
            ),
            h('button', {
              type: 'button',
              className: 'dsl-new-session-choice',
              'data-dsl-action': 'new-session-ssh',
              onClick: () => logModel.chooseNewSessionKind('ssh'),
            },
              h('span', { className: 'dsl-new-session-choice-icon' }, SerialLogIcon({ size: 18 })),
              h('b', null, t('newSessionSsh')),
            ),
          ),
          h('div', { className: 'dsl-new-session-actions' },
            h('button', {
              type: 'button',
              className: 'dsl-btn',
              'data-dsl-action': 'new-session-cancel',
              onClick: () => logModel.closeNewSession(),
            }, t('sshCancel')),
          ),
        );
      } else {
        body = h('div', { className: 'dsl-session-body dsl-new-session-body' },
          h('div', { className: 'dsl-field' },
            h('label', { htmlFor: 'dsl-new-session-port' }, t('portLabel')),
            h('select', {
              id: 'dsl-new-session-port',
              className: 'dsl-select',
              value: selectValue,
              'data-dsl-new-port-select': 'true',
              onChange: event => logModel.selectNewSessionPort(event.target.value),
            },
              h('option', { value: '' }, t('newSessionPortPlaceholder')),
              ports.map(port => h('option', { value: port.path, key: port.path }, `${port.path} · ${port.name || port.path}`)),
            ),
          ),
          h('div', { className: 'dsl-field' },
            h('label', { htmlFor: 'dsl-new-session-presence' }, t('presencePolicy')),
            h('select', {
              id: 'dsl-new-session-presence',
              className: 'dsl-select',
              value: presencePolicy,
              'data-dsl-new-presence': 'true',
              onChange: event => update({ presencePolicy: event.target.value }),
            },
              h('option', { value: 'strict' }, t('presenceStrict')),
              h('option', { value: 'intermittent' }, t('presenceIntermittent')),
            ),
          ),
          h('div', { className: 'dsl-field' },
            h('label', { htmlFor: 'dsl-new-session-baud' }, t('baudRate')),
            h('select', {
              id: 'dsl-new-session-baud',
              className: 'dsl-select',
              value: card.baudRate,
              onChange: event => update({ baudRate: Number(event.target.value) }),
            }, baudRates.map(rate => h('option', { value: rate, key: rate }, String(rate)))),
          ),
          errorNode,
          h('div', { className: 'dsl-new-session-actions' },
            h('button', {
              type: 'button',
              className: 'dsl-btn',
              'data-dsl-action': 'new-session-back',
              onClick: () => logModel.chooseNewSessionKind('back'),
            }, t('newSessionBack')),
            h('button', {
              type: 'button',
              className: 'dsl-btn dsl-primary',
              disabled: card.state === 'connecting',
              'data-dsl-action': 'new-session-create',
              onClick: () => { void logModel.submitNewSession(); },
            }, card.state === 'connecting' ? t('connecting') : t('newSessionCreate')),
          ),
        );
      }
      return h('div', {
        className: `dsl-session dsl-new-session${card.active ? ' dsl-active-session' : ''}`,
        'data-dsl-card': card.cardId,
        'data-dsl-new-session': card.stage,
      },
        h('div', { className: 'dsl-session-summary dsl-new-session-summary' },
          h('span', { className: 'dsl-dot dsl-dot-blue' }),
          h('span', { className: 'dsl-session-main' },
            h('b', null, t('newSession')),
          ),
        ),
        body,
      );
    }

    let reorderClickSuppressed = false;

    function truncateTabName(value) {
      const chars = Array.from(String(value ?? ''));
      return chars.length > 8 ? `${chars.slice(0, 8).join('')}…` : chars.join('');
    }

    function beginReorderDrag(event, sessionId, logModel) {
      if (typeof document === 'undefined') return;
      if (event === null || typeof event !== 'object') return;
      if (event.button !== undefined && event.button !== 0) return;
      const startElement = event.currentTarget;
      const element = startElement !== null && typeof startElement?.closest === 'function'
        ? (startElement.closest('[data-dsl-card], [data-dsl-tab]')
          ?? startElement.closest('[data-dsl-session-id]')
          ?? startElement.parentElement?.parentElement
          ?? startElement)
        : startElement;
      if (element === null || element === undefined || typeof element.classList?.add !== 'function') return;
      const rect = element.getBoundingClientRect();
      const startY = event.clientY ?? 0;
      const startX = event.clientX ?? 0;
      const horizontal = typeof element.hasAttribute === 'function' && element.hasAttribute('data-dsl-tab');
      const container = horizontal ? element.closest('.dsl-terminal-tabs') : element.closest('.dsl-session-list');
      const itemSelector = horizontal ? '[data-dsl-tab]' : '[data-dsl-card]';
      const order = Array.isArray(logModel.getSnapshot?.().tabs) ? logModel.getSnapshot().tabs : [];
      const items = (container === null ? [] : Array.from(container.querySelectorAll(itemSelector)))
        .filter(node => node.closest('.dsl-tab-picker') === null)
        .map(node => ({ node, id: node.getAttribute('data-dsl-session-id'), rect: node.getBoundingClientRect() }))
        .filter(item => typeof item.id === 'string' && item.id !== '' && order.includes(item.id));
      const draggedIndex = items.findIndex(item => item.node === element || item.id === sessionId);
      if (draggedIndex < 0) return;
      const others = items.filter((_, index) => index !== draggedIndex);
      const draggedSize = horizontal ? rect.width : rect.height;
      const containerRect = container === null ? null : container.getBoundingClientRect();
      const style = element.style;
      const previousStyle = {
        transform: style.transform,
        zIndex: style.zIndex,
        pointerEvents: style.pointerEvents,
        willChange: style.willChange,
        backgroundColor: style.getPropertyValue('background-color'),
        backgroundPriority: style.getPropertyPriority('background-color'),
      };
      style.zIndex = '10000';
      style.pointerEvents = 'none';
      style.willChange = 'transform';
      style.setProperty('background-color', isDshDarkTheme() ? '#1c1c1e' : '#ffffff', 'important');
      element.classList.add('dsl-dragging-card');
      const grabOffsetX = startX - rect.left;
      const grabOffsetY = startY - rect.top;
      // The element stays in flow for the whole drag, so its untransformed
      // position is the rect captured at drag start.
      const baseTop = rect.top;
      const baseLeft = rect.left;
      let slot = others.length;
      const applyShift = (item, shift) => {
        item.node.style.transition = 'transform 170ms ease';
        item.node.style.transform = horizontal ? `translateX(${shift}px)` : `translateY(${shift}px)`;
      };
      const onMove = (moveEvent) => {
        const pointerX = moveEvent.clientX;
        const pointerY = moveEvent.clientY;
        if (horizontal) {
          const min = containerRect === null ? -Infinity : containerRect.left;
          const max = containerRect === null ? Infinity : containerRect.right - rect.width;
          const desired = Math.min(max, Math.max(min, pointerX - grabOffsetX));
          style.transform = `translateX(${desired - baseLeft}px)`;
        } else {
          const min = containerRect === null ? -Infinity : containerRect.top;
          const max = containerRect === null ? Infinity : containerRect.bottom - rect.height;
          const desired = Math.min(max, Math.max(min, pointerY - grabOffsetY));
          style.transform = `translateY(${desired - baseTop}px)`;
        }
        const pointer = horizontal ? pointerX : pointerY;
        let nextSlot = others.length;
        for (let index = 0; index < others.length; index += 1) {
          const bounds = others[index].rect;
          const center = horizontal ? bounds.left + bounds.width / 2 : bounds.top + bounds.height / 2;
          if (pointer < center) { nextSlot = index; break; }
        }
        slot = nextSlot;
        others.forEach((item, position) => {
          const originalIndex = items.indexOf(item);
          let shift = 0;
          if (originalIndex > draggedIndex) {
            if (position < slot) shift = -draggedSize;
          } else if (position >= slot) {
            shift = draggedSize;
          }
          applyShift(item, shift);
        });
      };
      const onUp = () => {
        reorderClickSuppressed = true;
        for (const item of items) {
          item.node.style.transition = '';
          item.node.style.transform = '';
        }
        style.transform = previousStyle.transform;
        style.zIndex = previousStyle.zIndex;
        style.pointerEvents = previousStyle.pointerEvents;
        style.willChange = previousStyle.willChange;
        if (previousStyle.backgroundColor === '') style.removeProperty('background-color');
        else style.setProperty('background-color', previousStyle.backgroundColor, previousStyle.backgroundPriority);
        element.classList.remove('dsl-dragging-card');
        const target = others[slot] ?? null;
        if (target !== null) logModel.moveSessionBefore(sessionId, target.id);
        else if (others.length > 0) logModel.moveSessionAfter(sessionId, others[others.length - 1].id);
        setTimeout(() => { reorderClickSuppressed = false; }, 0);
        document.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerup', onUp);
      };
      document.addEventListener('pointermove', onMove);
      document.addEventListener('pointerup', onUp);
    }

    function renderSessionCard(t, snapshot, portSnapshot, logModel, card, canDrag = true) {
      if (card.transport === 'new') return renderNewSessionCard(t, logModel, card, portSnapshot);
      if (card.transport === 'ssh') return renderSshSessionCard(t, logModel, card, canDrag);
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
        else if (disconnecting) connectLabel = t(card.streamFrozen === true ? 'disconnectingFrozen' : 'disconnecting');
        else if (card.state === 'disconnected' || card.state === 'error') connectLabel = t('connect');
        else connectLabel = t('disconnect');
        if (card.state === 'disconnected' || card.state === 'error') {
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
      const presenceStatusNode = !sessionCard ? null : (() => {
        if (offlineState) {
          return h('div', {
            className: `dsl-presence-summary${card.state === 'ambiguous' ? ' dsl-presence-ambiguous' : ' dsl-presence-offline'}`,
            role: 'status',
            'data-dsl-presence-status': card.cardId,
          },
            h('b', null, card.state === 'ambiguous' ? t('stateAmbiguous') : t('stateWaitingDevice')),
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
        'data-dsl-origin': card.origin ?? 'unknown',
        'data-dsl-dsh-session-id': card.dshSessionId || undefined,
        'data-dsl-session-id': card.sessionId ?? card.cardId,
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
          onClick: () => {
            if (reorderClickSuppressed) return;
            logModel.toggleSession(card.cardId);
          },
        },
          canDrag ? h('span', {
            className: 'dsl-drag-handle',
            title: t('dragHandle'),
            'aria-label': t('dragHandle'),
            'data-dsl-drag-handle': 'true',
            onMouseDown: event => {
              event.preventDefault();
              event.stopPropagation();
              beginReorderDrag(event, card.sessionId ?? card.cardId, logModel);
            },
            onClick: event => event.stopPropagation(),
          }, '⠿') : null,
          h('span', {
            className: `dsl-dot ${dotClassForState(card.state)}`,
            title: stateLabel,
            'aria-label': stateLabel,
          }),
          h('span', { className: 'dsl-session-main' },
            h('b', null, card.path || t('sessionNameFallback')),
            h('span', null, subtitle),
          ),
          h('span', { className: 'dsl-session-aside' },
            h('span', {
              className: `dsl-origin-badge dsl-origin-${card.origin ?? 'unknown'}`,
              title: originTitle(t, card.origin, card.dshSessionId),
            }, originLabel(t, card.origin)),
            card.state === 'connected' ? null : h('span', { className: tagClassForState(card.state) }, stateLabel),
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

    function originLabel(t, origin) {
      return origin === 'ai' ? t('originAi') : (origin === 'human' ? t('originHuman') : t('originUnknown'));
    }

    function originTitle(t, origin, dshSessionId) {
      const label = origin === 'ai' ? t('originAiTitle') : (origin === 'human' ? t('originHumanTitle') : t('originUnknown'));
      return dshSessionId ? `${label} · DSH ${dshSessionId}` : label;
    }

    function deviceTitleForSerial(entry) {
      const path = entry.path || '';
      const name = entry.name || '';
      const stableId = entry.stableId || '';
      if (path !== '') return name !== '' && name !== path ? `${name} · ${path}` : path;
      const vidPid = /VID_([0-9A-F]{4})&PID_([0-9A-F]{4})/i.exec(stableId);
      if (vidPid !== null) return `USB ${vidPid[1].toUpperCase()}:${vidPid[2].toUpperCase()}`;
      if (name !== '') return name;
      return stableId || entry.label || '';
    }
    // @client-src:end

    // @client-src:ui/panel
    // The workbench shell: rail, tab strip, terminal area, and the panel component.
    //
    // `SerialLogPanel` is what the Host registers into the sidebar and the main
    // slot. It owns no data: everything comes from `props.model` and
    // `props.logModel`.

    /**
     * The session the main view is showing, from the client sessions store.
     *
     * `retainedBy.mainView` is how the shell marks the conversation on screen; the
     * workbench is a long-lived panel, so it has to read that instead of keeping
     * the session id it was injected with.
     */
    function selectActiveSessionId(state) {
      const byId = state !== null && typeof state === 'object'
        && state.byId !== null && typeof state.byId === 'object'
        ? state.byId
        : null;
      if (byId === null) return null;
      for (const session of Object.values(byId)) {
        if (session !== null && typeof session === 'object'
          && session.retainedBy !== null && typeof session.retainedBy === 'object'
          && session.retainedBy.mainView > 0) {
          return typeof session.id === 'string' && session.id !== '' ? session.id : null;
        }
      }
      return null;
    }

    function renderRail(t, snapshot, portSnapshot, logModel) {
      const cards = snapshot.sessionCards;
      const canDragCards = cards.every(card => card.expanded !== true);
      const reusableDevices = Array.isArray(snapshot.reusableDevices) ? snapshot.reusableDevices : [];
      const renderDeviceRow = (entry) => {
        const endpoint = entry.transport === 'ssh'
          ? `${entry.user}@${entry.host}:${entry.port}`
          : (entry.currentPath || entry.stableId);
        const deviceTitle = entry.transport === 'ssh'
          ? (entry.deviceLabel || endpoint)
          : deviceTitleForSerial(entry);
        const busy = entry.transport !== 'ssh' && entry.inUse === true;
        return h('div', {
          key: entry.key,
          className: 'dsl-reusable-item',
          'data-dsl-reusable-key': entry.key,
          'data-dsl-device-key': entry.key,
          'data-dsl-reusable-connected': busy ? 'true' : undefined,
        },
          h('span', { className: busy ? 'dsl-dot' : 'dsl-dot dsl-dot-gray' }),
          h('div', { className: 'dsl-reusable-main' },
            h('b', null, deviceTitle),
            h('span', null, entry.transport === 'ssh'
              ? (deviceTitle === endpoint ? 'SSH' : endpoint)
              : endpoint),
          ),
          h('div', { className: 'dsl-reusable-actions' },
            h('button', {
              type: 'button',
              className: 'dsl-btn dsl-small',
              'data-dsl-action': 'reusable-connect',
              disabled: busy,
              'aria-disabled': busy ? 'true' : undefined,
              onClick: () => {
                void logModel.startHistorySession(entry.key);
              },
            }, busy ? t('stateConnected') : t('connectDevice')),
            h('button', {
              type: 'button',
              className: 'dsl-btn dsl-small',
              'data-dsl-action': 'reusable-delete',
              onClick: () => { void logModel.deleteDeviceRecord(entry.key); },
            }, t('deleteShort')),
          ),
        );
      };
      const startSplitDrag = (event) => {
        if (event !== null && typeof event === 'object' && typeof event.preventDefault === 'function') {
          event.preventDefault();
        }
        const body = event !== null && typeof event === 'object' && event.currentTarget !== null && event.currentTarget !== undefined
          ? event.currentTarget.parentElement
          : null;
        if (body === null || typeof body.getBoundingClientRect !== 'function' || typeof document === 'undefined') return;
        const rect = body.getBoundingClientRect();
        const sessionsPane = typeof body.querySelector === 'function' ? body.querySelector('[data-dsl-pane="sessions"]') : null;
        const devicesPane = typeof body.querySelector === 'function' ? body.querySelector('[data-dsl-pane="devices"]') : null;
        if (sessionsPane === null || devicesPane === null) return;
        const move = (moveEvent) => {
          // ratio is measured from the top of the rail: the sessions pane is
          // the top pane, so dragging down must grow it and shrink devices.
          const ratio = Math.min(0.85, Math.max(0.15, (moveEvent.clientY - rect.top) / rect.height));
          sessionsPane.style.flexBasis = `${ratio * 100}%`;
          devicesPane.style.flexBasis = `${100 - ratio * 100}%`;
        };
        const up = () => {
          document.removeEventListener('mousemove', move);
          document.removeEventListener('mouseup', up);
        };
        document.addEventListener('mousemove', move);
        document.addEventListener('mouseup', up);
      };
      return h('aside', { className: 'dsl-rail', 'aria-label': t('sessionsHeading') },
        h('div', { className: 'dsl-rail-head' },
          h('span', { className: 'dsl-rail-title' }, t('sessionsHeading')),
          h('span', { className: 'dsl-rail-count' }, String(cards.filter(card => card.sessionId !== null).length)),
          h('span', { className: 'dsl-spacer' }),
          h('button', {
            type: 'button',
            className: 'dsl-tab-new dsl-history-button',
            title: t('historyHeading'),
            'aria-label': t('historyHeading'),
            'data-dsl-action': 'history-open',
            onClick: () => logModel.openHistoryBrowser(),
          }, h('span', null, t('historyShort'))),
          h('button', {
            type: 'button',
            className: 'dsl-tab-new dsl-new-session-entry',
            title: t('newSession'),
            'aria-label': t('newSession'),
            'data-dsl-action': 'new-session',
            onClick: () => logModel.newSession(),
          }, PlusGlyph({ size: 12 }), h('span', null, t('newSessionShort'))),
        ),
        h('div', { className: 'dsl-rail-body' },
          h('div', { className: 'dsl-rail-pane', 'data-dsl-pane': 'devices' },
            h('div', { className: 'dsl-rail-pane-head' },
              h('span', { className: 'dsl-rail-subtitle' }, t('reusableDevices')),
            ),
            h('div', { className: 'dsl-rail-scroll', 'data-dsl-scroll': 'devices' },
              reusableDevices.length === 0
                ? h('div', { className: 'dsl-history-empty' }, t('noDevices'))
                : h('div', { className: 'dsl-reusable-list' },
                  reusableDevices.map(renderDeviceRow),
                ),
            ),
          ),
          h('div', {
            className: 'dsl-rail-splitter',
            'data-dsl-splitter': 'true',
            title: t('resizeRail'),
            onMouseDown: startSplitDrag,
          }),
          h('div', { className: 'dsl-rail-pane', 'data-dsl-pane': 'sessions' },
            h('div', { className: 'dsl-rail-scroll', 'data-dsl-scroll': 'sessions' },
              cards.length === 0
                ? h('div', { className: 'dsl-rail-empty' },
                  h('button', {
                    type: 'button',
                    className: 'dsl-rail-empty-card',
                    'data-dsl-action': 'new-session-empty',
                    onClick: () => logModel.newSession(),
                  },
                    h('span', { className: 'dsl-rail-empty-plus' }, PlusGlyph({ size: 16 })),
                    h('span', { className: 'dsl-rail-empty-label' }, t('newSession')),
                  ),
                )
                : h('div', { className: 'dsl-session-list' },
                  cards.map(card => renderSessionCard(t, snapshot, portSnapshot, logModel, card, canDragCards)),
                ),
            ),
          ),
        ),
      );
    }

    function renderTabs(t, snapshot, logModel, tabScrollRef = null) {
      const sessions = snapshot.sessions;
      if (sessions.length === 0) return null;
      const tabs = snapshot.tabs
        .map(id => sessions.find(session => session.id === id) ?? null)
        .filter(session => session !== null);
      const activeId = snapshot.activeSessionId;
      const splitId = snapshot.layout === 'single' ? null : snapshot.splitSessionId;
      const tabName = session => session.transport === 'ssh'
        ? `${session.user}@${session.host}`
        : (session.path || session.name || kindLabel(t, session.kind));
      return h('div', { className: 'dsl-terminal-tabs', role: 'tablist', 'aria-label': t('title') },
        h('div', {
          className: 'dsl-tab-scroll',
          ref: node => {
            if (tabScrollRef !== null && tabScrollRef !== undefined) tabScrollRef.current = node;
          },
        },
          tabs.map(session => {
            const active = session.id === activeId;
            const split = session.id === splitId;
            const classes = ['dsl-term-tab'];
            if (active) classes.push('dsl-term-tab-active');
            if (split) classes.push('dsl-term-tab-split');
            const name = tabName(session);
            return h('div', {
              className: classes.join(' '),
              key: session.id,
              role: 'tab',
              tabIndex: active ? 0 : -1,
              'aria-selected': active ? 'true' : 'false',
              'data-dsl-tab': session.id,
              'data-dsl-session-id': session.id,
              'data-dsl-transport': session.transport,
              onClick: () => {
                logModel.activateSession(session.id);
              },
              onMouseDown: event => {
                if (event.button !== 0) return;
                if (event.target !== null && typeof event.target.closest === 'function'
                  && event.target.closest('.dsl-tab-close') !== null) return;
                const tab = event.currentTarget;
                const startX = event.clientX;
                const startY = event.clientY;
                const cleanup = () => {
                  document.removeEventListener('pointermove', onMove);
                  document.removeEventListener('pointerup', cleanup);
                };
                const onMove = moveEvent => {
                  if (Math.abs(moveEvent.clientX - startX) + Math.abs(moveEvent.clientY - startY) < 6) return;
                  cleanup();
                  beginReorderDrag({
                    currentTarget: tab,
                    button: 0,
                    clientX: startX,
                    clientY: startY,
                    preventDefault: () => {},
                    stopPropagation: () => {},
                  }, session.id, logModel);
                };
                document.addEventListener('pointermove', onMove);
                document.addEventListener('pointerup', cleanup);
              },
              onKeyDown: event => {
                if (event.target !== event.currentTarget) return;
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  logModel.activateSession(session.id);
                }
              },
            },
              h('span', { className: `dsl-dot ${dotClassForState(session.state)}` }),
              h('span', { className: 'dsl-tab-name', title: name }, truncateTabName(name)),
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
        ),
      );
    }

    function renderTerminalEmpty(t, snapshot, logModel) {
      return h('div', { className: 'dsl-terminal-empty' },
        h('div', { className: 'dsl-terminal-empty-art', 'aria-hidden': true }, TerminalGlyph({ size: 44 })),
        h('button', {
          type: 'button',
          className: 'dsl-terminal-empty-action',
          'data-dsl-action': 'new-session-empty-terminal',
          onClick: () => logModel.openNewSession(),
        },
          PlusGlyph({ size: 14 }),
          ' ',
          t('newSession'),
        ),
      );
    }

    function renderTerminal(t, snapshot, portSnapshot, logModel, focusSearch, refs, tabScrollRef) {
      const sessions = snapshot.panes
        .map(id => snapshot.sessions.find(session => session.id === id) ?? null)
        .filter(session => session !== null);
      // Every SSH terminal stays mounted in a stable DOM position so xterm
      // keeps its renderer and decorations when the tab set changes.
      const terminalSessions = snapshot.sessions.filter(session =>
        session.transport === 'ssh' && session.terminal === true);
      const visibleIds = new Set(sessions.map(session => session.id));
      const orderOf = new Map(snapshot.panes.map((id, index) => [id, index]));
      const paneProps = session => ({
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
        order: orderOf.get(session.id),
      });
      const paneNodes = [
        ...terminalSessions.map(session => renderTerminalPane({
          ...paneProps(session),
          hidden: !visibleIds.has(session.id),
        })),
        ...sessions
          .filter(session => !(session.transport === 'ssh' && session.terminal === true))
          .map(session => renderTerminalPane(paneProps(session))),
      ];
      return h('main', { className: 'dsl-terminal-card' },
        renderTabs(t, snapshot, logModel, tabScrollRef),
        sessions.length === 0
          ? renderTerminalEmpty(t, snapshot, logModel)
          : h('div', {
            className: 'dsl-split-area',
            'data-layout': snapshot.layout,
            'aria-label': t('title'),
          }, paneNodes),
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
      if (eventTargetIsTerminal(event.target)) return false;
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
        if (cardId === NEW_SESSION_CARD_ID) void logModel.submitNewSession();
        else if (cardId !== null) void logModel.toggleSessionConnection(cardId);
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
      // The workbench follows the conversation the main view is showing. The slot
      // gives every panel the sessions store as `useSessions`; a panel opened once
      // cannot keep the session id it was born with, or switching away and back
      // leaves it scoped to the conversation it last saw.
      const useSessionsProp = props && typeof props.useSessions === 'function' ? props.useSessions : null;
      const activeSessionId = useSessionsProp !== null
        ? useSessionsProp(selectActiveSessionId)
        : (props && typeof props.dshSessionId === 'string' && props.dshSessionId !== ''
          ? props.dshSessionId
          : null);
      useEffectSafe(() => {
        // Let the conversation switch paint before the workbench re-scopes itself.
        // Doing this in the effect body made the panel's list refresh compete with
        // the switch; a macrotask keeps the switch responsive.
        let cancelled = false;
        const timer = setTimeout(() => {
          if (!cancelled) logModel.setDshSessionId(activeSessionId);
        }, 0);
        return () => {
          cancelled = true;
          clearTimeout(timer);
        };
      }, [activeSessionId]);
      const useSync = typeof React.useSyncExternalStore === 'function'
        ? React.useSyncExternalStore
        : null;
      const portSnapshot = useSync !== null ? useSync(portModel.subscribe, portModel.getSnapshot) : portModel.getSnapshot();
      const logSnapshot = useSync !== null ? useSync(logModel.subscribe, logModel.getSnapshot) : logModel.getSnapshot();
      const logRefs = useRefSafe(null);
      const cliRefs = useRefSafe(null);
      const composerRefs = useRefSafe(null);
      const tabScrollRef = useRefSafe(null);
      const panelRootRef = useRefSafe(null);
      if (!(logRefs.current instanceof Map)) logRefs.current = new Map();
      if (!(cliRefs.current instanceof Map)) cliRefs.current = new Map();
      if (!(composerRefs.current instanceof Map)) composerRefs.current = new Map();
      // 贴住尾部：只有「跟随」成立时才把滚动条放到底。判据与渲染共用快照里的
      // `logFollowing`——渲染按它决定画尾部，这里按它贴尾，两处读同一个派生值，不会
      // 出现「按跟随画、却没人贴尾」的整屏空白（review B1）。
      // 用 layout effect：写 scrollTop 必须发生在 paint 之前，否则那一帧先按旧位置画。
      useLayoutEffectSafe(() => {
        for (const session of logSnapshot.sessions) {
          if (!session.logFollowing) continue;
          const element = logRefs.current.get(session.id);
          if (element !== null && element !== undefined) element.scrollTop = element.scrollHeight;
        }
        return undefined;
      }, [logSnapshot.sessions, logSnapshot.panes, logSnapshot.activeSessionId]);
      // 环形缓冲满时最老的行被裁掉：模型已经把滚动位置往回挪了 k 行，这里负责把它写回
      // DOM——浏览器不会因为内容变短就动滚动条，不写回来读者那一屏就会每帧上窜。token
      // 只在真裁掉行时变，平时一次都不写，不和用户自己的滚动抢。
      const trimTokens = useRefSafe(null);
      if (!(trimTokens.current instanceof Map)) trimTokens.current = new Map();
      useLayoutEffectSafe(() => {
        // 接线只有这一句：决策与写入都在 syncLogScrollWriteBacks 里（可单测）。
        syncLogScrollWriteBacks(logSnapshot.sessions, logRefs.current, trimTokens.current);
        return undefined;
      }, [logSnapshot.sessions, logSnapshot.panes, logSnapshot.activeSessionId]);
      // 视口高度只能靠观察器：拖分栏、拖窗口、收起侧栏都不产生 scroll 事件，只从
      // onScroll 取 clientHeight 的话，变高时底部一截没有节点（空白，review N3）。
      // 只建一个观察器；observe 幂等，pane 变化时把新挂载的日志区补进来。
      const logResizeObserver = useRefSafe(null);
      useEffectSafe(() => {
        const observer = observeLogResize(element => {
          const id = element !== null && element !== undefined && element.dataset !== undefined
            ? element.dataset.dslLogSession
            : null;
          if (typeof id !== 'string' || id === '') return;
          const height = Math.round(element.clientHeight);
          if (!(height > 0)) return;
          logModel.setLogViewport(id, { scrollTop: Math.round(element.scrollTop), height });
        });
        logResizeObserver.current = observer;
        if (observer !== null) {
          for (const element of logRefs.current.values()) observer.observe(element);
        }
        return () => {
          if (observer !== null) observer.disconnect();
          logResizeObserver.current = null;
        };
      }, []);
      useEffectSafe(() => {
        const observer = logResizeObserver.current;
        if (observer === null || observer === undefined) return undefined;
        for (const element of logRefs.current.values()) observer.observe(element);
        return undefined;
      }, [logSnapshot.panes, logSnapshot.layout]);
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
      useEffectSafe(() => {
        const node = tabScrollRef.current;
        if (node === null || node === undefined || typeof node.addEventListener !== 'function') return undefined;
        const onWheel = (event) => {
          if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
          if (node.scrollWidth <= node.clientWidth) return;
          node.scrollLeft += event.deltaY;
          event.preventDefault();
        };
        node.addEventListener('wheel', onWheel, { passive: false });
        return () => node.removeEventListener('wheel', onWheel);
      }, [logSnapshot.tabs]);
      // 动作栏的换行由「单行实际所需宽」决定：切语言包/切分栏/收起 rail 都会改文案或 pane 宽但不一定
      // 改 pane 宽度（改了宽度也行，但 ref 不会再触发），只有面板级 effect 能补量，所以放在每次渲染后。
      // 窗口 resize 与宿主拖侧栏不触发渲染，由行上的 ResizeObserver 兜（无 RO 的宿主只剩这条路径）。
      useEffectSafe(() => {
        syncPaneActionRows(panelRootRef.current);
      });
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
        ref: node => { panelRootRef.current = node; },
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
            }, tabScrollRef),
          ),
          renderSettingsSheet(t, logSnapshot, logModel),
          renderFilterSheet(t, logSnapshot, logModel),
          renderArchiveSheet(t, logSnapshot, logModel),
          renderHistoryBrowser(t, logSnapshot, logModel),
          renderLogViewer(t, logSnapshot, logModel),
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
    // @client-src:end

    return {
      inject: ['slots', 'locale', 'connection', 'sidebarRight', 'sidebarRightTabs'],
      SerialLogSettingsStore,
      SerialLogHistoryStore,
      SerialLogDeviceStore,
      SshTerminalModel,
      SshTerminalView,
      SshTerminalViewport,
      SshTerminalControls,
      createSshTerminalOptions,
      eventTargetIsTerminal,
      keyEventToBytes,
      parseEspLogLine,
      parseEspLog,
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'serial-log: locale dictionaries');
        const t = ctx.locale.bind(NS);
        const settingsStore = new SerialLogSettingsStore();
        const historyStore = new SerialLogHistoryStore();
        const deviceStore = new SerialLogDeviceStore();
        const portModel = new PortListModel(
          signal => ctx.connection.rpc.call('/api', 'serialLog/ports/list', {}, signal),
        );
        const logModel = new SerialLogModel({
          portModel,
          settingsStore,
          historyStore,
          deviceStore,
          listSessions: (request, signal) => ctx.connection.rpc.call('/api', 'serialLog/session/list', request, signal),
          getCurrentSession: signal => ctx.connection.rpc.call('/api', 'serialLog/session/current', {}, signal),
          openSession: (request, signal) => ctx.connection.rpc.call('/api', 'serialLog/session/open', request, signal),
          sshTerminalOpen: (request, signal) => ctx.connection.rpc.call('/api', 'serialLog/ssh/terminal/open', request, signal),
          sshProfilesList: (request, signal) => ctx.connection.rpc.call('/api', 'serialLog/ssh/profiles/list', request, signal),
  guardGet: (request, signal) => ctx.connection.rpc.call('/api', 'serialLog/ssh/guard/get', request, signal),
  guardSet: (request, signal) => ctx.connection.rpc.call('/api', 'serialLog/ssh/guard/set', request, signal),
          sshProfileUpdate: (request, signal) => ctx.connection.rpc.call('/api', 'serialLog/ssh/profiles/update', request, signal),
          sshProfileRepair: (request, signal) => ctx.connection.rpc.call('/api', 'serialLog/ssh/profiles/repair', request, signal),
          sshProfileRotate: (request, signal) => ctx.connection.rpc.call('/api', 'serialLog/ssh/profiles/rotate', request, signal),
          sshProfileDelete: (request, signal) => ctx.connection.rpc.call('/api', 'serialLog/ssh/profiles/delete', request, signal),
          terminalInput: (request, signal) => ctx.connection.rpc.call('/api', 'serialLog/ssh/terminal/input', request, signal),
          terminalResize: (request, signal) => ctx.connection.rpc.call('/api', 'serialLog/ssh/terminal/resize', request, signal),
          terminalActive: (request, signal) => ctx.connection.rpc.call('/api', 'serialLog/ssh/terminal/active', request, signal),
          terminalArchive: (request, signal) => ctx.connection.rpc.call('/api', 'serialLog/ssh/terminal/archive', request, signal),
          terminalArchiveNow: (request, signal) => ctx.connection.rpc.call('/api', 'serialLog/ssh/terminal/archive-now', request, signal),
          listLogSessions: (request, signal) => ctx.connection.rpc.call('/api', 'serialLog/logs/sessions', request, signal),
          pruneLogs: (request, signal) => ctx.connection.rpc.call('/api', 'serialLog/logs/prune', request, signal),
          readLogPage: (request, signal) => ctx.connection.rpc.call('/api', 'serialLog/logs/read', request, signal),
          logSettings: (request, signal) => ctx.connection.rpc.call('/api', 'serialLog/logs/settings', request, signal),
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

        // A tab that already exists keeps the title it was created with, so the
        // strip renders this component instead of the persisted string.
        const SerialLogTabTitle = ({ t: translate }) => h('span', null, translate('panel'));

        ctx.effect(() => ctx.sidebarRightTabs.register({
          id: TAB_ID,
          kind: KIND,
          title: () => t('panel'),
          keepMounted: true,
        }), 'serial-log: sidebar-right tab type');
        ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab.title', () => ctx.slots.register({
          name: 'sidebar.right.pane.tab.title',
          key: TAB_ID,
          locale: NS,
          inject: () => ({}),
        }, SerialLogTabTitle)), 'serial-log: sidebar-right tab title');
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
          inject: (sessionId) => ({ model: portModel, logModel, t, dshSessionId: sessionId }),
        }, SerialLogPanel)), 'serial-log: sidebar-right tab body');
        ctx.effect(() => ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({
          name: 'conversation.session.header.utilities',
          id: 'serial-log',
          order: 20,
          locale: NS,
          inject: () => ({ t }),
        }, HeaderButton)), 'serial-log: header button');
      },
    };
  },
});
