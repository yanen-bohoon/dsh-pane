# Verification — Issue 0001

- **Issue:** [0001 — DSH 插件壳与全局 Serial Log 面板](../issues/0001-plugin-shell.md)
- **Date:** 2026-12-04
- **Environment:** DSH Desktop 0.2.2-rc.5, Electron 44, Node 24, Windows x64

## Automated checks

`npm test` passes 17/17:

- 6 manifest/metadata tests (`test/manifest.test.mjs`)
- 11 client registration/UI tests (`test/client.test.mjs`)

The client tests load the real `client.js` through a fake `window.__ModuleLoader__` and a recording Cordis-shaped context; they assert the `main` and `sidebar.panellist` registrations, locale dictionaries, empty-state copy, theme-token usage, and effect cleanup.

## Bundle installation

`plugin_manager install_bundle` on the repository directory returned:

- `application: applied`
- `enabled: true`
- installed package: `@local/dsh-serial-log@0.1.0`
- row: `serial-log`
- Host entry `include:serial-log` is active

`plugin_manager list_bundles` reports the installed bundle with the expected description and profile link.

## Remaining verification

The visual sidebar entry, main-panel render, Plugins-page metadata, icon, and detail document were not visually confirmed in this session because it has no authenticated browser control over the running DSH window. The installed bundle is active; the user should confirm the entry and panel in the DSH UI.

The disable/uninstall cleanup path is covered by the client effect-cleanup test; it was not exercised against the live profile because doing so would remove the installed bundle during verification.
