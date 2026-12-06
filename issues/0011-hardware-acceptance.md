# 0011 鈥?鐪熷疄纭欢楠屾敹涓庡彂甯?
- **Parent:** [PRD](../PRD.md)
- **Type:** HITL
- **Triage:** in-progress锛堝緟鐪熷疄纭欢楠屾敹锛?
## What to build

鍦ㄧ湡瀹?Windows + DSH 鐜涓畬鎴?v0.4.0 楠屾敹锛氬畨瑁呮彃浠讹紝浣跨敤 ESP32-S3 鍙?USB 鍙ｃ€丒SP32-C3銆丆P2102銆丆H340 鍜?FTDI 璁惧楠岃瘉 UART 妗ヤ笌鍘熺敓 USB 涓ゆ潯閾捐矾锛涜鐩栨嫈鎻掋€佸浣嶃€佹繁鐫°€丠ub銆乄indows 10/11 鍜岄珮鏃ュ織閫熺巼銆備慨澶嶉獙鏀朵腑鍙戠幇鐨?P0/P1 闂锛屾洿鏂版彃浠惰鎯呮枃妗ｅ拰鍙戝竷璇存槑銆?
杩欐槸鍞竴闇€瑕佷汉宸ュ弬涓庣殑 slice锛屽洜涓洪渶瑕佺湡瀹炲紑鍙戞澘鍜岀墿鐞嗘嫈鎻掓搷浣溿€?
## User stories

Covers 9鈥?3, 29鈥?4, 43.

## Acceptance criteria

- [ ] 鍦?Windows 10 鍜?Windows 11 涓婇兘鑳藉畨瑁呭苟鎵撳紑 IO 宸ヤ綔鍙伴潰鏉裤€?- [ ] ESP32-S3 鐨?UART 妗ュ彛鍜屽師鐢?USB 鍙ｉ兘鑳藉湪 DSH 鍐呯湅鍒板疄鏃舵棩蹇椼€?- [ ] ESP32-C3 鍘熺敓 USB Serial/JTAG 鑳借繛鎺ュ苟鏄剧ず鏃ュ織銆?- [ ] CP2102銆丆H340銆丗TDI 杞帴鏉块兘鑳借繛鎺ュ苟鏄剧ず鏃ュ織銆?- [ ] 鍘熺敓 USB 鎷旀彃銆佸浣嶃€佹繁鐫″悗 2 绉掑唴鑷姩鎭㈠锛涙墜鍔ㄦ柇寮€涓嶉噸杩炪€?- [ ] 鐩磋繛 USB 鍜岀粡杩?USB Hub 涓ょ鏂瑰紡閮介€氳繃銆?- [ ] 1 MB/s 鎸佺画鏃ュ織 10 鍒嗛挓涓嶅穿婧冦€佷笉鏃犻檺澧為暱鍐呭瓨锛孶I 鍙氦浜掋€?- [ ] 鏄庢殫涓婚銆佷腑鑻辨枃銆佺┖鐘舵€併€侀敊璇姸鎬佸拰閿洏鎿嶄綔鍏ㄩ儴浜哄伐澶嶆牳銆?- [ ] 鎻掍欢璇︽儏鏂囨。鍐欐槑涓插彛璁块棶鑼冨洿銆侀┍鍔ㄤ緷璧栧拰宸茬煡闄愬埗銆?- [ ] 鍏ュ彛浣嶄簬浼氳瘽鏍囬鏍忓彸渚ф爮鎺т欢鏃侊紙`conversation.session.header.utilities`锛夛紝鐐瑰嚮鎵撳紑鍙充晶鏍忋€孖O 宸ヤ綔鍙般€峵ab锛涘乏渚ф爮銆屾洿澶氥€嶄笉鍐嶅嚭鐜?Serial Log 鍏ュ彛銆?- [ ] AI `serial_session` 浠庡共鍑€鐘舵€佸彲杩炵画 open/close/open 涓夎疆锛宑lose 鍚庢棤娈嬬暀 `serial-worker` 杩涚▼锛岄潰鏉挎樉绀哄悓涓€ session銆?- [ ] `serial_flash` 浣跨敤榛樿 `verify:true`锛堜笉浼犲凡搴熷純鐨?`--verify`锛夊畬鎴愮湡瀹?probe/flash 澶嶆祴锛屽苟璁板綍 esptool 楠岃瘉杈撳嚭銆?- [ ] 鍙戝竷鍓嶆病鏈夋湭瑙ｅ喅鐨?P0/P1 缂洪櫡锛岄獙鏀惰褰曞綊妗ｅ湪浠撳簱涓€?
## Blocked by

- [0001](0001-plugin-shell.md)
- [0002](0002-port-catalog.md)
- [0003](0003-uart-bridge-log-stream.md)
- [0004](0004-native-usb.md)
- [0005](0005-auto-reconnect.md)
- [0006](0006-error-diagnostics.md)
- [0007](0007-bounded-buffer-and-controls.md)
- [0008](0008-esp-idf-parser-and-filters.md)
- [0009](0009-settings-persistence.md)
- [0010](0010-theme-locale-shortcuts.md)
- [0012](0012-ai-serial-log-tools.md)
- [0013](0013-ai-flash-tool.md)

## Implementation status

Code for all prior issues is complete and installed. Current-machine partial acceptance: Windows 10, COM18 native ESP32-S3 open/close, three-cycle AI session lifecycle, real probe and receiver firmware flash (verify:false), right-sidebar entry implementation, and **450 automated tests pass**. Windows 11, CP210x/CH340/FTDI, C3/S2, hub, hot-plug/deep-sleep, default `verify:true` flash re-test, and 10-minute wall-clock soak remain **pending human hardware acceptance**. See [HARDWARE-ACCEPTANCE.md](../docs/HARDWARE-ACCEPTANCE.md). Do not release until the matrix is complete.

