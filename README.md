# DSH Serial Log

A Windows-first DeepSeek Harness (DSH) bundle for viewing serial logs from both USB-UART bridge boards and ESP32 native-USB boards in one place.

## Status

Plugin shell (issue 0001) is implemented. The bundle installs, registers the sidebar entry and global panel, and shows the empty state. Port discovery, serial connections, and log streaming are not implemented yet.

## Development

Run the unit tests with:

```powershell
node --test --test-isolation=none "test/*.test.mjs"
```

Install the local bundle from DSH's Plugins page using **Add plugin**, or point `plugin_manager` at this directory.

## Target Environment

- DSH Desktop `0.2.2-rc.5` or newer
- Windows 10/11, x64
- ESP32 devices connected through:
  - a USB-UART bridge such as CP2102, CH340, or FTDI
  - an ESP32 native USB Serial/JTAG or USB OTG CDC interface

## Documents

- [Product Requirements Document](PRD.md)
- [Issue Index](issues/README.md)

## Planned Shape

- A DSH bundle with a Host half that owns serial-port access.
- A Client half that registers a global **Serial Log** panel in the DSH left sidebar and main area.
- One active serial session at a time in the first release, with fast switching between ports.
- Raw log capture, host timestamps, filters, and optional ESP-IDF log parsing.

## Next Step

Continue with [issue 0002](issues/0002-port-catalog.md) to add port discovery and classification, then connect it to the panel in issue 0003.
