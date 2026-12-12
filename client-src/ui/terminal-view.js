// The SSH terminal pane: xterm.js host, raw-key fallback, and the pane chrome.
//
// `renderTerminalPane` is the entry point the workbench calls. The view owns
// no connection state: it renders the session the model already adopted and
// forwards input through `logModel`.
import { keyEventToBytes } from '../../host/terminal-keys.js';
import { errorMessage } from '../lib/settings-helpers.js';
import { XTERM_STYLESHEET_PATH } from '../lib/ssh-terminal-viewport-constants.js';
import { isDshDarkTheme } from '../lib/theme.js';
import { SshTerminalModel } from '../model/ssh-terminal-model.js';
import { SshTerminalViewport } from '../model/ssh-terminal-viewport.js';
import { ClearGlyph, CopyGlyph, FilterGlyph, PauseGlyph, PlayGlyph, RefreshGlyph, SearchGlyph } from './glyphs.js';
import { CONNECTION_ERROR_INFO } from '../lib/error-copy.js';
import { SSH_TERMINAL_CSS, connectionErrorInfo, copyLogText,
   copyStatusLabel, formatCount, formatRate, presenceStatusBits, renderLogViewport, sendErrorLabel } from './log-view.js';
import { SshTerminalControls } from './terminal-input.js';
import { createSshTerminalOptions, defaultLoadXterm, readSshTerminalTheme } from './terminal-runtime.js';
import { activeSearchInput } from './ui-state.js';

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

export function measurePaneActionRow(node) {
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
export function watchPaneActionRow(node) {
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

export function syncPaneActionRows(root) {
  if (root === null || root === undefined || typeof root.querySelectorAll !== 'function') return;
  for (const node of root.querySelectorAll('[data-dsl-pane-actions]')) watchPaneActionRow(node);
}

export function renderTerminalPane({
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
