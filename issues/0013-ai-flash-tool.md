# 0013 鈥?AI 鍥轰欢鎺㈡祴銆佺儳褰曡鍒掍笌鍚屾潈鐑у綍

- **Parent:** [PRD](../PRD.md)
- **Type:** AFK
- **Triage:** ready-for-agent

## What to build

涓?AI 澧炲姞涓庝汉绫诲悓鏉冪殑 `serial_flash` 宸ュ叿锛屼娇鐢?ESP32 涓插彛涓嬭浇鑳藉姏锛屽悓鏃朵繚鎸佷汉绫诲彲瑙傚療鐨勫悓涓€ Host 浼氳瘽锛?
- `probe`锛氳皟鐢?`esptool` 鎺㈡祴鑺墖鍨嬪彿銆丮AC銆丗lash 淇℃伅銆?- `plan`锛氳鍙栫敤鎴锋槑纭粰鍑虹殑鍥轰欢鏂囦欢锛岃绠?SHA-256/澶у皬锛岀敓鎴愮鍙ｃ€佽姱鐗囥€佹尝鐗圭巼銆佸亸绉诲拰瀹屾暣鍙傛暟缁勬垚鐨勭儳褰曡鍒掞紝涓嶆墽琛屽啓鎿嶄綔銆?- `flash`锛氭牎楠岄€氳繃鍚庣洿鎺ユ墽琛?`esptool write_flash`锛屼笉闇€瑕佸鎵广€傛墽琛屽墠璋冪敤 `SerialSession.suspendForFlash()` 鏆傚仠鐗╃悊涓插彛璇诲彇浣嗕繚鐣欏悓涓€ session id/缂撳啿/WebSocket 璁㈤槄锛沞sptool stdout/stderr 閫愯鍐欏洖鍚屼竴 `LogRingBuffer`锛岃甯?`source:'flash'`锛涚粨鏉熷悗 `resumeAfterFlash()` 閲嶆柊鎵撳紑鍘熺鍙ｅ苟缁х画鏃ュ織銆?- `erase`锛氱嫭绔?action锛岀洿鎺ユ墽琛?`esptool erase_flash`锛屼笉浼氫綔涓?`flash` 鐨勯粯璁ゅ壇浣滅敤銆?- 鐑у綍鍚庢姤鍛婃湁闄愯緭鍑恒€侀€€鍑虹爜銆佽€楁椂鍜屾牎楠岀粨鏋滐紱浜虹被闈㈡澘鍜?AI `serial_log` 宸ュ叿濮嬬粓璇诲彇鍚屼竴涓€昏緫浼氳瘽鍜岀紦鍐插尯銆?- 娌℃湁娲诲姩 Serial Log 浼氳瘽鏃惰繑鍥炩€滆鍏堢敤 `serial_session` 鎴栭潰鏉胯繛鎺ヨ澶団€濓紝涓嶈嚜鍔ㄦ墦寮€鏂颁細璇濓紱涓嶈兘鍑虹幇 AI/esptool 鍗曠嫭鍗犵敤 COM 鍙ｅ鑷翠汉绫诲け鍘昏瀵熸潈銆?
宸ュ叿鍙傛暟鍜岃竟鐣岋細

- 鍙傛暟鍖呮嫭 `action`銆乣firmwarePath`銆乣portStableId/path`銆乣expectedChip`銆乣baudRate`銆乣offset`锛堟垨鏄庣‘鐨勫啓 flash 鍙傛暟鍒楄〃锛夈€乣eraseAfter`/`verify` 绛夈€?- `firmwarePath` 蹇呴』鏄敤鎴锋槑纭彁渚涙垨鏋勫缓浜х墿璺緞锛涙湭鐭ヨ矾寰?鐩綍/绌烘枃浠舵嫆缁濄€?- 涓嶇寽娴?Flash 鍋忕Щ锛涚己澶辨垨闈炴硶鍋忕Щ杩斿洖 `flash/invalid-plan`銆?- 鏈熸湜鑺墖涓庡疄闄呮帰娴嬩笉涓€鑷存椂涓锛岃繑鍥?`flash/chip-mismatch`銆?- esptool 缂哄け杩斿洖 `flash/esptool-missing`锛屽苟缁欏嚭瀹夎/閰嶇疆鎻愮ず銆?- 鎵€鏈夊懡浠や互鍙傛暟鏁扮粍浼犵粰瀛愯繘绋嬶紝涓嶇粡杩?shell 鎷兼帴锛涜秴鏃跺拰鍙栨秷蹇呴』缁堟瀛愯繘绋嬨€?- 鏃犲鎵归棬妲涳紱AI 涓庝汉绫诲悓鏉冿紝鍙鏍￠獙閫氳繃灏辩洿鎺ュ啓 Flash銆?- 宸ュ叿缁撴灉鏈夌晫锛屼笉鎶婂畬鏁?esptool 杈撳嚭濉炲叆妯″瀷涓婁笅鏂囷紱淇濈暀鍏抽敭閿欒鍜屽熬閮ㄣ€?
## User stories

