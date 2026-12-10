#!/usr/bin/env python3
"""
資料放在哪裡、怎麼安全地讀寫：資料庫（單據、電子歸檔、庫存、帳號…都在 db.sqlite）可以放在別的磁碟或 NAS，跟程式分開

資料庫：SQLite（Python 內建、Public Domain 授權，不用另外安裝）。一張表 kv(k, v)：每個鍵一列，存檔只改有變的列
  * 以前的 db.json：啟動時自動轉成 db.sqlite（先備份一份到 backups/；舊檔改名成 db.json.converted 留著）
  * 備份（backups/db-….json）還是 JSON：打得開、看得懂，也能直接在「從備份還原」選

位置（先找到的算）：
  資料                                  備份
  1. --data 資料夾（測試用）      --backups 資料夾
  2. 環境變數 WF_DATA                    WF_BACKUPS
  3. server/storage.json 的 "data"       "backups"（範例：server/storage.example.json）
  4. 預設：server/data                   <資料夾>/backups

安全規則（寧可不啟動、不存，也不要蓋掉真的資料）：
  * 找不到資料夾（NAS 沒連上、外接硬碟沒插）→ 不啟動；不會在這台電腦另外建一份空的
  * 資料夾在、db.sqlite 不見了，但看得出來用過（有備份、紀錄）→ 不啟動、不建假資料
  * db.sqlite 讀不懂、檢查不通過（只複製了一半、讀取時斷線）→ 不啟動、不覆蓋
  * db.sqlite 和 db.json 同時在（例如照舊的說明放回備份）→ 不啟動，說明要留哪一份
  * 同一份資料只能有一個伺服器寫（server.lock；別台電腦開的也擋）
  * 寫入：SQLite 交易（寫到一半斷電、斷線 → 自動回到上一次存好的樣子）；寫之前確認 db.sqlite 沒被別的程式改過、換掉
  * 存不進去（NAS 斷線）→ 那次的動作不算、畫面上說清楚；資料檔維持上一次存好的樣子

    python3 server/storage.py                               # 看資料放在哪、狀態
    python3 server/storage.py move /Volumes/行政NAS/行政系統   # 把資料搬到新位置（先關掉伺服器）
    python3 server/storage.py move <資料夾> --backups <備份資料夾>
"""
import errno
import json
import os
import secrets
import shutil
import socket
import sqlite3
import sys
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
CONFIG = os.path.abspath(os.environ.get('WF_STORAGE_CONFIG') or os.path.join(HERE, 'storage.json'))
KNOWN = os.path.join(os.path.dirname(CONFIG), '.data-locations.json')  # 這台電腦用過的資料夾（NAS 沒接上時才認得出來）
DEFAULT_DATA = os.path.join(HERE, 'data')
DB_NAME = 'db.sqlite'
LEGACY_NAME = 'db.json'                 # 以前的資料檔：啟動時自動轉成 db.sqlite
CONVERTED_NAME = 'db.json.converted'    # 轉好之後舊檔改成這個名字（留著，不刪）
LOCK_NAME = 'server.lock'
MOVED_NAME = 'moved-to.json'
TRACES = ('audit.log',)  # 用過的資料夾會有的檔案（另外看備份）；只有 server.lock、engine.log 可能是第一次啟動就失敗，不算
BACKUP_KEEP = 30     # 啟動時的備份、重置／還原前的備份，各留最近 30 份
BEAT = 15            # 秒：多久更新一次 server.lock
OTHER_WAIT = 40      # 秒：別台電腦留下的 server.lock，等多久看它還有沒有在更新
HOST = socket.gethostname()
O_BIN = getattr(os, 'O_BINARY', 0)  # Windows：二進位寫入（不偷改換行）


class StorageError(Exception):
    """資料位置、讀寫的問題；訊息直接給人看"""


def shown(path):
    """專案裡的路徑顯示相對路徑，外面的（例如 NAS）顯示完整路徑"""
    try:
        rel = os.path.relpath(path, ROOT)
    except ValueError:  # Windows：不同磁碟（例如 NAS 的 Z:）
        return path
    return path if rel.startswith('..') else rel


def _flag(argv, name):
    if name in argv:
        i = argv.index(name)
        if i + 1 < len(argv):
            return argv[i + 1]
    return None


def _path(p, base):
    p = os.path.expanduser(os.path.expandvars(str(p).strip()))
    return os.path.normpath(p if os.path.isabs(p) else os.path.join(base, p))


def _why(e):
    return getattr(e, 'strerror', None) or str(e)


