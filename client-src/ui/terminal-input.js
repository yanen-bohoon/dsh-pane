// Copy for the terminal input arbitration status bar.
//
// Turns the Host's `input` state (owner, waiting count, lease) and the
// input-event frames into the labels the status bar shows.
import { EMPTY_TERMINAL_VIEW_STORE } from '../model/ssh-terminal-viewport.js';
import { SearchGlyph } from './glyphs.js';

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
export function SshTerminalControls({ t, viewport = null, input = null, events = [], blocked = [], origin = 'unknown', onArchive = null }) {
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
