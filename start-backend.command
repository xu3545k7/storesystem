#!/bin/bash
# 雙擊啟動「有後端」的版本（macOS）：資料存在 server/data/db.json，密碼雜湊、登入用 cookie
#   原型（資料存在瀏覽器）仍然是 start.command
# 關閉：在這個終端機視窗按 Ctrl + C
cd "$(dirname "$0")" || exit 1
PORT=8090
URL="http://127.0.0.1:$PORT"

# 已經有一個在跑（之前開的視窗還沒關）→ 直接打開網頁，不要再開第二個
if lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "伺服器已經在跑了：$URL（直接幫你打開網頁）"
  echo "要重新啟動：先到原本那個終端機視窗按 Ctrl + C 關掉，再雙擊這個檔案。"
  open "$URL"
  exit 0
fi

echo "行政管理系統（後端模式）：$URL"
echo "測試帳號：admin / wang / chen / zhang / zhou / lin / li，密碼都是 1234（第一次啟動約需 5 秒）"
echo "關閉伺服器請按 Ctrl + C"
( sleep 7; open "$URL" ) &
python3 server/server.py "$PORT"
