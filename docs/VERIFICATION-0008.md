# Verification — Issue 0008

- **Issue:** [0008 — ESP-IDF 解析、过滤、搜索与复制](../issues/0008-esp-idf-parser-and-filters.md)
- **Date:** 2026-12-04
- **Environment:** DSH Desktop 0.2.2-rc.5, Windows x64

## Automated checks

`npm test` passes 129/129, including:

- `parseEspLog`/`parseEspLogLine` table tests for I/W/E/D/V, device time, TAG, ANSI/prefixes, no-TAG, bootloader, panic, and unknown lines.
- Level/TAG/include/exclude filter combinations; internal lines and `exportText()` remain unchanged.
- Case-insensitive search with ANSI-safe highlighting; selection order; copy selected or visible; raw/parsed mode rendering and filter bar.
- All prior 0001–0007 tests remain green.

## DSH activation

The bundle was removed and reinstalled after the parser/filter UI changes. `plugin_manager` reports `application: applied`, enabled, and Host row `include:serial-log` active.

## Remaining verification

Live visual interaction with the filter bar, search highlight, row selection, clipboard, and raw/parsed toggle was not performed because this session has no authenticated browser control. Behavior is covered by VM-level component/model tests and remains for user/manual acceptance.