def read_config():
    if not os.path.exists(CONFIG):
        return {}
    try:
        with open(CONFIG, encoding='utf-8-sig') as f:
            cfg = json.load(f)
    except (OSError, ValueError) as e:
        raise StorageError(f'⚠ {shown(CONFIG)} 讀不懂：{e}\n'
                           '  格式請看 server/storage.example.json（Windows 路徑可以用 / 代替 \\）')
    if not isinstance(cfg, dict):
        raise StorageError(f'⚠ {shown(CONFIG)} 格式不對：要是 {{ "data": "資料夾" }} 這樣')
    return cfg


class Locations:
    def __init__(self, data, backups, source, custom_backups=False):
        self.data = data
        self.backups = backups
        self.source = source              # ''＝預設、'--data'、'WF_DATA'、storage.json
        self.custom_backups = custom_backups

    @property
    def db(self):
        return os.path.join(self.data, DB_NAME)

    @property
    def legacy(self):
        return os.path.join(self.data, LEGACY_NAME)


def resolve(argv=None, env=None):
    """資料、備份放在哪裡（只算路徑，不碰檔案）"""
    argv = sys.argv if argv is None else argv
    env = os.environ if env is None else env
    cfg = {}
    if _flag(argv, '--data'):
        data, source = _path(_flag(argv, '--data'), os.getcwd()), '--data'
    elif env.get('WF_DATA'):
        data, source = _path(env['WF_DATA'], os.getcwd()), 'WF_DATA'
    else:
        cfg = read_config()
        if cfg.get('data'):
            data, source = _path(cfg['data'], ROOT), shown(CONFIG)
        else:
            data, source = DEFAULT_DATA, ''
    if _flag(argv, '--backups'):
        backups = _path(_flag(argv, '--backups'), os.getcwd())
    elif env.get('WF_BACKUPS') and source != '--data':
        backups = _path(env['WF_BACKUPS'], os.getcwd())
    elif cfg.get('backups'):
        backups = _path(cfg['backups'], ROOT)
    else:
        return Locations(data, os.path.join(data, 'backups'), source)
    return Locations(data, backups, source, True)


def missing_mount(path):
    """NAS、外接硬碟沒接上：回傳應該在、卻不在的位置（Z:、\\\\nas\\共用、/Volumes/名稱）"""
    p = os.path.realpath(path)
    drive = os.path.splitdrive(p)[0]
    if drive:  # Windows：磁碟機代號或網路位置
        return None if os.path.exists(drive + os.sep) else drive
    parts = p.split(os.sep)
    if sys.platform == 'darwin' and len(parts) > 2 and parts[1] == 'Volumes':
        vol = os.sep.join(parts[:3])
        return None if os.path.ismount(vol) else vol
    return None


def _read_json(path, default=None):
    try:
        with open(path, encoding='utf-8') as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def _known():
    v = _read_json(KNOWN, [])
    return set(v) if isinstance(v, list) else set()


def remember(path):
    """記下這台電腦用過這個資料夾（之後找不到時，才知道是沒接上，不是新的）"""
    real = os.path.realpath(path)
    known = _known()
    if real in known:
        return
    try:
        write_atomic(KNOWN, json.dumps(sorted(known | {real}), ensure_ascii=False, indent=1).encode('utf-8'), sync=False)
    except OSError:
        pass


def _fsync_dir(folder):
    if os.name == 'nt':
        return
    try:
        fd = os.open(folder, os.O_RDONLY)
    except OSError:
        return
    try:
        os.fsync(fd)
    except OSError:
        pass  # 有些網路磁碟不支援；檔案本身已經寫到磁碟了
    finally:
        os.close(fd)


def write_atomic(path, payload, sync=True, mode=0o600):
    """先寫暫存檔、寫到磁碟、確認大小，再換掉原本的：中途當機或斷線，原本的檔案還是完整的
    mode：資料檔只有自己讀得到（0o600）；電子歸檔檔案給同事從 NAS 打開（0o644）"""
    tmp = f'{path}.{os.getpid()}.tmp'
    try:
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC | O_BIN, mode)
        with os.fdopen(fd, 'wb') as f:
            f.write(payload)
            f.flush()
            if sync:
                os.fsync(f.fileno())
        if os.path.getsize(tmp) != len(payload):
            raise OSError(errno.EIO, '寫進去的大小不對')
        # Windows 上防毒軟體、搜尋索引、網路磁碟偶爾會短暫鎖住檔案 → 等一下再試
        for i in range(20):
            try:
                os.replace(tmp, path)
                break
            except PermissionError:
                if i == 19:
                    raise
                time.sleep(0.1)
    except OSError:
        try:
            os.remove(tmp)
        except OSError:
            pass
        raise
    if sync:
        _fsync_dir(os.path.dirname(path))


