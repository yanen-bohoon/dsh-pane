// Presentational SVG glyphs for the panel chrome.
//
// Pure render functions: no state, no model, no side effects. They read `h`
// from the `lib/ui-runtime` region, so they can live in a region themselves
// (docs/ARCHITECTURE.md: regions may read other regions).

export function SerialLogIcon({ size = 16, active = false } = {}) {
  return h('svg', {
    viewBox: '0 0 24 24',
    width: size,
    height: size,
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.5,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
    focusable: false,
    style: { display: 'block', flex: '0 0 auto', opacity: active ? 1 : 0.85 },
  },
    // dsh-pane: a pane of glass with a signal on one side and a human cursor
    // on the other. The plugin icon carries the fine scale marks; at tab size
    // they would only turn into noise.
    h('rect', { x: 2.6, y: 4.2, width: 18.8, height: 15.6, rx: 3.2, fill: 'none' }),
    h('path', { d: 'M4.8 14.6h1.8l1.1-2.7 1.6 4.6 1.4-3.3 1 1.4h1.6', fill: 'none' }),
    h('path', { d: 'M15.4 9.6v7.5l1.9-1.7 1.1 2.4 1.4-.6-1.1-2.4h2.3z', fill: 'currentColor', stroke: 'none' }),
  );
}

function WarningGlyph() {
  return h('svg', {
    viewBox: '0 0 16 16',
    width: 15,
    height: 15,
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.5,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
    focusable: false,
    className: 'dsl-note-glyph',
  },
    h('path', { d: 'M8 2.2 14 13H2L8 2.2Z' }),
    h('path', { d: 'M8 6v3.2' }),
    h('circle', { cx: 8, cy: 11.2, r: 0.7, fill: 'currentColor', stroke: 'none' }),
  );
}

function ToolGlyph({ size = 15, children, viewBox = '0 0 24 24' } = {}, fallbackChildren) {
  return h('svg', {
    viewBox,
    width: size,
    height: size,
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
    focusable: false,
    style: { display: 'block', flex: '0 0 auto' },
  }, children ?? fallbackChildren);
}

export function SearchGlyph({ size = 15 } = {}) {
  return ToolGlyph({ size }, [
    h('circle', { cx: 10.5, cy: 10.5, r: 5.75, key: 'circle' }),
    h('path', { d: 'm15 15 4.2 4.2', key: 'line' }),
  ]);
}

export function PauseGlyph({ size = 15 } = {}) {
  return ToolGlyph({ size }, [
    h('rect', { x: 6.5, y: 5, width: 3, height: 14, rx: 1, key: 'left' }),
    h('rect', { x: 14.5, y: 5, width: 3, height: 14, rx: 1, key: 'right' }),
  ]);
}

export function PlayGlyph({ size = 15 } = {}) {
  return ToolGlyph({ size }, [h('path', { d: 'm8 5 10 7-10 7V5Z', key: 'play' })]);
}

export function ClearGlyph({ size = 15 } = {}) {
  return ToolGlyph({ size }, [
    h('path', { d: 'M5 7h14M9 7V5.5h6V7m-8 0 .8 12h8.4L17 7', key: 'body' }),
    h('path', { d: 'M10 10.5v5M14 10.5v5', key: 'lines' }),
  ]);
}

function SaveGlyph({ size = 15 } = {}) {
  return ToolGlyph({ size }, [
    h('path', { d: 'M5 4h11l3 3v13H5V4Z', key: 'outline' }),
    h('path', { d: 'M8 4v6h8V4M8 20v-6h8v6', key: 'detail' }),
  ]);
}

export function CopyGlyph({ size = 15 } = {}) {
  return ToolGlyph({ size }, [
    h('rect', { x: 8, y: 8, width: 11, height: 11, rx: 2, key: 'back' }),
    h('path', { d: 'M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3', key: 'front' }),
  ]);
}

function PasteGlyph({ size = 15 } = {}) {
  return ToolGlyph({ size }, [
    h('rect', { x: 4.5, y: 5.5, width: 15, height: 15, rx: 2, key: 'board' }),
    h('path', { d: 'M9 5.5V4a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 4v1.5', key: 'clip' }),
    h('path', { d: 'M12 10v5m-2.5-2.5L12 15l2.5-2.5', key: 'arrow' }),
  ]);
}

