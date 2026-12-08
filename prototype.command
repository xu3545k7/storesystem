#!/bin/bash
# 開發用：瀏覽器原型（資料存在瀏覽器裡，不用後端）（macOS）
#   正式使用請雙擊 start.command（Mac）或 start.bat（Windows）
# 關閉：在這個終端機視窗按 Ctrl + C
cd "$(dirname "$0")" || exit 1
PORT=8080
echo "行政管理系統（瀏覽器原型，開發用）：http://localhost:$PORT"
echo "關閉伺服器請按 Ctrl + C"
( sleep 1; open "http://localhost:$PORT" ) &
# 用 serve.py：關閉瀏覽器快取，改了程式重新整理就會生效
python3 serve.py "$PORT"
