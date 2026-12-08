#!/bin/bash
# 雙擊啟動「給同事試用」的版本（macOS）：同一個辦公室網路的電腦、手機都連得到（Wi-Fi、有線都可以）
#   - 資料另外放在 server/trial-data/，不會動到自己平常用的 server/data/（start-backend.command）
#   - 第一次啟動會把測試帳號換成新的密碼，清單存在 server/trial-data/試用帳號密碼.txt
#   - 開著的時候這台 Mac 不會自己睡著；試用完記得關掉（比較省電）
# 關閉：在這個終端機視窗按 Ctrl + C，或直接關掉視窗
cd "$(dirname "$0")" || exit 1
PORT="${TRIAL_PORT:-8092}"
DATA="${TRIAL_DATA:-server/trial-data}"

# 這台 Mac 在辦公室網路裡的位址（Wi-Fi、有線各一個；兩個都接就兩個都列）
ips() { ifconfig | awk '/inet / && $2 != "127.0.0.1" && $2 !~ /^169\.254\./ { print $2 }'; }
show_urls() {
  local list; list=$(ips)
  if [ -z "$list" ]; then
    echo "⚠ 這台 Mac 現在沒有接上網路（Wi-Fi 或網路線），別人連不到。"
    return
  fi
  echo "👉 給同事的網址（用瀏覽器打開；Wi-Fi、有線都可以）："
  for ip in $list; do echo "     http://$ip:$PORT"; done
  printf 'http://%s:%s' "$(echo "$list" | head -n 1)" "$PORT" | pbcopy
  echo "   （第一個網址已經複製好，可以直接貼給同事）"
}

# 已經有一個在跑 → 列網址、打開網頁就好
if lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "試用版已經在跑了。"
  show_urls
  echo "要重新啟動：先到原本那個終端機視窗按 Ctrl + C 關掉，再雙擊這個檔案。"
  [ -z "$NO_OPEN" ] && open "http://127.0.0.1:$PORT"
  exit 0
fi

echo "行政管理系統（給同事試用）"
echo "第一次啟動約需 10 秒；macOS 如果問「要讓 Python 接受連入的連線嗎？」請按「允許」，不然別人連不進來。"
echo
python3 server/server.py "$PORT" --lan --demo --data "$DATA" &
SERVER=$!
caffeinate -i -w "$SERVER" &   # 開著的時候不要睡著；伺服器關掉就一起結束
stop() { trap - INT TERM HUP EXIT; kill "$SERVER" 2>/dev/null; wait "$SERVER" 2>/dev/null; exit 0; }
trap stop INT TERM HUP EXIT

python3 server/trial_setup.py "$PORT" "$DATA"
echo
show_urls
echo "   連不進去：對方的電腦和這台要在同一個辦公室網路（訪客 Wi-Fi 通常不行）；這台 Mac 不能睡著或闔上。"
echo
echo "關閉試用版：按 Ctrl + C"
[ -z "$NO_OPEN" ] && open "http://127.0.0.1:$PORT"
wait "$SERVER"
