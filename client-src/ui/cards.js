// The session cards and the small switches above them.
//
// Cards are pure renders over `snapshot` plus the model they are handed; the
// drag handlers close over the model but never hold state of their own.

import { BAUD_RATES, DEFAULT_PRESENCE_POLICY, SSH_AUTH_MODES, SSH_DEFAULT_PORT, SSH_PORT_MAX, SSH_PORT_MIN } from '../lib/model-constants.js';
import { ABSENCE_TIMEOUT_CHOICES_MS, normalizePresencePolicy, sshKeyStatusLabelKey } from '../lib/model-normalizers.js';
import { isDshDarkTheme } from '../lib/theme.js';
import { ChevronGlyph, LayoutGlyph, PanelChevronGlyph, RefreshGlyph, SendGlyph, SerialLogIcon, SettingsGlyph, TerminalGlyph } from './glyphs.js';
import { connectionErrorInfo, dotClassForState, formatPresenceDuration, kindLabel, presenceStatusBits, sanitizeId, tagClassForState, tagKeyForState } from './log-view.js';

function renderSendModeSwitch(t, snapshot, logModel) {
  return h('span', { className: 'dsl-send-mode', role: 'group', 'aria-label': t('sendModeLabel') },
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
  );
}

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

export function renderAppbar(t, snapshot, logModel) {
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
    h('span', { className: 'dsl-appbar-spacer' }),
    h('div', { className: 'dsl-appbar-controls' },
      renderSendModeSwitch(t, snapshot, logModel),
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
      ? t('disconnecting')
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

export function truncateTabName(value) {
  const chars = Array.from(String(value ?? ''));
  return chars.length > 8 ? `${chars.slice(0, 8).join('')}…` : chars.join('');
}

export function beginReorderDrag(event, sessionId, logModel) {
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

export function renderSessionCard(t, snapshot, portSnapshot, logModel, card, canDrag = true) {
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
    else if (disconnecting) connectLabel = t('disconnecting');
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

export function deviceTitleForSerial(entry) {
  const path = entry.path || '';
  const name = entry.name || '';
  const stableId = entry.stableId || '';
  if (path !== '') return name !== '' && name !== path ? `${name} · ${path}` : path;
  const vidPid = /VID_([0-9A-F]{4})&PID_([0-9A-F]{4})/i.exec(stableId);
  if (vidPid !== null) return `USB ${vidPid[1].toUpperCase()}:${vidPid[2].toUpperCase()}`;
  if (name !== '') return name;
  return stableId || entry.label || '';
}
