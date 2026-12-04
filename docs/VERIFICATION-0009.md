# Verification — Issue 0009

- **Issue:** [0009 — 设置持久化](../issues/0009-settings-persistence.md)
- **Date:** 2026-12-04
- **Environment:** DSH Desktop 0.2.2-rc.5, Windows x64

## Automated checks

`npm test` passes 138/138, including:

- `SerialLogSettingsStore` defaults, valid/invalid field fallback, save merge, storage write failure.
- Model settings: default baud/raw mode, `maxLines`/`maxBytes` in `session/open`, native `autoReconnect` false, last port/baud restore, missing-port fallback.
- Settings UI save success/failure and visible diagnostics.
- All prior 0001–0008 tests remain green.

## DSH activation

The bundle was removed and reinstalled after the settings changes. `plugin_manager` reports `application: applied`, enabled, and Host row `include:serial-log` active.

## Remaining verification

Settings persistence was tested with a fake `localStorage` adapter in the VM, not after a real DSH restart. Visual settings panel interaction remains for user/manual acceptance. The settings stay local; no network path exists.
