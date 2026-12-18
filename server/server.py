#!/usr/bin/env python3
"""
行政管理系統：本機後端（示範用）

    python3 server/server.py [port]          # 預設 http://127.0.0.1:8090 （只有這台電腦連得到）
    python3 server/server.py 8090 --lan      # 讓同一個網路的其他電腦、手機也能連（請先看 README 的安全說明）
    python3 server/server.py 8091 --data /某個/資料夾   # 測試用：資料放在別的資料夾，不會動到平常用的資料
    python3 server/storage.py                          # 資料放在哪（可以放 NAS：server/storage.json，見 server/storage.py）
    python3 server/server.py 8090 --lan --keep-awake   # 開著的時候電腦不要自己睡著（雙擊 start 就是這樣開）
    python3 server/server.py 8443 --lan --cert 憑證.pem --key 私鑰.pem   # https（手機跳出通知要 https，見 docs/security.md）
    python3 server/server.py 80 --lan --https-port 8443 --cert 憑證.pem --key 私鑰.pem   # http 照常＋多開一個 https（雙擊 start 有 server/https/ 時就是這樣）

需要：Python 3 標準函式庫 + 一個 JavaScript 引擎
  * Mac：內建的 JavaScriptCore（/System/Library/Frameworks/JavaScriptCore.framework），不用另外裝
  * Windows（或其他電腦）：Node.js 18 以上（https://nodejs.org 的 LTS 版）；--engine node 可以在 Mac 上指定用 Node.js
商業規則（權限、驗證、流程、庫存…）在 server/engine.mjs，跑的是和原型同一份 src/ 程式碼；這個檔案負責：

  * 網頁：只提供 index.html 與 src/ 底下的檔案（資料檔、伺服器程式不會被下載）
  * 登入：HttpOnly + SameSite=Strict cookie；伺服器端記錄（閒置 30 分鐘、最長 12 小時失效）；登入時換新的 session
  * 防暴力破解：同一帳號 15 分鐘內錯 5 次、同一 IP 錯 20 次 → 暫時鎖住；忘記密碼同一 IP 每小時 5 次
  * 防跨站請求（CSRF）：寫入類請求要同一個來源（Origin / Sec-Fetch-Site）
  * 安全標頭：CSP、不能被嵌入其他網頁、nosniff、no-referrer…
  * 改密碼、發暫時密碼、刪除或停用帳號 → 那個人的其他登入全部登出
  * 資料存在 server/data/db.sqlite（SQLite，Python 內建；舊的 db.json 會自動轉過去；只有自己讀得到；可以改放 NAS，見 server/storage.py）；每個寫入動作記在 audit.log（不記內容與密碼）
  * 自動備份：啟動時、重置假資料前、還原備份前，先把資料存一份 JSON 到 backups/（各留最近 30 份）；備份不了就不重置、不還原
  * 讀寫資料：找不到資料夾（NAS 沒連上）不啟動、不建空的；同一份資料只給一個伺服器寫；存不進去那次動作不算（見 server/storage.py）

這是「在這台電腦上試用後端」的版本；正式上線請看 docs/security.md（HTTPS、資料庫、備份…）。
"""
import hashlib
import hmac
import json
import os
import queue
import re
import secrets
import select
import shutil
import signal
import socket
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qsl, quote, unquote, urlsplit

sys.dont_write_bytecode = True  # 不要在 server/ 留下 __pycache__
# Windows 自動下載的免安裝版 Python（embeddable）不會把這個資料夾加進 sys.path：自己加，才 import 得到 storage 等
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import storage  # noqa: E402  同一個資料夾：資料放哪裡、怎麼安全地讀寫
from storage import StorageError, shown as _shown  # noqa: E402
import folders  # noqa: E402  💽 存放位置：瀏覽資料夾、電子歸檔存成檔案
import tunnel  # noqa: E402  🌐 公開網址：Cloudflare 臨時通道
import lan_info  # noqa: E402  網址的寫法（80 不用寫 port）
import background  # noqa: E402  🖥️ 系統開關：開機自動開啟、在背景重新啟動

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VALUE_FLAGS = ('--data', '--backups', '--engine', '--cert', '--key', '--bind', '--https-port')  # 後面接一個值的參數


def _flag(name):
    if name in sys.argv:
        i = sys.argv.index(name)
        if i + 1 < len(sys.argv):
            return sys.argv[i + 1]
    return None


# 資料放在哪裡（--data、WF_DATA、server/storage.json 或預設 server/data）；設定有錯 → 啟動時說明（launch.py 只 import 也不會出錯）
try:
    LOC, LOC_ERROR = storage.resolve(), None
except StorageError as e:
    LOC, LOC_ERROR = storage.Locations(storage.DEFAULT_DATA, os.path.join(storage.DEFAULT_DATA, 'backups'), ''), str(e)
DATA_DIR = LOC.data
BACKUP_DIR = LOC.backups
AUDIT_FILE = os.path.join(DATA_DIR, 'audit.log')
ENGINE_LOG = os.path.join(DATA_DIR, 'engine.log')
JSC = '/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc'
ENGINE_FILE = os.path.join(ROOT, 'server', 'engine.mjs')
NODE_MIN = 18
# Windows 的 os.open 預設是「文字模式」（會偷改換行）；資料檔一律用二進位寫
O_BIN = getattr(os, 'O_BINARY', 0)

# 不會因為「一段時間沒操作」就登出：
#   一般登入：瀏覽器關掉就登出（cookie 不留）；伺服器端 7 天沒用才失效
#   ✓ 保持登入：瀏覽器關掉、伺服器重開都還在（記在資料夾的 sessions.json，只存雜湊）；30 天沒用才失效
SESSION_IDLE_SECONDS = 7 * 86400
REMEMBER_IDLE_SECONDS = 30 * 86400
REMEMBER_COOKIE_SECONDS = 400 * 86400  # cookie 本身留久一點；真正多久失效由伺服器決定（30 天沒用）
COOKIE = 'wf_sid'
COOKIE_TLS = '__Host-wf_sid'  # https 用另一個名字：同一台的 http、https 輪流用也不會互相蓋掉（http 改不了 Secure 的 cookie）
MAX_BODY = 3 * 1024 * 1024        # 一般請求最大 3 MB（品項照片會先縮小）
MAX_FILE = 10 * 1024 * 1024       # 📎 附件一個最多 10 MB（跟 domain/attachments.js 的 FILE_LIMITS.bytes 一樣）
MAX_RESTORE = 20 * 1024 * 1024    # 還原備份最大 20 MB
LOGIN_FAILS_PER_ACCOUNT = 5
LOGIN_FAILS_PER_IP = 20
LOGIN_WINDOW = 15 * 60
FORGOT_PER_IP_PER_HOUR = 5
SIGNUP_PER_IP_PER_HOUR = 5
TICK_SECONDS = int(os.environ.get('WF_TICK_SECONDS', 3600))  # 多久檢查一次過期的已刪除資料（測試可以改短）

CSP = "; ".join([
    "default-src 'self'",
    # 'unsafe-inline'：畫面的按鈕目前用 onclick 屬性；改成事件委派後就可以拿掉（見 docs/security.md）
    "script-src 'self' 'unsafe-inline' https://cdn.tailwindcss.com",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "connect-src 'self'",
    "manifest-src 'self' blob:",
    "font-src 'self' data:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
])
SECURITY_HEADERS = {
    'Content-Security-Policy': CSP,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'geolocation=(), microphone=(), camera=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
}
MIME = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
        '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon',
        '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json'}


def now():
    return time.time()


def log(msg):
    print(time.strftime('%H:%M:%S'), msg, flush=True)


_append_warned = [0.0]


def append(path, line):
    """加一行紀錄；寫不進去（NAS 斷線）只在畫面上提醒，不影響使用"""
    try:
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_APPEND | O_BIN, 0o600)
        with os.fdopen(fd, 'a', encoding='utf-8') as f:
            f.write(line + '\n')
    except OSError as e:
        if now() - _append_warned[0] > 60:
            _append_warned[0] = now()
            log(f'⚠ 紀錄寫不進去：{_shown(path)}（{e.strerror or e}）')


# ---------------------------------------------------------------------------
# 商業規則引擎（一次處理一個請求）：Mac 用內建的 JavaScriptCore，其他電腦用 Node.js
# ---------------------------------------------------------------------------
def _node_version(path):
    try:
        out = subprocess.run([path, '--version'], capture_output=True, text=True, timeout=15, creationflags=background.no_window()).stdout
        m = re.match(r'v(\d+)', out.strip())
        return int(m.group(1)) if m else 0
    except Exception:
        return 0


# 雙擊 start.bat 時自動下載的免安裝版 Python、Node.js 放這裡（WF_RUNTIME 可以改位置，測試用）
RUNTIME_DIR = os.environ.get('WF_RUNTIME') or os.path.join(ROOT, 'runtime')
RUNTIME_NODE = os.path.join(RUNTIME_DIR, 'node', 'node.exe' if os.name == 'nt' else 'node')


def node_candidates():
    """Node.js 可能在的地方：WF_NODE 環境變數 → PATH → Windows 預設安裝位置 → runtime/ 裡自動下載的"""
    cands = [os.environ.get('WF_NODE'), shutil.which('node')]
    if os.name == 'nt':
        for base in (os.environ.get('ProgramFiles'), os.environ.get('ProgramFiles(x86)'),
                     os.path.join(os.environ.get('LOCALAPPDATA', ''), 'Programs')):
            if base:
                cands.append(os.path.join(base, 'nodejs', 'node.exe'))
    cands.append(RUNTIME_NODE)
    seen = []
    for c in cands:
        if c and os.path.isfile(c) and c not in seen:
            seen.append(c)
    return seen


