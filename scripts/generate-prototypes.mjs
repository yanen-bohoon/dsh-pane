#!/usr/bin/env node
/**
 * Generate the design-workbench prototype screens from the real Client render
 * tree and PANEL_CSS. Run after changing client.js UI structure or styles:
 *
 *   node scripts/generate-prototypes.mjs "C:\path\to\design\serial-workbench"
 *
 * The generated HTML intentionally uses the production `dsl-*` DOM and CSS so
 * selecting an element in the prototype maps 1:1 to client.js.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { boot, prepare, renderPanel, makeRouter, sessionList, emitData } from '../test/client-harness.mjs';

const ROOT = path.dirname(fileURLToPath(new URL('../package.json', import.meta.url)));
const CLIENT = path.join(ROOT, 'client.js');
const OUT = process.argv[2];
if (!OUT) {
  console.error('usage: node scripts/generate-prototypes.mjs <design-directory>');
  process.exit(1);
}

const BASE_SESSIONS = sessionList(['s1', 's2']);
const SESSIONS = [
  { ...BASE_SESSIONS[0], origin: 'ai', dshSessionId: 'dsh-demo-a' },
  { ...BASE_SESSIONS[1], origin: 'human', dshSessionId: 'dsh-demo-b' },
  {
    id: 'ssh-1', transport: 'ssh', host: 'srv', user: 'dev', port: 22, label: 'dev@srv',
    state: 'connected', origin: 'human', dshSessionId: 'dsh-demo-b',
  },
];

const EXTRA_SESSIONS = [
  { id: 's3', path: 'COM7', baudRate: 115200, kind: 'bridge', stableId: 'COM7', state: 'connected', origin: 'ai' },
  { id: 's4', path: 'COM9', baudRate: 230400, kind: 'bridge', stableId: 'COM9', state: 'connected', origin: 'human' },
  { id: 's5', path: 'COM11', baudRate: 9600, kind: 'unknown', stableId: 'COM11', state: 'connected', origin: 'ai' },
];

const MODES = {
  single: { layout: 'single', sendMode: 'composer', title: '单终端 · IO 工作台' },
  cli: { layout: 'single', sendMode: 'cli', title: '单终端 · 命令行 · IO 工作台' },
  collapsed: { layout: 'single', sendMode: 'composer', railCollapsed: true, title: '侧栏收起 · IO 工作台' },
  split: { layout: 'split-v', sendMode: 'composer', title: '左右分栏 · IO 工作台' },
  'split-cli': { layout: 'split-v', sendMode: 'cli', title: '左右分栏 · 命令行 · IO 工作台' },
  'split-h': { layout: 'split-h', sendMode: 'composer', title: '上下分栏 · IO 工作台' },
  'split-h-cli': { layout: 'split-h', sendMode: 'cli', title: '上下分栏 · 命令行 · IO 工作台' },
  'tabs-overflow': {
    layout: 'single',
    sendMode: 'composer',
    sessions: [...SESSIONS, ...EXTRA_SESSIONS],
    title: '标签溢出 · IO 工作台',
  },
  'new-session': {
    layout: 'single',
    sendMode: 'composer',
    newSession: 'choose',
    title: '新建会话 · IO 工作台',
  },
  'new-session-com': {
    layout: 'single',
    sendMode: 'composer',
    newSession: 'com',
    title: '新建会话 · COM 口 · IO 工作台',
  },
};

const CSS_HEADER = `/* Generated from client.js PANEL_CSS — regenerate when the panel UI changes. */
:root {
  --dsw-alias-bg-base: var(--bg);
  --dsw-alias-bg-primary: var(--surface);
  --dsw-alias-bg-layer-1: var(--surface-muted);
  --dsw-alias-border-l1: var(--line);
  --dsw-alias-border-l2: var(--line-strong);
  --dsw-alias-button-primary-hover: var(--primary-hover);
  --dsw-alias-interactive-bg-hover: #eef2f8;
  --dsw-alias-json-tree-keyword: var(--ai);
  --dsw-alias-label-on-color: var(--on-primary);
  --dsw-alias-label-primary: var(--text);
  --dsw-alias-label-secondary: var(--muted);
  --dsw-alias-label-tertiary: #7b8798;
  --dsw-alias-state-business-primary: var(--primary);
  --dsw-alias-state-error-primary: var(--danger);
  --dsw-alias-state-success-primary: var(--success);
  --dsw-alias-state-warn-primary: var(--warn);
}
html, body { height: 100%; margin: 0; }
body { overflow: hidden; background: var(--bg); }
`;

const SVG_ATTR = {
  strokeWidth: 'stroke-width',
  strokeLinecap: 'stroke-linecap',
  strokeLinejoin: 'stroke-linejoin',
  strokeDasharray: 'stroke-dasharray',
  fillRule: 'fill-rule',
  clipRule: 'clip-rule',
};

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function styleText(style) {
  if (style === null || typeof style !== 'object') return '';
  return Object.entries(style)
    .filter(([, value]) => value !== undefined && value !== null && value !== false)
    .map(([name, value]) => `${name.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`)}:${value}`)
    .join(';');
}

