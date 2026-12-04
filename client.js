window.__ModuleLoader__.load({
  id: '@local/dsh-serial-log',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    const zh = {
      panel: '串口日志',
      title: '串口日志',
      description: '在 DSH 内查看 ESP32 的串口输出，不必切换到其他串口工具。',
      emptyTitle: '还没有连接串口',
      emptyBody: '连接开发板后，实时日志会显示在这里。当前版本只展示面板壳，不会读取串口数据。',
      step1: '用 USB 线连接开发板。',
      step2: '确认 Windows 设备管理器中出现了新的 COM 口。',
      step3: '在面板中选择端口并开始查看日志。',
      status: '未连接 · 串口访问尚未启用',
      limitation: '当前版本是插件壳，端口发现与串口连接尚未启用；面板不会枚举、打开或读取任何串口。',
    };

    const en = {
      panel: 'Serial Log',
      title: 'Serial Log',
      description: 'Watch ESP32 serial output inside DSH without switching to another serial tool.',
      emptyTitle: 'No serial port connected',
      emptyBody: 'Connect a development board and its live log will appear here. This version only provides the panel shell and does not read any serial data.',
      step1: 'Connect the development board with a USB cable.',
      step2: 'Confirm that Windows Device Manager lists a new COM port.',
      step3: 'Select that port in the panel and start viewing the log.',
      status: 'Not connected · serial access is not enabled yet',
      limitation: 'This version is a plugin shell. Port discovery and serial connections are not enabled yet; the panel does not enumerate, open, or read any serial port.',
    };

    const FALLBACK_TRANSLATE = (key) => en[key] ?? key;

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
  .dsl-empty {
    padding: 24px 18px;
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

    function SerialLogPanel(props) {
      const t = props && typeof props.t === 'function' ? props.t : FALLBACK_TRANSLATE;
      const steps = [t('step1'), t('step2'), t('step3')];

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
          h('div', { className: 'dsl-empty' },
            h('span', { className: 'dsl-empty-art', 'aria-hidden': true }, h(SerialLogIcon, { size: 34 })),
            h('h2', { className: 'dsl-empty-title' }, t('emptyTitle')),
            h('p', { className: 'dsl-empty-body' }, t('emptyBody')),
            h('ol', { className: 'dsl-steps' },
              steps.map((step, index) => h('li', { className: 'dsl-step', key: `step-${index + 1}` },
                h('span', { className: 'dsl-step-index', 'aria-hidden': true }, String(index + 1)),
                h('span', { className: 'dsl-step-text' }, step),
              )),
            ),
          ),
        ),
      );
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register('serialLog', { en, zh }), 'serial-log: locale dictionaries');
        const t = ctx.locale.bind('serialLog');
        ctx.effect(() => ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: 'serial-log',
          locale: 'serialLog',
        }, SerialLogPanel)), 'serial-log: global panel');
        ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: 'serial-log',
          order: 20,
          locale: 'serialLog',
          label: () => t('panel'),
        }, SerialLogIcon)), 'serial-log: sidebar entry');
      },
    };
  },
});