Covers 57鈥?0 and 73.

## Acceptance criteria

- [ ] `probe` 杩斿洖鑺墖銆丮AC銆丗lash 淇℃伅锛涙棤 esptool 鏃惰繑鍥炴槑纭敊璇€?- [ ] `plan` 杩斿洖鍥轰欢鍝堝笇銆佸ぇ灏忋€佺鍙ｃ€佽姱鐗囥€佸亸绉诲拰瀹屾暣鍛戒护棰勮锛屼笖涓嶈闂覆鍙ｃ€?- [ ] `flash` 涓嶉渶瑕佸鎵广€佷笉闇€瑕?`exec.agent`銆佷笉璋冪敤 `service.requestApproval`锛涙牎楠岄€氳繃鍚庣洿鎺ユ墽琛屻€?- [ ] Host 鍦ㄥ悓涓€涓€昏緫浼氳瘽鍐?`suspendForFlash()`锛宔sptool 杈撳嚭瀹炴椂鍐欏洖鍚屼竴缂撳啿鍖猴紙`source:'flash'`锛夛紝浜虹被闈㈡澘鍜?AI `serial_log` 閮借兘璇诲埌銆?- [ ] `resumeAfterFlash()` 閲嶆柊鎵撳紑鍘熺鍙ｅ苟缁х画涓插彛鏃ュ織锛涗汉绫诲叏绋嬩繚鎸侀潰鏉胯瀵燂紝涓嶅嚭鐜?COM 琚?AI 鐙崰鐨勭┖绐椼€?- [ ] AI 鐨?plan/start/success/failure/resume 浜嬩欢浠?`source:'agent'` 鏃堕棿绾垮啓鍏ュ悓涓€缂撳啿鍖猴紝浜虹被闈㈡澘鍜?`serial_log` 閮藉彲璇汇€?- [ ] `SerialSession` 鐨?id銆佺紦鍐插拰 WebSocket 璁㈤槄鍦?suspend/resume 鍓嶅悗淇濇寔涓嶅彉锛汚I 宸ュ叿涓嶈兘缁曡繃 Host 鍙﹀紑涓插彛/esptool 杩涚▼銆?- [ ] AI 宸ュ叿瓒呮椂銆佸紓甯告垨浼氳瘽鏂紑鏃朵粛鎵ц `resumeAfterFlash()`锛坒inally 璺緞锛夛紝浜虹被鐪嬪埌鎭㈠鎴栨槑纭敊璇€?- [ ] 闈㈡澘鍦?`flashing`/`resuming` 鐘舵€佷繚鎸佹棩蹇楄鍙ｅ拰浼氳瘽锛屼笉鑷姩鍗歌浇銆佷笉娓呯┖宸叉湁鏃ュ織銆?- [ ] `erase` 鏄嫭绔?action锛屼笉鑳界敱 `flash` 闅愬紡瑙﹀彂銆?- [ ] 鑺墖涓嶅尮閰嶃€佸亸绉婚潪娉曘€佸浐浠朵笉瀛樺湪銆乪sptool 缂哄け銆佺鍙ｅ崰鐢ㄩ兘鏈夌嫭绔嬮敊璇爜銆?- [ ] 鐑у綍鍚庤嚜鍔ㄦ仮澶嶄覆鍙ｅ苟鎶撳彇鍚姩鏃ュ織锛屽け璐ユ椂淇濈暀鍙瘖鏂俊鎭€?- [ ] 宸ュ叿鎻忚堪鏄庣‘鈥淎I 涓庝汉绫诲悓鏉冿紝鏃犲鎵癸紱鐑у綍杈撳嚭瀵逛汉绫诲拰 AI 鍙鈥濄€?- [ ] 鍗曞厓娴嬭瘯瑕嗙洊鍥涗釜 action銆佺洿鎺ユ墽琛屻€佹棤瀹℃壒璋冪敤銆乻uspend/resume銆乫lash 杈撳嚭鍐欏洖銆佸懡浠ゅ弬鏁般€侀敊璇爜銆佽秴鏃舵竻鐞嗐€?- [ ] 涓嶆妸鍥轰欢鍐呭鎴栧畬鏁寸儳褰曟棩蹇楀啓鍏?Session log锛涘彧杩斿洖鏈夌晫鎽樿銆?
## Blocked by

- [0003](0003-uart-bridge-log-stream.md)
- [0012](0012-ai-serial-log-tools.md)

## Implementation status

Implemented with the host-owned observation model and human-equal privileges: `serial_flash` plan/probe/flash/erase, direct execution with no approval gate, suspend/resume of the same SerialSession, esptool output and AI timeline events written to the shared buffer with `source` markers, and `finally` resume. Production serial I/O now runs through a forked worker process so native USB handles are released on close; COM18 three-cycle open/close lifecycle and real probe/flash passed live. `npm test` passed 210/210 at slice completion (current suite: 450/450). See [verification](../docs/VERIFICATION-0013.md). Broader hardware matrix remains for issue 0011.
