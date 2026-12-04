# Verification — Issue 0010

- **Issue:** [0010 — 主题、本地化与键盘操作](../issues/0010-theme-locale-shortcuts.md)
- **Date:** 2026-12-04
- **Environment:** DSH Desktop 0.2.2-rc.5, Windows x64

## Automated checks

`npm test` passes 162/162, including:

- Pause/resume, clear, focus search, save, and browser-default prevention via `Ctrl/Cmd` shortcuts.
- Connect/disconnect via `Ctrl/Cmd+Enter`.
- Input/textarea/select/contenteditable shortcut guards.
- EN/ZH shortcut help, `aria-keyshortcuts`, `aria-label`, and log `listbox`/`option` semantics.
- Theme-token assertions for new `.dsl-shortcuts` and `.dsl-copy-status` styles.
- All prior 0001–0009 and 0012 tests remain green.

## DSH activation

The bundle was reinstalled after the shortcut/accessibility changes. `plugin_manager` reports `application: applied`, enabled, and Host row `include:serial-log` active.

## Remaining verification

Keyboard shortcuts and visual accessibility were tested through VM/DOM-like component tests, not a live DSH page or physical keyboard. Dark/light visual review remains for user acceptance.