export function RefreshGlyph({ size = 15 } = {}) {
  return ToolGlyph({ size }, [
    h('path', { d: 'M20 11a8 8 0 0 0-14.9-4L3 10', key: 'left' }),
    h('path', { d: 'M3 5v5h5', key: 'left-head' }),
    h('path', { d: 'M4 13a8 8 0 0 0 14.9 4L21 14', key: 'right' }),
    h('path', { d: 'M21 19v-5h-5', key: 'right-head' }),
  ]);
}

export function HistoryGlyph({ size = 15 } = {}) {
  return ToolGlyph({ size }, [
    h('path', { d: 'M4 12a8 8 0 1 0 2.3-5.7L4 8', key: 'arc' }),
    h('path', { d: 'M4 4v4h4', key: 'arrow' }),
  ]);
}

export function FilterGlyph({ size = 15 } = {}) {
  return ToolGlyph({ size }, [
    h('path', { d: 'M4 5h16l-6.5 7.5V19l-3 1v-7.5L4 5Z', key: 'funnel' }),
  ]);
}

export function SettingsGlyph({ size = 15 } = {}) {
  return ToolGlyph({ size }, [
    h('path', { d: 'M4 7h16M4 17h16', key: 'rails' }),
    h('circle', { cx: 9, cy: 7, r: 2, key: 'top' }),
    h('circle', { cx: 15, cy: 17, r: 2, key: 'bottom' }),
  ]);
}

export function TerminalGlyph({ size = 16 } = {}) {
  return ToolGlyph({ size }, [
    h('rect', { x: 3, y: 4, width: 18, height: 16, rx: 2, key: 'frame' }),
    h('path', { d: 'm7 9 3 3-3 3M12 15h5', key: 'prompt' }),
  ]);
}

export function PlusGlyph({ size = 15 } = {}) {
  return ToolGlyph({ size }, [h('path', { d: 'M12 5v14M5 12h14', key: 'plus' })]);
}

export function CloseGlyph({ size = 12 } = {}) {
  return ToolGlyph({ size }, [h('path', { d: 'm6 6 12 12M18 6 6 18', key: 'close' })]);
}

export function ChevronGlyph({ size = 14 } = {}) {
  return ToolGlyph({ size }, [h('path', { d: 'm6 9 6 6 6-6', key: 'chevron' })]);
}

export function PanelChevronGlyph({ size = 17 } = {}) {
  return ToolGlyph({ size }, [
    h('path', { d: 'M14 6 8 12l6 6', key: 'arrow' }),
    h('path', { d: 'M20 4v16', key: 'edge' }),
  ]);
}

function SparkleGlyph({ size = 15 } = {}) {
  return ToolGlyph({ size }, [
    h('path', { d: 'M12 3 13.4 8.6 19 10l-5.6 1.4L12 17l-1.4-5.6L5 10l5.6-1.4L12 3Z', key: 'big' }),
    h('path', { d: 'M5 16l.7 2.3L8 19l-2.3.7L5 22l-.7-2.3L2 19l2.3-.7L5 16Z', key: 'small' }),
  ]);
}

export function SendGlyph({ size = 14 } = {}) {
  return ToolGlyph({ size }, [
    h('path', { d: 'M10 14 21 3', key: 'top' }),
    h('path', { d: 'M21 3 14 21l-4-7-7-4 18-7Z', key: 'plane' }),
  ]);
}

export function LayoutGlyph({ mode = 'single', size = 15 } = {}) {
  if (mode === 'split-v') {
    return ToolGlyph({ size }, [
      h('rect', { x: 4, y: 4, width: 7, height: 16, rx: 1.5, key: 'left' }),
      h('rect', { x: 13, y: 4, width: 7, height: 16, rx: 1.5, key: 'right' }),
    ]);
  }
  if (mode === 'split-h') {
    return ToolGlyph({ size }, [
      h('rect', { x: 4, y: 4, width: 16, height: 7, rx: 1.5, key: 'top' }),
      h('rect', { x: 4, y: 13, width: 16, height: 7, rx: 1.5, key: 'bottom' }),
    ]);
  }
  return ToolGlyph({ size }, [
    h('rect', { x: 4, y: 4, width: 16, height: 16, rx: 1.5, key: 'single' }),
  ]);
}
