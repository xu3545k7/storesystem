#!/bin/bash
# 🔒 設定 https（辦公室內網用）：這台電腦自己發憑證，手機裝一次根憑證後就能用 https（收得到跳出的通知、加入主畫面）
#   - 憑證放在 server/https/（ca-key.pem 是私鑰，不要給別人）
#   - 做好後：雙擊 start、開機自動開啟、網頁的「🔄 重新啟動」都會自動多開 https；http 照常可以用（電腦不用裝憑證）
#   - 系統正在跑的話會自動重新啟動一次（大約 10 秒）
#   - IP 換了、憑證快到期：雙擊 start 時自動換新，手機不用重裝（再執行一次這個也可以）
cd "$(dirname "$0")" || exit 1
python3 server/https_cert.py
echo
read -n 1 -s -r -p "按任意鍵關閉這個視窗"
echo