def backup_files(folder):
    try:
        return sorted(f for f in os.listdir(folder) if f.startswith('db-') and f.endswith('.json'))
    except OSError:
        return []


def latest_backup(loc):
    files = backup_files(loc.backups)
    return os.path.join(loc.backups, files[-1]) if files else None


# ---------------------------------------------------------------------------
# server.lock：同一份資料只能有一個伺服器寫
# ---------------------------------------------------------------------------
def _pid_alive(pid):
    try:
        pid = int(pid)
    except (TypeError, ValueError):
        return False
    if pid <= 0:
        return False
    if os.name == 'nt':  # Windows 的 os.kill(pid, 0) 會送 Ctrl+C，不能拿來檢查
        import ctypes
        k = ctypes.windll.kernel32
        h = k.OpenProcess(0x1000, False, pid)  # PROCESS_QUERY_LIMITED_INFORMATION
        if not h:
            return False
        code = ctypes.c_ulong()
        ok = k.GetExitCodeProcess(h, ctypes.byref(code))
        k.CloseHandle(h)
        return bool(ok) and code.value == 259  # STILL_ACTIVE
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    except OSError:
        return False
    return True


def describe(o):
    return f'{o.get("host") or "?"}，port {o.get("port") or "?"}，{o.get("started") or "?"} 開始'


class Lock:
    def __init__(self, folder, port):
        self.path = os.path.join(folder, LOCK_NAME)
        self.token = secrets.token_hex(8)
        self.port = port
        self.seq = 0
        self.started = time.strftime('%F %T')
        self.lost = ''
        self._mu = threading.Lock()
        self._stop = threading.Event()

    def read(self):
        try:
            with open(self.path, 'rb') as f:
                raw = f.read()
        except FileNotFoundError:
            return None
        except OSError as e:
            raise StorageError(f'⚠ 讀不到 {self.path}：{_why(e)}（NAS 斷線？）')
        try:
            o = json.loads(raw.decode('utf-8'))
        except ValueError:
            return {}
        return o if isinstance(o, dict) else {}

    def _write(self):
        self.seq += 1
        info = {'host': HOST, 'pid': os.getpid(), 'port': self.port, 'token': self.token,
                'seq': self.seq, 'started': self.started, 'beat': time.time()}
        write_atomic(self.path, json.dumps(info, ensure_ascii=False).encode('utf-8'), sync=False)

    def alive(self, o, log):
        """別的伺服器還在用嗎？同一台看程式還在不在；別台電腦看它有沒有在更新 server.lock"""
        if not o or not o.get('host') or not o.get('token'):
            return False
        if o['host'] == HOST:
            if o.get('pid') == os.getpid():
                return False
            try:
                fresh = time.time() - float(o.get('beat') or 0) < BEAT * 4
            except (TypeError, ValueError):
                fresh = False
            return fresh and _pid_alive(o.get('pid'))
        log(f'這份資料有另一台電腦（{o["host"]}）的使用紀錄，確認它還有沒有在跑（最多 {OTHER_WAIT} 秒）…')
        end = time.time() + OTHER_WAIT
        while time.time() < end:
            time.sleep(2)
            n = self.read()
            if n is None:
                return False
            if (n.get('token'), n.get('seq')) != (o.get('token'), o.get('seq')):
                return True
        return False

    def acquire(self, log):
        other = self.read()
        if other is not None:
            if self.alive(other, log):
                raise StorageError(f'⚠ 這份資料已經有一個伺服器在用（{describe(other)}）。\n'
                                   '  同一份資料給兩個伺服器同時寫，會互相蓋掉；先關掉那一個，或直接用那一個的網址。')
            if other:
                log(f'上次沒有正常關閉（{describe(other)}），接手使用')
        try:
            if other is None:  # 沒人用：搶先建立（同時有兩個在啟動，只有一個建得起來）
                os.close(os.open(self.path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | O_BIN, 0o600))
            with self._mu:
                self._write()
            time.sleep(0.2)
            mine = self.read()
        except FileExistsError:
            mine = None
        except OSError as e:
            raise StorageError(f'⚠ 資料夾寫不進去：{os.path.dirname(self.path)}（{_why(e)}）\n  NAS 的話確認這台電腦有寫入的權限。')
        if not mine or mine.get('token') != self.token:
            raise StorageError('⚠ 同時有另一個伺服器在啟動、要用這份資料；請只開一個。')
        threading.Thread(target=self._beat, daemon=True).start()

    def check(self):
        """寫入前確認 server.lock 還是自己的（被別的伺服器接手了就不能再寫）"""
        with self._mu:
            if self.lost:
                raise StorageError(self.lost)
            o = self.read()
            if o is None:  # 被刪掉了：補回去
                self._write()
                return
            if o.get('token') != self.token:
                self.lost = (f'⚠ 另一個伺服器接手了這份資料（{describe(o)}），這裡不再存檔，以免互相蓋掉。\n'
                             '  請關掉這個伺服器，改用那一個。')
                raise StorageError(self.lost)

    def _beat(self):
        while not self._stop.wait(BEAT):
            try:
                self.check()
                with self._mu:
                    self._write()
            except (StorageError, OSError):
                pass  # 被接手：存檔時會擋下來；NAS 暫時連不到：下次再試

    def release(self):
        self._stop.set()
        try:
            with self._mu:
                o = self.read()
                if o and o.get('token') == self.token:
                    os.remove(self.path)
        except (OSError, StorageError):
            pass


