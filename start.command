#!/bin/bash
# 雙擊啟動本機伺服器並開啟瀏覽器（macOS）
# 關閉：在這個終端機視窗按 Ctrl + C
cd "$(dirname "$0")" || exit 1
PORT=8080
echo "行政管理系統：http://localhost:$PORT"
echo "關閉伺服器請按 Ctrl + C"
( sleep 1; open "http://localhost:$PORT" ) &
# 用 serve.py：關閉瀏覽器快取，改了程式重新整理就會生效
python3 serve.py "$PORT"
