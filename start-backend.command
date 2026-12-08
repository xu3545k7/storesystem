#!/bin/bash
# 雙擊啟動行政管理系統（macOS）：同一個辦公室網路的電腦、手機都連得到
#   - 資料在 server/data/（或 server/storage.json 指定的位置，例如 NAS）
#   - 第一次（資料夾是空的）：只建一個系統管理員 admin，暫時密碼顯示在這個視窗，也存在 server/data/管理員暫時密碼.txt
#   - 開著的時候這台 Mac 不會自己睡著（但闔上蓋子還是會）
# 關閉：在這個終端機視窗按 Ctrl + C，或直接關掉視窗
cd "$(dirname "$0")" || exit 1
exec python3 server/launch.py