def find_engine():
    """→ ('jsc' 或 'node', 執行檔, None) 或 (None, 找到的舊版 Node.js 或 None, 'missing'／'old')"""
    want = _flag('--engine') or os.environ.get('WF_ENGINE')  # WF_ENGINE=node：在 Mac 上模擬 Windows（launch.py 測試用）
    if want != 'node' and os.path.exists(JSC):
        return 'jsc', JSC, None
    old = None
    for node in node_candidates():
        if _node_version(node) >= NODE_MIN:
            return 'node', node, None
        old = old or node
    return None, old, 'old' if old else 'missing'


def engine_help(reason, path=None):
    head = (f'⚠ 這台電腦的 Node.js 太舊（{path}），需要 {NODE_MIN} 版以上。' if reason == 'old'
            else '⚠ 找不到 Node.js（Windows 上跑後端需要它，免費）。')
    return (head + '\n'
            '  最簡單：雙擊 start.bat，會自動下載免安裝版（要有網路）。\n'
            '  或自己安裝：到 https://nodejs.org 下載「LTS」版，一路按「下一步」，裝好再開一次。')


def report_purged(purged):
    """自動永久刪除了哪些：畫面上列出來，稽核紀錄只記種類和數量（不記內容）"""
    if not purged:
        return
    names = '、'.join(p.get('name', '') for p in purged[:10]) + ('…' if len(purged) > 10 else '')
    log(f'🗑 已自動永久刪除 {len(purged)} 筆超過保留天數的已刪除資料：{names}')
    kinds = {}
    for p in purged:
        kinds[p.get('kind', '')] = kinds.get(p.get('kind', ''), 0) + 1
    append(AUDIT_FILE, json.dumps({'time': time.strftime('%F %T'), 'event': 'auto_purge', 'count': len(purged), 'kinds': kinds}, ensure_ascii=False))


def _pump(stream, lines):
    """Node.js 的輸出：一行一個回應，讀到就放進佇列"""
    for line in iter(stream.readline, b''):
        lines.put(line)
    lines.put(None)


class Engine:
    def __init__(self, store, kind, path):
        self.store = store
        self.kind = kind
        self.path = path
        self.lock = threading.Lock()
        self.proc = None
        self.out = None    # jsc：虛擬終端機
        self.lines = None  # Node.js：一行一行的回應

    def start(self, strict=True):
        """啟動引擎、載入檔案上的資料。strict=False：重新載入時存不進去（NAS 斷線）只記下來，不中斷"""
        if self.out is not None:  # 重新啟動：關掉舊的
            try:
                os.close(self.out)
            except OSError:
                pass
            self.out = None
        try:
            err = os.fdopen(os.open(ENGINE_LOG, os.O_WRONLY | os.O_CREAT | os.O_APPEND | O_BIN, 0o600), 'a', encoding='utf-8')
        except OSError:  # 資料夾暫時連不到（NAS）：引擎的錯誤訊息先丟掉，不影響使用
            err = open(os.devnull, 'w')
        try:
            self._spawn(err)
        except OSError as e:  # 防毒擋住 node.exe、資料夾權限不足（PermissionError 13）：講清楚，不要整段英文錯誤
            err.close()
            raise StorageError(f'⚠ 商業規則引擎（{self.path}）啟動不了：{storage._why(e)}\n'
                               '  常見原因：防毒軟體擋住了 node.exe（請把程式資料夾設成例外），'
                               '或程式資料夾放在不能執行的地方（隨身碟、共用資料夾、還在 zip 裡）。')
        err.close()  # 引擎自己有一份
        self._after_start(strict)

    def _spawn(self, err):
        if self.kind == 'jsc':
            import pty, tty  # 只有 Mac／Linux 有
            master, slave = pty.openpty()
            tty.setraw(slave)  # 引擎的輸出走虛擬終端機，才會一行一行送出（不會卡在緩衝區）
            self.proc = subprocess.Popen([self.path, '-m', ENGINE_FILE], cwd=ROOT,
                                         stdin=subprocess.PIPE, stdout=slave, stderr=err)
            os.close(slave)
            self.out = master
            self.lines = None
        else:
            # Node.js 寫到管道不會卡在緩衝區；Windows 沒有虛擬終端機，用一個執行緒讀
            self.proc = subprocess.Popen([self.path, ENGINE_FILE], cwd=ROOT,
                                         stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=err,
                                         creationflags=background.no_window())  # 背景執行時不要跳出黑色視窗
            self.lines = queue.Queue()
            threading.Thread(target=_pump, args=(self.proc.stdout, self.lines), daemon=True).start()

    def _after_start(self, strict):
        first = not self.store.data
        # 全新的資料夾：只建一個系統管理員（暫時密碼，第一次登入要改）；--demo 才建立假資料（展示、測試用）
        clean = first and '--demo' not in sys.argv
        if first:
            log('第一次啟動：建立系統管理員帳號（約 5 秒）…' if clean else '第一次啟動：建立假資料、把密碼雜湊起來（約 5 秒）…')
        res = self._send({'op': 'load', 'data': self.store.data, 'clean': clean, 'entropy': os.urandom(4096).hex()}, timeout=120)
        try:
            self.store.apply(res.get('changes'))
        except StorageError as e:
            if strict:
                raise
            log(str(e).splitlines()[0])
        if res.get('hashed'):
            log(f'已把 {res["hashed"]} 個明碼密碼改成雜湊')
        report_purged(res.get('purged'))
        if res.get('admin'):
            show_first_admin(res['admin'])

    def tick(self):
        """每小時一次：過了保留天數的已刪除資料永久刪除（沒人用的時候也會清）、逾時、待辦提醒、📅 定時收單
        回傳下一次收單的時間（epoch 秒；沒有＝None），ticker 照這個準時再叫一次"""
        with self.lock:
            try:
                res = self._send({'op': 'tick', 'entropy': os.urandom(256).hex()})
            except Exception as e:  # 引擎掛了：下一個請求會重新啟動它
                append(ENGINE_LOG, f'{time.strftime("%F %T")} tick failed: {e!r}')
                return None
            try:
                self.store.apply(res.get('changes'))
            except StorageError as e:  # 存不進去：這次清除不算，引擎回到檔案上的樣子，下次再清
                log(str(e).splitlines()[0])
                self.reload()
                return None
        report_purged(res.get('purged'))
        nxt = res.get('nextAt')
        return nxt / 1000 if isinstance(nxt, (int, float)) else None

    def reload(self):
        """引擎回到檔案上存好的樣子（剛剛沒存進去的動作不算）"""
        try:
            self.proc.kill()
            self.proc.wait(timeout=5)
        except Exception:
            pass
        self.start(strict=False)

    def stop(self):
        """關掉引擎（伺服器結束時一定要呼叫，不然引擎會留在背景）"""
        if self.proc and self.proc.poll() is None:
            try:
                self.proc.stdin.close()  # 引擎讀到輸入結束就會自己離開
                self.proc.wait(timeout=3)
            except Exception:
                self.proc.kill()

    def _send(self, msg, timeout=60):
        # 一律用 ASCII（\uXXXX）送：JavaScriptCore 的 readline 不是用 UTF-8 解讀，直接送中文會變亂碼
        self.proc.stdin.write((json.dumps(msg, ensure_ascii=True) + '\n').encode('ascii'))
        self.proc.stdin.flush()
        if self.lines is not None:
            try:
                line = self.lines.get(timeout=timeout)
            except queue.Empty:
                raise TimeoutError('engine timeout')
            if line is None:
                raise RuntimeError('engine stopped')
            return json.loads(line.decode('utf-8'))
        buf = bytearray()
        deadline = now() + timeout
        while not buf.endswith(b'\n'):
            left = deadline - now()
            r, _, _ = select.select([self.out], [], [], max(left, 0))
            if not r:
                raise TimeoutError('engine timeout')
            chunk = os.read(self.out, 1 << 20)
            if not chunk:
                raise RuntimeError('engine stopped')
            buf += chunk
        return json.loads(buf.decode('utf-8'))

    def archive_files(self, msg):
        """💽 電子歸檔存成檔案：問引擎哪些檔案要寫（不改資料）"""
        with self.lock:
            return self._send({'op': 'archive-files', **msg}, timeout=120)

    def call(self, method, path, query, body, user_id):
        with self.lock:
            msg = {'op': 'call', 'method': method, 'path': path, 'query': query, 'body': body,
                   'userId': user_id, 'entropy': os.urandom(1024).hex()}  # 📥 匯入人員：一次幾個暫時密碼＋鹽
            try:
                res = self._send(msg)
            except Exception as e:  # 引擎掛了：重新啟動（資料以檔案為準），這次回 500
                append(ENGINE_LOG, f'{time.strftime("%F %T")} restart after: {e!r}')
                try:
                    self.proc.kill()
                except Exception:
                    pass
                self.start(strict=False)
                return {'status': 500, 'body': {'error': {'code': 'SERVER_ERROR', 'message': '伺服器忙碌，請再試一次', 'details': None}}}
            if res.get('internal'):
                append(ENGINE_LOG, f'{time.strftime("%F %T")} {method} {path}\n{res["internal"]}')
            try:
                self.store.apply(res.pop('changes', None))
            except StorageError as e:
                # 存不進去（NAS 斷線、被別的伺服器接手…）：引擎回到檔案上的樣子，這次的動作不算
                log(f'{method} /api{path}：{str(e).splitlines()[0]}')
                self.reload()
                if method == 'GET':  # 讀資料順便更新的東西（例如已讀）沒存到，沒關係；畫面照常顯示
                    return res
                return {'status': 503, 'body': {'error': {'code': 'STORAGE_ERROR', 'message': str(e).replace('⚠ ', ''), 'details': None}}}
            return res


