// The panel sheets: settings, filters, the terminal archive, and history.
//
// Every sheet is a pure render function over the snapshot it is given. They
// never mutate the model directly; the handlers they build call it.
import { formatHostTime, parseAnsiSegments } from '../lib/model-helpers.js';
import { SETTINGS_DEFAULTS } from '../lib/settings-constants.js';
import { sshAttributionColors } from '../model/ssh-terminal-viewport.js';
import { CloseGlyph, FilterGlyph, HistoryGlyph, SettingsGlyph } from './glyphs.js';
import { formatHexBytes, renderAnsiText } from './log-view.js';

export function renderSettingsSheet(t, snapshot, logModel) {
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

export function renderFilterSheet(t, snapshot, logModel) {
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

export function renderArchiveSheet(t, snapshot, logModel) {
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

export function renderHistoryBrowser(t, snapshot, logModel) {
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