# ---------------------------------------------------------------------------
# 啟動前檢查
# ---------------------------------------------------------------------------
def prepare(loc, port, log):
    """確認資料夾可以用、拿到 server.lock；回傳 (lock, 第一次用)。有問題丟 StorageError（什麼都沒動）"""
    d = loc.data
    vol = missing_mount(d)
    if vol:
        raise StorageError(f'⚠ 找不到 {vol}：資料放在 {d}，但現在沒有接上（NAS 沒連上、外接硬碟沒插？）。\n'
                           '  接上之後再啟動一次。為了不蓋掉真的資料，不會在這台電腦另外建一份。')
    moved = _read_json(os.path.join(d, MOVED_NAME))
    if isinstance(moved, dict):
        raise StorageError(f'⚠ 這裡（{shown(d)}）的資料已經在 {moved.get("at", "")} 搬到 {moved.get("to", "?")}。\n'
                           f'  要用新位置：確認 {shown(CONFIG)} 還在。\n'
                           f'  真的要回頭用這份舊的：刪掉 {os.path.join(shown(d), MOVED_NAME)}（搬走之後新增的資料不會在這裡）。')
    # 自訂位置（NAS…）才記：預設的 server/data 在程式旁邊，整個刪掉＝重新開始（README 的做法）
    known = loc.source not in ('', '--data') and os.path.realpath(d) in _known()
    if not os.path.isdir(d):
        if os.path.exists(d):
            raise StorageError(f'⚠ {d} 不是資料夾')
        if known:
            raise StorageError(f'⚠ 找不到資料夾 {d}（之前用過）。NAS 沒連上，或資料夾被搬走、改名了？\n'
                               '  為了不蓋掉真的資料，不會建一份新的。')
        if loc.source not in ('', '--data'):
            raise StorageError(f'⚠ 資料夾 {d} 不存在（設定在 {loc.source}）。\n'
                               '  第一次用：先建立這個資料夾；放在 NAS 的話先確認已經連上。')
        parent = os.path.dirname(d)
        if not os.path.isdir(parent):
            raise StorageError(f'⚠ 找不到 {parent}，沒辦法建立資料夾 {d}')
        try:
            os.mkdir(d, 0o700)
        except OSError as e:
            raise StorageError(f'⚠ 沒辦法建立資料夾 {d}：{_why(e)}')
    if loc.source in ('', '--data'):
        try:
            os.chmod(d, 0o700)  # 只有自己讀得到（NAS 上可能不支援，沒關係）
        except OSError:
            pass
    lock = Lock(d, port)
    lock.acquire(log)  # 先確認沒有別的伺服器在用
    try:
        if os.path.exists(loc.legacy):
            if os.path.exists(loc.db):
                raise StorageError(
                    f'⚠ {d} 裡同時有 {DB_NAME}（現在用的資料庫）和 {LEGACY_NAME}（舊格式／備份），不知道要用哪一份，先不啟動。\n'
                    f'  要用 {LEGACY_NAME}（例如剛放回來的備份）：把 {DB_NAME} 移走或改名，再啟動，會自動轉成 {DB_NAME}。\n'
                    f'  要繼續用現在的：把 {LEGACY_NAME} 移走或改名。')
            convert_legacy(loc, log)
    except BaseException:
        lock.release()
        raise
    fresh = not os.path.exists(loc.db)
    traces = [n for n in TRACES + (CONVERTED_NAME,) if os.path.exists(os.path.join(d, n))] if fresh else []
    if fresh and backup_files(loc.backups):
        traces.append('備份')
    if fresh and (traces or known):
        lock.release()
        newest = latest_backup(loc)
        raise StorageError(
            f'⚠ 找不到資料檔 {loc.db}，但這個資料夾之前用過（{"、".join(traces) or "這台電腦的紀錄"}）。\n'
            '  為了不蓋掉真的資料，不會建立新的假資料。\n'
            + (f'  最新的備份：{newest}\n  確認沒問題後，把它複製一份、改名成 {LEGACY_NAME} 放回 {d}，再啟動（會自動轉成 {DB_NAME}）。'
               if newest else '  NAS 的話先確認連上了、資料夾沒有選錯。'))
    return lock, fresh


