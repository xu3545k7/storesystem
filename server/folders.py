"""
💽 存放位置用的資料夾工具：瀏覽資料夾、看是不是 NAS、把電子歸檔、申請紀錄存成檔案

歸檔與申請紀錄存成檔案（在 💽 存放位置打開），以天分資料夾：
  <資料夾>/申請紀錄/<年>/<申請日>/<單號_業務>.html                 每張申請單一個檔案，瀏覽器、Word 都打得開
  <資料夾>/電子歸檔/<歸檔處代碼_名稱>/<年>/<歸檔日>/<歸檔編號_單號>.html
  每個日期資料夾裡一份 清冊_<日期>.xlsx（當天的）；<資料夾>/歸檔清冊.xlsx 是全部電子歸檔
  <資料夾>/登記表/<名稱>.xlsx                              📒 每個登記表一份 Excel（有人登記、改欄位就重寫；鍵是 g:<id>）
  <資料夾>/.wf-archive-files.json                        記錄已經寫了哪些、哪個版本（不要刪；刪了只會全部重寫一次）
  單據有修正就重寫那一份；單據刪掉了，檔案留著（歸檔不自動刪），只從清冊拿掉
  NAS 沒接上：先記著，每 5 分鐘再試；畫面上看得到還有幾份沒寫
"""
import base64
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time

import storage
from storage import StorageError

MANIFEST = '.wf-archive-files.json'
REGISTER = '歸檔清冊.xlsx'
NETWORK_FS = ('smbfs', 'afpfs', 'nfs', 'nfs4', 'webdav', 'cifs', 'smb3', 'fuse.sshfs', 'davfs')
BAD_NAME = re.compile(r'[\\/:*?"<>|\x00-\x1f]')
MAX_DIRS = 500


def _mounts():
    """Mac／Linux：[(掛載點, 檔案系統種類, 來源)]，長的在前"""
    out = []
    try:
        if sys.platform.startswith('linux') and os.path.exists('/proc/mounts'):
            with open('/proc/mounts', encoding='utf-8', errors='replace') as f:
                for line in f:
                    p = line.split()
                    if len(p) >= 3:
                        out.append((p[1].replace('\\040', ' '), p[2], p[0]))
        elif os.name != 'nt':
            txt = subprocess.run(['mount'], capture_output=True, text=True, timeout=5).stdout
            for line in txt.splitlines():
                m = re.match(r'^(.*?) on (.*?) \(([^,)]+)', line)
                if m:
                    out.append((m.group(2), m.group(3).strip(), m.group(1)))
    except (OSError, subprocess.SubprocessError):
        pass
    return sorted(out, key=lambda x: -len(x[0]))


def place_kind(path, mounts=None):
    """'nas'（網路磁碟）、'external'（外接硬碟）或 'local'（這台電腦）"""
    real = os.path.realpath(path)
    if os.name == 'nt':
        if real.startswith('\\\\'):
            return 'nas'
        try:
            import ctypes
            t = ctypes.windll.kernel32.GetDriveTypeW(os.path.splitdrive(real)[0] + '\\')
            return 'nas' if t == 4 else 'external' if t == 2 else 'local'
        except Exception:
            return 'local'
    for mp, fs, _src in (mounts if mounts is not None else _mounts()):
        if real == mp or real.startswith(mp.rstrip('/') + '/'):
            if fs.lower() in NETWORK_FS:
                return 'nas'
            if mp.startswith('/Volumes/') or mp.startswith('/media/') or mp.startswith('/mnt/'):
                return 'external'
            return 'local'
    return 'local'


def reach(path):
    """資料夾現在連得到嗎：(True, '') 或 (False, 原因)"""
    if not path:
        return False, '還沒選資料夾'
    vol = storage.missing_mount(path)
    if vol:
        return False, f'{vol} 沒有接上（NAS 沒連上、外接硬碟沒插？）'
    if not os.path.isdir(path):
        return False, f'找不到資料夾 {path}'
    if not os.access(path, os.W_OK):
        return False, f'{path} 沒有寫入的權限'
    return True, ''


def free_bytes(path):
    try:
        return shutil.disk_usage(path).free
    except OSError:
        return None