# ---------------------------------------------------------------------------
# 登入狀態（伺服器端 session）與防暴力破解
# ---------------------------------------------------------------------------
class Sessions:
    """登入狀態：記憶體裡一份；「保持登入」的另外寫到資料夾的 sessions.json（只存 token 的雜湊，伺服器重開還在）"""

    def __init__(self):
        self.items = {}  # sha256(token) → { user, created, last, remember }
        self.lock = threading.Lock()
        self.saved_at = 0

    @staticmethod
    def _key(token):
        return hashlib.sha256(token.encode()).hexdigest()

    @staticmethod
    def _file():
        return os.path.join(LOC.data, 'sessions.json')

    @staticmethod
    def _expired(s, t):
        return t - s['last'] > (REMEMBER_IDLE_SECONDS if s.get('remember') else SESSION_IDLE_SECONDS)

    def load(self):
        try:
            with open(self._file(), 'rb') as f:
                data = json.loads(f.read().decode('utf-8'))
        except FileNotFoundError:
            return
        except Exception as e:
            log(f'⚠ 讀不到保持登入的紀錄（{e}）：大家重新登入一次就好')
            return
        t = now()
        with self.lock:
            for k, s in (data or {}).items():
                if isinstance(s, dict) and s.get('user') and s.get('remember') and not self._expired(s, t):
                    self.items[k] = {'user': s['user'], 'created': s.get('created', t), 'last': s.get('last', t), 'remember': True}

    def _save(self):
        """呼叫的人要拿著 lock。只存「保持登入」的；寫暫存檔再換掉"""
        data = {k: s for k, s in self.items.items() if s.get('remember')}
        path = self._file()
        tmp = path + '.tmp'
        try:
            fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC | O_BIN, 0o600)
            with os.fdopen(fd, 'wb') as f:
                f.write(json.dumps(data).encode('utf-8'))
            os.replace(tmp, path)
            self.saved_at = now()
        except OSError as e:
            log(f'⚠ 保持登入的紀錄存不了（{e}）：伺服器重開後要重新登入')

    def get(self, token):
        if not token:
            return None
        with self.lock:
            k = self._key(token)
            s = self.items.get(k)
            if not s:
                return None
            t = now()
            if self._expired(s, t):
                self.items.pop(k, None)
                if s.get('remember'):
                    self._save()
                return None
            s['last'] = t
            if s.get('remember') and t - self.saved_at > 3600:  # 最後使用時間：一小時存一次就夠
                self._save()
            return s['user']

    def remembered(self, token):
        with self.lock:
            s = self.items.get(self._key(token)) if token else None
            return bool(s and s.get('remember'))

    def create(self, user_id, remember=False):
        token = secrets.token_urlsafe(32)
        with self.lock:
            self.items[self._key(token)] = {'user': user_id, 'created': now(), 'last': now(), 'remember': bool(remember)}
            if remember:
                self._save()
        return token

    def drop(self, token):
        if token:
            with self.lock:
                s = self.items.pop(self._key(token), None)
                if s and s.get('remember'):
                    self._save()

    def drop_user(self, user_id):
        with self.lock:
            gone = [k for k, s in self.items.items() if user_id == '*' or s['user'] == user_id]
            had = any(self.items[k].get('remember') for k in gone)
            for k in gone:
                self.items.pop(k, None)
            if had:
                self._save()


class Limiter:
    def __init__(self):
        self.hits = {}
        self.lock = threading.Lock()

    def count(self, key, window):
        with self.lock:
            t = now()
            lst = [x for x in self.hits.get(key, []) if t - x < window]
            self.hits[key] = lst
            return len(lst)

    def add(self, key):
        with self.lock:
            self.hits.setdefault(key, []).append(now())

    def clear(self, key):
        with self.lock:
            self.hits.pop(key, None)


STORE = None
ENGINE = None
EXPORTER = None
TUNNEL = None
PORT = 8090
BIND, LAN = [], False  # 開在哪些位址（--bind）／所有網路（--lan）：給同事的網址用
HTTPD = None  # 🖥️ 系統開關：關閉、重新啟動時用
HTTPS = {'port': None, 'cert': '', 'ca': ''}  # 另外開的 https（--https-port）：port、憑證、可以給手機下載的根憑證
STARTED_AT = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())
STOP = {'restart': False, 'by': ''}
CODE = background.code_version()  # 🆕 開起來時的程式版本：git pull 後硬碟上的會不一樣 → 提醒重新啟動
CONTROL_TOKEN = secrets.token_urlsafe(24)  # 雙擊 start 請這個系統重新啟動用的鑰匙（寫在 server/.control-<port>.json）
SESSIONS = Sessions()
LIMITER = Limiter()


def err(code, message, status):
    return status, {'error': {'code': code, 'message': message, 'details': None}}


