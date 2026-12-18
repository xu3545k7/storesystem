# 安全與 HTTPS

## 為什麼要 HTTPS

用 `--lan` 開放給同一個網路的電腦、手機連線時，預設是 **HTTP**，有兩個問題：

1. **沒有加密**：同一個網路的人有機會看到傳輸內容，包括登入密碼。
2. **瀏覽器不給功能**：不是安全連線（https）的網頁，瀏覽器不讓它
   - 跳出系統通知（手機、電腦都一樣），
   - 註冊 service worker（`src/sw.js`，手機跳通知要靠它），
   - 在 iPhone 上「加入主畫面」後收通知。

在伺服器那台電腦用 `http://127.0.0.1`（或 `:8090`）開不受影響（瀏覽器把本機視為安全連線）。

「我的帳號 → 🔔 通知設定」會說明現在為什麼不能開通知（不是 https、iPhone 要先加入主畫面…）；不是 https 時有「🔒 改用 https」按鈕，一步一步教手機怎麼改。

## 開 HTTPS 的方法

選一個就好。

### 最簡單：這台電腦自己發憑證（雙擊 `https.command`，固定 IP 最適合）

1. 在架系統的電腦雙擊程式資料夾裡的 **`https.command`**（Windows：`https.bat`，要有 openssl，裝 Git for Windows 就有）。
   - 會在 `server/https/` 做一張**根憑證**（10 年）和一張**伺服器憑證**（寫上這台的 IP、`電腦名稱.local`，820 天）。
   - Mac 會問登入密碼：讓這台 Mac 自己也信任（這台用 https 打開不會跳警告）。
   - 系統正在跑的話會自動重新啟動一次（大約 10 秒）。
2. 之後**雙擊 start、開機自動開啟、網頁的「🔄 重新啟動」都會自動多開一個 https**：
   - http 照常（埠 80 或 8090～），**電腦不用改、不用裝憑證**。
   - https 在 443（不能用時 8443～8462；Mac 只開在有線網路時通常是 8443）。網址列在啟動視窗、「🖥️ 系統開關」。
3. **每支手機做一次**：手機用原本的 http 網址登入 → 首頁「🔒 怎麼改」（或「👤 我的帳號 → 🔔 通知設定 → 🔒 改用 https」）：
   1. 「📥 下載憑證」（`/ca.crt`，只是根憑證公開的那一半）。也可以在 Mac 用 AirDrop 傳 `server/https/ca.pem`（最安全）。
   2. iPhone／iPad：設定 → 已下載描述檔 → 安裝；再到 設定 → 一般 → 關於本機 → 憑證信任設定，把「Storesystem Office CA」打開。
      Android：設定裡搜尋「憑證」→ 安裝憑證 → CA 憑證 → 選 `storesystem-ca`。
   3. 用 https 網址打開、登入；iPhone 再「分享 → 加入主畫面」，從主畫面打開，到「👤 我的帳號」開啟系統通知。

說明：

- **IP 換了、伺服器憑證快到期（剩 30 天）**：雙擊 start 或按「🔄 重新啟動」時自動換新，**手機不用重裝**（手機信任的是根憑證）。
- **`server/https/ca-key.pem` 是根憑證的私鑰**：只留在這台，不要給別人、不要放上網（已經在 `.gitignore`）。
  根憑證限定只能發 `.local`、`localhost` 的名稱（nameConstraints）：萬一私鑰外流，也不能拿來冒充銀行、Google 這類網站。
  （只限名稱不限 IP：有些手機、瀏覽器看不懂 IP 的限制，會整張不認。）
- 登入 cookie：https 用 `__Host-wf_sid`（加 `Secure`），http 用 `wf_sid`，同一台兩種輪流用也不會互相蓋掉。
- 要用自己的憑證（公司 IT 發的、mkcert）：把 `cert.pem`、`key.pem` 放進 `server/https/` 就好（沒有 `ca-key.pem` 就不會自動換新，也不提供「下載憑證」）。
- 不要 https 了：刪掉 `server/https/` 資料夾，再按「🔄 重新啟動」。手機上可以到「憑證信任設定／描述檔」移除。

