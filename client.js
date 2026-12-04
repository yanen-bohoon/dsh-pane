window.__ModuleLoader__.load({
  id: '@local/dsh-serial-log',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    const NS = 'serialLog';

    const zh = {
      panel: '串口日志',
      title: '串口日志',
      description: '在 DSH 内查看 ESP32 的串口输出，不必切换到其他串口工具。',
      emptyTitle: '还没有可用的串口',
      emptyBody: '用 USB 连接开发板后，点击「刷新端口」查看设备列表。当前版本只发现端口，不会打开串口。',
      step1: '用 USB 线连接开发板。',
      step2: '确认 Windows 设备管理器中出现了新的 COM 口。',
      step3: '在下方端口表中选择该端口行；连接与日志查看将在后续版本启用。',
      status: '未连接 · 串口访问尚未启用',
      limitation: '当前版本仍是只读插件壳：会枚举并列出串口，但串口连接与日志读取尚未启用；选择端口不会打开设备。',
      portsHeading: '可用端口',
      refreshPorts: '刷新端口',
      refreshing: '正在刷新端口…',
      loadingHint: '正在查找本机 COM 口。',
      portsFound: '端口：{count}',
      noPorts: '未发现端口',
      loadFailed: '端口列表读取失败',
      retry: '重试',
      errorNoPorts: '没有返回端口数据。请确认 Host 插件已启用，然后重试。',
      tablePort: '端口',
      tableDevice: '设备',
      tableKind: '类型',
      tableChip: '芯片',
      tableIdentity: '序列号 / PNP ID',
      kindNative: '原生 USB',
      kindBridge: 'UART 桥',
      kindUnknown: '未知串口',
      notAvailable: '—',
      vidPid: 'VID {vid} · PID {pid}',
      selectHint: '选中一行只会高亮，连接与打开串口尚未启用。',
    };

    const en = {
      panel: 'Serial Log',
      title: 'Serial Log',
      description: 'Watch ESP32 serial output inside DSH without switching to another serial tool.',
      emptyTitle: 'No serial port available yet',
      emptyBody: 'Connect a development board, then choose Refresh ports to list it. This version only discovers ports and does not open them.',
      step1: 'Connect the development board with a USB cable.',
      step2: 'Confirm that Windows Device Manager lists a new COM port.',
      step3: 'Select that port row below; connecting and viewing logs arrive in a later version.',
      status: 'Not connected · serial access is not enabled yet',
      limitation: 'This version is still a read-only plugin shell: it enumerates and lists serial ports, but serial connections and log reading are not enabled yet; selecting a port does not open the device.',
      portsHeading: 'Available ports',
      refreshPorts: 'Refresh ports',
      refreshing: 'Refreshing ports…',
      loadingHint: 'Looking for COM ports on this computer.',
      portsFound: 'Ports: {count}',
      noPorts: 'No ports found',
      loadFailed: 'Port list failed to load',
      retry: 'Retry',
      errorNoPorts: 'No port data was returned. Check that the Host half is running, then retry.',
      tablePort: 'Port',
      tableDevice: 'Device',
      tableKind: 'Kind',
      tableChip: 'Chip',
      tableIdentity: 'Serial / PNP ID',
      kindNative: 'Native USB',
      kindBridge: 'UART bridge',
      kindUnknown: 'Unknown serial',
      notAvailable: '—',
      vidPid: 'VID {vid} · PID {pid}',
      selectHint: 'Selecting a row only highlights it; connecting and opening the port are not enabled yet.',
    };

    const FALLBACK_TRANSLATE = (key, params) => {
      const template = en[key] ?? key;
      if (!params) return template;
      return template.replace(/\{(\w+)\}/g, (match, name) =>
        Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match);
    };

    const KIND_LABEL_KEY = {
      native: 'kindNative',
      bridge: 'kindBridge',
      unknown: 'kindUnknown',
    };
    const KIND_CLASS = {
      native: 'dsl-badge-native',
      bridge: 'dsl-badge-bridge',
      unknown: 'dsl-badge-unknown',
    };

    const EMPTY_SNAPSHOT = Object.freeze({
      status: 'idle',
      ports: Object.freeze([]),
      error: null,
      selectedStableId: null,
      lastUpdated: null,
    });

    const NO_MODEL_SNAPSHOT = Object.freeze({ ...EMPTY_SNAPSHOT, status: 'ready' });

    const NO_MODEL = Object.freeze({
      subscribe: () => () => {},
      getSnapshot: () => NO_MODEL_SNAPSHOT,
      select: () => {},
      refresh: () => Promise.resolve(),
      dispose: () => {},
    });

    function textValue(value) {
      if (typeof value === 'string') return value.trim();
      if (value === null || value === undefined) return '';
      return String(value).trim();
    }

    function normalizePort(port) {
      if (port === null || typeof port !== 'object') return null;
      const path = textValue(port.path);
      if (path === '') return null;
      const serialNumber = textValue(port.serialNumber);
      const pnpId = textValue(port.pnpId);
      const stableId = textValue(port.stableId) || serialNumber || pnpId || path;
      return Object.freeze({
        path,
        name: textValue(port.name) || path,
        manufacturer: textValue(port.manufacturer),
        serialNumber,
        pnpId,
        vendorId: textValue(port.vendorId),
        productId: textValue(port.productId),
        kind: port.kind === 'native' || port.kind === 'bridge' ? port.kind : 'unknown',
        chip: textValue(port.chip),
        stableId,
      });
    }

    function normalizePorts(value) {
      if (value === null || typeof value !== 'object' || !Array.isArray(value.ports)) return null;
      const ports = [];
      for (const port of value.ports) {
        const normalized = normalizePort(port);
        if (normalized) ports.push(normalized);
      }
      return Object.freeze(ports);
    }

    function normalizeError(value, fallbackCode) {
      const source = value !== null && typeof value === 'object' ? value : {};
      return Object.freeze({
        code: typeof source.code === 'string' && source.code !== '' ? source.code : fallbackCode,
        message: typeof source.message === 'string' ? source.message : '',
        details: source.details !== null && typeof source.details === 'object' ? source.details : {},
      });
    }

    function errorFromResult(result) {
      if (result !== null && typeof result === 'object' && result.ok === false) {
        return normalizeError(result.error, 'port/list-failed');
      }
      return normalizeError({}, 'port/list-failed');
    }

    function errorFromThrow(error) {
      const message = error !== null && typeof error === 'object' && typeof error.message === 'string'
        ? error.message
        : String(error);
      return normalizeError({ code: 'connection/rpc-failed', message }, 'connection/rpc-failed');
    }

    /** Pure port-list state store; the panel owns one instance. */
    class PortListModel {
      #request = null;
      #controller = null;
      #requestId = 0;
      #disposed = false;
      #listeners = new Set();
      #snapshot = EMPTY_SNAPSHOT;
      #loadPorts;
      #now;

      constructor(loadPorts, now = () => Date.now()) {
        if (typeof loadPorts !== 'function') throw new TypeError('PortListModel needs a load function');
        this.#loadPorts = loadPorts;
        this.#now = now;
      }

      getSnapshot = () => this.#snapshot;

      subscribe = (listener) => {
        if (this.#disposed || typeof listener !== 'function') return () => {};
        this.#listeners.add(listener);
        if (this.#snapshot.status === 'idle') void this.refresh();
        return () => {
          this.#listeners.delete(listener);
        };
      };

      refresh = () => {
        if (this.#disposed) return Promise.resolve();
        if (this.#request !== null) return this.#request;

        const requestId = this.#requestId + 1;
        this.#requestId = requestId;
        const controller = new AbortController();
        this.#controller = controller;

        let resolveRequest;
        let rejectRequest;
        const request = new Promise((resolve, reject) => {
          resolveRequest = resolve;
          rejectRequest = reject;
        });
        this.#request = request;
        request.then(
          () => {
            if (this.#request === request && this.#requestId === requestId) {
              this.#request = null;
              this.#controller = null;
            }
          },
          () => {
            if (this.#request === request && this.#requestId === requestId) {
              this.#request = null;
              this.#controller = null;
            }
          },
        );

        this.#publish({ ...this.#snapshot, status: 'loading', error: null });
        this.#load(requestId, controller).then(resolveRequest, rejectRequest);
        return request;
      };

      select = (stableId) => {
        if (this.#disposed) return;
        let next = null;
        if (typeof stableId === 'string' && stableId !== '') {
          next = this.#snapshot.ports.some(port => port.stableId === stableId)
            ? stableId
            : this.#snapshot.selectedStableId;
        }
        if (next === this.#snapshot.selectedStableId) return;
        this.#publish({ ...this.#snapshot, selectedStableId: next });
      };

      dispose = () => {
        if (this.#disposed) return;
        this.#disposed = true;
        this.#requestId += 1;
        this.#controller?.abort();
        this.#controller = null;
        this.#request = null;
        this.#listeners.clear();
      };

      async #load(requestId, controller) {
        try {
          const result = await this.#loadPorts(controller.signal);
          if (this.#disposed || requestId !== this.#requestId) return;
          if (result === null || typeof result !== 'object' || result.ok !== true) {
            this.#publish({ ...this.#snapshot, status: 'error', error: errorFromResult(result) });
            return;
          }
          const ports = normalizePorts(result.value);
          if (ports === null) {
            this.#publish({
              ...this.#snapshot,
              status: 'error',
              error: normalizeError({ code: 'serialLog/invalid-response' }, 'serialLog/invalid-response'),
            });
            return;
          }
          const selectedStableId = this.#snapshot.selectedStableId !== null
            && ports.some(port => port.stableId === this.#snapshot.selectedStableId)
            ? this.#snapshot.selectedStableId
            : null;
          this.#publish({
            status: 'ready',
            ports,
            error: null,
            selectedStableId,
            lastUpdated: this.#now(),
          });
        } catch (error) {
          if (this.#disposed || requestId !== this.#requestId || controller.signal.aborted) return;
          this.#publish({ ...this.#snapshot, status: 'error', error: errorFromThrow(error) });
        }
      }

      #publish(snapshot) {
        if (this.#disposed) return;
        this.#snapshot = Object.freeze(snapshot);
        for (const listener of [...this.#listeners]) {
          try {
            listener();
          } catch {
            // A bad subscriber must not break the next refresh.
          }
        }
      }
    }

    const PANEL_CSS = `
.dsl-panel {
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  min-height: 0;
  flex: 1 1 auto;
  overflow-y: auto;
  color: var(--dsw-alias-label-primary);
  font: inherit;
}
.dsl-page {
  box-sizing: border-box;
  width: 100%;
  max-width: 880px;
  margin: 0 auto;
  padding: calc(24px + var(--dsh-frame-top-clearance, 0px)) clamp(20px, 4vw, 44px) 48px;
  display: flex;
  flex-direction: column;
  gap: 18px;
}
.dsl-head {
  display: flex;
  align-items: flex-start;
  gap: 14px;
  flex-wrap: wrap;
}
.dsl-mark {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 12px;
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-brand-primary);
}
.dsl-heading {
  flex: 1 1 260px;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.dsl-title {
  margin: 0;
  color: var(--dsw-alias-label-primary);
  font-size: 20px;
  font-weight: 600;
  line-height: 28px;
  letter-spacing: -0.2px;
}
.dsl-desc {
  margin: 0;
  color: var(--dsw-alias-label-secondary);
  font-size: 13px;
  line-height: 20px;
}
.dsl-status {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  padding: 5px 10px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 18px;
}
.dsl-status-dot {
  flex: 0 0 auto;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--dsw-alias-state-warn-primary);
}
.dsl-note {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 12px 14px;
  border: 1px solid var(--dsw-alias-state-warn-secondary);
  border-left: 3px solid var(--dsw-alias-state-warn-primary);
  border-radius: 10px;
  background: var(--dsw-alias-state-warn-tertiary);
  color: var(--dsw-alias-state-warn-label);
  font-size: 12px;
  line-height: 19px;
}
.dsl-note-glyph {
  flex: 0 0 auto;
  margin-top: 1px;
}
.dsl-note-text {
  min-width: 0;
}
.dsl-ports {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.dsl-toolbar {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.dsl-toolbar-copy {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.dsl-ports-title {
  margin: 0;
  color: var(--dsw-alias-label-primary);
  font-size: 15px;
  font-weight: 600;
  line-height: 22px;
}
.dsl-list-status {
  margin: 0;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 18px;
}
.dsl-button {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 7px 12px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 12px;
  line-height: 18px;
  cursor: pointer;
}
.dsl-button:hover:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover);
}
.dsl-button:disabled {
  cursor: default;
  opacity: 0.6;
}
.dsl-button:focus-visible {
  outline: 2px solid var(--dsw-alias-state-business-primary);
  outline-offset: 2px;
}
.dsl-loading {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 16px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 12px;
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-secondary);
  font-size: 13px;
  line-height: 20px;
}
.dsl-spinner {
  flex: 0 0 auto;
  width: 14px;
  height: 14px;
  border: 2px solid var(--dsw-alias-border-l2);
  border-top-color: var(--dsw-alias-state-business-primary);
  border-radius: 50%;
  animation: dsl-spin 0.9s linear infinite;
}
@keyframes dsl-spin {
  to { transform: rotate(360deg); }
}
.dsl-error {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 14px;
  border: 1px solid var(--dsw-alias-state-error-primary);
  border-left: 3px solid var(--dsw-alias-state-error-primary);
  border-radius: 10px;
  background: var(--dsw-alias-bg-layer-1);
}
.dsl-error-copy {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.dsl-error-title {
  margin: 0;
  color: var(--dsw-alias-state-error-primary);
  font-size: 13px;
  font-weight: 600;
  line-height: 20px;
}
.dsl-error-body {
  margin: 0;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 18px;
  overflow-wrap: anywhere;
}
.dsl-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: clamp(28px, 5vw, 48px) clamp(20px, 4vw, 40px);
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 16px;
  background: var(--dsw-alias-card-fill);
  text-align: center;
}
.dsl-empty-art {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 64px;
  height: 64px;
  border-radius: 18px;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary);
}
.dsl-empty-title {
  margin: 0;
  color: var(--dsw-alias-label-primary);
  font-size: 16px;
  font-weight: 600;
  line-height: 24px;
}
.dsl-empty-body {
  max-width: 46ch;
  margin: 0;
  color: var(--dsw-alias-label-secondary);
  font-size: 13px;
  line-height: 20px;
}
.dsl-steps {
  display: flex;
  flex-direction: column;
  gap: 10px;
  width: 100%;
  max-width: 520px;
  margin: 16px 0 0;
  padding: 0;
  list-style: none;
  text-align: left;
}
.dsl-step {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 10px 12px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 10px;
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-secondary);
  font-size: 13px;
  line-height: 19px;
}
.dsl-step-index {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 50%;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-primary);
  font-size: 11px;
  font-weight: 600;
}
.dsl-step-text {
  min-width: 0;
}
.dsl-table-wrap {
  overflow-x: auto;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 12px;
  background: var(--dsw-alias-bg-layer-1);
}
.dsl-table {
  width: 100%;
  min-width: 640px;
  border-collapse: collapse;
  font-size: 13px;
}
.dsl-th {
  padding: 10px 12px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  color: var(--dsw-alias-label-tertiary);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.04em;
  line-height: 16px;
  text-align: left;
  text-transform: uppercase;
  white-space: nowrap;
}
.dsl-row {
  cursor: pointer;
}
.dsl-row:focus-visible {
  outline: 2px solid var(--dsw-alias-state-business-primary);
  outline-offset: -2px;
}
.dsl-row > .dsl-cell {
  padding: 10px 12px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  color: var(--dsw-alias-label-secondary);
  vertical-align: top;
}
.dsl-row:last-child > .dsl-cell {
  border-bottom-style: none;
}
.dsl-row:hover > .dsl-cell {
  background: var(--dsw-alias-interactive-bg-hover);
}
.dsl-row-selected > .dsl-cell,
.dsl-row-selected:hover > .dsl-cell {
  background: var(--dsw-alias-state-business-tertiary);
}
.dsl-path {
  display: block;
  color: var(--dsw-alias-label-primary);
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 12px;
  font-weight: 600;
}
.dsl-device {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.dsl-device-name {
  color: var(--dsw-alias-label-primary);
  overflow-wrap: anywhere;
}
.dsl-device-meta {
  color: var(--dsw-alias-label-tertiary);
  font-size: 11px;
  line-height: 16px;
}
.dsl-badge {
  display: inline-flex;
  align-items: center;
  padding: 2px 7px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 999px;
  font-size: 11px;
  line-height: 16px;
  white-space: nowrap;
}
.dsl-badge-native {
  border-color: var(--dsw-alias-state-success-primary);
  background: var(--dsw-alias-state-success-tertiary);
  color: var(--dsw-alias-state-success-primary);
}
.dsl-badge-bridge {
  border-color: var(--dsw-alias-state-business-primary);
  background: var(--dsw-alias-state-business-tertiary);
  color: var(--dsw-alias-state-business-primary);
}
.dsl-badge-unknown {
  border-color: var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary);
}
.dsl-chip {
  color: var(--dsw-alias-label-secondary);
}
.dsl-identity {
  color: var(--dsw-alias-label-secondary);
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 12px;
  overflow-wrap: anywhere;
}
.dsl-select-hint {
  margin: 0;
  color: var(--dsw-alias-label-tertiary);
  font-size: 11px;
  line-height: 17px;
}
@media (max-width: 640px) {
  .dsl-page {
    padding-top: calc(20px + var(--dsh-frame-top-clearance, 0px));
    padding-bottom: 36px;
  }
  .dsl-head {
    gap: 12px;
  }
  .dsl-status {
    order: 3;
    width: 100%;
    justify-content: flex-start;
  }
  .dsl-toolbar {
    align-items: stretch;
  }
  .dsl-button {
    width: 100%;
  }
  .dsl-error {
    flex-direction: column;
  }
  .dsl-empty {
    padding: 24px 18px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .dsl-spinner {
    animation: none;
  }
}
`;

    function SerialLogIcon({ size = 16, active = false } = {}) {
      return h('svg', {
        viewBox: '0 0 24 24',
        width: size,
        height: size,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        focusable: false,
        style: { display: 'block', flex: '0 0 auto', opacity: active ? 1 : 0.85 },
      },
        h('rect', { x: 2.75, y: 4, width: 11.5, height: 9, rx: 2 }),
        h('path', { d: 'm6 7 2 2-2 2' }),
        h('path', { d: 'M10 11h2' }),
        h('path', { d: 'M16.5 7.5c2 1.2 3.2 3.2 3.2 5.5s-1.2 4.3-3.2 5.5' }),
        h('path', { d: 'M18.5 10.2c.8.8 1.2 1.7 1.2 2.8s-.4 2-1.2 2.8' }),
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

    function renderEmptyState(t) {
      return h('div', { className: 'dsl-empty' },
        h('span', { className: 'dsl-empty-art', 'aria-hidden': true }, h(SerialLogIcon, { size: 34 })),
        h('h2', { className: 'dsl-empty-title' }, t('emptyTitle')),
        h('p', { className: 'dsl-empty-body' }, t('emptyBody')),
        h('ol', { className: 'dsl-steps' },
          [t('step1'), t('step2'), t('step3')].map((step, index) => h('li', { className: 'dsl-step', key: `step-${index + 1}` },
            h('span', { className: 'dsl-step-index', 'aria-hidden': true }, String(index + 1)),
            h('span', { className: 'dsl-step-text' }, step),
          )),
        ),
      );
    }

    function renderPortRow(t, port, selectedStableId, model) {
      const selected = port.stableId === selectedStableId;
      const meta = [];
      if (port.manufacturer) meta.push(port.manufacturer);
      if (port.vendorId || port.productId) {
        meta.push(t('vidPid', {
          vid: port.vendorId || t('notAvailable'),
          pid: port.productId || t('notAvailable'),
        }));
      }
      const identity = port.serialNumber || port.pnpId || t('notAvailable');
      const kind = port.kind in KIND_LABEL_KEY ? port.kind : 'unknown';
      return h('tr', {
        key: port.stableId,
        className: selected ? 'dsl-row dsl-row-selected' : 'dsl-row',
        'data-stable-id': port.stableId,
        'aria-selected': selected,
        tabIndex: 0,
        onClick: () => model.select(port.stableId),
        onKeyDown: (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            model.select(port.stableId);
          }
        },
      },
        h('td', { className: 'dsl-cell' }, h('span', { className: 'dsl-path' }, port.path)),
        h('td', { className: 'dsl-cell' },
          h('span', { className: 'dsl-device' },
            h('span', { className: 'dsl-device-name' }, port.name),
            meta.map((line, index) => h('span', { className: 'dsl-device-meta', key: `meta-${index}` }, line)),
          ),
        ),
        h('td', { className: 'dsl-cell' },
          h('span', { className: `dsl-badge ${KIND_CLASS[kind]}` }, t(KIND_LABEL_KEY[kind])),
        ),
        h('td', { className: 'dsl-cell' },
          h('span', { className: 'dsl-chip' }, port.chip || t('notAvailable')),
        ),
        h('td', { className: 'dsl-cell' },
          h('span', { className: 'dsl-identity' }, identity),
        ),
      );
    }

    function renderPortTable(t, ports, selectedStableId, model) {
      return h('div', { className: 'dsl-table-wrap' },
        h('table', { className: 'dsl-table' },
          h('thead', null,
            h('tr', null,
              h('th', { className: 'dsl-th', scope: 'col' }, t('tablePort')),
              h('th', { className: 'dsl-th', scope: 'col' }, t('tableDevice')),
              h('th', { className: 'dsl-th', scope: 'col' }, t('tableKind')),
              h('th', { className: 'dsl-th', scope: 'col' }, t('tableChip')),
              h('th', { className: 'dsl-th', scope: 'col' }, t('tableIdentity')),
            ),
          ),
          h('tbody', null,
            ports.map(port => renderPortRow(t, port, selectedStableId, model)),
          ),
        ),
      );
    }

    function renderPortSection(t, snapshot, model) {
      const ports = Array.isArray(snapshot.ports) ? snapshot.ports : [];
      const status = snapshot.status;
      const hasPorts = ports.length > 0;
      const busy = status === 'loading';
      const statusText = status === 'error'
        ? t('loadFailed')
        : status === 'ready'
          ? (ports.length === 0 ? t('noPorts') : t('portsFound', { count: ports.length }))
          : t('refreshing');

      return h('section', { className: 'dsl-ports', 'aria-label': t('portsHeading') },
        h('div', { className: 'dsl-toolbar' },
          h('div', { className: 'dsl-toolbar-copy' },
            h('h2', { className: 'dsl-ports-title' }, t('portsHeading')),
            h('p', { className: 'dsl-list-status', role: 'status', 'aria-live': 'polite' }, statusText),
          ),
          h('button', {
            type: 'button',
            className: 'dsl-button',
            disabled: busy,
            'aria-busy': busy ? 'true' : undefined,
            onClick: () => model.refresh(),
          }, busy ? t('refreshing') : t('refreshPorts')),
        ),
        status === 'error' ? h('div', { className: 'dsl-error', role: 'alert' },
          h('div', { className: 'dsl-error-copy' },
            h('p', { className: 'dsl-error-title' }, t('loadFailed')),
            h('p', { className: 'dsl-error-body' },
              snapshot.error && snapshot.error.message ? snapshot.error.message : t('errorNoPorts')),
          ),
          h('button', { type: 'button', className: 'dsl-button', onClick: () => model.refresh() }, t('retry')),
        ) : null,
        (status === 'idle' || status === 'loading') && !hasPorts ? h('div', { className: 'dsl-loading' },
          h('span', { className: 'dsl-spinner', 'aria-hidden': true }),
          h('span', null, t('loadingHint')),
        ) : null,
        hasPorts ? renderPortTable(t, ports, snapshot.selectedStableId, model) : null,
        !hasPorts && (status === 'ready' || status === 'error') ? renderEmptyState(t) : null,
        hasPorts ? h('p', { className: 'dsl-select-hint' }, t('selectHint')) : null,
      );
    }

    function SerialLogPanel(props) {
      const t = props && typeof props.t === 'function' ? props.t : FALLBACK_TRANSLATE;
      const model = props && props.model
        && typeof props.model.subscribe === 'function'
        && typeof props.model.getSnapshot === 'function'
        ? props.model
        : NO_MODEL;
      const snapshot = React.useSyncExternalStore(model.subscribe, model.getSnapshot);

      return h('section', { className: 'dsl-panel', 'aria-label': t('title') },
        h('style', null, PANEL_CSS),
        h('div', { className: 'dsl-page' },
          h('header', { className: 'dsl-head' },
            h('span', { className: 'dsl-mark', 'aria-hidden': true }, h(SerialLogIcon, { size: 23, active: true })),
            h('div', { className: 'dsl-heading' },
              h('h1', { className: 'dsl-title' }, t('title')),
              h('p', { className: 'dsl-desc' }, t('description')),
            ),
            h('span', { className: 'dsl-status' },
              h('span', { className: 'dsl-status-dot', 'aria-hidden': true }),
              t('status'),
            ),
          ),
          h('div', { className: 'dsl-note', role: 'note' },
            h(WarningGlyph, null),
            h('p', { className: 'dsl-note-text' }, t('limitation')),
          ),
          renderPortSection(t, snapshot, model),
        ),
      );
    }

    return {
      inject: ['slots', 'locale', 'connection'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'serial-log: locale dictionaries');
        const t = ctx.locale.bind(NS);
        const model = new PortListModel(
          signal => ctx.connection.rpc.call('/api', 'serialLog/ports/list', {}, signal),
        );
        ctx.effect(() => () => model.dispose(), 'serial-log: port list model');
        ctx.effect(() => ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: 'serial-log',
          locale: NS,
          inject: () => ({ model }),
        }, SerialLogPanel)), 'serial-log: global panel');
        ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: 'serial-log',
          order: 20,
          locale: NS,
          label: () => t('panel'),
        }, SerialLogIcon)), 'serial-log: sidebar entry');
      },
    };
  },
});