# ---------------------------------------------------------------------------
# HTTP
# ---------------------------------------------------------------------------
class Handler(BaseHTTPRequestHandler):
    server_version = 'storesystem'
    sys_version = ''
    protocol_version = 'HTTP/1.1'

    def log_message(self, fmt, *args):  # 安靜一點：只記 API 寫入（見 audit.log）
        pass

    # ---- 共用 ----
    def from_tunnel(self):
        """經過公開網址（cloudflared 在這台電腦上轉進來的）"""
        return self.client_address[0] in ('127.0.0.1', '::1') and bool(self.headers.get('CF-Connecting-IP'))

    def local_control(self):
        """雙擊 start（launch.py）從這台電腦送來、帶著控制檔裡的鑰匙"""
        token = self.headers.get('X-Control-Token') or ''
        return bool(token) and not self.from_tunnel() and self.client_address[0] in ('127.0.0.1', '::1') \
            and hmac.compare_digest(token.encode('utf-8'), CONTROL_TOKEN.encode('utf-8'))

    def ip(self):
        # 經過公開網址：每個人都是從 127.0.0.1 進來，真正的 IP 在 Cloudflare 帶的標頭（防暴力破解才分得出人）
        if self.from_tunnel():
            return self.headers.get('CF-Connecting-IP', '').strip()[:64]
        return self.client_address[0]

    def cookie(self):
        raw = self.headers.get('Cookie', '')
        found = {}
        for part in raw.split(';'):
            k, _, v = part.strip().partition('=')
            if k in (COOKIE, COOKIE_TLS) and v:
                found.setdefault(k, v)
        # https：先看 https 自己的；http 登入的（沒有 Secure）https 也收得到，照樣認
        return (found.get(COOKIE_TLS) if self.is_https() else None) or found.get(COOKIE)

    def is_https(self):
        # 自己開 https（--cert/--key），或放在 NAS 的反向代理後面（代理會帶 X-Forwarded-Proto）
        return getattr(self.server, 'tls', False) or self.headers.get('X-Forwarded-Proto', '') == 'https'

    def set_cookie(self, token, remember=False):
        secure = self.is_https()
        name = COOKIE_TLS if secure else COOKIE
        attrs = 'HttpOnly; SameSite=Strict; Path=/' + ('; Secure' if secure else '')
        if token:  # 保持登入：瀏覽器關掉也留著；一般登入：不設 Max-Age，瀏覽器關掉就沒了
            return f'{name}={token}; {attrs}' + (f'; Max-Age={REMEMBER_COOKIE_SECONDS}' if remember else '')
        return f'{name}=; {attrs}; Max-Age=0'

    def send(self, status, body=None, ctype='application/json; charset=utf-8', extra=None, raw=None):
        payload = raw if raw is not None else (b'' if body is None else json.dumps(body, ensure_ascii=False).encode('utf-8'))
        self.send_response(status)
        for k, v in SECURITY_HEADERS.items():
            self.send_header(k, v)
        if status != 204:
            self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(payload)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Storesystem', '1')  # launch.py 用來認出「這個 port 上跑的是我們的系統」（不是別的程式）
        self.send_header('X-Storesystem-Version', CODE['fp'])  # 網頁看到換了 → 提醒大家重新整理（系統更新過）
        for k, v in (extra or []):
            self.send_header(k, v)
        self.end_headers()
        if self.command != 'HEAD' and status != 204:
            self.wfile.write(payload)

    # ---- 網頁 ----
    def static(self):
        path = urlsplit(self.path).path
        if path in ('/', '/index.html'):
            with open(os.path.join(ROOT, 'index.html'), encoding='utf-8') as f:
                html = f.read()
            # 告訴前端：用後端（api）模式
            html = html.replace('<head>', '<head>\n  <meta name="wf-data-source" content="api">', 1)
            return self.send(200, ctype=MIME['.html'], raw=html.encode('utf-8'))
        if path == '/ca.crt' and HTTPS['ca']:
            # 🔒 根憑證（公開的那一半，不是私鑰）：手機下載安裝後才信任這台的 https；iPhone 會當成「描述檔」
            try:
                with open(HTTPS['ca'], 'rb') as f:
                    data = f.read()
            except OSError:
                return self.send(*err('NOT_FOUND', '找不到憑證', 404))
            return self.send(200, ctype='application/x-x509-ca-cert', raw=data,
                             extra=[('Content-Disposition', 'inline; filename="storesystem-ca.crt"')])  # inline：iPhone 照檔案類型走「描述檔」；Android 存成這個檔名
        # 只開放 src/ 底下的前端檔案；server/、db/、docs/、隱藏檔一律 404
        rel = os.path.normpath(path.lstrip('/'))
        full = os.path.join(ROOT, rel)
        ext = os.path.splitext(rel)[1].lower()
        ok = (rel.startswith('src' + os.sep) and '..' not in rel.split(os.sep) and not any(p.startswith('.') for p in rel.split(os.sep))
              and ext in MIME and os.path.isfile(full) and _inside(full, SRC_DIR))
        if not ok:
            return self.send(*err('NOT_FOUND', '找不到這個頁面', 404))
        with open(full, 'rb') as f:
            data = f.read()
        self.send(200, ctype=MIME[ext], raw=data)

    def do_GET(self):
        if self.path.startswith('/api/'):
            return self.api()
        self.static()

    def do_HEAD(self):
        self.do_GET()

    def do_POST(self):
        self.api()

    def do_PUT(self):
        self.api()

    def do_PATCH(self):
        self.api()

    def do_DELETE(self):
        self.api()

    # ---- API ----
    def same_origin(self):
        origin = self.headers.get('Origin')
        host = self.headers.get('Host', '')
        if origin:
            if origin in (f'http://{host}', f'https://{host}'):
                return True
            # 經過公開網址：Host 可能是 127.0.0.1，網頁是 https://….trycloudflare.com
            return self.from_tunnel() and bool(TUNNEL) and bool(TUNNEL.url) and origin == TUNNEL.url
        site = self.headers.get('Sec-Fetch-Site')
        return site in (None, 'same-origin', 'none')

    def api(self):
        started = now()
        url = urlsplit(self.path)
        path = url.path[len('/api'):]
        method = self.command
        if not self.path.startswith('/api/'):
            return self.send(*err('NOT_FOUND', '找不到這個 API', 404))
        query = dict(parse_qsl(url.query, keep_blank_values=True))
        token = self.cookie()
        user = SESSIONS.get(token)
        # 🔒 這台有沒有另外開 https（手機「改用 https」的網址、下載根憑證）：不用登入，只有 port
        if path == '/https' and method == 'GET':
            return self.finish_api(started, method, path, user, 200, {'port': HTTPS['port'], 'ca': bool(HTTPS['ca']), 'secure': self.is_https()})

        # 寫入類請求：一定要從本系統的網頁發出（擋跨站請求偽造）
        if method not in ('GET', 'HEAD') and not self.same_origin():
            return self.finish_api(started, method, path, user, *err('FORBIDDEN', '不允許從其他網站送出請求', 403))

        # 📎 附件：檔案本身在 DATA_DIR/files/<id>；誰上傳、誰能看由引擎記錄、檢查
        if path == '/files' or path.startswith('/files/'):
            return self.files_api(started, method, path, user)

        body = {}
        if method in ('POST', 'PUT', 'PATCH', 'DELETE'):
            length = int(self.headers.get('Content-Length') or 0)
            limit = MAX_RESTORE if path == '/admin/restore' else MAX_BODY
            if length > limit:
                return self.finish_api(started, method, path, user, *err('TOO_LARGE', '資料太大', 413))
            if length:
                ctype = self.headers.get('Content-Type', '')
                if not ctype.startswith('application/json'):
                    return self.finish_api(started, method, path, user, *err('BAD_REQUEST', '請用 JSON 格式', 415))
                try:
                    body = json.loads(self.rfile.read(length).decode('utf-8'))
                except Exception:
                    return self.finish_api(started, method, path, user, *err('BAD_REQUEST', '資料格式不正確', 400))

        # 防暴力破解：登入、忘記密碼
        ip = self.ip()
        account = str(body.get('account', '')).strip().lower() if isinstance(body, dict) else ''
        if path == '/auth/login' and method == 'POST':
            if LIMITER.count(('login', ip, account), LOGIN_WINDOW) >= LOGIN_FAILS_PER_ACCOUNT or LIMITER.count(('login-ip', ip), LOGIN_WINDOW) >= LOGIN_FAILS_PER_IP:
                append(AUDIT_FILE, json.dumps({'time': time.strftime('%F %T'), 'ip': ip, 'event': 'login_locked', 'account': account}, ensure_ascii=False))
                return self.finish_api(started, method, path, user, *err('TOO_MANY_ATTEMPTS', '登入失敗太多次，請 15 分鐘後再試，或請系統管理員協助', 429))
        if path == '/auth/forgot-password' and method == 'POST':
            if LIMITER.count(('forgot', ip), 3600) >= FORGOT_PER_IP_PER_HOUR:
                return self.finish_api(started, method, path, user, *err('TOO_MANY_ATTEMPTS', '申請太多次了，請稍後再試，或直接聯絡系統管理員', 429))
            LIMITER.add(('forgot', ip))
        if path == '/auth/signup' and method == 'POST':
            if LIMITER.count(('signup', ip), 3600) >= SIGNUP_PER_IP_PER_HOUR:
                return self.finish_api(started, method, path, user, *err('TOO_MANY_ATTEMPTS', '申請太多次了，請稍後再試，或直接聯絡系統管理員', 429))
            LIMITER.add(('signup', ip))

        # ♻️ 自動備份（backups/ 裡的 db-….json）：列出來、直接挑一份還原（不用先下載再上傳）
        #   權限由引擎檢查（data.manage）；還原時讀檔案內容，接著走一般的「還原備份」（先備份現在的資料）
        if path in ('/admin/backups', '/admin/backups/restore'):
            ok = ENGINE.call('GET', '/admin/backups/allowed', {}, {}, user)
            if ok.get('status') != 200:
                return self.finish_api(started, method, path, user, ok.get('status', 500), ok.get('body'))
            if path == '/admin/backups' and method == 'GET':
                return self.finish_api(started, method, path, user, 200, {'folder': BACKUP_DIR, 'items': list_backups()})
            if path != '/admin/backups/restore' or method != 'POST':
                return self.finish_api(started, method, path, user, *err('NOT_FOUND', '找不到這個 API', 404))
            name = str(body.get('name') or '') if isinstance(body, dict) else ''
            if name not in storage.backup_files(BACKUP_DIR):
                return self.finish_api(started, method, path, user, *err('NOT_FOUND', '找不到這份備份（可能已經被輪替刪掉了），請重新整理', 404))
            try:
                with open(os.path.join(BACKUP_DIR, name), 'r', encoding='utf-8') as f:
                    data = json.load(f)
            except (OSError, ValueError) as e:
                return self.finish_api(started, method, path, user, *err('VALIDATION_ERROR', f'這份備份讀不出來：{e}', 422))
            log(f'♻️ {user} 從自動備份還原：{name}')
            path, body = '/admin/restore', data
        # 會蓋掉全部資料的動作：先自動備份（萬一按錯或被誤用，可以從 backups/ 找回來）；備份不了就不做
        if method == 'POST' and path in ('/system/reset', '/admin/restore') and user:
            try:
                saved = STORE.backup('before-reset' if path == '/system/reset' else 'before-restore')
            except StorageError as e:
                log(str(e).splitlines()[0])
                return self.finish_api(started, method, path, user, *err('STORAGE_ERROR', f'{str(e).replace("⚠ ", "")}。為了安全，沒辦法先備份就不執行。', 503))
            if saved:
                log(f'已自動備份：{_shown(saved)}')
        # 📜 操作紀錄：紀錄在 audit.log（只有這裡讀得到）；權限檢查、代號換名稱交給引擎
        if path == '/audit' and method == 'GET':
            entries, truncated = read_audit(query.get('from', ''), query.get('to', ''))
            ctx = ENGINE.call('GET', '/audit/context', {}, {'ids': audit_ids(entries)}, user)
            if ctx.get('status') != 200:
                return self.finish_api(started, method, path, user, ctx.get('status', 500), ctx.get('body'))
            return self.finish_api(started, method, path, user, 200, {'items': entries, 'names': ctx.get('body') or {}, 'truncated': truncated})
        # 🌐 公開網址：開關 Cloudflare 臨時通道（引擎只確認權限）
        if path == '/system/public' and method in ('GET', 'PUT'):
            ok = ENGINE.call('GET', '/system/public/allowed', {}, {}, user)
            if ok.get('status') != 200:
                return self.finish_api(started, method, path, user, ok.get('status', 500), ok.get('body'))
            if method == 'PUT':
                on = bool(body.get('on')) if isinstance(body, dict) else False
                out = TUNNEL.set(on)
                log(f'🌐 {user} {"開啟" if on else "關閉"}公開網址')
            else:
                out = TUNNEL.snapshot()
            return self.finish_api(started, method, path, user, 200, {**out, 'viaTunnel': self.from_tunnel()}, detail=audit_detail(body) if method == 'PUT' else None)
        # 🖥️ 系統開關：開機自動開啟、關閉、重新啟動（引擎只確認權限）
        if path in ('/system/server', '/system/server/shutdown', '/system/server/restart'):
            if path == '/system/server/restart' and method == 'POST' and self.local_control():  # 🆕 更新後雙擊 start：套用新版
                log('🖥️ 這台電腦雙擊了 start：程式更新過，重新啟動套用新版')
                self.finish_api(started, method, path, None, 200, {'ok': True, 'restart': True})
                schedule_stop(True, 'start')
                return None
            ok = ENGINE.call('GET', '/system/server/allowed', {}, {}, user)
            if ok.get('status') != 200:
                return self.finish_api(started, method, path, user, ok.get('status', 500), ok.get('body'))
            if path == '/system/server' and method == 'GET':
                return self.finish_api(started, method, path, user, 200, server_status(self))
            if path == '/system/server' and method == 'PUT':
                on = bool(body.get('autostart')) if isinstance(body, dict) else False
                try:
                    background.set_autostart(on, by=(ok.get('body') or {}).get('name') or user or '')
                except OSError as e:
                    return self.finish_api(started, method, path, user, *err('VALIDATION_ERROR', f'沒辦法{"打開" if on else "關掉"}開機自動開啟：{e.strerror or e}', 422), detail=audit_detail(body))
                log(f'🖥️ {user} {"打開" if on else "關掉"}開機自動開啟')
                return self.finish_api(started, method, path, user, 200, server_status(self), detail=audit_detail(body))
            if method == 'POST' and path != '/system/server':
                restart = path.endswith('/restart')
                log(f'🖥️ {(ok.get("body") or {}).get("name") or user} 從網頁{"重新啟動" if restart else "關閉"}系統')
                saved, problem = None, ''
                if not restart:  # 💾 關閉前備份一份（重新啟動的話，開起來時就會備份）；備份不了照樣關（資料檔本身還在）
                    try:
                        saved = STORE.backup('before-shutdown')
                        if saved:
                            log(f'關閉前已備份：{_shown(saved)}')
                    except StorageError as e:
                        problem = str(e).splitlines()[0].replace('⚠ ', '')
                        log(f'⚠ 關閉前沒辦法備份：{problem}')
                self.finish_api(started, method, path, user, 200, {'ok': True, 'restart': restart, 'backup': os.path.basename(saved) if saved else '', 'backupProblem': problem})
                schedule_stop(restart, user or '')
                return None
            return self.finish_api(started, method, path, user, *err('NOT_FOUND', '找不到這個 API', 404))
        # 💽 存放位置：瀏覽資料夾、建資料夾、搬資料、改備份位置（引擎只確認權限，檔案的事在這裡做）
        if path in STORAGE_ACTIONS and method == STORAGE_ACTIONS[path]:
            ok = ENGINE.call('GET', '/system/storage/allowed', {}, {}, user)
            if ok.get('status') != 200:
                return self.finish_api(started, method, path, user, ok.get('status', 500), ok.get('body'))
            try:
                out = storage_action(path, query, body if isinstance(body, dict) else {})
            except StorageError as e:
                return self.finish_api(started, method, path, user, *err('STORAGE_ERROR', str(e).replace('⚠ ', '').strip(), 422), detail=audit_detail(body))
            return self.finish_api(started, method, path, user, 200, out, detail=audit_detail(body))
        if path == '/system/archive-files' and method == 'PUT' and isinstance(body, dict) and body.get('on'):
            folder = os.path.abspath(os.path.expanduser(str(body.get('folder') or '').strip())) if str(body.get('folder') or '').strip() else ''
            ok, why = folders.reach(folder)
            if not ok:
                return self.finish_api(started, method, path, user, *err('STORAGE_ERROR', why, 422), detail=audit_detail(body))
            clash = [d for d in (DATA_DIR, BACKUP_DIR) if os.path.realpath(folder) == os.path.realpath(d) or _inside(folder, d) or _inside(d, folder)]
            if clash:
                return self.finish_api(started, method, path, user, *err('STORAGE_ERROR', '電子歸檔的資料夾是給同事看的，不能跟資料庫或備份（含帳號）放在一起；請另外選一個', 422), detail=audit_detail(body))
            body = {**body, 'folder': folder}
        res = ENGINE.call(method, path, query, body if isinstance(body, dict) else {'_': body}, user)
        status, out = res.get('status', 500), res.get('body')
        if method != 'GET' and status < 300 and EXPORTER and (EXPORTER.state['on'] or path in ('/system/archive-files', '/admin/restore', '/system/reset')):
            EXPORTER.kick()  # 單據有變：電子歸檔檔案跟著更新（背景做）
        if path == '/system/storage' and status == 200 and isinstance(out, dict):
            out = storage_overview(out)
        # 🗄️ 歸檔查詢：電子檔存在哪（設定了才有）
        if path == '/records/search' and status == 200 and isinstance(out, dict) and query.get('archive') and EXPORTER and EXPORTER.state['on']:
            st = EXPORTER.snapshot()
            out = {**out, 'archiveFiles': {'folder': st['folder'], 'sep': os.sep, 'error': st['error'], 'pending': st['pending']}}
        # 📒 登記表：電子檔存在哪（💽 存成檔案打開了才有）
        if method == 'GET' and path.startswith('/registers/') and path.count('/') == 2 and status == 200 and isinstance(out, dict) and 'register' in out and EXPORTER and EXPORTER.state['on']:
            st = EXPORTER.snapshot()
            out = {**out, 'files': {'folder': st['folder'], 'sep': os.sep, 'error': st['error'], 'pending': st['pending']}}
        # 資料庫管理的總覽：加上資料放在哪、最近的備份（只有看得到總覽的人才有）
        # 🔑 匯出暫時帳密：附上給同事的網址（發訊息時一起貼）
        if path == '/users/temp-passwords' and status == 200 and isinstance(out, dict):
            out = {**out, 'urls': office_urls()}
        if path == '/admin/stats' and status == 200 and isinstance(out, dict):
            out = {**out, 'server': STORE.info()}
        cookies = []

        if path == '/auth/login' and method == 'POST':
            if status == 401:
                LIMITER.add(('login', ip, account))
                LIMITER.add(('login-ip', ip))
            elif status == 200:
                LIMITER.clear(('login', ip, account))

        # 登入／登出：換新的 session（避免 session 固定攻擊）
        sess = res.get('session') or {}
        current = user
        remember = SESSIONS.remembered(token)
        if sess.get('changed'):
            SESSIONS.drop(token)
            current = sess.get('userId')
            remember = bool(current and path == '/auth/login' and isinstance(body, dict) and body.get('remember'))
            token = SESSIONS.create(current, remember) if current else None
            cookies.append(self.set_cookie(token, remember))
        # 改密碼、發暫時密碼、刪除或停用帳號、還原備份：相關的人全部重新登入
        for uid in res.get('revoke') or []:
            SESSIONS.drop_user(uid)
            if uid == '*' or uid == current:
                if res.get('rotate') and uid == current and current:
                    token = SESSIONS.create(current, remember)  # 改自己的密碼：這台繼續登入（保持登入的照樣保持）
                    cookies.append(self.set_cookie(token, remember))
                else:
                    cookies.append(self.set_cookie(None))
                    current = None
        self.finish_api(started, method, path, current or user, status, out, cookies, audit_detail(body), audit_ref(method, status, out))

    def files_api(self, started, method, path, user):
        """📎 POST /api/files（上傳，內容就是檔案本身）、GET /api/files/<id>（下載／顯示）"""
        if path == '/files' and method == 'POST':
            if not user:
                return self.finish_api(started, method, path, user, *err('UNAUTHORIZED', '請先登入', 401))
            length = int(self.headers.get('Content-Length') or 0)
            if length <= 0:
                return self.finish_api(started, method, path, user, *err('BAD_REQUEST', '沒有收到檔案', 400))
            if length > MAX_FILE:
                return self.finish_api(started, method, path, user, *err('TOO_LARGE', f'檔案太大了（每個最多 {MAX_FILE // 1024 // 1024} MB）；照片可以先縮小、PDF 可以分開上傳', 413))
            name = unquote(self.headers.get('X-File-Name') or '')[:200] or '附件'
            ctype = (self.headers.get('X-File-Type') or 'application/octet-stream')[:100]
            fid = 'fl_' + secrets.token_hex(12)
            folder = os.path.join(DATA_DIR, 'files')
            target = os.path.join(folder, fid)
            try:
                os.makedirs(folder, exist_ok=True)
                left = length
                with open(target + '.part', 'wb') as f:
                    while left > 0:
                        chunk = self.rfile.read(min(65536, left))
                        if not chunk:
                            break
                        f.write(chunk)
                        left -= len(chunk)
                if left:
                    os.remove(target + '.part')
                    return self.finish_api(started, method, path, user, *err('BAD_REQUEST', '檔案沒有傳完整，請再試一次', 400))
                os.replace(target + '.part', target)
            except OSError as e:
                log(f'📎 存不了附件：{e}')
                return self.finish_api(started, method, path, user, *err('STORAGE_ERROR', '附件存不進去（資料夾滿了或沒有權限），請洽系統管理員', 503))
            res = ENGINE.call('POST', '/files/register', {}, {'id': fid, 'name': name, 'size': length, 'type': ctype}, user)
            if res.get('status') != 200:
                try:
                    os.remove(target)
                except OSError:
                    pass
            return self.finish_api(started, method, path, user, res.get('status', 500), res.get('body'))
        m = re.fullmatch(r'/files/(fl_[a-z0-9]{8,32})', path)
        if not m or method not in ('GET', 'HEAD'):
            return self.finish_api(started, method, path, user, *err('NOT_FOUND', '找不到這個 API', 404))
        fid = m.group(1)
        res = ENGINE.call('GET', '/files/access', {}, {'id': fid}, user)
        if res.get('status') != 200:
            return self.finish_api(started, method, path, user, res.get('status', 500), res.get('body'))
        meta = res.get('body') or {}
        try:
            with open(os.path.join(DATA_DIR, 'files', fid), 'rb') as f:
                data = f.read()
        except OSError:
            return self.finish_api(started, method, path, user, *err('NOT_FOUND', '附件的檔案不見了（可能沒有跟著資料一起搬過來：server/data/files/）', 404))
        ctype = str(meta.get('type') or '')
        # 只有一般圖片、PDF 直接在瀏覽器開；其他（含 HTML、SVG）一律下載，不在本站執行
        inline = bool(re.fullmatch(r'image/(png|jpe?g|gif|webp|bmp)|application/pdf', ctype))
        if not inline:
            ctype = 'application/octet-stream'
        fname = str(meta.get('name') or 'file').replace('"', '').replace('\r', '').replace('\n', '')
        ascii_name = re.sub(r'[^A-Za-z0-9._-]', '_', fname) or 'file'
        disp = f"{'inline' if inline else 'attachment'}; filename=\"{ascii_name}\"; filename*=UTF-8''{quote(fname)}"
        self.send(200, ctype=ctype, raw=data, extra=[('Content-Disposition', disp)])

    def finish_api(self, started, method, path, user, status, out, cookies=(), detail=None, ref=None):
        # 下載完整備份（整份資料）也記下來：誰、什麼時候拿走了
        # 📝 申請單草稿是邊打邊自動存的，成功的不記（不然操作紀錄會被洗版）
        quiet = path.startswith('/drafts/') and status < 400
        if (method not in ('GET', 'HEAD') and not quiet) or status in (401, 403, 429) or path == '/admin/backup':
            entry = {'time': time.strftime('%F %T'), 'ip': self.ip(), 'user': user, 'method': method, 'path': path, 'status': status}
            if detail:
                entry['detail'] = detail
            if ref:
                entry['ref'] = ref
            append(AUDIT_FILE, json.dumps(entry, ensure_ascii=False))
        if method != 'GET' and not quiet:
            log(f'{method} /api{path} → {status}（{int((now() - started) * 1000)} ms）')
        self.send(status, None if status == 204 else out, extra=[('Set-Cookie', c) for c in cookies])


