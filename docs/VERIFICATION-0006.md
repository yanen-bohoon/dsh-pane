# Verification — Issue 0006

- **Issue:** [0006 — 错误诊断与恢复](../issues/0006-error-diagnostics.md)
- **Date:** 2026-12-04
- **Environment:** DSH Desktop 0.2.2-rc.5, Windows x64

## Automated checks

`npm test` passes 108/108, including:

- Host error-code mapping: `port/busy`, `port/not-found`, `port/driver-missing`, `port/unsupported`, `port/open-failed`; original messages preserved; listeners/transport cleaned after open failure.
- RPC pass-through for `port/*` codes.
- Client diagnostics for every connection error code, Chinese localization, action buttons (`Retry`/`Refresh ports`), raw message and code display, log/selection preservation, and stream/close diagnostics.
- All prior 0001–0005 tests remain green.

## DSH activation

The bundle was reinstalled after the error-diagnostic changes. `plugin_manager` reports `application: applied`, enabled, and Host row `include:serial-log` active.

## Remaining verification

A real busy/occupied CP210x/CH340 port, missing driver, and physical unplug were not reproduced in this session; the mapping is covered by table-driven fake transport tests. Visual error-card rendering remains for user/manual acceptance.
