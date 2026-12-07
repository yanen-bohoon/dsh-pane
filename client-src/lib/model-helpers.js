import { splitFilterTerms, textValue } from './values.js';
import { normalizeLevel, parseEspLogLine, ESP_LEVELS } from '../../host/esp-log.js';
import { DEFAULT_SSH_TERMINAL_MODE, SSH_TERMINAL_MODES } from './settings-constants.js';
import { LINE_ENDINGS, MAX_LOG_LINES } from './model-constants.js';

export function isAsciiText(value) {
      const text = typeof value === 'string' ? value : String(value ?? '');
      for (let index = 0; index < text.length; index += 1) {
        if (text.charCodeAt(index) > 0x7F) return false;
      }
      return true;
    }

export function terminalRouteUnavailable(result) {
      if (result !== null && typeof result === 'object' && result.ok === true) return false;
      const code = result !== null && typeof result === 'object' && typeof result.error?.code === 'string'
        ? result.error.code
        : '';
      return /unknown|unsupported|not-impl|unavailable|no-route|method-not-found/i.test(code);
    }

export function normalizeSshTerminalMode(value) {
      return value === 'legacy' ? 'legacy' : DEFAULT_SSH_TERMINAL_MODE;
    }

export function normalizeApproval(value) {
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

/**
 * Canonical `source` marker for a log line (CONTEXT.md: 来源标记).
 * Unknown or missing values normalize to null so callers can fall back.
 */
export function normalizeSource(value) {
      if (value === 'flash' || value === 'agent' || value === 'human' || value === 'device') return value;
      if (value === 'user') return 'human';
      return null;
    }

export function normalizeLine(value) {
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

export function normalizeLines(value) {
      if (!Array.isArray(value)) return EMPTY_LINES;
      const lines = [];
      for (const line of value) {
        const normalized = normalizeLine(line);
        if (normalized) lines.push(normalized);
      }
      return Object.freeze(lines);
    }

export function capLines(lines) {
      if (lines.length <= MAX_LOG_LINES) return lines;
      return lines.slice(lines.length - MAX_LOG_LINES);
    }

export function hostTimeDate(value) {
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

export function formatHostTime(value, fallback) {
      const date = hostTimeDate(value);
      if (date === null || Number.isNaN(date.getTime())) return fallback;
      const pad = (number, length = 2) => String(number).padStart(length, '0');
      return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`;
    }

export function parseAnsiSegments(text) {
      const source = typeof text === 'string' ? text : String(text ?? '');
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

export function plainText(value) {
      if (typeof value !== 'string') return '';
      return parseAnsiSegments(value).map(segment => segment.text).join('');
    }

export function filterLogLines(lines, options = {}) {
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