SRC_DIR = os.path.join(ROOT, 'src')

# ---------------------------------------------------------------------------
# 📜 操作紀錄（audit.log）
# ---------------------------------------------------------------------------
# 記「改了什麼」的欄位：只有這些短的設定值（不記密碼、申請內容等）
AUDIT_FIELDS = ('unitId', 'title', 'role', 'active', 'decision', 'warehouseId', 'location', 'status', 'dryRun', 'on')
AUDIT_MAX_ITEMS = 5000          # 一次最多回傳幾筆（新的在前）
AUDIT_MAX_BYTES = 8 * 1024 * 1024  # 只讀檔案最後這麼多（很舊的請用日期範圍以外的方式查檔案）


def audit_detail(body):
    if not isinstance(body, dict):
        return None
    out = {k: body[k] for k in AUDIT_FIELDS
           if k in body and isinstance(body[k], (str, int, float, bool)) and len(str(body[k])) <= 60}
    return out or None


def audit_ref(method, status, out):
    """新增的東西是哪一筆（例如送出的單號）"""
    if method != 'POST' or not (200 <= status < 300) or not isinstance(out, dict):
        return None
    for v in (out.get('id'), (out.get('record') or {}).get('id') if isinstance(out.get('record'), dict) else None):
        if isinstance(v, str) and len(v) <= 60:
            return v
    return None