# ---------------------------------------------------------------------------
# 資料檔（SQLite）
# ---------------------------------------------------------------------------
APP_ID = 'wf-admin'  # meta 表裡的 app：認得出是本系統的資料庫


def _open(path):
    """打開資料庫：一般的交易紀錄（不用 WAL：放在 NAS 上不可靠）、每次存檔都確定寫到磁碟"""
    con = sqlite3.connect(path, timeout=10, isolation_level=None, check_same_thread=False)
    con.execute('PRAGMA journal_mode=DELETE')
    con.execute('PRAGMA synchronous=FULL')
    return con


def _text(v):
    return v if isinstance(v, str) else json.dumps(v, ensure_ascii=False)


def read_db(path):
    """讀出全部資料：{ 鍵: 字串 }, rev。檔案壞了、不是本系統的 → sqlite3.DatabaseError／ValueError"""
    con = _open(path)
    try:
        ok = con.execute('PRAGMA quick_check').fetchone()
        if not ok or ok[0] != 'ok':
            raise sqlite3.DatabaseError(f'檢查沒通過：{ok[0] if ok else "?"}')
        meta = dict(con.execute('SELECT k, v FROM meta').fetchall())
        if meta.get('app') != APP_ID:
            raise ValueError('不是本系統的資料庫')
        data = dict(con.execute('SELECT k, v FROM kv').fetchall())
        return data, int(meta.get('rev') or 0)
    finally:
        con.close()


def create_db(path, data):
    """建一個新的資料庫（先寫暫存檔、讀回來比對，再換上去）；path 已經有檔案 → StorageError"""
    if os.path.exists(path):
        raise StorageError(f'⚠ {path} 已經有資料庫，不會覆蓋')
    tmp = f'{path}.{os.getpid()}.tmp'
    for f in (tmp, tmp + '-journal'):
        if os.path.exists(f):
            os.remove(f)
    try:
        con = _open(tmp)
        try:
            con.execute('BEGIN')
            con.execute('CREATE TABLE meta (k TEXT PRIMARY KEY, v TEXT)')
            con.execute('CREATE TABLE kv (k TEXT PRIMARY KEY, v TEXT NOT NULL)')
            con.executemany('INSERT INTO meta VALUES (?, ?)',
                            [('app', APP_ID), ('rev', '1'), ('created', time.strftime('%F %T'))])
            con.executemany('INSERT INTO kv VALUES (?, ?)', [(k, _text(v)) for k, v in data.items()])
            con.execute('COMMIT')
        finally:
            con.close()
        try:
            os.chmod(tmp, 0o600)
        except OSError:
            pass
        back, _ = read_db(tmp)
        if back != {k: _text(v) for k, v in data.items()}:
            raise StorageError('⚠ 建好的資料庫讀回來跟原本的不一樣（磁碟或網路不穩？），已取消')
        os.replace(tmp, path)
        _fsync_dir(os.path.dirname(path))
    except BaseException:
        try:
            os.remove(tmp)
        except OSError:
            pass
        raise


def _read_legacy(loc):
    """以前的 db.json：讀成 dict；空的、讀不懂 → StorageError（不動它）"""
    path = loc.legacy
    try:
        with open(path, 'rb') as f:
            raw = f.read()
    except OSError as e:
        raise StorageError(f'⚠ 讀不到資料檔 {path}：{_why(e)}\n  NAS 的話先確認連線正常。資料沒有被改動。')
    newest = latest_backup(loc)
    hint = f'\n  可以從最新的備份還原：{newest}（複製一份、改名成 {LEGACY_NAME}）' if newest else ''
    if not raw.strip():
        raise StorageError(f'⚠ 資料檔 {path} 是空的（可能只複製了一半）。為了不蓋掉，不會啟動。{hint}')
    try:
        data = json.loads(raw.decode('utf-8'))
    except ValueError:
        raise StorageError(f'⚠ 資料檔 {path} 讀不懂（可能只複製了一半，或讀取時斷線）。\n'
                           f'  資料沒有被改動；NAS 的話確認連線後再試一次。{hint}')
    if not isinstance(data, dict):
        raise StorageError(f'⚠ {path} 不是本系統的資料檔{hint}')
    return data, raw


