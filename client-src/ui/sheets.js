// The panel sheets: settings, filters, the terminal archive, and history.
//
// Every sheet is a pure render function over the snapshot it is given. They
// never mutate the model directly; the handlers they build call it.
import { formatHostTime, parseAnsiSegments } from '../lib/model-helpers.js';
import { SETTINGS_DEFAULTS } from '../lib/settings-constants.js';
import { VIEWER_SOURCES } from '../model/archive-viewer-model.js';
import { sshAttributionColors } from '../model/ssh-terminal-viewport.js';
import { CloseGlyph, FilterGlyph, HistoryGlyph, SettingsGlyph } from './glyphs.js';
import { formatHexBytes, renderAnsiText } from './log-view.js';

/** 字节数 → 「1.5 KB / 2.0 MB」：提示里只给量级，不给一串数字。 */
export function formatByteSize(value) {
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

export function renderSettingsSheet(t, snapshot, logModel) {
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
export function renderLogViewer(t, snapshot, logModel) {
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