def roots(extra=()):
    """瀏覽資料夾的起點：家目錄、外接磁碟／NAS（/Volumes、磁碟機代號）、目前用的資料夾"""
    mounts = _mounts()
    out = []
    seen = set()

    def add(name, path, icon=None):
        real = os.path.realpath(path)
        if real in seen or not os.path.isdir(path):
            return
        seen.add(real)
        kind = place_kind(path, mounts)
        out.append({'name': name, 'path': path, 'kind': kind,
                    'icon': icon or {'nas': '🗄️', 'external': '💽', 'local': '💻'}[kind]})

    for name, path in extra:
        add(name, path, '📂')
    if os.name == 'nt':
        for c in 'CDEFGHIJKLMNOPQRSTUVWXYZ':
            if os.path.exists(f'{c}:\\'):
                add(f'{c}:', f'{c}:\\')
    else:
        for base in ('/Volumes', '/media', '/mnt'):
            try:
                names = sorted(os.listdir(base))
            except OSError:
                continue
            for n in names:
                p = os.path.join(base, n)
                if not n.startswith('.') and os.path.isdir(p) and not os.path.islink(p):
                    add(n, p)
    add('家目錄', os.path.expanduser('~'), '🏠')
    return out


def browse(path, extra=()):
    """列出一個資料夾裡的子資料夾（不列檔案）"""
    if not path:
        return {'path': '', 'roots': roots(extra), 'dirs': []}
    real = os.path.abspath(os.path.expanduser(path))
    vol = storage.missing_mount(real)
    if vol:
        raise StorageError(f'{vol} 沒有接上（NAS 沒連上、外接硬碟沒插？）')
    if not os.path.isdir(real):
        raise StorageError(f'找不到資料夾 {real}')
    try:
        names = sorted(os.listdir(real), key=lambda n: n.lower())
    except OSError as e:
        raise StorageError(f'打不開 {real}（{e.strerror or e}）')
    dirs = []
    for n in names:
        if n.startswith('.') or n.startswith('$') or n in ('System Volume Information', 'Library', 'node_modules', '__pycache__'):
            continue
        p = os.path.join(real, n)
        try:
            if os.path.isdir(p):
                dirs.append({'name': n, 'path': p})
        except OSError:
            continue
        if len(dirs) >= MAX_DIRS:
            break
    parent = os.path.dirname(real)
    return {'path': real, 'parent': parent if parent != real else '', 'dirs': dirs, 'truncated': len(dirs) >= MAX_DIRS,
            'writable': os.access(real, os.W_OK), 'kind': place_kind(real), 'freeBytes': free_bytes(real),
            'roots': roots(extra), 'hasDb': any(os.path.exists(os.path.join(real, n)) for n in (storage.DB_NAME, storage.LEGACY_NAME))}


def make_folder(path, name):
    name = str(name or '').strip()
    if not name or name in ('.', '..') or BAD_NAME.search(name) or len(name) > 80:
        raise StorageError('資料夾名稱不能空白，也不能有 \\ / : * ? " < > | 這些字')
    base = os.path.abspath(path or '')
    if not os.path.isdir(base):
        raise StorageError(f'找不到資料夾 {base}')
    target = os.path.join(base, name)
    if os.path.exists(target):
        raise StorageError(f'已經有「{name}」了')
    try:
        os.mkdir(target, 0o755)
    except OSError as e:
        raise StorageError(f'沒辦法建立資料夾（{e.strerror or e}）')
    return target


# ---------------------------------------------------------------------------
# 電子歸檔存成檔案
# ---------------------------------------------------------------------------
def day_register(rel_dir):
    """每天的資料夾裡那一份清冊的檔名（跟 src/domain/archives.js 的 dayRegisterName 一樣）"""
    return f'清冊_{rel_dir.rsplit("/", 1)[-1]}.xlsx'