def _save_backup(loc, raw, reason):
    """把一份資料（JSON）放進備份資料夾、輪替舊的；回傳檔案路徑。失敗丟 StorageError"""
    b = loc.backups
    vol = missing_mount(b)
    if vol:
        raise StorageError(f'⚠ 備份資料夾連不到：{vol} 沒有接上')
    try:
        if not os.path.isdir(b):
            if loc.custom_backups and not os.path.isdir(os.path.dirname(b)):
                raise StorageError(f'⚠ 備份資料夾 {b} 不存在，上一層也找不到')
            os.makedirs(b, mode=0o700, exist_ok=True)
        dst = os.path.join(b, f'db-{time.strftime("%Y%m%d-%H%M%S")}-{reason}.json')
        write_atomic(dst, raw)
        files = backup_files(b)
        startup = [f for f in files if f.endswith('-startup.json')]
        other = [f for f in files if not f.endswith('-startup.json')]
        for f in startup[:-BACKUP_KEEP] + other[:-BACKUP_KEEP]:
            os.remove(os.path.join(b, f))
    except OSError as e:
        raise StorageError(f'⚠ 備份失敗：{b}（{_why(e)}）') from e
    return dst


def convert_legacy(loc, log):
    """db.json → db.sqlite：先備份、建好、讀回來比對，舊檔改名留著（不刪）"""
    data, raw = _read_legacy(loc)
    saved = _save_backup(loc, raw, 'before-sqlite')
    try:
        create_db(loc.db, data)
    except (OSError, sqlite3.Error) as e:
        raise StorageError(f'⚠ 沒辦法轉成 SQLite：{loc.data}（{_why(e)}）。db.json 沒有被改動。') from e
    keep = os.path.join(loc.data, CONVERTED_NAME)
    if os.path.exists(keep):
        keep = os.path.join(loc.data, f'{LEGACY_NAME}.{time.strftime("%Y%m%d-%H%M%S")}.converted')
    try:
        os.replace(loc.legacy, keep)
    except OSError as e:  # 新的已經建好；舊的改不了名，下次啟動會擋下來說明
        raise StorageError(f'⚠ 已經轉成 {DB_NAME}，但舊的 {LEGACY_NAME} 改不了名（{_why(e)}）。\n'
                           f'  請關掉伺服器，自己把 {loc.legacy} 改名或移走，再啟動。') from e
    log(f'✓ 資料庫已從 {LEGACY_NAME} 轉成 {DB_NAME}（{len(data)} 個表）；轉換前已備份：{shown(saved)}，舊檔留在 {shown(keep)}')