function renderNode(node, context = {}) {
  if (node === null || node === undefined || node === false || node === true) return '';
  if (typeof node === 'string' || typeof node === 'number') return escapeHtml(node);
  if (Array.isArray(node)) return node.map(item => renderNode(item, context)).join('');
  if (typeof node !== 'object') return '';

  const { type, props = {} } = node;
  if (typeof type === 'function') return renderNode(type(props), context);
  if (type === 'style') return '';

  const tag = String(type);
  if (tag === 'select') return renderSelect(node);
  if (tag === 'option') {
    const selected = String(props.value) === String(context.selectedValue);
    return `<option${props.value === undefined ? '' : ` value="${escapeHtml(props.value)}"`}${selected ? ' selected' : ''}>${renderNode(props.children ?? '', {})}</option>`;
  }

  let attributes = '';
  for (const [name, value] of Object.entries(props)) {
    if (['children', 'key', 'ref', 'value', 'checked'].includes(name) || name.startsWith('on')) continue;
    if (value === undefined || value === null || value === false) continue;
    let attr = name;
    if (name === 'className') attr = 'class';
    else if (name === 'htmlFor') attr = 'for';
    else if (name === 'style') {
      const css = styleText(value);
      if (css !== '') attributes += ` style="${escapeHtml(css)}"`;
      continue;
    } else if (SVG_ATTR[name] !== undefined) {
      attr = SVG_ATTR[name];
    }
    if (value === true) {
      attributes += ` ${attr}`;
      continue;
    }
    attributes += ` ${attr}="${escapeHtml(value)}"`;
  }
  if (tag === 'input') {
    if (props.value !== undefined && props.value !== null) attributes += ` value="${escapeHtml(props.value)}"`;
    if (props.checked === true) attributes += ' checked';
  }

  const VOID = new Set(['input', 'br', 'hr', 'img', 'meta', 'link']);
  if (VOID.has(tag)) return `<${tag}${attributes}>`;
  return `<${tag}${attributes}>${renderNode(props.children ?? '', context)}</${tag}>`;
}

function renderSelect(node) {
  const selected = node.props?.value;
  const children = Array.isArray(node.props?.children)
    ? node.props.children
    : [node.props?.children].filter(item => item !== undefined && item !== null);
  let html = '<select';
  for (const [name, value] of Object.entries(node.props ?? {})) {
    if (['children', 'value', 'key', 'ref', 'onChange', 'onKeyDown'].includes(name) || name.startsWith('on')) continue;
    if (value === false || value === undefined || value === null) continue;
    const attr = name === 'className' ? 'class' : name === 'htmlFor' ? 'for' : name;
    if (value === true) html += ` ${attr}`;
    else html += ` ${attr}="${escapeHtml(value)}"`;
  }
  html += '>';
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined) continue;
    if (child.type !== 'option') {
      html += renderNode(child, { selectedValue: selected });
      continue;
    }
    const optionValue = child.props?.value;
    html += '<option';
    html += optionValue === undefined ? '' : ` value="${escapeHtml(optionValue)}"`;
    if (String(optionValue) === String(selected)) html += ' selected';
    html += `>${renderNode(child.props?.children ?? '', {})}</option>`;
  }
  return `${html}</select>`;
}

function readPanelCss() {
  const source = fs.readFileSync(CLIENT, 'utf8');
  const start = source.indexOf('const PANEL_CSS = `');
  const end = source.indexOf('`;', start);
  return source.slice(start + 'const PANEL_CSS = `'.length, end);
}

