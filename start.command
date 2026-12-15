#!/bin/bash
# 雙擊啟動行政管理系統（macOS）：同一個辦公室網路的電腦、手機都連得到
#   - 資料在 server/data/（或 server/storage.json 指定的位置，例如 NAS）
#   - 第一次（資料夾是空的）：只建一個系統管理員 admin，暫時密碼顯示在這個視窗，也存在 server/data/管理員暫時密碼.txt
#   - 開著的時候這台 Mac 不會自己睡著（但闔上蓋子還是會）
#   - 系統開在背景：關掉這個視窗也不會停；登入 Mac 後會自動開（預設開著）
# 關閉、重新啟動、不要開機自動開啟：系統管理員登入網頁 → 右上角「🛠️ 系統管理」→「🖥️ 系統開關」
#   （要舊的方式、視窗關掉就停：python3 server/launch.py --foreground）
cd "$(dirname "$0")" || exit 1
exec python3 server/launch.py
