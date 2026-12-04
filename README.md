# DSH Serial Log

A Windows-first DeepSeek Harness (DSH) bundle for viewing serial logs from both USB-UART bridge boards and ESP32 native-USB boards in one place.

## Status

Planning. This repository currently contains the product requirements document; implementation has not started.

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

Implement the MVP described in the PRD, then verify it with real CP210x/CH340 and ESP32-S3/C3 hardware.
