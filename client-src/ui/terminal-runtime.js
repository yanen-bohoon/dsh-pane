// xterm.js module loading, terminal theme derivation, and clipboard access.
//
// The only place that touches the vendored xterm modules and the browser
// clipboard. `SshTerminalView` receives `loadXterm` from here.

import { SSH_TERMINAL_SCROLLBACK } from '../lib/settings-constants.js';
import { XTERM_FIT_MODULE_PATH, XTERM_MODULE_PATH, XTERM_SEARCH_MODULE_PATH } from '../lib/ssh-terminal-viewport-constants.js';

let xtermModulePromise = null;

export function readSshTerminalTheme(element = null) {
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

export function createSshTerminalOptions(terminalTheme = null) {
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

export function defaultLoadXterm() {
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