def read_audit(date_from='', date_to=''):
    """讀 audit.log：日期範圍內（YYYY-MM-DD，含當天），新的在前；回傳 (清單, 是否截斷)"""
    try:
        size = os.path.getsize(AUDIT_FILE)
        with open(AUDIT_FILE, 'rb') as f:
            if size > AUDIT_MAX_BYTES:
                f.seek(size - AUDIT_MAX_BYTES)
                f.readline()  # 丟掉讀到一半的那行
            raw = f.read().decode('utf-8', 'replace')
    except OSError:
        return [], False
    items = []
    for line in reversed(raw.splitlines()):
        try:
            e = json.loads(line)
        except ValueError:
            continue
        if not isinstance(e, dict):
            continue
        day = str(e.get('time', ''))[:10]
        if date_from and day < date_from:
            break  # 新到舊：更早的不用再看
        if date_to and day > date_to:
            continue
        items.append(e)
        if len(items) >= AUDIT_MAX_ITEMS:
            return items, True
    return items, size > AUDIT_MAX_BYTES


def audit_ids(entries):
    """紀錄裡出現的代號（人、路徑裡的 id、新增的單號）：拿去問引擎叫什麼名字"""
    ids = set()
    for e in entries:
        if e.get('user'):
            ids.add(str(e['user']))
        if e.get('ref'):
            ids.add(str(e['ref']))
        for part in str(e.get('path', '')).split('/')[2:]:
            if part:
                ids.add(unquote(part))
        for k in ('unitId', 'warehouseId'):
            v = (e.get('detail') or {}).get(k)
            if v:
                ids.add(str(v))
    return sorted(ids)[:5000]


def _inside(path, folder):
    """path 真的在 folder 裡面（解開捷徑；Windows 不分大小寫）"""
    real = os.path.normcase(os.path.realpath(path))
    base = os.path.normcase(os.path.realpath(folder))
    return real.startswith(base + os.sep)


# ---------------------------------------------------------------------------
# 💽 存放位置
# ---------------------------------------------------------------------------
STORAGE_ACTIONS = {'/system/storage/browse': 'GET', '/system/storage/folder': 'POST',
                   '/system/storage/move': 'POST', '/system/storage/backups': 'PUT'}


def can_relocate():
    """--data、WF_DATA 指定的位置不從畫面改（改了下次啟動也不會用）"""
    return LOC.source in ('', storage.shown(storage.CONFIG))


def storage_overview(out):
    info = STORE.info()
    mounts = folders._mounts()
    st = EXPORTER.snapshot() if EXPORTER else {}
    af = dict(out.get('archiveFiles') or {})
    if af.get('folder'):
        ok, why = folders.reach(af['folder'])
        af.update(reachable=ok, problem='' if ok else why, kind=folders.place_kind(af['folder'], mounts),
                  freeBytes=folders.free_bytes(af['folder']) if ok else None)
    af.update({k: st.get(k) for k in ('done', 'pending', 'lastAt', 'error', 'registerError', 'busy', 'counts')})
    af['register'] = folders.REGISTER
    data_ok, data_why = folders.reach(DATA_DIR)
    bk_ok, bk_why = folders.reach(BACKUP_DIR) if os.path.isdir(BACKUP_DIR) or LOC.custom_backups else (True, '')
    return {**out, 'mode': 'server', 'archiveFiles': af, 'server': {
        **info, 'sep': os.sep, 'dataKind': folders.place_kind(DATA_DIR, mounts), 'dataReachable': data_ok, 'dataProblem': data_why,
        'backupKind': folders.place_kind(BACKUP_DIR, mounts), 'backupReachable': bk_ok, 'backupProblem': bk_why,
        'customBackups': LOC.custom_backups, 'canRelocate': can_relocate(), 'config': storage.shown(storage.CONFIG)}}


def office_urls():
    """給同事的網址：只開有線 → 有線的位址；開所有網路 → 這台的每個網址；只開本機 → 沒有"""
    if BIND:
        return [lan_info.url(h, PORT) for h in BIND]
    if not LAN:
        return []
    try:
        return [lan_info.url(r['ip'], PORT) for r in lan_info.addresses()]
    except Exception:
        return []


BACKUP_REASONS = {'startup': '啟動時', 'before-shutdown': '關閉前', 'before-reset': '重置前', 'before-restore': '還原前', 'before-move': '搬資料前', 'backup-folder': '換備份資料夾時', 'before-sqlite': '轉成 SQLite 前'}


def list_backups():
    """backups/ 裡的自動備份，新的在前：{ name, time, reason, size }"""
    out = []
    for name in reversed(storage.backup_files(BACKUP_DIR)):
        m = re.match(r'db-(\d{8})-(\d{6})-(.+)\.json$', name)
        try:
            size = os.path.getsize(os.path.join(BACKUP_DIR, name))
        except OSError:
            continue
        when = f'{m[1][:4]}-{m[1][4:6]}-{m[1][6:]}T{m[2][:2]}:{m[2][2:4]}:{m[2][4:]}' if m else ''
        reason = m[3] if m else ''
        out.append({'name': name, 'time': when, 'reason': BACKUP_REASONS.get(reason, reason), 'size': size})
    return out


def storage_action(path, query, body):
    extra = [('目前的資料夾', DATA_DIR), ('目前的資料夾的上一層', os.path.dirname(DATA_DIR))]
    if path == '/system/storage/browse':
        return folders.browse(str(query.get('path') or ''), extra)
    if path == '/system/storage/folder':
        made = folders.make_folder(str(body.get('path') or ''), body.get('name'))
        log(f'💽 建立資料夾：{_shown(made)}')
        return folders.browse(made, extra)
    if path == '/system/storage/move':
        move_live(str(body.get('target') or '').strip())
        return {'dataDir': DATA_DIR, 'backupDir': BACKUP_DIR}
    if path == '/system/storage/backups':
        change_backups(str(body.get('folder') or '').strip())
        return {'dataDir': DATA_DIR, 'backupDir': BACKUP_DIR}
    raise StorageError('不支援這個操作')


def _swap(loc, store):
    """換成新的位置（引擎鎖住時呼叫：這段時間沒有請求在寫）"""
    global LOC, DATA_DIR, BACKUP_DIR, AUDIT_FILE, ENGINE_LOG, STORE
    LOC, STORE = loc, store
    DATA_DIR, BACKUP_DIR = loc.data, loc.backups
    AUDIT_FILE = os.path.join(DATA_DIR, 'audit.log')
    ENGINE_LOG = os.path.join(DATA_DIR, 'engine.log')
    ENGINE.store = store


