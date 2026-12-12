// The workbench shell: rail, tab strip, terminal area, and the panel component.
//
// `SerialLogPanel` is what the Host registers into the sidebar and the main
// slot. It owns no data: everything comes from `props.model` and
// `props.logModel`.
import { NEW_SESSION_CARD_ID } from '../lib/model-constants.js';
import { NO_MODEL, NO_WORKBENCH_MODEL } from '../lib/no-model.js';
import { PANEL_CSS } from '../lib/panel-css.js';
import { beginReorderDrag, deviceTitleForSerial, renderAppbar, renderSessionCard, truncateTabName } from './cards.js';
import { CloseGlyph, PlusGlyph, TerminalGlyph } from './glyphs.js';
import { connectionErrorInfo, copyLogText, dotClassForState, downloadLogText, eventTargetIsTerminal, kindLabel, observeLogResize, shortcutTargetIsEditable, syncLogScrollWriteBacks } from './log-view.js';
import { renderArchiveSheet, renderFilterSheet, renderHistoryBrowser, renderLogViewer, renderSettingsSheet } from './sheets.js';
import { renderTerminalPane, syncPaneActionRows } from './terminal-view.js';
import { activeSearchInput } from './ui-state.js';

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
