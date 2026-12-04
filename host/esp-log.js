export const ESP_LEVELS = Object.freeze(['I', 'W', 'E', 'D', 'V']);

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
export function normalizeLevel(value) {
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
export function parseEspLogLine(text) {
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
 * @returns {Array<ReturnType<typeof parseEspLogLine>>}
 */
export function parseEspLog(lines) {
  if (typeof lines === 'string') return [parseEspLogLine(lines)];
  if (!Array.isArray(lines)) return [];
  return lines.map((line) => {
    if (typeof line === 'string') return parseEspLogLine(line);
    const text = line !== null && typeof line === 'object' ? line.text : undefined;
    return parseEspLogLine(text);
  });
}