def move_live(target):
    """不用關伺服器，把資料搬到新位置：先備份、複製、比對，接到新位置之後才放開舊的（舊的標記「已搬走」）"""
    if not can_relocate():
        raise StorageError(f'資料位置是用 {LOC.source} 指定的（啟動時的參數或環境變數），請直接改那裡，這裡不能改')
    if not target:
        raise StorageError('請選新的資料夾')
    target = os.path.abspath(os.path.expanduser(target))
    if os.path.realpath(target) == os.path.realpath(DATA_DIR):
        raise StorageError('新位置和現在的一樣')
    with ENGINE.lock:
        old_loc, old_store = LOC, STORE
        try:
            cfg_before = open(storage.CONFIG, 'rb').read() if os.path.exists(storage.CONFIG) else None
        except OSError as e:
            raise StorageError(f'讀不到設定檔 {storage.shown(storage.CONFIG)}（{e.strerror or e}）')
        saved = old_store.backup('before-move')
        if saved:
            log(f'搬移前已備份：{_shown(saved)}')
        dst = storage.move(old_loc, target, None, log)
        try:
            new_loc = storage.resolve([], {})
            if os.path.realpath(new_loc.data) != os.path.realpath(dst):
                raise StorageError('設定檔沒有改到（另外有 WF_DATA？）')
            lock, _ = storage.prepare(new_loc, PORT, log)
            try:
                new_store = storage.Store(new_loc, lock)
                if new_store.data != old_store.data:
                    raise StorageError('新位置讀回來的資料跟原本的不一樣，已取消')
            except StorageError:
                lock.release()
                raise
        except StorageError:
            # 接不上新位置：設定改回來、舊的拿掉「已搬走」，繼續用原本的
            try:
                if cfg_before is None:
                    os.remove(storage.CONFIG)
                else:
                    storage.write_atomic(storage.CONFIG, cfg_before)
                os.remove(os.path.join(old_loc.data, storage.MOVED_NAME))
            except OSError:
                pass
            raise
        _swap(new_loc, new_store)
        old_store.lock.release()
        storage.remember(DATA_DIR)
    log(f'💽 資料已搬到 {_shown(DATA_DIR)}（舊的留在 {_shown(old_loc.data)}，標記「已搬走」）')


def change_backups(folder):
    """備份放到別的資料夾（空白＝放回資料夾裡的 backups）；舊的備份留在原處"""
    if not can_relocate():
        raise StorageError(f'位置是用 {LOC.source} 指定的（啟動時的參數或環境變數），請直接改那裡，這裡不能改')
    new = os.path.abspath(os.path.expanduser(folder)) if folder else os.path.join(DATA_DIR, 'backups')
    if folder:
        ok, why = folders.reach(new)
        if not ok:
            raise StorageError(why)
        if os.path.realpath(new) == os.path.realpath(DATA_DIR):
            raise StorageError('備份不能直接放在資料夾本身；選別的資料夾，或留空白（放在資料夾裡的 backups）')
        af = EXPORTER.state['folder'] if EXPORTER and EXPORTER.state['on'] else ''
        if af and (os.path.realpath(new) == os.path.realpath(af) or _inside(new, af) or _inside(af, new)):
            raise StorageError('備份有整份資料（含帳號），不能放在給同事看的電子歸檔資料夾裡；請另外選一個')
    loc = storage.Locations(DATA_DIR, new, LOC.source, bool(folder))
    cfg = storage.read_config()
    if folder:
        cfg['backups'] = new
    else:
        cfg.pop('backups', None)
    with ENGINE.lock:
        STORE.loc = loc
        try:
            STORE.backup('backup-folder')  # 確認寫得進去
        except StorageError:
            STORE.loc = LOC
            raise
        storage.write_atomic(storage.CONFIG, (json.dumps(cfg, ensure_ascii=False, indent=2) + '\n').encode('utf-8'))
        _swap(loc, STORE)
    log(f'💽 備份改放在 {_shown(BACKUP_DIR)}')


class Server(ThreadingHTTPServer):
    daemon_threads = True
    tls = False  # --cert/--key：https

    def handle_error(self, request, client_address):
        # https 時有人用 http:// 連、或連線中途斷掉：不是伺服器的錯，不印一大串錯誤
        err = sys.exc_info()[1]
        if self.tls and isinstance(err, (OSError, EOFError)) and (err.__class__.__module__ == 'ssl' or isinstance(err, ConnectionError)):
            return
        super().handle_error(request, client_address)

    def server_bind(self):
        if os.name == 'nt':
            # Windows 的 SO_REUSEADDR 會讓第二個伺服器也佔到同一個 port（兩個同時寫資料檔）→ 改成獨佔
            self.allow_reuse_address = False
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


def tls_context():
    """
    https（選用）：--cert 憑證.pem --key 私鑰.pem，或環境變數 WF_CERT / WF_KEY
    手機要「跳出通知」、加到主畫面，瀏覽器規定要 https；做法見 docs/security.md
    （雙擊 start：server/https/ 有憑證就自動帶 --https-port、--cert、--key，見 server/https_cert.py）
    """
    cert = _flag('--cert') or os.environ.get('WF_CERT')
    key = _flag('--key') or os.environ.get('WF_KEY')
    if not cert and not key:
        return None, ''
    if not (cert and key):
        sys.exit('⚠ https 要同時給 --cert（憑證）和 --key（私鑰）')
    import ssl
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.minimum_version = ssl.TLSVersion.TLSv1_2
    try:
        ctx.load_cert_chain(cert, key)
    except (OSError, ssl.SSLError) as e:
        sys.exit(f'⚠ 讀不到 https 憑證：{e}\n  憑證：{cert}\n  私鑰：{key}')
    return ctx, os.path.abspath(cert)


def enable_tls(httpd, ctx):
    # 握手放到各自的連線執行緒做（do_handshake_on_connect=False）：一個慢的連線不會卡住其他人
    httpd.socket = ctx.wrap_socket(httpd.socket, server_side=True, do_handshake_on_connect=False)
    httpd.tls = True


def https_status():
    """另外開的 https：給 🖥️ 系統開關、手機的「改用 https」用"""
    if not HTTPS['port']:
        return None
    hosts = BIND or ([r['ip'] for r in _safe_addresses()] if LAN else [])
    out = {'port': HTTPS['port'], 'urls': [lan_info.url(h, HTTPS['port'], 'https') for h in hosts], 'ca': bool(HTTPS['ca'])}
    try:
        import https_cert
        i = https_cert.info(HTTPS['cert']) or {}
        if i.get('until'):
            out['until'] = i['until'].strftime('%Y-%m-%d')
            out['daysLeft'] = https_cert.days_left(HTTPS['cert'])
    except Exception:
        pass
    return out


def _safe_addresses():
    try:
        return lan_info.addresses()
    except Exception:
        return []


def server_status(handler):
    """🖥️ 系統開關的畫面：開機自動開啟、開了多久、是不是在背景、你是不是就在這台電腦上"""
    st = background.autostart_state()
    ip = handler.ip()
    backups = list_backups()
    disk = background.code_version()
    return {
        'autostart': st,
        'startedAt': STARTED_AT,
        'host': socket.gethostname(),
        'port': PORT,
        'urls': office_urls(),
        'https': https_status(),  # 🔒 另外開的 https（server/https/ 有憑證）；沒有就是 None
        'background': os.environ.get('WF_BACKGROUND') == '1',  # launch.py 開在背景的（關掉視窗也不會停）
        'here': not handler.from_tunnel() and ip in ('127.0.0.1', '::1', *BIND),  # 按的人就在架系統的這台電腦上
        'log': background.log_path() if os.environ.get('WF_BACKGROUND') == '1' else '',
        'backup': {'last': (backups or [None])[0], 'count': len(backups), 'folder': BACKUP_DIR},  # 💾 最近一次自動備份
        'version': {'running': CODE, 'disk': disk, 'changed': disk['fp'] != CODE['fp']},  # 🆕 更新過（git pull）還沒重新啟動
        'platform': 'windows' if os.name == 'nt' else 'mac' if sys.platform == 'darwin' else sys.platform,
    }


def schedule_stop(restart, by):
    """回應送出去之後再關（不然按的人看不到結果）；重新啟動＝關好以後用同樣的參數在背景再開一次"""
    STOP['restart'], STOP['by'] = restart, by

    def go():
        time.sleep(1.0)
        if HTTPD:
            HTTPD.shutdown()  # main 的 serve_forever 結束 → 收尾（引擎、紀錄、鎖）
    threading.Thread(target=go, daemon=True).start()


def restart_command():
    """雙擊 start 開的（經過 launch.py）→ 再經過 launch.py：重新找有線網路的位址（IP 換過也開得起來）、同一個 port；
    直接執行 server.py 的 → 用同樣的參數"""
    if os.environ.get('WF_VIA_LAUNCH') == '1':
        extra = ['--demo'] if '--demo' in sys.argv else []
        if '--data' in sys.argv[:-1]:
            extra += ['--data', os.path.abspath(sys.argv[sys.argv.index('--data') + 1])]
        return [sys.executable, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'launch.py'), '--restart', *extra]
    return [sys.executable, os.path.abspath(__file__), *sys.argv[1:]]


def keep_awake():
    """開著的時候電腦不要自己睡著（伺服器關掉就恢復；筆電闔上還是會睡）"""
    try:
        if os.name == 'nt':
            import ctypes
            ctypes.windll.kernel32.SetThreadExecutionState(0x80000000 | 0x00000001)  # ES_CONTINUOUS | ES_SYSTEM_REQUIRED
            return True
        if sys.platform == 'darwin' and shutil.which('caffeinate'):
            subprocess.Popen(['caffeinate', '-i', '-w', str(os.getpid())])
            return True
    except Exception:
        pass
    return False