async function build(mode) {
  const router = makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions: mode.sessions ?? SESSIONS } },
    'serialLog/session/current': { ok: true, value: { session: null } },
  });
  const booted = boot({ router });
  await prepare(booted);

  const now = Date.now();
  emitData(booted, 's1', [
    { text: 'I (312) boot: ESP-IDF v5.1.2 2nd stage bootloader', hostTime: now - 9000, source: 'device' },
    { text: 'I (321) boot: chip revision: v0.2', hostTime: now - 8800, source: 'device' },
    { text: 'I (498) app_main: IO Workbench receiver starting', hostTime: now - 8400, source: 'device' },
    { text: 'W (512) wifi: RSSI -67 dBm, retrying', hostTime: now - 8100, source: 'device' },
    { text: 'I (604) uart: RX_KEEPALIVE READY', hostTime: now - 7600, source: 'device' },
    { text: 'I (705) app_main: RX_ALIVE n=1', hostTime: now - 7000, source: 'device' },
    { text: 'I (1205) app_main: RX_ALIVE n=2', hostTime: now - 6500, source: 'device' },
    { text: 'E (1488) sensor: read timeout, retry 3/5', hostTime: now - 5800, source: 'device' },
    { text: 'I (1805) app_main: RX_ALIVE n=3', hostTime: now - 5200, source: 'device' },
  ]);
  emitData(booted, 's2', [
    { text: 'I (101) stm32: STM32F4 CDC ready', hostTime: now - 8900, source: 'device' },
    { text: 'I (140) sensor: ADC channel 0 = 2841', hostTime: now - 8300, source: 'device' },
    { text: 'D (220) sensor: calibration loaded', hostTime: now - 7700, source: 'device' },
    { text: 'W (300) link: heartbeat late by 42 ms', hostTime: now - 6900, source: 'device' },
    { text: 'I (420) link: heartbeat ok', hostTime: now - 6100, source: 'device' },
    { text: 'I (780) sensor: ADC channel 1 = 1904', hostTime: now - 5200, source: 'device' },
    { text: 'I (1180) sensor: ADC channel 0 = 2837', hostTime: now - 4400, source: 'device' },
  ]);
  emitData(booted, 'ssh-1', [
    { text: '[input] uname -a', hostTime: now - 7800, source: 'agent', kind: 'input', direction: 'tx' },
    { text: 'Linux dev-host 6.8.0-63-generic #65-Ubuntu SMP x86_64 GNU/Linux', hostTime: now - 7700, source: 'device' },
    { text: 'dev@dev-host:~$ uptime', hostTime: now - 7000, source: 'device' },
    { text: ' 15:34:10 up 3 days, 2 users, load average: 0.12, 0.08, 0.03', hostTime: now - 6900, source: 'device' },
    { text: '[input] pm2 list', hostTime: now - 6100, source: 'agent', kind: 'input', direction: 'tx' },
    { text: '│ id │ name    │ status │ restart │ uptime │', hostTime: now - 6000, source: 'device' },
    { text: '│ 0  │ gateway │ online │ 0       │ 3D     │', hostTime: now - 5900, source: 'device' },
  ]);

  booted.logModel.activateSession('s1');
  if (mode.layout) booted.logModel.setLayout(mode.layout);
  if (mode.layout === 'split-v' || mode.layout === 'split-h') booted.logModel.setSplitSession('s2');
  if (mode.sendMode) booted.logModel.setSendMode(mode.sendMode);
  if (mode.railCollapsed) booted.logModel.setRailCollapsed(true);
  if (mode.newSession) {
    booted.logModel.newSession();
    if (mode.newSession === 'com') {
      booted.logModel.chooseNewSessionKind('com');
      booted.logModel.selectNewSessionPort('COM18');
      booted.logModel.updateNewSessionDraft({ presencePolicy: 'intermittent' });
    }
  }

  const { tree } = renderPanel(booted, 'zh');
  return renderNode(tree);
}

function pageOf(fragment, mode) {
  const title = MODES[mode].title;
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="dsh-design" content="web">
  <title>${escapeHtml(title)}</title>
  <link rel="stylesheet" href="tokens.css">
  <link rel="stylesheet" href="serial-workbench.css">
</head>
<body>
${fragment}
</body>
</html>
`;
}

const css = readPanelCss();
for (const [mode, config] of Object.entries(MODES)) {
  const fragment = await build(config);
  const htmlPath = path.join(OUT, `serial-workbench${mode === 'single' ? '' : `-${mode}`}.html`);
  fs.writeFileSync(htmlPath, pageOf(fragment, mode), 'utf8');
  console.log(htmlPath);
}
fs.writeFileSync(path.join(OUT, 'serial-workbench.css'), `${CSS_HEADER}\n${css}\n\n/* Prototype readability floor: the app renders read-only fields at 11.5px. */\n.dsl-panel .dsl-field code, .dsl-panel .dsl-ssh-body code { font-size: 12px; }\n/* Keep long SSH labels clipped inside the 302px rail instead of painting under the aside tags. */\n.dsl-panel .dsl-session-main { overflow: hidden; }\n.dsl-panel .dsl-session-main span { display: block; max-width: 100%; min-width: 0; }\n`, 'utf8');
