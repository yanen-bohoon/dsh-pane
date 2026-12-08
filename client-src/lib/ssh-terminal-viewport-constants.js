// Shared ssh terminal geometry/search constants.

export const SSH_TERMINAL_FIT_MIN_WIDTH = 40;
export const SSH_TERMINAL_FIT_MIN_HEIGHT = 32;
export const SSH_TERMINAL_FIT_DELAY_MS = 16;
export const SSH_TERMINAL_SEARCH_DECORATIONS = Object.freeze({
  matchBackground: '#7a6a2a',
  matchBorder: '#b8a04a',
  matchOverviewRuler: '#b8a04a',
  activeMatchBackground: '#d69e2e',
  activeMatchBorder: '#f6c453',
  activeMatchColorOverviewRuler: '#f6c453',
});

// Vendored xterm.js assets served by the Host (`host/xterm-assets.js`).

export const XTERM_MODULE_PATH = '/serialLog/vendor/xterm.mjs';
export const XTERM_FIT_MODULE_PATH = '/serialLog/vendor/addon-fit.mjs';
export const XTERM_SEARCH_MODULE_PATH = '/serialLog/vendor/addon-search.mjs';
export const XTERM_STYLESHEET_PATH = '/serialLog/vendor/xterm.css';