def show_first_admin(admin):
    """正式版第一次啟動：顯示唯一的系統管理員帳號、暫時密碼，也存一份在資料夾裡（只有自己讀得到）"""
    path = os.path.join(DATA_DIR, '管理員暫時密碼.txt')
    text = (f'行政管理系統：第一個系統管理員\n'
            f'（{time.strftime("%Y-%m-%d %H:%M")} 建立）\n\n'
            f'帳號：{admin["account"]}\n暫時密碼：{admin["tempPassword"]}\n\n'
            f'‧ 登入後會要求改成自己的密碼（帳號也可以順便改），改完這組暫時密碼就不能用了，這個檔案可以刪掉。\n'
            f'‧ 接著到「👥 人員清單」按「📥 從 Excel 匯入人員」，一次建好所有人的帳號。\n')
    try:
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC | O_BIN, 0o600)
        with os.fdopen(fd, 'w', encoding='utf-8') as f:
            f.write(text)
        saved = f'（也存在 {_shown(path)}）'
    except OSError:
        saved = ''
    log('🔑 全新的系統：只有一個系統管理員，沒有假資料')
    log(f'   帳號：{admin["account"]}   暫時密碼：{admin["tempPassword"]}   {saved}')
    log('   登入後會要求改成自己的密碼；再到「👥 人員清單」按「📥 從 Excel 匯入人員」建好所有人')


def main():
    global STORE, ENGINE, EXPORTER, PORT, TUNNEL, BIND, LAN, HTTPD
    args = [a for i, a in enumerate(sys.argv[1:], 1) if not a.startswith('--') and sys.argv[i - 1] not in VALUE_FLAGS]
    port = int(args[0]) if args else 8090
    PORT = port
    # --bind 192.168.1.152[,…]：只開在這幾個位址（launch.py 給有線網路的位址＝只有有線連得到）＋這台電腦自己
    # --lan：所有網路（有線、Wi-Fi）；都沒有：只有這台電腦
    bind = [h.strip() for h in (_flag('--bind') or '').split(',') if h.strip()]
    hosts = ['127.0.0.1', *bind] if bind else ['0.0.0.0' if '--lan' in sys.argv else '127.0.0.1']
    BIND, LAN = bind, '--lan' in sys.argv
    host = hosts[0] if not bind else 'bind'
    if LOC_ERROR:
        sys.exit(LOC_ERROR)
    kind, engine_path, problem = find_engine()
    if not kind:
        sys.exit(engine_help(problem, engine_path))
    # 先佔住 port：已經有一個在跑（例如之前開的視窗）就直接說清楚，不要再備份、啟動一次
    servers = []
    try:
        for h in hosts:
            servers.append(Server((h, port), Handler))
    except OSError:
        for s in servers:
            s.server_close()
        sys.exit(f'⚠ {port} 已經有一個伺服器在跑了（可能是之前開的視窗），或位址 {h} 現在不能用（網路線拔掉了？）。\n'
                 f'  直接打開 {lan_info.url("127.0.0.1", port)} 試試；要重新啟動，先到那個視窗按 Ctrl + C 關掉再開。')
    httpd = HTTPD = servers[0]
    https_port = int(_flag('--https-port') or 0) or None
    try:
        ctx, cert = tls_context()
    except SystemExit as e:
        if not https_port:  # 整個系統都是 https：憑證有問題就不開
            for s in servers:
                s.server_close()
            raise
        log(f'{e}\n  （https 沒有開，http 照常）')  # 另外加開的 https：憑證有問題不要連 http 都不能用
        ctx, cert = None, ''
    tls = bool(ctx) and not https_port
    if tls:
        for s in servers:
            enable_tls(s, ctx)
    # --https-port：http 照常，另外在同樣的位址多開一個 https（手機用；電腦不用裝憑證、照常用 http）
    secure = []
    if https_port and ctx and https_port != port:
        try:
            for h in hosts:
                secure.append(Server((h, https_port), Handler))
            for s in secure:
                enable_tls(s, ctx)
            ca = os.path.join(os.path.dirname(cert), 'ca.pem')
            HTTPS.update(port=https_port, cert=cert, ca=ca if os.path.isfile(ca) else '')  # 根憑證（公開的那一半）：手機從網頁下載安裝
        except OSError as e:
            for s in secure:
                s.server_close()
            secure = []
            log(f'⚠ https 的 {https_port} 開不起來（{e.strerror or e}），這次只有 http')
    # 資料：確認找得到、沒有別的伺服器在用，才讀進來（有問題就停在這裡，什麼都不改）
    lock = None
    try:
        lock, fresh = storage.prepare(LOC, port, log)
        STORE = storage.Store(LOC, lock)
        SESSIONS.load()  # 保持登入的人：伺服器重開也不用重新登入
        try:
            started = STORE.backup('startup')
            if started:
                log(f'啟動前已備份：{_shown(started)}')
        except StorageError as e:
            log(f'{e}（伺服器照常啟動；重置、還原會先擋下來，等備份資料夾可以用）')
        if fresh and LOC.source not in ('', '--data'):
            log(f'第一次使用這個資料夾：{DATA_DIR}')
        ENGINE = Engine(STORE, kind, engine_path)
        ENGINE.start()
    except StorageError as e:
        if ENGINE:
            ENGINE.stop()
        if lock:
            lock.release()
        for s in servers:
            s.server_close()
        sys.exit(str(e))
    if LOC.source not in ('', '--data'):
        storage.remember(DATA_DIR)  # 自訂位置（NAS）：記下來，之後沒接上時認得出來
    EXPORTER = folders.Exporter(ENGINE.archive_files, log)
    EXPORTER.start()
    TUNNEL = tunnel.Tunnel(port, RUNTIME_DIR, lambda: os.path.join(DATA_DIR, 'public.json'), log)
    TUNNEL.load()  # 上次開著公開網址：自動再連（網址會換新的）
    if kind == 'node':
        log(f'商業規則引擎：Node.js（{engine_path}）')
    if '--keep-awake' in sys.argv and keep_awake():
        log('開著的時候這台電腦不會自己睡著（筆電闔上還是會睡）')
    scheme = 'https' if tls else 'http'
    where = '、'.join(lan_info.url(h, port, scheme) for h in hosts) if bind else lan_info.url('這台電腦的 IP' if host == '0.0.0.0' else '127.0.0.1', port, scheme)
    log(f'後端已啟動：{where}  （資料：{_shown(DATA_DIR)}）')
    if LOC.source not in ('', '--data') or LOC.custom_backups:
        log(f'資料位置設定在 {LOC.source or "預設"}；備份：{_shown(BACKUP_DIR)}')
    if bind:
        log(f'🔌 只開在有線網路：{"、".join(lan_info.url(h, port, scheme) for h in bind)}（Wi-Fi 連不進來）')
    if secure:
        log(f'🔒 https（手機用，要先裝根憑證）：{"、".join(lan_info.url(h, https_port, "https") for h in (bind or ["這台電腦的 IP" if host == "0.0.0.0" else "127.0.0.1"]))}')
    if (host == '0.0.0.0' or bind) and not tls and not secure:
        log('⚠ 這是 HTTP（沒有加密），只在信任的內網用；手機也收不到跳出的通知（要 https，見 docs/security.md）')
    # 關掉終端機視窗（SIGHUP）或被結束（SIGTERM）時，也要好好收尾、關掉引擎
    def _quit(*_):
        raise KeyboardInterrupt
    signal.signal(signal.SIGINT, signal.default_int_handler)  # Ctrl + C（從別的程式啟動時也要有反應）
    for name in ('SIGTERM', 'SIGHUP', 'SIGBREAK'):  # Windows 沒有 SIGHUP、有 SIGBREAK（Ctrl + Break）
        if hasattr(signal, name):
            signal.signal(getattr(signal, name), _quit)
    stop_tick = threading.Event()

    def _ticker():
        wait = min(TICK_SECONDS, 60)  # 開好一分鐘先檢查一次（算出下一次收單時間）
        while not stop_tick.wait(wait):
            nxt = ENGINE.tick()
            EXPORTER.kick()
            # 📅 有定時收單：到收單時間（多等 5 秒）就再檢查一次，不用等到下一個整點；最少隔 30 秒
            wait = TICK_SECONDS if nxt is None else max(30, min(TICK_SECONDS, nxt - time.time() + 5))
    threading.Thread(target=_ticker, daemon=True).start()
    for s in [*servers[1:], *secure]:  # 有線網路的位址、https：各自一個執行緒
        threading.Thread(target=s.serve_forever, daemon=True).start()
    try:  # 雙擊 start 認得出「正在跑的是舊版」、請它重新啟動（launch.py）
        background.write_control(port, {'pid': os.getpid(), 'port': port, 'token': CONTROL_TOKEN, 'version': CODE['fp'], 'startedAt': STARTED_AT,
                                        'https': HTTPS['port'], 'httpsTried': bool(https_port)})  # 試過 https 但沒開成：雙擊 start 不要一直重新啟動
    except OSError as e:
        log(f'⚠ 寫不了控制檔（更新後雙擊 start 不會自動套用新版，要從網頁「🖥️ 系統開關」重新啟動）：{e}')
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        stop_tick.set()
        TUNNEL.stop()
        EXPORTER.stop()
        ENGINE.stop()
        STORE.lock.release()  # 搬過資料的話是新位置的 lock
        for s in [*servers[1:], *secure]:
            s.shutdown()
        for s in [*servers, *secure]:
            s.server_close()
        background.remove_control(port, os.getpid())
        log('已停止')
        if STOP['restart']:  # 🔄 從網頁重新啟動：port、鎖都放掉了，在背景再開一次
            try:
                background.spawn(restart_command(), background.log_path(), env={**os.environ, 'WF_PORT': str(port)}, cwd=os.getcwd())
                log('🔄 重新啟動中…')
            except OSError as e:
                log(f'⚠ 重新啟動失敗：{e}；請到這台電腦雙擊 start 再開')


if __name__ == '__main__':
    import safe_console  # 視窗寫不出字（Windows 的 PermissionError 13）也不要當掉
    safe_console.install()
    main()