### A. 放在 NAS 的反向代理後面（正式用，有網域時）

NAS（例如 Synology）通常有「反向代理」和免費的 Let's Encrypt 憑證：

1. 伺服器照常啟動：`python3 server/server.py 8090 --lan`（或雙擊 start.command／start.bat）。
2. 在 NAS 設定反向代理：
   - 來源：`https://（NAS 的網域）:443`
   - 目的地：`http://（跑伺服器那台電腦的 IP）:8090`（雙擊 start 開的是 80 時就不用寫 `:8090`）
3. 代理要做到兩件事：
   - **保留原本的 Host**（瀏覽器網址上的主機名稱），不然寫入動作會被擋下來，畫面顯示「不允許從其他網站送出請求」。
   - **加上標頭 `X-Forwarded-Proto: https`**。有這個標頭，伺服器才會在登入 cookie 加上 `Secure`。
4. 防火牆只開 NAS 的 443；8090 只讓 NAS 連。

### B. 伺服器自己開 HTTPS（`--cert`／`--key`，手動）

```bash
python3 server/server.py 8443 --lan --cert 憑證.pem --key 私鑰.pem                    # 整個系統都是 https
python3 server/server.py 80 --lan --https-port 8443 --cert 憑證.pem --key 私鑰.pem     # http 照常，另外多開 https（雙擊 start 就是這樣）
```

也可以用環境變數 `WF_CERT`／`WF_KEY` 指定憑證和私鑰（啟動捷徑不用改）。

- 憑證要**手機信任**才算安全連線，自己簽的憑證（self-signed）在手機上不算。
- 內網可以用 [mkcert](https://github.com/FiloSottile/mkcert)：
  1. 在電腦上執行 `mkcert -install`，再執行 `mkcert 192.168.x.x`（伺服器的 IP）。
  2. 把 mkcert 的根憑證（`mkcert -CAROOT` 那個資料夾裡的 `rootCA.pem`）裝到手機並設成信任。
- 開了 https 之後，登入 cookie 自動加 `Secure`；用 `http://` 連這個 port 會連不上，請改用 `https://`。

## 通知的範圍（現在做到哪）

- **網頁開著時**：有新通知，就跳出畫面上的提示並播放提示音。視窗在背景時，還會跳出系統通知，點一下回到那一則。
  - 電腦：http://127.0.0.1 或 https 都可以。
  - 手機：要 https。iPhone 還要先「加入主畫面」（iOS 16.4 以上），從主畫面打開。
- **網頁關掉、手機鎖定很久之後**：收不到。這要再做「Web Push」：
  - 伺服器透過瀏覽器廠商的推播服務送通知，需要 https、VAPID 金鑰，以及加密套件。
  - `src/sw.js` 已經預留位置（`push` 事件）。
  - 等正式主機（NAS）和 https 設好再做。

## 伺服器已經做的防護

詳見 `server/server.py` 開頭的說明。

- 登入 cookie：`HttpOnly`、`SameSite=Strict`；有 https 時加 `Secure`。
- 登入保護：連續輸錯密碼會暫時鎖住。改密碼、停用帳號後，那個人的其他登入全部登出。
- 寫入動作：要從同一個網站送出（擋跨站請求）。
- 安全標頭：CSP、不能被嵌入其他網頁、nosniff、no-referrer。
  - CSP 目前還有 `'unsafe-inline'`，因為畫面的按鈕用 `onclick` 屬性。改成事件委派之後就可以拿掉。
- 操作紀錄：每個寫入動作都記在 `audit.log`，不記密碼與申請內容。在「📜 操作紀錄」查看。
- 只提供 `index.html` 和 `src/` 底下的檔案；資料檔、伺服器程式不會被下載。

## 正式上線前還要做的

- HTTPS 之外再加 HSTS。
- 系統管理員兩步驟驗證；敏感操作重新輸入密碼。
- 備份加密。
- 把 `onclick` 改成事件委派（拿掉 CSP 的 `'unsafe-inline'`）。
- Tailwind 改成建置時產生（不用 CDN）。
- 關掉「重置假資料」。
