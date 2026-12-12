// The panel stylesheet.
//
// Kept as a template string so the Client bundle stays a single file. Every
// selector is scoped under `.dsl-` so the panel cannot restyle the host UI.

export const PANEL_CSS = `.dsl-panel {
  --dsl-bg: var(--dsw-alias-bg-base);
  --dsl-surface: var(--dsw-alias-bg-layer-1);
  --dsl-surface-muted: var(--dsw-alias-bg-layer-2);
  --dsl-control: var(--dsw-alias-bg-layer-3);
  --dsl-hover: var(--dsw-alias-interactive-bg-hover);
  --dsl-text: var(--dsw-alias-label-primary);
  --dsl-muted: var(--dsw-alias-label-secondary);
  --dsl-faint: var(--dsw-alias-label-tertiary);
  --dsl-line: var(--dsw-alias-border-l1);
  --dsl-line-strong: var(--dsw-alias-border-l2);
  --dsl-primary: var(--dsw-alias-state-business-primary);
  --dsl-primary-hover: var(--dsw-alias-button-primary-hover);
  --dsl-on-primary: var(--dsw-alias-label-on-color);
  --dsl-accent: var(--dsw-alias-state-success-primary);
  --dsl-accent-ink: color-mix(in srgb, var(--dsw-alias-state-success-primary) 68%, var(--dsw-alias-label-primary));
  --dsl-accent-soft: color-mix(in srgb, var(--dsw-alias-state-success-primary) 12%, transparent);
  --dsl-success: var(--dsw-alias-state-success-primary);
  --dsl-success-ink: color-mix(in srgb, var(--dsw-alias-state-success-primary) 68%, var(--dsw-alias-label-primary));
  --dsl-success-soft: color-mix(in srgb, var(--dsw-alias-state-success-primary) 12%, transparent);
  --dsl-warn: var(--dsw-alias-state-warn-primary);
  --dsl-warn-ink: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 62%, var(--dsw-alias-label-primary));
  --dsl-warn-soft: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 12%, transparent);
  --dsl-danger: var(--dsw-alias-state-error-primary);
  --dsl-danger-soft: color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent);
  --dsl-ai: var(--dsw-alias-json-tree-keyword);
  --dsl-ai-ink: color-mix(in srgb, var(--dsw-alias-json-tree-keyword) 78%, var(--dsw-alias-label-primary));
  --dsl-ai-soft: color-mix(in srgb, var(--dsw-alias-json-tree-keyword) 7%, var(--dsw-alias-bg-primary));
  --dsl-shadow: var(--dsl-elevation-soft);
  /* A surface one step away from the sheet, plus a hairline divider. Both are
     derived from the ink colour, so the step darkens in a light theme and
     lightens in a dark one — the direction follows the theme by construction,
     with no dark-mode branch to keep in sync. The host's bg-base/bg-primary
     tokens are not reliably distinguishable in light mode, which is why the
     history list and its detail pane used to render on the same colour. */
  --dsl-layer: color-mix(in srgb, var(--dsw-alias-label-primary) 4%, var(--dsw-alias-bg-base));
  --dsl-radius-sm: var(--dsw-radius-sm, 8px);
  --dsl-radius-md: var(--dsw-radius-md, 12px);
  --dsl-radius-lg: var(--dsw-radius-lg, 16px);
  --dsl-radius-panel: var(--dsw-radius-panel, 28px);
  --dsl-hairline: .5px;
  --dsl-border: var(--dsw-alias-border-l2);
  --dsl-border-strong: var(--dsw-alias-border-l3);
  --dsl-border-control: var(--dsw-alias-border-l4);
  --dsl-elevation-soft: var(--dsw-elevation-soft, 0 0 0 .5px var(--dsl-border-control), 0 4px 16px rgba(0, 0, 0, 0.03));
  --dsl-elevation-panel: var(--dsw-elevation-panel, 0 0 0 .5px var(--dsl-border-control), 0 3px 8px rgba(0, 0, 0, 0.03));
  --dsl-elevation-prominent: var(--dsw-elevation-prominent, 0 0 0 .5px var(--dsl-border-control), 0 3px 8px rgba(0, 0, 0, 0.04), 0 0 20px rgba(0, 0, 0, 0.05));
  --dsl-font-ui: "PingFang SC", "HarmonyOS Sans SC", "Microsoft YaHei", "Inter", system-ui, sans-serif;
  --dsl-font-mono: ui-monospace, "Cascadia Code", "SFMono-Regular", "JetBrains Mono", Consolas, monospace;
  /* Heading typography comes from the host's type scale, not a local one:
     --dsw-font-* is DSH's 24/20/16/14/13/12/11 ladder (strong = 500) and
     --ds-font-family-code is its code family. The fallbacks repeat the same
     numbers so the panel keeps its proportions if the host tokens change. */
  --dsl-font-heading: var(--dsw-font-family, var(--dsl-font-ui));
  --dsl-font-heading-mono: var(--ds-font-family-code, var(--dsl-font-mono));
  --dsl-font-item-mono: 500 12px/18px var(--dsl-font-heading-mono);
  --dsl-font-label: 500 11px/14px var(--dsl-font-heading);
  --dsl-heading: var(--dsw-alias-label-primary);
  --dsl-heading-muted: var(--dsw-alias-label-secondary);
  box-sizing: border-box;
  position: relative;
  display: flex;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: auto;
  color: var(--dsl-text);
  background: var(--dsl-bg);
  font-family: var(--dsl-font-ui);
  font-size: 13px;
  line-height: 1.45;
  container-type: inline-size;
  container-name: dsl;
}
.dsl-panel *,
.dsl-panel *::before,
.dsl-panel *::after { box-sizing: border-box; }
.dsl-panel button,
.dsl-panel input,
.dsl-panel select,
.dsl-panel textarea { font: inherit; }
.dsl-panel button { cursor: pointer; }
.dsl-panel :focus-visible {
  outline: 2px solid color-mix(in srgb, var(--dsl-primary) 60%, transparent);
  outline-offset: 1px;
}
.dsl-app {
  display: flex;
  flex-direction: column;
  gap: 10px;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 460px;
  padding: 12px 14px 8px;
  background: var(--dsl-bg);
  color: var(--dsl-text);
}
.dsl-appbar {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
  min-height: 44px;
  padding: 0 2px 10px;
  border-bottom: var(--dsl-hairline) solid var(--dsl-line);
  flex: none;
}
.dsl-icon-btn {
  display: inline-grid;
  place-items: center;
  width: 30px;
  height: 30px;
  padding: 0;
  border: var(--dsl-hairline) solid transparent;
  border-radius: var(--dsl-radius-sm);
  background: transparent;
  color: var(--dsl-muted);
  flex: none;
}
.dsl-icon-btn:hover { background: var(--dsl-hover); color: var(--dsl-text); }
.dsl-icon-btn svg { width: 17px; height: 17px; }
.dsl-sidebar-toggle svg { transition: transform .18s ease; }
.dsl-sidebar-collapsed .dsl-sidebar-toggle svg { transform: rotate(180deg); }
.dsl-appbar-spacer { flex: 1; min-width: 4px; }
.dsl-appbar-controls { display: flex; align-items: center; gap: 6px; flex: none; }
.dsl-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--dsl-success); flex: none; }
.dsl-dot-amber { background: var(--dsl-warn); }
.dsl-dot-blue { background: var(--dsl-primary); }
.dsl-dot-red { background: var(--dsl-danger); }
.dsl-dot-gray { background: var(--dsl-line-strong); }
.dsl-workspace {
  display: grid;
  grid-template-columns: 302px minmax(0, 1fr);
  gap: 10px;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  transition: grid-template-columns .18s ease;
}
.dsl-sidebar-collapsed .dsl-workspace { grid-template-columns: 0 minmax(0, 1fr); }
/* 窄宽度下 rail 与终端区叠成一列（见下方 @container），收起时必须把 rail 移出布局：
   只归零列宽的话，它仍占着 auto 那一行，把终端区挤到窗口底部。 */
.dsl-sidebar-collapsed .dsl-rail { visibility: hidden; opacity: 0; overflow: hidden; padding: 0; }
.dsl-rail {
  min-width: 0;
  min-height: 0;
  flex: 1 1 auto;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px;
  background: var(--dsl-bg);
  border: var(--dsl-hairline) solid var(--dsl-border);
  border-radius: var(--dsl-radius-lg);
  scrollbar-width: thin;
  transition: opacity .16s ease;
}
.dsl-rail-head {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  min-height: 30px;
  padding: 0 2px 2px;
  flex: none;
}
.dsl-rail-title { font: var(--dsw-font-xs-strong-13, 500 13px/20px var(--dsl-font-heading)); color: var(--dsl-heading-muted); white-space: nowrap; }
.dsl-rail-count { color: var(--dsl-muted); font: var(--dsw-font-xs-strong-13, 500 13px/20px var(--dsl-font-heading)); white-space: nowrap; }
.dsl-rail-head .dsl-spacer { flex: 1; }
.dsl-tag {
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 6px;
  border-radius: 4px;
  background: var(--dsl-accent-soft);
  color: var(--dsl-accent-ink);
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
}
.dsl-tag-blue { background: color-mix(in srgb, var(--dsl-primary) 10%, transparent); color: var(--dsl-primary); }
.dsl-tag-gray { background: var(--dsl-surface-muted); color: var(--dsl-muted); }
.dsl-tag-green { background: var(--dsl-success-soft); color: var(--dsl-success-ink); }
.dsl-tag-orange { background: var(--dsl-warn-soft); color: var(--dsl-warn); }
.dsl-tag-red { background: var(--dsl-danger-soft); color: var(--dsl-danger); }
.dsl-tag-ai { background: var(--dsl-ai-soft); color: var(--dsl-ai-ink); }
.dsl-session-list { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.dsl-rail-empty { flex: 1; min-height: 0; display: grid; place-items: center; padding: 18px 0; }
.dsl-rail-empty-card {
  width: 100%;
  min-height: 112px;
  padding: 16px 10px;
  border: var(--dsl-hairline) dashed var(--dsl-border-strong);
  border-radius: var(--dsl-radius-md);
  background: color-mix(in srgb, var(--dsl-surface-muted) 55%, transparent);
  color: var(--dsl-muted);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 9px;
}
.dsl-rail-empty-card:hover {
  border-color: var(--dsl-primary);
  background: color-mix(in srgb, var(--dsl-primary) 6%, var(--dsl-surface));
  color: var(--dsl-primary);
}
.dsl-rail-empty-plus {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border: var(--dsl-hairline) solid var(--dsl-line-strong);
  border-radius: 50%;
  background: var(--dsl-surface);
}
.dsl-rail-empty-plus svg { width: 16px; height: 16px; }
.dsl-rail-empty-label { font-size: 12px; }
.dsl-origin-badge {
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 6px;
  border-radius: 4px;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  flex: none;
}
.dsl-origin-ai { background: var(--dsl-ai-soft); color: var(--dsl-ai-ink); }
.dsl-origin-human { background: var(--dsl-warn-soft); color: var(--dsl-warn); }
.dsl-origin-unknown { background: var(--dsl-surface-muted); color: var(--dsl-muted); }
.dsl-history {
  flex: none;
  border-top: var(--dsl-hairline) solid var(--dsl-line);
  padding-top: 3px;
}
.dsl-history > summary {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 28px;
  padding: 0 2px;
  color: var(--dsl-muted);
  font-size: 12px;
  cursor: default;
  list-style: none;
}
.dsl-history > summary::-webkit-details-marker { display: none; }
.dsl-history > summary svg { width: 13px; height: 13px; }
.dsl-history-count { margin-left: auto; font-variant-numeric: tabular-nums; }
.dsl-rail-subsection { border-top: var(--dsl-hairline) solid var(--dsl-line); margin-top: 6px; padding-top: 7px; }
/* Sessions on top, device management underneath; history sits with the sessions. */
.dsl-rail-pane[data-dsl-pane="sessions"] { order: 1; }
.dsl-rail-splitter { order: 2; }
.dsl-rail-pane[data-dsl-pane="devices"] { order: 3; }
.dsl-rail-body { display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0; }
.dsl-rail-pane { display: flex; flex-direction: column; flex: 0 0 50%; min-height: 0; overflow: hidden; }
.dsl-rail-pane-head { display: flex; align-items: center; gap: 6px; padding: 4px 2px; flex: 0 0 auto; }
.dsl-rail-scroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding-right: 2px; }
.dsl-rail-splitter { flex: 0 0 6px; cursor: ns-resize; background: var(--dsl-line); opacity: .55; }
.dsl-rail-splitter:hover { opacity: 1; }
.dsl-rail-subtitle { font: var(--dsw-font-xs-strong-13, 500 13px/20px var(--dsl-font-heading)); color: var(--dsl-heading-muted); padding: 0 2px 4px; }
.dsl-reusable-list { display: flex; flex-direction: column; gap: 8px; padding: 2px 0 4px; }
.dsl-reusable-item {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  min-height: 44px;
  padding: 0 10px;
  border: var(--dsl-hairline) solid var(--dsl-border-strong);
  border-radius: var(--dsl-radius-md);
  background: var(--dsl-surface);
  overflow: hidden;
  color: var(--dsl-text);
  text-align: left;
}
.dsl-reusable-item[data-dsl-reusable-connected="true"] {
  border-color: color-mix(in srgb, var(--dsl-primary) 32%, var(--dsl-border-strong));
  background: var(--dsl-surface-muted);
}
.dsl-reusable-main { display: flex; flex-direction: column; min-width: 0; gap: 1px; flex: 1; border: 0; padding: 0; background: transparent; color: var(--dsl-text); text-align: left; }
.dsl-reusable-main b,
.dsl-reusable-main span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsl-reusable-main b { font: var(--dsl-font-item-mono); color: var(--dsl-heading); }
.dsl-reusable-main span { color: var(--dsl-muted); font-size: 12px; }
.dsl-reusable-actions { display: flex; flex: 0 0 auto; align-items: center; gap: 2px; }
.dsl-reusable-actions .dsl-btn.dsl-small {
  flex: none;
  width: auto;
  height: 24px;
  padding: 0 7px;
  border: 0;
  border-radius: var(--dsl-radius-sm);
  background: transparent;
  color: var(--dsl-muted);
  font-size: 11px;
  font-weight: 500;
}
.dsl-reusable-actions .dsl-btn.dsl-small:hover { background: var(--dsl-hover); color: var(--dsl-text); }
.dsl-reusable-actions .dsl-btn.dsl-small[data-dsl-action="reusable-delete"]:hover {
  background: var(--dsl-danger-soft);
  color: var(--dsl-danger);
}
.dsl-history-empty { color: var(--dsl-muted); font-size: 11px; padding: 8px 6px; }
.dsl-history-list { display: flex; flex-direction: column; gap: 2px; padding: 2px 0 4px; }
.dsl-history-item {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 36px;
  padding: 3px 4px;
  border: 0;
  border-radius: var(--dsl-radius-sm);
  background: transparent;
  color: var(--dsl-text);
  text-align: left;
}
.dsl-history-item:hover { background: var(--dsl-hover); }
.dsl-history-row { display: flex; align-items: stretch; gap: 3px; }
.dsl-history-row .dsl-history-item { flex: 1 1 auto; min-width: 0; }
.dsl-history-record {
  flex: none;
  border: 0;
  border-radius: var(--dsl-radius-sm);
  background: transparent;
  color: var(--dsl-muted);
  font-size: 10px;
  padding: 0 6px;
  cursor: pointer;
  white-space: nowrap;
}
.dsl-history-record:hover { background: var(--dsl-hover); color: var(--dsl-text); }
.dsl-history-main { display: flex; flex-direction: column; min-width: 0; gap: 1px; }
.dsl-history-main b { font: var(--dsl-font-item-mono); color: var(--dsl-heading); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsl-history-main span { color: var(--dsl-muted); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsl-session {
  min-width: 0;
  border: var(--dsl-hairline) solid var(--dsl-border-strong);
  border-radius: var(--dsl-radius-md);
  background: var(--dsl-surface);
  overflow: hidden;
}
.dsl-session.dsl-dragging-card,
.dsl-term-tab.dsl-dragging-card {
  position: relative;
  z-index: 10000;
  opacity: 1;
  background: var(--dsl-surface) !important;
  border-color: var(--dsl-primary);
  box-shadow: var(--dsl-elevation-prominent);
}
.dsl-session.dsl-expanded { border-color: color-mix(in srgb, var(--dsl-primary) 35%, var(--dsl-line)); }
.dsl-session.dsl-active-session {
  border-color: var(--dsl-primary);
  background: var(--dsl-surface-muted);
}
.dsl-session.dsl-session-error { border-color: color-mix(in srgb, var(--dsl-danger) 40%, var(--dsl-line)); }
.dsl-session-summary {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 44px;
  padding: 0 10px;
  border: 0;
  background: transparent;
  color: var(--dsl-text);
  text-align: left;
  user-select: none;
}
.dsl-session-summary:hover { background: var(--dsl-hover); }
.dsl-drag-handle {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 12px;
  color: var(--dsl-muted);
  opacity: 0;
  cursor: grab;
  font-size: 13px;
  line-height: 1;
  user-select: none;
}
.dsl-session:hover .dsl-drag-handle,
.dsl-term-tab:hover .dsl-drag-handle { opacity: .75; }
.dsl-drag-handle:active { cursor: grabbing; }
.dsl-session-summary:focus-visible { outline-offset: -2px; }
.dsl-session-main { display: flex; flex-direction: column; min-width: 0; gap: 1px; flex: 1; }
.dsl-session-main b {
  font: var(--dsl-font-item-mono);
  color: var(--dsl-heading);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dsl-new-session-summary .dsl-session-main b {
  font: var(--dsw-font-xxs-strong-12, 500 12px/18px var(--dsl-font-heading));
}
.dsl-session-main span {
  color: var(--dsl-muted);
  font-size: 12px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dsl-session-aside { margin-left: auto; display: flex; align-items: center; gap: 6px; flex: none; }
.dsl-session-rate { color: var(--dsl-muted); font: 12px/1 var(--dsl-font-mono); font-variant-numeric: tabular-nums; }
.dsl-session-chevron { width: 14px; height: 14px; color: var(--dsl-muted); transition: transform .16s ease; flex: none; }
.dsl-expanded .dsl-session-chevron { transform: rotate(180deg); }
.dsl-session-body {
  padding: 7px 10px 10px;
  border-top: var(--dsl-hairline) solid var(--dsl-line);
  background: var(--dsl-surface);
}
.dsl-presence-summary {
  display: flex;
  flex-direction: column;
  gap: 1px;
  margin: 0 0 6px;
  padding: 6px 8px;
  border: var(--dsl-hairline) solid var(--dsl-border-control);
  border-radius: var(--dsl-radius-sm);
  background: var(--dsl-surface-muted);
  color: var(--dsl-muted);
  font-size: 12px;
  line-height: 1.45;
}
.dsl-presence-summary b { font: var(--dsw-font-xxs-strong-12, 500 12px/18px var(--dsl-font-heading)); color: var(--dsl-heading); }
.dsl-presence-summary.dsl-presence-offline {
  border-color: color-mix(in srgb, var(--dsl-warn) 35%, var(--dsl-line));
  background: var(--dsl-warn-soft);
}
.dsl-presence-summary.dsl-presence-offline b { color: var(--dsl-warn); }
.dsl-presence-summary.dsl-presence-ambiguous {
  border-color: color-mix(in srgb, var(--dsl-danger) 35%, var(--dsl-line));
  background: var(--dsl-danger-soft);
}
.dsl-presence-summary.dsl-presence-ambiguous b { color: var(--dsl-danger); }
.dsl-presence-summary.dsl-presence-reconnecting {
  border-color: color-mix(in srgb, var(--dsl-primary) 30%, var(--dsl-line));
  background: color-mix(in srgb, var(--dsl-primary) 8%, var(--dsl-surface));
}
.dsl-presence-summary.dsl-presence-reconnecting b { color: var(--dsl-primary); }
.dsl-presence-summary.dsl-presence-restored {
  border-color: color-mix(in srgb, var(--dsl-success) 35%, var(--dsl-line));
  background: var(--dsl-success-soft);
}
.dsl-presence-summary.dsl-presence-restored b { color: var(--dsl-success-ink); }
.dsl-field {
  display: grid;
  grid-template-columns: 58px minmax(0, 1fr);
  align-items: center;
  gap: 8px;
  min-height: 29px;
  margin-bottom: 4px;
}
.dsl-field:last-child { margin-bottom: 0; }
.dsl-field > label {
  color: var(--dsl-muted);
  font-size: 12px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dsl-input,
.dsl-select {
  width: 100%;
  height: 29px;
  min-width: 0;
  padding: 0 8px;
  border: var(--dsl-hairline) solid var(--dsl-border-control);
  border-radius: var(--dsl-radius-sm);
  background: var(--dsl-control);
  color: var(--dsl-text);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.dsl-input:hover,
.dsl-select:hover { border-color: var(--dsl-border-control); }
.dsl-select {
  appearance: none;
  padding-right: 24px;
  background-image: linear-gradient(45deg, transparent 50%, var(--dsl-muted) 50%), linear-gradient(135deg, var(--dsl-muted) 50%, transparent 50%);
  background-position: calc(100% - 11px) 13px, calc(100% - 7px) 13px;
  background-size: 4px 4px, 4px 4px;
  background-repeat: no-repeat;
}
.dsl-select:disabled,
.dsl-input:disabled { color: var(--dsl-faint); opacity: .75; cursor: default; }
.dsl-port-row { display: flex; gap: 6px; min-width: 0; }
.dsl-port-row .dsl-icon-btn { width: 29px; height: 29px; border-color: var(--dsl-line); background: var(--dsl-surface); }
.dsl-checks {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  padding: 2px 0 7px;
}
.dsl-check {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 28px;
  color: var(--dsl-muted);
  font-size: 12px;
  white-space: nowrap;
}
.dsl-check input { width: 24px; height: 24px; margin: 0; accent-color: var(--dsl-primary); }
.dsl-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  width: 100%;
  height: 30px;
  padding: 0 10px;
  border: var(--dsl-hairline) solid var(--dsl-border-control);
  border-radius: var(--dsl-radius-sm);
  background: var(--dsl-surface);
  color: var(--dsl-text);
  font-size: 12px;
  white-space: nowrap;
}
.dsl-btn:hover { background: var(--dsl-hover); }
.dsl-btn.dsl-primary { border-color: var(--dsl-primary); background: var(--dsl-primary); color: var(--dsl-on-primary); }
.dsl-btn.dsl-primary:hover { background: var(--dsl-primary-hover); border-color: var(--dsl-primary-hover); }
.dsl-btn.dsl-small { height: 28px; width: auto; padding: 0 10px; }
.dsl-btn svg { width: 14px; height: 14px; }
.dsl-btn:disabled { opacity: .6; cursor: default; }
.dsl-session-empty {
  margin: 2px 0 6px;
  padding: 9px 10px;
  border: var(--dsl-hairline) dashed var(--dsl-border);
  border-radius: var(--dsl-radius-md);
  background: var(--dsl-surface);
  color: var(--dsl-muted);
  font-size: 12px;
  line-height: 1.55;
}
.dsl-session-empty b { display: block; font: var(--dsw-font-xxs-strong-12, 500 12px/18px var(--dsl-font-heading)); color: var(--dsl-heading); margin-bottom: 2px; }
.dsl-error {
  margin: 2px 0 6px;
  padding: 7px 8px;
  border: var(--dsl-hairline) solid color-mix(in srgb, var(--dsl-danger) 35%, var(--dsl-line));
  border-radius: var(--dsl-radius-sm);
  background: var(--dsl-danger-soft);
  color: var(--dsl-danger);
  font-size: 12px;
  line-height: 1.5;
}
.dsl-error b { display: block; font: var(--dsw-font-xxs-strong-12, 500 12px/18px var(--dsl-font-heading)); color: var(--dsl-danger); }
.dsl-error code { font-family: var(--dsl-font-mono); font-size: 11px; color: var(--dsl-muted); overflow-wrap: anywhere; }
.dsl-terminal-card {
  position: relative;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  height: 100%;
  border: var(--dsl-hairline) solid var(--dsl-line);
  border-radius: var(--dsl-radius-lg);
  background: var(--dsl-surface);
  overflow: hidden;
  container-type: inline-size;
  container-name: dsl-terminal;
}
.dsl-terminal-empty {
  flex: 1;
  min-height: 0;
  display: grid;
  place-items: center;
  align-content: center;
  gap: 10px;
  padding: 24px;
  background: var(--dsl-surface);
}
.dsl-terminal-empty-art { color: var(--dsl-faint); opacity: 0.45; }
.dsl-terminal-empty-art svg { width: 42px; height: 42px; }
.dsl-terminal-empty-action {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 10px;
  border: var(--dsl-hairline) solid var(--dsl-border-control);
  border-radius: var(--dsl-radius-sm);
  background: var(--dsl-surface);
  color: var(--dsl-muted);
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
}
.dsl-terminal-empty-action:hover { background: var(--dsl-hover); color: var(--dsl-text); }
.dsl-terminal-tabs {
  display: flex;
  align-items: center;
  gap: 6px;
  position: relative;
  min-height: 40px;
  padding: 5px 8px;
  border-bottom: var(--dsl-hairline) solid var(--dsl-line);
  flex: none;
  min-width: 0;
}
.dsl-tab-scroll {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  flex: 1 1 auto;
  overflow-x: auto;
  scrollbar-width: thin;
}
.dsl-tab-name { max-width: 8em; overflow: hidden; white-space: nowrap; }
.dsl-tab-port { max-width: 7em; overflow: hidden; white-space: nowrap; }
.dsl-term-tab {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 6px 0 10px;
  border: var(--dsl-hairline) solid transparent;
  border-radius: var(--dsl-radius-sm);
  background: transparent;
  color: var(--dsl-muted);
  font-size: 12px;
  white-space: nowrap;
  flex: none;
}
.dsl-term-tab:hover { background: var(--dsl-hover); color: var(--dsl-text); }
.dsl-term-tab .dsl-tab-port { font-family: var(--dsl-font-mono); font-size: 12px; }
.dsl-term-tab .dsl-tab-name { color: var(--dsl-muted); }
.dsl-term-tab.dsl-term-tab-active {
  border-color: var(--dsl-border-strong);
  background: var(--dsl-control);
  color: var(--dsl-text);
  box-shadow: inset 0 -2px 0 var(--dsl-primary);
  font-weight: 600;
}
.dsl-term-tab.dsl-term-tab-active .dsl-tab-name { color: var(--dsl-primary); }
.dsl-term-tab.dsl-term-tab-split {
  border-color: color-mix(in srgb, var(--dsl-accent) 38%, var(--dsl-line));
  background: color-mix(in srgb, var(--dsl-accent) 10%, var(--dsl-surface));
  color: var(--dsl-accent-ink);
  box-shadow: inset 0 -2px 0 var(--dsl-accent);
}
.dsl-term-tab.dsl-term-tab-split .dsl-tab-name { color: var(--dsl-accent-ink); }
.dsl-term-tab.dsl-term-tab-active .dsl-tab-close { color: var(--dsl-primary); }
.dsl-tab-close {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--dsl-muted);
  flex: none;
}
.dsl-tab-close:hover { background: var(--dsl-line); color: var(--dsl-text); }
.dsl-tab-close svg { width: 11px; height: 11px; }
.dsl-tab-new {
  display: inline-grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border: var(--dsl-hairline) dashed var(--dsl-border-strong);
  border-radius: var(--dsl-radius-sm);
  background: transparent;
  color: var(--dsl-muted);
  font-weight: 500;
  flex: none;
}
.dsl-tab-new:hover { border-color: var(--dsl-primary); color: var(--dsl-primary); }
.dsl-drag-handle:active { cursor: grabbing; }
.dsl-tab-new svg { width: 14px; height: 14px; }
.dsl-history-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: auto;
  padding: 0 8px;
  white-space: nowrap;
}
.dsl-new-session-entry {
  width: auto;
  padding: 0 8px;
  display: inline-flex;
  gap: 4px;
  border-style: solid;
  font-size: 13px;
}
.dsl-new-session-entry svg { width: 12px; height: 12px; }
.dsl-history-picker { position: relative; flex: none; }
.dsl-history-summary { height: 28px; padding: 0 8px; font-size: 12px; }
.dsl-history-picker:not([open]) .dsl-tab-picker-menu { display: none; }
.dsl-history-menu-item {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  min-height: 30px;
  padding: 0 8px;
  border: 0;
  border-radius: var(--dsl-radius-sm);
  background: transparent;
  color: var(--dsl-text);
  text-align: left;
  font-size: 12px;
}
.dsl-history-menu-item:hover { background: var(--dsl-hover); }
.dsl-tab-scroll .dsl-term-tab { display: inline-flex; }
.dsl-tabs-spacer { flex: 1; min-width: 8px; }
.dsl-layout-switch {
  display: inline-flex;
  gap: 2px;
  padding: 2px;
  border: var(--dsl-hairline) solid var(--dsl-border-control);
  border-radius: var(--dsl-radius-sm);
  background: var(--dsl-surface-muted);
  flex: none;
}
.dsl-layout-switch .dsl-icon-btn { width: 26px; height: 26px; border-radius: var(--dsl-radius-sm); }
.dsl-layout-switch .dsl-icon-btn.dsl-on { background: var(--dsl-surface); color: var(--dsl-primary); box-shadow: var(--dsl-shadow); }
.dsl-search { position: relative; flex: 1 1 auto; min-width: 100px; max-width: 380px; }
.dsl-search svg {
  position: absolute;
  left: 8px;
  top: 8px;
  width: 14px;
  height: 14px;
  color: var(--dsl-muted);
  pointer-events: none;
}
.dsl-search input {
  width: 100%;
  height: 30px;
  padding: 0 54px 0 28px;
  border: var(--dsl-hairline) solid var(--dsl-border-control);
  border-radius: var(--dsl-radius-sm);
  background: var(--dsl-control);
  color: var(--dsl-text);
  font-size: 12px;
}
.dsl-search input::placeholder { color: var(--dsl-faint); }
.dsl-search kbd {
  position: absolute;
  right: 6px;
  top: 6px;
  height: 18px;
  padding: 0 5px;
  border: var(--dsl-hairline) solid var(--dsl-line);
  border-radius: 4px;
  background: var(--dsl-surface);
  color: var(--dsl-muted);
  font: 12px/17px var(--dsl-font-ui);
}
.dsl-filter-summary {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 8px;
  border: var(--dsl-hairline) solid var(--dsl-border-control);
  border-radius: var(--dsl-radius-sm);
  background: var(--dsl-surface);
  color: var(--dsl-muted);
  font-size: 12px;
  white-space: nowrap;
  flex: none;
}
.dsl-filter-summary b { color: var(--dsl-text); font-weight: 500; }
.dsl-filter-summary svg { width: 13px; height: 13px; }
.dsl-mini-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 8px;
  border: var(--dsl-hairline) solid var(--dsl-border-control);
  border-radius: var(--dsl-radius-sm);
  background: var(--dsl-surface);
  color: var(--dsl-muted);
  font-size: 12px;
  white-space: nowrap;
  flex: none;
}
.dsl-mini-btn svg { width: 13px; height: 13px; color: var(--dsl-ai); }
.dsl-mini-btn:hover { background: var(--dsl-hover); }
.dsl-copy-status { color: var(--dsl-success-ink); font-size: 12px; white-space: nowrap; }
.dsl-copy-status.dsl-send-error { color: var(--dsl-danger); }
.dsl-split-area {
  display: grid;
  position: relative;
  min-height: 0;
  gap: 6px;
  padding: 0;
  background: var(--dsl-surface-muted);
  border: var(--dsl-hairline) solid var(--dsl-border);
  border-radius: var(--dsl-radius-lg);
  /* The single-pane layout drops the pane's own border, so clip it to the
     rounded frame or its square corners would show through. */
  overflow: hidden;
  flex: 1 1 auto;
}
.dsl-split-area[data-layout="split-v"] {
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  padding: 6px;
}
.dsl-split-area[data-layout="split-h"] {
  grid-template-rows: minmax(0, 1fr) minmax(0, 1fr);
  padding: 6px;
}
.dsl-pane {
  position: relative;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  border: var(--dsl-hairline) solid var(--dsl-line);
  border-radius: var(--dsl-radius-md);
  background: var(--dsl-surface);
  container-type: inline-size;
  container-name: dsl-pane;
}
.dsl-split-area[data-layout="single"] .dsl-pane { border: 0; border-radius: 0; }
.dsl-pane.dsl-pane-active { border-color: var(--dsl-primary); }
.dsl-pane.dsl-pane-secondary-split {
  border-color: color-mix(in srgb, var(--dsl-accent) 45%, var(--dsl-line));
}
.dsl-pane-actions {
  display: flex;
  align-items: center;
  gap: 3px;
  min-width: 0;
  min-height: 34px;
  height: 34px;
  padding: 0 6px;
  border-bottom: var(--dsl-hairline) solid var(--dsl-line);
  background: var(--dsl-surface-muted);
  color: var(--dsl-muted);
  font-size: 12px;
  position: static;
  flex: none;
  overflow: hidden;
}
.dsl-pane-actions .dsl-spacer { flex: 1; }
.dsl-pane-actions .dsl-icon-btn { width: 25px; height: 25px; }
.dsl-pane-actions .dsl-icon-btn svg { width: 14px; height: 14px; }
/* 三个图标按钮绑成一组：窄到放不下时整组换行，不会只剩一个按钮单独掉到下一行。 */
.dsl-pane-actions .dsl-pane-action-group { display: flex; align-items: center; gap: inherit; flex: none; }
.dsl-pane-actions .dsl-filter-summary { height: 25px; padding: 0 6px; font-size: 12px; }
.dsl-pane-actions .dsl-filter-summary svg { width: 12px; height: 12px; }
.dsl-pane-actions .dsl-mini-btn { height: 25px; padding: 0 6px; font-size: 12px; gap: 4px; }
.dsl-pane-actions .dsl-mini-btn svg { width: 12px; height: 12px; }
.dsl-pane-actions .dsl-mini-btn.dsl-icon-only {
  width: 25px;
  padding: 0;
  justify-content: center;
  font-size: 13px;
}
.dsl-export-menu { position: relative; flex: none; }
.dsl-export-menu > summary { list-style: none; }
.dsl-export-menu > summary::-webkit-details-marker { display: none; }
.dsl-export-menu-list {
  position: absolute;
  right: 0;
  top: calc(100% + 4px);
  bottom: auto;
  z-index: 40;
  min-width: 170px;
  padding: 4px;
  border: var(--dsl-hairline) solid var(--dsl-border);
  border-radius: var(--dsl-radius-md);
  background: var(--dsl-surface);
  box-shadow: var(--dsl-elevation-prominent);
}
.dsl-export-menu:not([open]) .dsl-export-menu-list { display: none; }
.dsl-export-menu-item {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  min-height: 28px;
  padding: 0 7px;
  border: 0;
  border-radius: var(--dsl-radius-sm);
  background: transparent;
  color: var(--dsl-text);
  font-size: 12px;
  text-align: left;
}
.dsl-export-menu-item:hover { background: var(--dsl-hover); }
.dsl-export-menu-item svg { width: 13px; height: 13px; color: var(--dsl-muted); }
.dsl-pane-actions .dsl-pane-search { flex: 1 1 150px; max-width: 240px; min-width: 110px; }
.dsl-pane-actions .dsl-pane-search input { height: 26px; padding: 0 8px 0 26px; }
.dsl-pane-actions .dsl-pane-search svg { top: 7px; left: 7px; width: 13px; height: 13px; }
.dsl-pane-metric { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; font-size: 12px; }
.dsl-pane-metric b { color: var(--dsl-text); font: 600 12px/1 var(--dsl-font-mono); font-variant-numeric: tabular-nums; }
.dsl-autoscroll-toggle {
  border: var(--dsl-hairline) solid var(--dsl-border-control);
  border-radius: var(--dsl-radius-sm);
  padding: 2px 8px;
  background: transparent;
  color: var(--dsl-muted);
  font-size: 11px;
  cursor: pointer;
}
.dsl-autoscroll-toggle[aria-pressed="true"] {
  color: var(--dsl-success-ink);
  border-color: color-mix(in srgb, var(--dsl-success) 35%, var(--dsl-line));
}
.dsl-autoscroll-toggle[aria-pressed="false"] { opacity: .55; }
.dsl-log {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  padding-bottom: 4px;
  font-family: var(--dsl-font-mono);
  font-size: 12px;
  line-height: 1.65;
  scrollbar-width: thin;
  background: var(--dsl-surface);
  /* The DSH shell disables selection on plugin chrome; log text must opt back in. */
  user-select: text;
  -webkit-user-select: text;
}
.dsl-log-row,
.dsl-log-msg { user-select: text; -webkit-user-select: text; }
.dsl-log-hex { font-family: var(--dsl-font-mono); color: var(--dsl-accent-ink); word-break: break-all; }
/* hex 视图不能折行（折行会撑坏固定行高），但一行也装不下 2KB 的字节：改成行内横向
   滚动——字节按原样躺着，拖横向滚动条就能读全，DOM 里也一直是全部字节（review N6）。 */
.dsl-log-virtual .dsl-log-hex {
  display: block;
  overflow-x: auto;
  overflow-y: hidden;
  white-space: pre;
  word-break: normal;
  scrollbar-width: thin;
}
.dsl-log-empty {
  padding: 28px 16px;
  text-align: center;
  color: var(--dsl-muted);
  font: 12px/1.6 var(--dsl-font-ui);
}
.dsl-log-row {
  display: grid;
  grid-template-columns: 96px 42px 42px minmax(0, 1fr);
  align-items: start;
  min-height: 27px;
  padding: 3px 10px;
  border-bottom: var(--dsl-hairline) solid var(--dsl-line);
  font-variant-numeric: tabular-nums;
  cursor: default;
}
.dsl-log-row:hover { background: var(--dsl-hover); }
/* 视口渲染把每一行钉成固定高度：滚动条位置 ÷ 行高 才是首行下标，行高一旦随内容
   变化，这个换算就失效。行内放不下的部分被行裁掉，但 DOM 里仍是全文，复制由
   lib/log-copy 从模型拼出来（拖选 / Ctrl+A 拿到的就是全文）。 */
.dsl-log-virtual { --dsl-log-row-h: 27px; }
.dsl-log-virtual > .dsl-log-row {
  box-sizing: border-box;
  height: var(--dsl-log-row-h);
  overflow: hidden;
}
/* 上下垫块：不画行，只把「整条缓冲有多长」交给滚动条。 */
.dsl-log-virtual > .dsl-log-spacer { flex: none; pointer-events: none; }
/* 日志区：上面一条「上方还有 N 行」，下面一条「下方还有 M 行 · 跳到底部」。
   两条都在滚动容器**外面**——浮在行上会压住 27px 的行文字，还会吞掉那一行的点击
   （review N5）；放在外面也不参与滚动几何，垫块 + 行 = 整条缓冲高度依然精确。 */
.dsl-log-frame {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
}
.dsl-log-frame > .dsl-log { flex: 1 1 auto; min-height: 0; }
.dsl-log-hint {
  display: block;
  flex: none;
  box-sizing: border-box;
  height: 20px;
  padding: 0 10px;
  border: 0;
  border-bottom: var(--dsl-hairline) solid var(--dsl-line);
  background: var(--dsl-surface-muted);
  color: var(--dsl-muted);
  font: 12px/19px var(--dsl-font-mono);
  text-align: left;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  user-select: none;
  -webkit-user-select: none;
}
.dsl-log-hint-bottom {
  cursor: pointer;
  border-top: var(--dsl-hairline) solid var(--dsl-line);
  border-bottom: 0;
}
.dsl-log-hint-bottom:hover { background: var(--dsl-hover); color: var(--dsl-primary); }
.dsl-log-hint:focus-visible {
  outline: 2px solid var(--dsl-primary);
  outline-offset: -2px;
}
/* Long lines stay whole in the DOM (selection and Ctrl+A copy them) and are
   clipped to one row here; text-overflow draws the ellipsis. */
.dsl-log-msg.dsl-log-clip {
  display: block;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dsl-log-row.dsl-selected {
  background: color-mix(in srgb, var(--dsl-primary) 8%, var(--dsl-surface));
}
.dsl-log-row.dsl-log-event {
  background: var(--dsl-surface-muted);
}
.dsl-log-row.dsl-log-event .dsl-log-msg { color: var(--dsl-success-ink); }
.dsl-log-time { color: var(--dsl-muted); padding-top: 1px; white-space: nowrap; }
.dsl-log-dir { color: var(--dsl-muted); padding-top: 1px; font-size: 12px; white-space: nowrap; }
.dsl-log-dir.dsl-rx { color: var(--dsl-success-ink); }
.dsl-log-dir.dsl-tx { color: var(--dsl-primary); }
.dsl-log-dir.dsl-sys { color: var(--dsl-muted); }
.dsl-log-level {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 18px;
  width: 18px;
  margin-top: 1px;
  padding: 0 3px;
  border-radius: 3px;
  background: var(--dsl-surface-muted);
  color: var(--dsl-muted);
  font: 600 12px/18px var(--dsl-font-ui);
}
.dsl-lv-i { color: var(--dsl-primary); background: color-mix(in srgb, var(--dsl-primary) 10%, transparent); }
.dsl-lv-w { color: var(--dsl-warn); background: var(--dsl-warn-soft); }
.dsl-lv-e { color: var(--dsl-danger); background: var(--dsl-danger-soft); }
.dsl-lv-d { color: var(--dsl-muted); background: var(--dsl-surface-muted); }
.dsl-lv-v { color: var(--dsl-ai-ink); background: var(--dsl-ai-soft); }
.dsl-log-msg {
  min-width: 0;
  color: var(--dsl-text);
  padding-top: 1px;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
.dsl-log-msg .dsl-tag {
  height: 18px;
  padding: 0 4px;
  margin-right: 5px;
  vertical-align: 1px;
  font: 600 12px/18px var(--dsl-font-mono);
  background: var(--dsl-surface-muted);
  color: var(--dsl-text);
}
.dsl-log-msg .dsl-tag-ai { background: var(--dsl-ai-soft); color: var(--dsl-ai-ink); }
.dsl-log-msg .dsl-tag-flash { background: var(--dsl-accent-soft); color: var(--dsl-accent-ink); }
.dsl-log-msg .dsl-tag-human { background: var(--dsl-warn-soft); color: var(--dsl-warn); }
.dsl-log-msg .dsl-num { color: var(--dsl-accent); }
.dsl-log-msg .dsl-muted { color: var(--dsl-faint); }
.dsl-log-msg .dsl-err { color: var(--dsl-danger); }
.dsl-hit { background: color-mix(in srgb, var(--dsl-warn) 24%, transparent); color: var(--dsl-text); border-radius: 2px; }
.dsl-ansi-30, .dsl-ansi-90 { color: var(--dsl-faint); }
.dsl-ansi-31, .dsl-ansi-91, .dsl-ansi-37, .dsl-ansi-97 { color: var(--dsl-danger); }
.dsl-ansi-32, .dsl-ansi-92 { color: var(--dsl-success); }
.dsl-ansi-33, .dsl-ansi-93 { color: var(--dsl-warn); }
.dsl-ansi-34, .dsl-ansi-94, .dsl-ansi-35, .dsl-ansi-95, .dsl-ansi-36, .dsl-ansi-96 { color: var(--dsl-primary); }
.dsl-term-composer {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  min-height: 36px;
  padding: 4px 6px;
  border-top: var(--dsl-hairline) solid var(--dsl-line);
  background: var(--dsl-surface);
  position: static;
  flex: none;
}
.dsl-term-composer .dsl-tc-input {
  flex: 1 1 90px;
  min-width: 60px;
  height: 28px;
  padding: 0 7px;
  border: var(--dsl-hairline) solid var(--dsl-border-control);
  border-radius: var(--dsl-radius-sm);
  background: var(--dsl-control);
  color: var(--dsl-text);
  font: 12px/1.2 var(--dsl-font-mono);
}
.dsl-term-composer .dsl-tc-input::placeholder { color: var(--dsl-faint); }
.dsl-term-composer .dsl-tc-input:focus { outline: 1px solid var(--dsl-primary); outline-offset: -1px; }
.dsl-tc-seg {
  display: inline-flex;
  gap: 1px;
  padding: 1px;
  border: var(--dsl-hairline) solid var(--dsl-border-control);
  border-radius: var(--dsl-radius-sm);
  background: var(--dsl-surface-muted);
  flex: none;
}
.dsl-tc-seg button {
  height: 24px;
  padding: 0 5px;
  border: 0;
  border-radius: 3px;
  background: transparent;
  color: var(--dsl-muted);
  font-size: 12px;
}
.dsl-tc-seg button.dsl-on { background: var(--dsl-surface); color: var(--dsl-text); box-shadow: var(--dsl-shadow); }
.dsl-tc-select {
  width: 62px;
  height: 28px;
  padding: 0 4px;
  border: var(--dsl-hairline) solid var(--dsl-border-control);
  border-radius: var(--dsl-radius-sm);
  background: var(--dsl-control);
  color: var(--dsl-text);
  font-size: 12px;
  flex: none;
}
.dsl-tc-send {
  height: 28px;
  padding: 0 8px;
  border: 0;
  border-radius: var(--dsl-radius-sm);
  background: var(--dsl-primary);
  color: var(--dsl-on-primary);
  font-size: 12px;
  flex: none;
}
.dsl-tc-send:hover { background: var(--dsl-primary-hover); }
.dsl-tc-send:disabled { opacity: .55; cursor: default; }
.dsl-term-input-line {
  display: none;
  align-items: center;
  gap: 6px;
  min-height: 28px;
  padding: 3px 8px 3px 4px;
  border-top: var(--dsl-hairline) solid var(--dsl-line);
  background: var(--dsl-surface);
  font: 12px/1.4 var(--dsl-font-mono);
  position: sticky;
  bottom: 0;
  margin-top: auto;
  z-index: 1;
}
.dsl-send-cli .dsl-term-input-line { display: flex; }
.dsl-send-cli .dsl-term-composer { display: none; }
.dsl-term-prompt { color: var(--dsl-primary); font-weight: 600; flex: none; }
.dsl-term-entry {
  flex: 1 1 auto;
  min-width: 1px;
  height: 24px;
  padding: 0;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--dsl-text);
  font: 12px/1.4 var(--dsl-font-mono);
  caret-color: var(--dsl-primary);
}
.dsl-term-entry::placeholder { color: var(--dsl-faint); }
.dsl-term-entry:focus { outline: 0; }
.dsl-pane-send-status {
  padding: 0 8px;
  color: var(--dsl-muted);
  font-size: 12px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dsl-pane-send-status.dsl-send-error { color: var(--dsl-danger); }
.dsl-presence {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  padding: 6px 9px;
  border-bottom: var(--dsl-hairline) solid var(--dsl-line);
  background: var(--dsl-surface-muted);
  color: var(--dsl-text);
  font-size: 12px;
  line-height: 1.45;
  flex: none;
}
.dsl-presence .dsl-dot { margin-top: 5px; }
.dsl-presence-main { display: flex; flex-direction: column; gap: 1px; flex: 1; min-width: 0; }
.dsl-presence-main b { font-size: 12px; }
.dsl-presence-sub { color: var(--dsl-muted); }
.dsl-presence-bit { color: var(--dsl-muted); font-variant-numeric: tabular-nums; }
.dsl-presence-offline {
  border-bottom-color: color-mix(in srgb, var(--dsl-warn) 35%, var(--dsl-line));
  background: var(--dsl-warn-soft);
}
.dsl-presence-offline b { color: var(--dsl-warn); }
.dsl-presence-ambiguous {
  border-bottom-color: color-mix(in srgb, var(--dsl-danger) 35%, var(--dsl-line));
  background: var(--dsl-danger-soft);
}
.dsl-presence-ambiguous b { color: var(--dsl-danger); }
.dsl-presence-reconnecting {
  border-bottom-color: color-mix(in srgb, var(--dsl-primary) 30%, var(--dsl-line));
  background: color-mix(in srgb, var(--dsl-primary) 8%, var(--dsl-surface));
}
.dsl-presence-reconnecting b { color: var(--dsl-primary); }
.dsl-presence-restored {
  border-bottom-color: color-mix(in srgb, var(--dsl-success) 35%, var(--dsl-line));
  background: var(--dsl-success-soft);
}
.dsl-presence-restored b { color: var(--dsl-success-ink); }
.dsl-presence .dsl-btn { width: auto; flex: none; align-self: center; }
.dsl-presence-stream-gap {
  border-bottom-color: color-mix(in srgb, var(--dsl-warn) 35%, var(--dsl-line));
  background: var(--dsl-warn-soft);
}
.dsl-presence-stream-gap b { color: var(--dsl-warn); font-variant-numeric: tabular-nums; }
.dsl-presence-stream-silent {
  border-bottom-color: color-mix(in srgb, var(--dsl-danger) 35%, var(--dsl-line));
  background: var(--dsl-danger-soft);
}
.dsl-presence-stream-silent b { color: var(--dsl-danger); font-variant-numeric: tabular-nums; }
.dsl-presence-stream-lost {
  border-bottom-color: color-mix(in srgb, var(--dsl-warn) 25%, var(--dsl-line));
  background: color-mix(in srgb, var(--dsl-warn) 6%, var(--dsl-surface));
}
.dsl-presence-stream-lost b { color: var(--dsl-muted); font-variant-numeric: tabular-nums; }
.dsl-presence-frozen {
  border-bottom-color: color-mix(in srgb, var(--dsl-line) 90%, var(--dsl-muted));
  background: color-mix(in srgb, var(--dsl-muted) 8%, var(--dsl-surface));
}
.dsl-presence-frozen b { color: var(--dsl-muted); }
.dsl-presence-close-failed {
  border-bottom-color: color-mix(in srgb, var(--dsl-danger) 35%, var(--dsl-line));
  background: var(--dsl-danger-soft);
}
.dsl-presence-close-failed b { color: var(--dsl-danger); }
.dsl-presence-skipped { font-variant-numeric: tabular-nums; }
.dsl-presence-frozen-unshown {
  border-bottom-color: color-mix(in srgb, var(--dsl-line) 80%, var(--dsl-muted));
  background: color-mix(in srgb, var(--dsl-muted) 5%, var(--dsl-surface));
}
.dsl-presence-frozen-unshown b { color: var(--dsl-muted); }
.dsl-term-composer.dsl-offline .dsl-tc-input,
.dsl-term-input-line.dsl-offline .dsl-term-entry { opacity: .7; }
.dsl-term-composer.dsl-offline .dsl-tc-input:disabled { cursor: not-allowed; }
.dsl-pane-error {
  padding: 6px 9px;
  border-bottom: var(--dsl-hairline) solid color-mix(in srgb, var(--dsl-danger) 30%, var(--dsl-line));
  background: var(--dsl-danger-soft);
  color: var(--dsl-danger);
  font-size: 12px;
  line-height: 1.45;
  flex: none;
}
.dsl-pane-error b { display: block; font: var(--dsw-font-xxs-strong-12, 500 12px/18px var(--dsl-font-heading)); }
.dsl-pane-error code { font-family: var(--dsl-font-mono); color: var(--dsl-muted); font-size: 11px; overflow-wrap: anywhere; }
.dsl-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 30px 18px;
  text-align: center;
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
}
.dsl-empty-art { display: grid; place-items: center; width: 46px; height: 46px; border-radius: 12px; background: var(--dsl-accent-soft); color: var(--dsl-accent); }
.dsl-empty-title { margin: 2px 0 0; font: var(--dsw-font-s-strong-14, 500 14px/22px var(--dsl-font-heading)); color: var(--dsl-heading); text-wrap: balance; }
.dsl-empty-body { margin: 0; color: var(--dsl-muted); font-size: 12px; max-width: 52ch; }
.dsl-empty-steps { margin: 1px 0 0; padding-left: 18px; text-align: left; color: var(--dsl-muted); font-size: 12px; line-height: 1.8; max-width: 58ch; }
.dsl-empty-actions { display: flex; align-items: center; gap: 8px; margin-top: 4px; }
.dsl-empty-actions .dsl-btn { width: auto; }
.dsl-scrim {
  position: absolute;
  inset: 0;
  z-index: 20;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding: 28px 16px;
  overflow: auto;
  background: color-mix(in srgb, var(--dsl-bg) 72%, transparent);
  backdrop-filter: blur(2px);
}
.dsl-sheet {
  width: min(560px, 100%);
  border: 0;
  border-radius: var(--dsl-radius-panel);
  background: var(--dsl-surface-muted);
  box-shadow: var(--dsl-elevation-prominent);
  padding: 14px;
  color: var(--dsl-text);
  margin: auto;
}
.dsl-sheet.dsl-sheet-wide { width: min(640px, 100%); }
.dsl-sheet-head { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; }
.dsl-sheet-title { font: var(--dsw-font-base-strong-16, 500 16px/24px var(--dsl-font-heading)); color: var(--dsl-heading); text-wrap: balance; }
.dsl-sheet-subtitle { color: var(--dsl-muted); font-size: 12px; }
.dsl-sheet-head .dsl-spacer { flex: 1; }
.dsl-sheet-body { display: flex; flex-direction: column; gap: 6px; }
.dsl-sheet .dsl-field { grid-template-columns: 156px minmax(0, 1fr); }
.dsl-guard { margin-top: 10px; padding-top: 10px; border-top: var(--dsl-hairline) solid var(--dsl-line); }
.dsl-guard-title { font: var(--dsw-font-xs-strong-13, 500 13px/20px var(--dsl-font-heading)); color: var(--dsl-heading); }
.dsl-guard-options { display: flex; flex-wrap: wrap; gap: 8px 14px; margin-top: 8px; }
.dsl-guard-option { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--dsl-text); }
.dsl-guard-option input { width: 14px; height: 14px; margin: 0; accent-color: var(--dsl-primary); }
.dsl-guard-link { border: 0; padding: 0; background: transparent; color: var(--dsl-text); font: inherit; cursor: pointer; }
.dsl-guard-link:hover { color: var(--dsl-primary); }
.dsl-guard-scrim { z-index: 60; }
.dsl-guard-sheet { display: flex; flex-direction: column; width: min(560px, 100%); max-height: min(640px, calc(100vh - 80px)); overflow: hidden; }
.dsl-guard-sheet .dsl-sheet-head { flex: 0 0 auto; }
.dsl-guard-body { flex: 1 1 auto; min-height: 0; overflow: auto; padding-right: 2px; }
.dsl-guard-table { width: 100%; border-collapse: collapse; font-size: 12px; }
.dsl-guard-table thead th { position: sticky; top: 0; z-index: 1; background: var(--dsl-surface-muted); }
.dsl-guard-table th { text-align: left; color: var(--dsl-muted); font-weight: 500; padding: 6px 8px; border-bottom: var(--dsl-hairline) solid var(--dsl-line); }
.dsl-guard-table td { padding: 7px 8px; border-bottom: var(--dsl-hairline) solid var(--dsl-line); vertical-align: top; }
.dsl-guard-table tr:last-child td { border-bottom: 0; }
.dsl-guard-rule { font-family: var(--dsl-font-mono); font-size: 11px; color: var(--dsl-text); overflow-wrap: anywhere; }
.dsl-guard-count { text-align: right; color: var(--dsl-muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
.dsl-guard-empty { color: var(--dsl-muted); font-size: 12px; padding: 8px 0; }
.dsl-guard-custom-list { display: flex; flex-direction: column; gap: 4px; margin-bottom: 8px; }
.dsl-guard-custom-item { display: flex; align-items: center; gap: 8px; }
.dsl-guard-custom-item .dsl-guard-rule { flex: 1; }
.dsl-guard-custom-row { display: flex; gap: 6px; margin-top: 8px; }
.dsl-guard-custom-row .dsl-input { flex: 1; }
.dsl-sheet-status { color: var(--dsl-success); font-size: 12px; }
.dsl-sheet-status.dsl-sheet-error { color: var(--dsl-danger); }
.dsl-sheet-actions { display: flex; align-items: center; gap: 8px; margin-top: 10px; }
.dsl-sheet-actions .dsl-spacer { flex: 1; }
.dsl-sheet-actions .dsl-btn { width: auto; }
.dsl-history-sheet { width: min(860px, 100%); max-height: min(760px, calc(100vh - 80px)); }
.dsl-history-layout {
  display: grid;
  grid-template-columns: 240px minmax(0, 1fr);
  gap: 10px;
  height: min(60vh, 600px);
  min-height: 320px;
}
.dsl-history-detail {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  min-height: 0;
}
.dsl-history-detail-head {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  min-height: 24px;
}
.dsl-history-detail-title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--dsl-heading-muted);
  font: 400 11px/14px var(--dsl-font-heading);
}
.dsl-switch-field { display: flex; align-items: center; gap: 6px; flex: none; }
.dsl-switch-label { color: var(--dsl-muted); font-size: 11px; }
.dsl-history-list {
  overflow: auto;
  min-height: 0;
  background: var(--dsl-layer);
  border: var(--dsl-hairline) solid var(--dsl-border);
  border-radius: var(--dsl-radius-md);
}
.dsl-history-entry {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border-bottom: var(--dsl-hairline) solid var(--dsl-line);
  cursor: pointer;
}
.dsl-history-entry:last-child { border-bottom: 0; }
.dsl-history-entry:hover { background: var(--dsl-hover); }
.dsl-history-entry.dsl-active {
  background: color-mix(in srgb, var(--dsl-primary) 10%, var(--dsl-layer));
  box-shadow: inset 2px 0 0 var(--dsl-primary);
}
/* The tinted row would otherwise drop the muted secondary text below 4.5:1. */
.dsl-history-entry.dsl-active .dsl-history-entry-main span,
.dsl-history-entry.dsl-active .dsl-history-badge { color: var(--dsl-text); }
.dsl-history-entry.dsl-active .dsl-icon-btn { color: var(--dsl-text); }
.dsl-history-group + .dsl-history-group { border-top: var(--dsl-hairline) solid var(--dsl-line); }
.dsl-history-group-head {
  position: sticky;
  top: 0;
  z-index: 1;
  padding: 4px 8px;
  background: var(--dsl-layer);
  border-bottom: var(--dsl-hairline) solid var(--dsl-line);
  color: var(--dsl-heading-muted);
  font: var(--dsl-font-label);
}
/* Sliding switch. The button is a 26x24 hit target; the track is drawn by
   ::before at 26x16 so the control stays visually small without being a
   sub-24px tap target. */
.dsl-switch {
  position: relative;
  flex: 0 0 auto;
  width: 26px;
  height: 24px;
  padding: 0;
  border: 0;
  background: transparent;
}
.dsl-switch::before {
  content: '';
  position: absolute;
  top: 4px;
  left: 0;
  width: 26px;
  height: 16px;
  border: var(--dsl-hairline) solid var(--dsl-border-strong);
  border-radius: 999px;
  background: var(--dsl-surface);
  transition: background .15s ease, border-color .15s ease;
}
.dsl-switch-knob {
  position: absolute;
  top: 7px;
  left: 3px;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: var(--dsl-muted);
  transition: transform .15s ease, background .15s ease;
}
.dsl-switch-on::before {
  background: color-mix(in srgb, var(--dsl-primary) 20%, var(--dsl-surface));
  border-color: var(--dsl-primary);
}
.dsl-switch-on .dsl-switch-knob { transform: translateX(11px); background: var(--dsl-primary); }
.dsl-history-entry-main { display: flex; flex-direction: column; min-width: 0; flex: 1; gap: 1px; }
.dsl-history-entry-main b,
.dsl-history-entry-main span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsl-history-entry-main b { font: var(--dsl-font-item-mono); color: var(--dsl-heading); }
.dsl-history-entry-main span { color: var(--dsl-muted); font-size: 10px; }
.dsl-history-badge {
  flex: 0 0 auto;
  color: var(--dsl-muted);
  border: var(--dsl-hairline) solid var(--dsl-line);
  border-radius: 4px;
  padding: 1px 5px;
  font: 10px/1.4 var(--dsl-font-mono);
  white-space: nowrap;
}
.dsl-history-content {
  overflow: auto;
  margin: 0;
  padding: 8px;
  background: var(--dsl-surface);
  border: var(--dsl-hairline) solid var(--dsl-border);
  border-radius: var(--dsl-radius-md);
  font: 11px/1.6 var(--dsl-font-mono);
  white-space: pre-wrap;
  word-break: break-all;
}
.dsl-history-viewport {
  min-width: 0;
  min-height: 0;
  flex: 1 1 auto;
  overflow: auto;
  border: var(--dsl-hairline) solid var(--dsl-border);
  border-radius: var(--dsl-radius-md);
  background: var(--dsl-surface);
}
.dsl-history-viewport .dsl-archive-body { border: 0; min-height: 0; max-height: none; }
.dsl-history-log .dsl-log-row {
  display: grid;
  grid-template-columns: 84px minmax(0, 1fr);
  gap: 8px;
  padding: 1px 8px;
}
.dsl-history-log .dsl-log-msg { display: block; white-space: pre-wrap; overflow-wrap: anywhere; }
/* Device output reads green, matching the RX marker in the live view. */
.dsl-history-log .dsl-log-msg-rx { color: var(--dsl-success-ink); }
/* ──── 落盘状态与只读查看器（item 27）─────────────────────────────────────── */
.dsl-log-status-rows { display: flex; flex-direction: column; gap: 1px; margin-top: 2px; }
.dsl-log-status-row { display: flex; align-items: center; gap: 6px; min-width: 0; }
.dsl-log-status {
  flex: 0 0 auto;
  font: 10px/1.5 var(--dsl-font-mono);
  padding: 0 4px;
  border-radius: 3px;
  white-space: nowrap;
}
.dsl-log-status-archived { color: var(--dsl-success-ink); background: var(--dsl-surface-muted); }
.dsl-log-status-none { color: var(--dsl-muted); background: var(--dsl-surface-muted); }
.dsl-log-status-deleted { color: var(--dsl-warn-ink); background: var(--dsl-warn-soft); }
/* 「无记录」必须和「无文件」长得不一样：一个是「会话没产生内容」，一个是「不知道
   为什么没有」。用虚线边框 + 更淡的底色，一眼能分。 */
.dsl-log-status-unrecorded {
  color: var(--dsl-faint);
  background: transparent;
  border: 1px dashed var(--dsl-border);
}
/* 查看器的覆盖范围提示：常驻、显眼，不许只进控制台。 */
.dsl-log-viewer-warning {
  margin: 2px 0 4px;
  padding: 3px 8px;
  border-left: 3px solid var(--dsl-warn);
  background: var(--dsl-warn-soft);
  color: var(--dsl-warn-ink);
  font-size: 11px;
  line-height: 1.5;
}
.dsl-log-status-dir {
  color: var(--dsl-muted);
  font: 10px/1.5 var(--dsl-font-mono);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsl-prune-notice {
  margin: 4px 0 0;
  padding: 2px 0;
  color: var(--dsl-muted);
  font-size: 11px;
}
.dsl-prune-notice.dsl-sheet-error { color: var(--dsl-danger); }
.dsl-field-hint { margin: 2px 0 0; color: var(--dsl-muted); font-size: 11px; }
.dsl-log-viewer-sheet { width: min(980px, calc(100vw - 40px)); max-height: min(780px, calc(100vh - 70px)); }
.dsl-log-viewer-filters { display: flex; flex-wrap: wrap; gap: 10px; align-items: flex-end; }
.dsl-log-viewer-filters .dsl-field { flex: 1 1 200px; }
.dsl-log-viewer-range { display: flex; align-items: center; gap: 6px; }
.dsl-log-viewer-range .dsl-input { width: 90px; }
.dsl-log-viewer-sep { color: var(--dsl-muted); }
.dsl-log-viewer-meta { color: var(--dsl-muted); font-size: 11px; margin: 4px 0; }
.dsl-log-viewer-body {
  min-height: 200px;
  max-height: min(520px, calc(100vh - 280px));
  overflow: auto;
  border: var(--dsl-hairline) solid var(--dsl-border);
  border-radius: var(--dsl-radius-md);
  background: var(--dsl-surface);
}
/* 查看器里每行是「行号 · 时间 · 来源 · 正文」；正文与实时日志同款 nowrap + 省略号，
   DOM 里仍是全文（复制拿原文）。 */
.dsl-log-viewer-body .dsl-log-row {
  display: grid;
  grid-template-columns: 56px 88px 42px minmax(0, 1fr);
  gap: 8px;
  padding: 1px 8px;
}
.dsl-log-viewer-body .dsl-log-index {
  color: var(--dsl-faint);
  font: 11px/1.6 var(--dsl-font-mono);
  text-align: right;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.dsl-archive-sheet { width: min(920px, calc(100vw - 40px)); max-height: min(760px, calc(100vh - 80px)); }
.dsl-archive-meta { color: var(--dsl-muted); font-size: 11px; margin: 2px 0 8px; }
.dsl-archive-body {
  min-height: 180px;
  max-height: min(560px, calc(100vh - 230px));
  overflow: auto;
  border: var(--dsl-hairline) solid var(--dsl-border);
  border-radius: var(--dsl-radius-md);
  background: var(--dsl-surface-muted);
}
.dsl-archive-terminal {
  height: min(480px, calc(100vh - 270px));
  min-height: 200px;
  padding: 4px 6px;
  background: var(--dsl-surface-muted);
}
.dsl-archive-terminal .xterm { height: 100%; }
.dsl-archive-lines {
  margin: 0;
  padding: 8px 10px;
  color: var(--dsl-text);
  font: 12px/1.5 var(--dsl-font-mono);
  white-space: pre;
  tab-size: 4;
}
.dsl-archive-line {
  min-height: 1.5em;
  padding: 0 5px;
  border-radius: 3px;
  white-space: pre;
}
.dsl-archive-line-agent {
  background: var(--dsl-ai-soft);
  color: var(--dsl-ai-ink);
}
.dsl-archive-line-human {
  background: var(--dsl-warn-soft);
  color: var(--dsl-warn);
}
.dsl-archive-terminal-wrap {
  position: relative;
  height: min(560px, calc(100vh - 230px));
  min-height: 180px;
  background: var(--dsl-bg);
}
.dsl-archive-terminal {
  position: absolute;
  inset: 0;
  padding: 4px 6px;
  overflow: hidden;
}
.dsl-archive-terminal .xterm { height: 100%; }
.dsl-archive-fallback {
  position: absolute;
  inset: 0;
  margin: 0;
  overflow: auto;
  background: var(--dsl-bg);
  color: var(--dsl-text);
  font: 12px/1.5 var(--dsl-font-mono);
  white-space: pre;
}
.dsl-archive-empty { padding: 24px 14px; color: var(--dsl-muted); font-size: 12px; }
.dsl-level-row { display: flex; gap: 12px; flex-wrap: wrap; }
.dsl-level-check { display: inline-flex; align-items: center; gap: 5px; color: var(--dsl-muted); font-size: 12px; }
.dsl-level-check input { accent-color: var(--dsl-primary); }
.dsl-source-agent { color: var(--dsw-alias-json-tree-keyword); }
.dsl-source-human { color: var(--dsw-alias-state-warn-primary); }
/* TX attribution matches the SSH input colours: purple for AI, amber for human. */
.dsl-log-row.dsl-source-agent { background: color-mix(in srgb, var(--dsw-alias-json-tree-keyword) 9%, transparent); }
.dsl-log-row.dsl-source-human { background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 10%, transparent); }
.dsl-log-row.dsl-source-agent .dsl-log-msg { color: var(--dsw-alias-json-tree-keyword); }
.dsl-log-row.dsl-source-human .dsl-log-msg { color: var(--dsl-warn-ink); }
.dsl-new-session-summary { cursor: default; }
.dsl-new-session-body { display: flex; flex-direction: column; gap: 6px; }
.dsl-new-session-choices {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 6px;
}
.dsl-new-session-choice {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  min-width: 0;
  padding: 9px;
  border: var(--dsl-hairline) solid var(--dsl-border);
  border-radius: var(--dsl-radius-md);
  background: var(--dsl-surface-muted);
  color: var(--dsl-text);
  text-align: left;
}
.dsl-new-session-choice:hover {
  border-color: var(--dsl-primary);
  background: color-mix(in srgb, var(--dsl-primary) 8%, var(--dsl-surface));
}
.dsl-new-session-choice b { font: var(--dsw-font-xxs-strong-12, 500 12px/18px var(--dsl-font-heading)); color: var(--dsl-heading); }
.dsl-new-session-choice-icon { display: flex; color: var(--dsl-primary); }
.dsl-new-session-actions { display: flex; justify-content: flex-end; gap: 6px; margin-top: 2px; }
.dsl-ssh-form {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 9px;
  border: var(--dsl-hairline) solid var(--dsl-border);
  border-radius: var(--dsl-radius-md);
  background: var(--dsl-surface);
}
.dsl-ssh-form-head { display: flex; align-items: center; gap: 6px; }
.dsl-ssh-form-title { font: var(--dsw-font-xs-strong-13, 500 13px/20px var(--dsl-font-heading)); color: var(--dsl-heading); white-space: nowrap; }
.dsl-ssh-form-head .dsl-spacer { flex: 1; }
.dsl-ssh-form .dsl-field { grid-template-columns: 64px minmax(0, 1fr); margin-bottom: 2px; }
.dsl-ssh-form-actions { display: flex; align-items: center; justify-content: flex-end; gap: 6px; }
.dsl-ssh-draft-body { display: flex; flex-direction: column; gap: 6px; padding: 9px 10px 10px; }
.dsl-ssh-draft-body .dsl-field { grid-template-columns: 96px minmax(0, 1fr); margin-bottom: 2px; }
.dsl-ssh-draft-body .dsl-ssh-form-actions { margin-top: 2px; }
.dsl-ssh-draft-body .dsl-btn { width: auto; }
.dsl-ssh-form-actions .dsl-btn { width: auto; }
.dsl-ssh-error { color: var(--dsl-danger); font-size: 11px; line-height: 1.45; }
.dsl-ssh-error code { color: var(--dsl-muted); font-size: 10.5px; }
.dsl-key-status {
  display: inline-flex;
  align-items: center;
  height: 18px;
  padding: 0 6px;
  border-radius: 4px;
  font-size: 10.5px;
  white-space: nowrap;
  color: var(--dsl-muted);
  background: var(--dsl-surface-muted);
}
.dsl-key-status-managed { color: var(--dsl-success-ink); background: var(--dsl-success-soft); }
.dsl-key-status-external { color: var(--dsl-ai-ink); background: var(--dsl-ai-soft); }
.dsl-key-status-warn { color: var(--dsl-warn); background: var(--dsl-warn-soft); }
.dsl-ssh-hostkey-notice {
  border: var(--dsl-hairline) solid color-mix(in srgb, var(--dsl-warn) 38%, transparent);
  background: var(--dsl-warn-soft);
  color: var(--dsl-muted);
  border-radius: var(--dsl-radius-sm);
  padding: 7px 8px;
  font-size: 11px;
  line-height: 1.5;
}
.dsl-ssh-hostkey-notice b { color: var(--dsl-warn); font-weight: 600; }
.dsl-ssh-hostkey-values { display: flex; flex-direction: column; gap: 2px; margin-top: 3px; }
.dsl-ssh-hostkey-values code { font-family: var(--dsl-font-mono); font-size: 10px; word-break: break-all; }
.dsl-ssh-repair-hint { color: var(--dsl-warn); font-size: 11px; line-height: 1.45; }
.dsl-ssh-hostkey-dot {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  font-size: 10px;
  font-weight: 700;
  color: var(--dsl-warn);
  background: var(--dsl-warn-soft);
  border: var(--dsl-hairline) solid color-mix(in srgb, var(--dsl-warn) 42%, transparent);
}
.dsl-field code,
.dsl-ssh-body code {
  display: block;
  min-width: 0;
  padding: 3px 7px;
  border: var(--dsl-hairline) solid var(--dsl-border-control);
  border-radius: var(--dsl-radius-sm);
  background: var(--dsl-surface-muted);
  color: var(--dsl-text);
  font: 11.5px/1.45 var(--dsl-font-mono);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
@container dsl (max-width: 720px) {
  .dsl-app { min-height: 0; padding: 8px; gap: 8px; }
  .dsl-workspace {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto minmax(0, 1fr);
    overflow: auto;
    gap: 8px;
  }
  .dsl-rail { max-height: 42vh; padding-right: 0; }
  .dsl-terminal-card { min-height: 430px; }
  .dsl-sidebar-collapsed .dsl-workspace { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); }
  .dsl-sidebar-collapsed .dsl-rail { display: none; }
  .dsl-sidebar-collapsed .dsl-terminal-card { min-height: 0; }
}
@container dsl (max-width: 560px) {
  .dsl-appbar { gap: 8px; }
  .dsl-rail-count { font-size: 12px; }
  .dsl-scrim { padding: 12px 8px; }
}
@container dsl-terminal (max-width: 620px) {
  .dsl-tab-scroll { min-height: 30px; }
}
@container dsl-terminal (max-width: 560px) {
  .dsl-terminal-tabs { flex-wrap: wrap; min-height: 0; row-gap: 5px; }
  .dsl-tab-scroll { flex-basis: 100%; order: 1; }
  .dsl-log-row { grid-template-columns: 90px 30px 30px minmax(0, 1fr); padding: 3px 6px; }
  .dsl-pane-actions { gap: 1px; padding: 0 4px; }
  .dsl-pane-actions .dsl-icon-btn { width: 24px; height: 24px; }
  .dsl-pane-metric.dsl-pane-metric-rate { display: none; }
  .dsl-term-composer { gap: 4px; padding: 4px; }
  .dsl-tc-select { width: 58px; }
  .dsl-tc-seg button { padding: 0 4px; }
}
@container dsl-pane (max-width: 320px) {
  .dsl-pane-actions .dsl-pane-metric-rate { display: none; }
  .dsl-pane-actions .dsl-filter-summary { padding: 0 4px; }
  .dsl-pane-actions .dsl-spacer { min-width: 0; }
  .dsl-term-composer { flex-wrap: wrap; gap: 3px; padding: 3px; }
  .dsl-term-composer .dsl-tc-input { flex: 1 1 100%; min-width: 0; }
  .dsl-tc-select { width: 48px; }
  .dsl-tc-seg button { padding: 0 3px; }
  .dsl-tc-send { padding: 0 6px; }
}
/* 这一排什么时候换行，按它单行实际要多宽来定：英文语言包的 Auto-scroll / Filter / rows 比中文宽，
   分栏布局的窄栏又落在另一套图标与间距里——实测同一条 360px 容器，中文单行 359.33px 就够、英文
   要 399.97px，一个固定阈值盖不住两个量集。ui/terminal-view.js 单行时量一次 scrollWidth，装不下就挂
   这个标记，这里只按标记换行：宁可多占一行，也不让 overflow:hidden 把按钮裁掉。 */
.dsl-pane-actions[data-dsl-pane-actions-wrap="true"] {
  flex-wrap: wrap;
  height: auto;
}
/* 单栏、中文、卡片 ≤560px 的窄度量集：指标、过滤与三个 flex:none 的图标按钮不收缩，搜索框最窄
   110px，两个开关被挤窄时只会把文字压成两行——压到极限是 351.33px 内容宽 + 两侧 4px 内边距 =
   359.33px，所以容器 ≤359 一定装不下（320px 下 clear 按钮 337.33..361.33，右边界越出视口
   41.33px），360px 是第一个能单行装下、但余量为 0 的容器。
   注意这条是 ≤359 的**实际判据**，不是兜底：容器查询先换行，JS 量到的是换行后的布局、
   scrollWidth 与 clientWidth 都等于容器宽，所以在 ≤359 永远不会挂标记——这一段的换行由 CSS 定，
   JS 只负责 360 以上（脚本禁用时面板整体不渲染，这条规则也就没有作用对象）。 */
@container dsl-pane (max-width: 359px) {
  .dsl-pane-actions { flex-wrap: wrap; height: auto; }
}
@media (prefers-reduced-motion: reduce) {
  .dsl-panel *,
  .dsl-panel *::before,
  .dsl-panel *::after {
    animation-duration: .001ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: .001ms !important;
  }
}
`;