class Store:
    def __init__(self, loc, lock):
        self.loc = loc
        self.lock = lock
        self.path = loc.db
        self.data = {}
        self.rev = None
        self.ident = None
        self._mu = threading.Lock()
        if not os.path.exists(self.path):
            return
        newest = latest_backup(loc)
        hint = (f'\n  可以從最新的備份還原：{newest}（複製一份、改名成 {LEGACY_NAME}，'
                f'把壞掉的 {DB_NAME} 移走，再啟動，會自動轉回 {DB_NAME}）') if newest else ''
        try:
            self.data, self.rev = read_db(self.path)
        except sqlite3.OperationalError as e:
            raise StorageError(f'⚠ 讀不到資料庫 {self.path}：{e}\n  NAS 的話先確認連線正常。資料沒有被改動。')
        except (sqlite3.DatabaseError, ValueError) as e:
            raise StorageError(f'⚠ 資料庫 {self.path} 讀不懂（{e}；可能只複製了一半，或讀取時斷線）。\n'
                               f'  資料沒有被改動；NAS 的話確認連線後再試一次。{hint}')
        self.ident = self._ident()

    def _ident(self):
        try:
            st = os.stat(self.path)
        except OSError:
            return None
        return (st.st_dev, st.st_ino) if st.st_ino else None

    def apply(self, changes):
        """存檔：一個交易，寫成功才算數。失敗丟 StorageError，記憶體裡的資料維持上一次存好的樣子"""
        if not changes:
            return
        with self._mu:
            new = dict(self.data)
            for k, v in changes.items():
                if v is None:
                    new.pop(k, None)
                else:
                    new[k] = _text(v)
            changed = '⚠ 資料庫 db.sqlite 被別的程式改過、換掉或刪掉了（不是這個伺服器寫的）。為了不蓋掉，剛剛的動作沒有存。\n' \
                      '  請關掉伺服器，確認資料庫沒問題後再啟動。'
            try:
                if not os.path.isdir(self.loc.data):
                    raise StorageError(f'⚠ 連不到資料夾 {self.loc.data}（NAS 斷線？）。剛剛的動作沒有存，接上之後再試一次。')
                self.lock.check()
                if self.rev is None:  # 第一次存（全新的資料夾）
                    create_db(self.path, new)
                    self.data, self.rev, self.ident = new, 1, self._ident()
                    return
                if not os.path.exists(self.path) or (self.ident and self._ident() != self.ident):
                    raise StorageError(changed)
                con = _open(self.path)
                try:
                    con.execute('BEGIN IMMEDIATE')
                    row = con.execute("SELECT v FROM meta WHERE k = 'rev'").fetchone()
                    if not row or int(row[0]) != self.rev:
                        con.execute('ROLLBACK')
                        raise StorageError(changed)
                    for k, v in changes.items():
                        if v is None:
                            con.execute('DELETE FROM kv WHERE k = ?', (k,))
                        else:
                            con.execute('INSERT OR REPLACE INTO kv VALUES (?, ?)', (k, new[k]))
                    con.execute("UPDATE meta SET v = ? WHERE k = 'rev'", (str(self.rev + 1),))
                    con.execute('COMMIT')
                except BaseException:
                    if con.in_transaction:
                        try:
                            con.execute('ROLLBACK')
                        except sqlite3.Error:
                            pass
                    raise
                finally:
                    con.close()
            except (OSError, sqlite3.Error) as e:
                raise StorageError(f'⚠ 存不進去：{self.loc.data}（{_why(e)}）。NAS 斷線、沒有權限，或磁碟滿了？剛剛的動作沒有存。') from e
            self.rev += 1
            self.data = new

    def backup(self, reason):
        """把目前的資料存一份 JSON 到備份資料夾；回傳檔案路徑（還沒有資料 → None）。失敗丟 StorageError"""
        if self.rev is None:
            return None
        with self._mu:
            raw = json.dumps(self.data, ensure_ascii=False).encode('utf-8')
        return _save_backup(self.loc, raw, reason)

    def info(self):
        """給管理畫面看：資料放在哪、多大、最近的備份、剩多少空間"""
        try:
            size = os.path.getsize(self.path)
        except OSError:
            size = 0
        out = {'dataDir': self.loc.data, 'backupDir': self.loc.backups, 'source': self.loc.source or '預設',
               'dbBytes': size, 'host': HOST}
        newest = latest_backup(self.loc)
        if newest:
            out['lastBackup'] = os.path.basename(newest)
            try:
                out['lastBackupAt'] = time.strftime('%Y-%m-%dT%H:%M:%S', time.localtime(os.path.getmtime(newest)))
            except OSError:
                pass
        try:
            out['freeBytes'] = shutil.disk_usage(self.loc.data).free
        except OSError:
            pass
        return out


# ---------------------------------------------------------------------------
# 指令：看狀態、搬資料
# ---------------------------------------------------------------------------
def status(loc):
    print(f'資料：{loc.data}' + (f'（設定在 {loc.source}）' if loc.source else '（預設）'))
    print(f'備份：{loc.backups}')
    vol = missing_mount(loc.data)
    if vol:
        print(f'⚠ {vol} 沒有接上')
        return 1
    moved = _read_json(os.path.join(loc.data, MOVED_NAME))
    if isinstance(moved, dict):
        print(f'⚠ 這裡的資料已經搬到 {moved.get("to")}（{moved.get("at")}）')
    if os.path.exists(loc.db):
        st = os.stat(loc.db)
        print(f'資料庫：{DB_NAME}（SQLite），{st.st_size / 1024:.0f} KB，最後存檔 {time.strftime("%F %T", time.localtime(st.st_mtime))}')
        if os.path.exists(loc.legacy):
            print(f'⚠ 同時還有 {LEGACY_NAME}：啟動前要先移走其中一份')
    elif os.path.exists(loc.legacy):
        print(f'資料檔：{LEGACY_NAME}（舊格式，下次啟動會自動轉成 {DB_NAME}）')
    else:
        print('資料檔：還沒有（第一次啟動會建立）' if os.path.isdir(loc.data) else '⚠ 資料夾不存在')
    o = Lock(loc.data, 0).read() if os.path.isdir(loc.data) else None
    if o:
        print(f'使用中的伺服器：{describe(o)}')
    newest = latest_backup(loc)
    print(f'最新備份：{newest}' if newest else '最新備份：還沒有')
    return 0


