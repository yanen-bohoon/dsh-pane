// React runtime, plugin identity, and the shell constants the Client half shares.
//
// The hand-written shell used to declare these for the whole UI. They live in a
// generated region now so that every UI module can be a region too: regions may
// read other regions, they may not read hand-written code (docs/ARCHITECTURE.md).
import { en } from './i18n.js';

export const React = require('react');

export const h = React.createElement;

export const NS = 'serialLog';

export const TAB_ID = '@local/dsh-serial-log/serial-log';

export const FALLBACK_TRANSLATE = (key, params) => {
  const template = en[key] ?? key;
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match);
};

export const KIND_LABEL_KEY = {
  native: 'kindNative',
  bridge: 'kindBridge',
  ssh: 'sshSession',
  unknown: 'kindUnknown',
};

export const useRefSafe = typeof React.useRef === 'function' ? React.useRef : () => ({ current: null });
export const useEffectSafe = typeof React.useEffect === 'function' ? React.useEffect : () => {};
// 写 DOM 的副作用（scrollTop）必须在 paint 之前生效：放进 useEffect 会先画一帧错位。
export const useLayoutEffectSafe = typeof React.useLayoutEffect === 'function'
  ? React.useLayoutEffect
  : useEffectSafe;
export const useStateSafe = typeof React.useState === 'function'
  ? React.useState
  : (initial) => [typeof initial === 'function' ? initial() : initial, () => {}];
