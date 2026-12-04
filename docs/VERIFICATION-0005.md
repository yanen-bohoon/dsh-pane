# Verification — Issue 0005

- **Issue:** [0005 — 自动重连与连接状态机](../issues/0005-auto-reconnect.md)
- **Date:** 2026-12-04
- **Environment:** DSH Desktop 0.2.2-rc.5, Windows x64

## Automated checks

`npm test` passes 99/99, including:

- Host `SerialSession` reconnect tests: unexpected transport close with `autoReconnect`, `resolvePort` following a changed COM path, retry delays, manual close cancelling the timer, auto-reconnect disabled, and transport-error reconnect.
- `SerialLogService` stable-ID lookup through the port catalog.
- Client tests: reconnecting state, session retained, badge/hint, port and baud locked, Disconnect available, new COM path shown from a reconnect snapshot, then connected state clears the hint.
- All prior 0001–0004 tests remain green.

## DSH activation

The bundle was removed and reinstalled after the reconnect changes. `plugin_manager` reports `application: applied`, enabled, and Host row `include:serial-log` active.

## Remaining verification

Real device unplug/replug timing and visible reconnect behavior were not exercised in the DSH UI because this session has no authenticated browser control and the current hardware does not expose a controllable native-USB disconnect. The automated fake-transport tests cover the state machine and backoff; issue 0011 must perform the physical hot-plug acceptance.