def move(loc, target, backups=None, log=print):
    """把資料搬到新位置（例如 NAS）：複製、讀回來比對、改設定；舊的留著不刪，標記「已搬走」"""
    if loc.source not in ('', shown(CONFIG)):
        raise StorageError(f'⚠ 現在的位置是用 {loc.source} 指定的；請直接改那裡，這個指令只改 {shown(CONFIG)}')
    src = loc.data
    dst = _path(target, os.getcwd())
    real_src, real_dst = os.path.realpath(src), os.path.realpath(dst)
    if real_src == real_dst:
        raise StorageError('⚠ 新位置和現在的一樣')
    if real_dst.startswith(real_src + os.sep) or real_src.startswith(real_dst + os.sep):
        raise StorageError('⚠ 新位置不能在現在的資料夾裡面（或反過來）')
    if not os.path.exists(loc.db) and not os.path.exists(loc.legacy):
        raise StorageError(f'⚠ 找不到要搬的資料庫 {loc.db}')
    o = Lock(src, 0).read()
    if o and Lock(src, 0).alive(o, log):
        raise StorageError(f'⚠ 伺服器還開著（{describe(o)}）：先關掉（Ctrl + C）再搬')
    vol = missing_mount(dst)
    if vol:
        raise StorageError(f'⚠ 找不到 {vol}：NAS 先連上再搬')
    if os.path.exists(dst):
        if not os.path.isdir(dst):
            raise StorageError(f'⚠ {dst} 不是資料夾')
        there = [n for n in (DB_NAME, LEGACY_NAME) if os.path.exists(os.path.join(dst, n))]
        if there:
            raise StorageError(f'⚠ {dst} 已經有 {there[0]}，不會覆蓋。換一個空的資料夾，或先確認那一份是什麼。')
    elif not os.path.isdir(os.path.dirname(dst)):
        raise StorageError(f'⚠ 找不到 {os.path.dirname(dst)}')
    new_backups = _path(backups, os.getcwd()) if backups else None
    try:
        os.makedirs(dst, mode=0o700, exist_ok=True)
        # 讀得懂才搬；新位置一律是 SQLite（舊的 db.json 也順便轉好），建好後讀回來比對
        if os.path.exists(loc.db):
            try:
                data, _ = read_db(loc.db)
            except (sqlite3.Error, ValueError) as e:
                raise StorageError(f'⚠ 資料庫 {loc.db} 讀不懂（{e}），不搬') from e
        else:
            data, _ = _read_legacy(loc)
        try:
            create_db(os.path.join(dst, DB_NAME), data)
        except sqlite3.Error as e:
            raise StorageError(f'⚠ 新位置建不了資料庫（{e}），已取消，原本的沒動') from e
        size = os.path.getsize(os.path.join(dst, DB_NAME))
        if os.path.exists(os.path.join(src, 'audit.log')):
            shutil.copyfile(os.path.join(src, 'audit.log'), os.path.join(dst, 'audit.log'))
        # 備份：原本放在資料夾裡的（預設），一起搬到新資料夾或指定的備份資料夾
        copied = 0
        if not loc.custom_backups:
            to = new_backups or os.path.join(dst, 'backups')
            os.makedirs(to, mode=0o700, exist_ok=True)
            for name in backup_files(loc.backups):
                if not os.path.exists(os.path.join(to, name)):
                    shutil.copyfile(os.path.join(loc.backups, name), os.path.join(to, name))
                    copied += 1
        cfg = read_config()
        cfg.setdefault('說明', '資料（資料庫、電子歸檔、紀錄）放在哪裡；改之前先關掉伺服器。格式見 storage.example.json')
        cfg['data'] = dst
        if new_backups:
            cfg['backups'] = new_backups
        write_atomic(CONFIG, (json.dumps(cfg, ensure_ascii=False, indent=2) + '\n').encode('utf-8'))
        remember(dst)
        write_atomic(os.path.join(src, MOVED_NAME), json.dumps({'to': dst, 'at': time.strftime('%F %T')}, ensure_ascii=False).encode('utf-8'))
    except OSError as e:
        raise StorageError(f'⚠ 搬移失敗（{_why(e)}）；設定沒有改，還是用原本的 {src}') from e
    log(f'✓ 已搬到 {dst}（資料庫 {size / 1024:.0f} KB' + (f'、備份 {copied} 份' if copied else '') + '）')
    log(f'  設定已寫在 {shown(CONFIG)}；下次啟動就用新位置')
    log(f'  舊的資料留在 {src} 沒有刪（標記成「已搬走」，不會被誤用）；確認新位置沒問題後可以自己刪')
    return dst


def main(argv):
    try:
        if len(argv) > 1 and argv[1] == 'move':
            if len(argv) < 3 or argv[2].startswith('--'):
                print('用法：python3 server/storage.py move <新的資料夾> [--backups <備份資料夾>]')
                return 2
            move(resolve([]), argv[2], _flag(argv, '--backups'))  # 現在的位置：環境變數、storage.json 或預設
            return 0
        return status(resolve(argv))
    except StorageError as e:
        print(e)
        return 1


if __name__ == '__main__':
    sys.exit(main(sys.argv))