class Exporter:
    """背景執行緒：有寫入（申請、核准、歸檔、修正）之後幾秒、每 15 分鐘、打開設定時，
    把電子歸檔和申請紀錄同步到資料夾（依日期分資料夾，每天一份清冊）"""

    def __init__(self, ask, log):
        self.ask = ask    # ask(msg) → 引擎的回應（op: archive-files）
        self.log = log
        self.ev = threading.Event()
        self.halt = threading.Event()
        self.mu = threading.Lock()
        self.warned = ''
        self.retry_days = set()  # 上次清冊寫不進去的日期資料夾
        self.state = {'on': False, 'folder': '', 'total': 0, 'done': 0, 'pending': 0,
                      'lastAt': '', 'error': '', 'registerError': '', 'busy': False, 'counts': {}}

    def kick(self):
        self.ev.set()

    def start(self):
        threading.Thread(target=self._loop, daemon=True).start()
        self.kick()

    def stop(self):
        self.halt.set()
        self.ev.set()

    def _loop(self):
        while not self.halt.is_set():
            self.ev.wait(300 if self.state['error'] or self.state['pending'] else 900)
            if self.halt.is_set():
                return
            self.ev.clear()
            if self.halt.wait(1.5):  # 一連串的寫入（例如一次核准好幾張）做完再一起寫
                return
            self.ev.clear()
            try:
                self.sync()
            except Exception as e:  # 引擎重新啟動中等：下次再試
                self.state['error'] = f'暫時沒辦法產生檔案（{e}）'

    def snapshot(self):
        return dict(self.state)

    def _fail(self, msg):
        self.state['error'] = msg
        if msg != self.warned:
            self.warned = msg
            self.log(f'⚠ 歸檔與申請紀錄檔案：{msg}')

    def sync(self):
        with self.mu:
            self.state['busy'] = True
            try:
                self._sync()
            finally:
                self.state['busy'] = False

    def _sync(self):
        peek = self.ask({'peek': True})
        st = self.state
        st['on'], st['folder'] = bool(peek.get('on')), peek.get('folder', '')
        if not st['on']:
            st.update(total=0, done=0, pending=0, error='', registerError='', counts={})
            self.warned = ''
            return
        folder = st['folder']
        st['total'] = peek.get('total', 0)
        st['counts'] = peek.get('counts', {})
        ok, why = reach(folder)
        mpath = os.path.join(folder, MANIFEST)
        manifest = {}
        if ok:
            try:
                with open(mpath, encoding='utf-8') as f:
                    m = json.load(f)
                manifest = m.get('files', {}) if isinstance(m, dict) else {}
                if not st['lastAt']:  # 重新啟動後：上次寫入的時間
                    st['lastAt'] = time.strftime('%Y-%m-%dT%H:%M:%S', time.localtime(os.path.getmtime(mpath)))
            except (OSError, ValueError):
                manifest = {}
            # 舊版的紀錄（只有電子歸檔、鍵是單號）：當成 a:<單號>，舊位置的檔案會搬到依日期分的資料夾
            manifest = {(k if ':' in k else f'a:{k}'): v for k, v in manifest.items()}
        if not ok:
            st['pending'] = max(st['total'] - st['done'], 0) if st['done'] else st['total']
            self._fail(why)
            return
        changed = 0
        keep = None
        dirty = set(self.retry_days)
        moved = set()  # 舊檔搬走後可能空掉的資料夾

        def dir_of(rel):
            return rel.rsplit('/', 1)[0] if '/' in rel else ''

        try:
            while True:
                res = self.ask({'have': manifest, 'register': False})
                if not res.get('on'):
                    return
                for f in res.get('files', []):
                    rel = f['rel']
                    path = os.path.join(folder, *rel.split('/'))
                    os.makedirs(os.path.dirname(path), mode=0o755, exist_ok=True)
                    data = base64.b64decode(f['data']) if 'data' in f else f['html'].encode('utf-8')
                    storage.write_atomic(path, data, sync=False, mode=0o644)
                    ledger = not f['id'].startswith('g:')  # 登記表不是一天一份，不用每日清冊
                    if ledger:
                        dirty.add(dir_of(rel))
                    old = manifest.get(f['id'], {}).get('rel')
                    if old and old != rel:  # 改名了：舊檔拿掉
                        try:
                            os.remove(os.path.join(folder, *old.split('/')))
                        except OSError:
                            pass
                        if ledger:
                            dirty.add(dir_of(old))
                        moved.add(dir_of(old))
                    manifest[f['id']] = {'rel': rel, 'ver': f['ver']}
                    changed += 1
                keep = set(res.get('keep', []))
                st['pending'] = 0 if not res.get('more') else max(len(keep) - len([i for i in manifest if i in keep]), 0)
                if res.get('files'):
                    self._save_manifest(mpath, manifest)
                if not res.get('more'):
                    break
        except OSError as e:
            self._save_manifest(mpath, manifest, quiet=True)
            st['done'] = len([i for i in manifest if keep is None or i in keep])
            st['pending'] = max(st['total'] - st['done'], 0)
            self.retry_days |= {d for d in dirty if d}
            self._fail(f'寫不進 {folder}（{e.strerror or e}）。NAS 斷線、沒有權限，或磁碟滿了？')
            return
        gone = [i for i in manifest if keep is not None and i not in keep]
        for i in gone:  # 單據、登記表刪掉了：檔案留著，清冊拿掉
            rel = manifest.pop(i).get('rel', '')
            if not i.startswith('g:'):
                dirty.add(dir_of(rel))
        if gone:
            self._save_manifest(mpath, manifest, quiet=True)
        st['done'] = len(manifest)
        st['error'] = ''
        self.warned = ''
        # 每天的資料夾一份清冊：有變動的那幾天重做；少了（被刪掉、第一次）也補上
        for d in {dir_of(v.get('rel', '')) for k, v in manifest.items() if not k.startswith('g:')}:
            if d and not os.path.exists(os.path.join(folder, *d.split('/'), day_register(d))):
                dirty.add(d)
        dirty.discard('')
        reg = os.path.join(folder, REGISTER)
        root = bool(changed or gone or not os.path.exists(reg) or st['registerError'])
        if root or dirty:
            res = self.ask({'have': manifest, 'register': root, 'days': sorted(dirty)})
            problems = []
            self.retry_days = set()
            if res.get('register'):
                try:
                    storage.write_atomic(reg, base64.b64decode(res['register']), sync=False, mode=0o644)
                except OSError as e:
                    problems.append(f'{REGISTER}（{e.strerror or e}）')
            for item in res.get('days') or []:
                path = os.path.join(folder, *item['rel'].split('/'))
                try:
                    if item.get('data'):
                        os.makedirs(os.path.dirname(path), mode=0o755, exist_ok=True)
                        storage.write_atomic(path, base64.b64decode(item['data']), sync=False, mode=0o644)
                    elif os.path.exists(path):  # 那天已經沒有單：清冊拿掉
                        os.remove(path)
                        moved.add(dir_of(item['rel']))
                except OSError as e:
                    self.retry_days.add(dir_of(item['rel']))
                    problems.append(f'{item["rel"].rsplit("/", 1)[-1]}（{e.strerror or e}）')
            st['registerError'] = (f'清冊更新不了：{"、".join(problems[:3])}{"…" if len(problems) > 3 else ""}。'
                                   '可能有人正開著它，關掉之後會自動更新') if problems else ''
        for d in moved:
            self._prune(folder, d)
        if changed:
            st['lastAt'] = time.strftime('%Y-%m-%dT%H:%M:%S')
            self.log(f'歸檔、申請紀錄與登記表檔案：寫了 {changed} 份到 {storage.shown(folder)}')

    @staticmethod
    def _prune(folder, rel_dir):
        """搬走、刪掉之後空掉的資料夾（例如舊版沒有分日期的 EA_電子歸檔／2026）一路往上清掉；有東西就停"""
        parts = [p for p in rel_dir.split('/') if p]
        while parts:
            path = os.path.join(folder, *parts)
            try:
                os.rmdir(path)  # 不是空的會失敗，正好停下來
            except OSError:
                return
            parts.pop()

    @staticmethod
    def _save_manifest(path, manifest, quiet=False):
        payload = json.dumps({'說明': '本系統記錄已經寫了哪些電子歸檔檔案；刪掉這個檔只會讓系統全部重寫一次', 'files': manifest},
                             ensure_ascii=False).encode('utf-8')
        try:
            storage.write_atomic(path, payload, sync=False, mode=0o644)
        except OSError:
            if not quiet:
                raise
