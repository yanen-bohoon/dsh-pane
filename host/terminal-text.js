/**
 * Pure text helpers shared by the headless terminal screen and the AI tool.
 *
 * The terminal screen already stores cells, not escape sequences. These
 * helpers exist because:
 *  - a line transcript may still contain ANSI/OSC bytes (the legacy buffer is
 *    intentionally raw for round-tripping), so AI-facing results are cleaned
 *    here before they enter a model context;
 *  - every snapshot must stay bounded by both row count and character count,
 *    no matter which layer produced it.
 */

const DEFAULT_MAX_ROWS = 100;
const DEFAULT_MAX_CHARS = 12000;
const MAX_TITLE_CHARS = 512;

// OSC (terminated by BEL or ST), DCS/PM/APC, CSI, charset selection, and
// remaining two-byte ESC sequences. Order matters: OSC/DCS must run before the
// generic ESC sequence rule, otherwise their payload would be left behind.
const OSC_SEQUENCE = /\x1B\][^\x07\x1B]*(?:\x07|\x1B\\)/g;
const DCS_SEQUENCE = /\x1B[P^_][^\x1B]*(?:\x1B\\)/g;
const CSI_SEQUENCE = /\x1B\[[0-?]*[ -/]*[@-~]/g;
const SINGLE_BYTE_CSI_SEQUENCE = /\x9B[0-?]*[ -/]*[@-~]/g;
const CHARSET_SEQUENCE = /\x1B[()][0-9A-Za-z]/g;
const OTHER_ESCAPE_SEQUENCE = /\x1B[@-_]/g;
// C0 controls except TAB, plus DEL and C1 controls. Newlines are structural
// and are represented by array entries, never inside one line.
const CONTROL_CHARACTERS = /[\x00-\x08\x0B-\x1F\x7F-\x9F]/g;

/** Remove terminal control sequences from a string before exposing it to AI. */
export function sanitizeTerminalText(value) {
  if (typeof value !== 'string') return '';
  return value
    .replace(OSC_SEQUENCE, '')
    .replace(DCS_SEQUENCE, '')
    .replace(CSI_SEQUENCE, '')
    .replace(SINGLE_BYTE_CSI_SEQUENCE, '')
    .replace(CHARSET_SEQUENCE, '')
    .replace(OTHER_ESCAPE_SEQUENCE, '')
    .replace(CONTROL_CHARACTERS, '');
}

/** Sanitize and bound an OSC title so a hostile title cannot grow a snapshot. */
export function sanitizeTerminalTitle(value) {
  return sanitizeTerminalText(value).slice(0, MAX_TITLE_CHARS);
}

function positiveInteger(value, fallback) {
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

/**
 * Bound screen lines by row count and total character count.
 *
 * When a bound is hit the newest lines are kept, because the current prompt or
 * full-screen UI is at the bottom of a terminal. If one line alone exceeds the
 * character budget its tail is kept for the same reason. The returned
 * `totalLines` is the pre-bound line count so callers can report how much was
 * omitted.
 *
 * @param {unknown} lines
 * @param {{maxRows?: number, maxChars?: number}} [options]
 * @returns {{
 *   lines: string[],
 *   totalLines: number,
 *   truncatedRows: number,
 *   truncatedChars: boolean,
 *   truncated: boolean,
 * }}
 */
export function boundTerminalLines(lines, { maxRows, maxChars } = {}) {
  const rowLimit = positiveInteger(maxRows, DEFAULT_MAX_ROWS);
  const charLimit = positiveInteger(maxChars, DEFAULT_MAX_CHARS);
  const source = Array.isArray(lines)
    ? lines.map((line) => (typeof line === 'string' ? line : String(line ?? '')))
    : [];

  let selected = source;
  let truncatedRows = 0;
  if (selected.length > rowLimit) {
    truncatedRows = selected.length - rowLimit;
    selected = selected.slice(-rowLimit);
  }

  let truncatedChars = false;
  const measure = (entries) => entries.reduce((sum, line) => sum + line.length, 0)
    + Math.max(0, entries.length - 1);
  if (measure(selected) > charLimit) {
    truncatedChars = true;
    const kept = [];
    let used = 0;
    for (let index = selected.length - 1; index >= 0; index -= 1) {
      const line = selected[index];
      const separator = kept.length > 0 ? 1 : 0;
      const remaining = charLimit - used - separator;
      if (remaining <= 0) break;
      if (line.length <= remaining) {
        kept.unshift(line);
        used += line.length + separator;
        continue;
      }
      kept.unshift(line.slice(line.length - remaining));
      used = charLimit;
      break;
    }
    selected = kept;
  }

  return {
    lines: selected,
    totalLines: source.length,
    truncatedRows,
    truncatedChars,
    truncated: truncatedRows > 0 || truncatedChars,
  };
}

export { DEFAULT_MAX_ROWS, DEFAULT_MAX_CHARS, MAX_TITLE_CHARS };
