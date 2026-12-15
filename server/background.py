"""
在背景執行（關掉視窗也不會停）＋開機自動開啟

  - spawn()：把伺服器開在背景（Windows：沒有主控台；Mac／Linux：新的 session），訊息寫到「系統紀錄.log」
  - 開機自動開啟（預設開著；在網頁「🖥️ 系統開關」可以關）：
      Windows：「啟動」資料夾放一個 storesystem-autostart.vbs（登入 Windows 後在背景執行 launch.py --autostart）
      Mac：~/Library/LaunchAgents/tw.storesystem.autostart.plist（登入後執行）
      Linux：~/.config/autostart/storesystem.desktop
    都是「這個使用者登入後」才開（不用系統管理員權限）；電腦要設成自動登入，才算真的「一開機就開」
  - 使用者關掉過：記在 server/autostart.json，之後啟動不會自己又打開
  - 程式的版本（code_version）：git pull、複製新版蓋過去後，正在跑的還是舊版 → 雙擊 start 自動重新啟動套用；
    網頁「🖥️ 系統開關」也會提醒（伺服器開好時記下版本，和硬碟上的比）
  - 控制檔 server/.control-<port>.json（只有這個使用者讀得到）：雙擊 start 用裡面的鑰匙請正在跑的系統重新啟動
  - 測試用：WF_AUTOSTART_DIR＝把自動開啟的檔案和 autostart.json 放到這個資料夾（不碰這台電腦真正的設定）
"""
import hashlib
import json
import os
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
LAUNCH = os.path.join(HERE, 'launch.py')
LOG_NAME = '系統紀錄.log'

# Windows 建立子行程的旗標
DETACHED_PROCESS = 0x00000008
CREATE_NEW_PROCESS_GROUP = 0x00000200
CREATE_BREAKAWAY_FROM_JOB = 0x01000000
CREATE_NO_WINDOW = 0x08000000


def no_window():
    """Windows：子程式（node、powershell…）不要跳出黑色視窗；其他系統是 0"""
    return CREATE_NO_WINDOW if os.name == 'nt' else 0


def log_path():
    """系統紀錄放程式資料夾；不能寫就放暫存資料夾"""
    for folder in (ROOT, os.environ.get('TEMP') or os.environ.get('TMPDIR') or '/tmp'):
        path = os.path.join(folder, LOG_NAME)
        try:
            with open(path, 'a', encoding='utf-8'):
                pass
            return path
        except OSError:
            continue
    return os.devnull


def _trim(path, keep=2 * 1024 * 1024):
    """紀錄太大（超過 4 MB）只留最後 2 MB"""
    try:
        if os.path.getsize(path) <= 2 * keep:
            return
        with open(path, 'rb') as f:
            f.seek(-keep, os.SEEK_END)
            tail = f.read()
        with open(path, 'wb') as f:
            f.write(tail)
    except OSError:
        pass


def background_python():
    """Windows 有 pythonw.exe 就用它（完全沒有視窗）"""
    exe = sys.executable
    if os.name == 'nt':
        w = os.path.join(os.path.dirname(exe), 'pythonw.exe')
        if os.path.exists(w):
            return w
    return exe


def spawn(cmd, log_file, env=None, cwd=ROOT):
    """在背景開一個程式：關掉現在這個視窗、登出終端機都不會把它關掉。回傳 Popen"""
    _trim(log_file)
    out = open(log_file, 'ab')
    out.write(f'\n===== {time.strftime("%Y-%m-%d %H:%M:%S")} 啟動 =====\n'.encode('utf-8'))
    out.flush()
    env = {**(env or os.environ), 'PYTHONUTF8': '1', 'PYTHONIOENCODING': 'utf-8', 'PYTHONUNBUFFERED': '1', 'WF_BACKGROUND': '1'}
    kw = dict(cwd=cwd, stdin=subprocess.DEVNULL, stdout=out, stderr=subprocess.STDOUT, env=env, close_fds=True)
    try:
        if os.name == 'nt':
            flags = DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP
            try:  # 從「工作」裡跳出來（有些環境關掉視窗會把整個工作一起結束）
                return subprocess.Popen(cmd, creationflags=flags | CREATE_BREAKAWAY_FROM_JOB, **kw)
            except OSError:
                return subprocess.Popen(cmd, creationflags=flags, **kw)
        return subprocess.Popen(cmd, start_new_session=True, **kw)
    finally:
        out.close()


# ---------------------------------------------------------------------------
# 程式的版本：更新（git pull）後還沒重新啟動 → 正在跑的是舊版
# ---------------------------------------------------------------------------
CODE_EXT = ('.js', '.mjs', '.py', '.html', '.css', '.ps1')
SKIP_DIRS = {'data', 'trial-data', '__pycache__', 'backups', 'runtime', 'node_modules'}


def _git_commit():
    """目前的 git commit（前 7 碼）；不是用 git 拿的程式就是 ''（不用裝 git，直接讀 .git）"""
    git = os.path.join(ROOT, '.git')
    try:
        with open(os.path.join(git, 'HEAD'), encoding='utf-8') as f:
            head = f.read().strip()
        if not head.startswith('ref: '):
            return head[:7]
        ref = head[5:]
        path = os.path.join(git, *ref.split('/'))
        if os.path.exists(path):
            with open(path, encoding='utf-8') as f:
                return f.read().strip()[:7]
        with open(os.path.join(git, 'packed-refs'), encoding='utf-8') as f:
            for line in f:
                parts = line.split()
                if len(parts) == 2 and parts[1] == ref:
                    return parts[0][:7]
    except OSError:
        pass
    return ''


def code_version():
    """{ commit, fp：程式檔的指紋（git pull、複製新版蓋過去都會變）, at：最新的程式檔是什麼時候改的 }"""
    files = []
    try:
        files = [os.path.join(ROOT, n) for n in os.listdir(ROOT) if n.endswith(CODE_EXT)]
    except OSError:
        pass
    for top in ('src', 'server'):
        for dirpath, dirnames, names in os.walk(os.path.join(ROOT, top)):
            dirnames[:] = sorted(n for n in dirnames if n not in SKIP_DIRS and not n.startswith('.'))
            files += [os.path.join(dirpath, n) for n in names if n.endswith(CODE_EXT)]
    h = hashlib.sha1()
    newest = 0
    for path in sorted(files):
        try:
            st = os.stat(path)
        except OSError:
            continue
        h.update(f'{os.path.relpath(path, ROOT)}|{st.st_size}|{int(st.st_mtime)}\n'.encode('utf-8'))
        newest = max(newest, st.st_mtime)
    return {'commit': _git_commit(), 'fp': h.hexdigest()[:12],
            'at': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(newest)) if newest else ''}


def _control_file(port):
    return os.path.join(HERE, f'.control-{int(port)}.json')


def write_control(port, info):
    """伺服器開好時寫：pid、版本、鑰匙（只有這個使用者讀得到）"""
    path = _control_file(port)
    tmp = path + '.tmp'
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, 'w', encoding='utf-8') as f:
        json.dump(info, f, ensure_ascii=False)
    os.replace(tmp, path)


def read_control(port):
    try:
        with open(_control_file(port), encoding='utf-8') as f:
            v = json.load(f)
        return v if isinstance(v, dict) else None
    except (OSError, ValueError):
        return None


def remove_control(port, pid):
    """伺服器關掉時刪（是自己寫的才刪：重新啟動時新的可能已經寫好了）"""
    info = read_control(port)
    if info and info.get('pid') == pid:
        try:
            os.remove(_control_file(port))
        except OSError:
            pass


# ---------------------------------------------------------------------------
# 開機自動開啟
# ---------------------------------------------------------------------------
def _entry():
    """（平台名稱, 自動開啟檔案的位置）；不支援就回 (None, '')"""
    test = os.environ.get('WF_AUTOSTART_DIR')
    if os.name == 'nt':
        folder = test or os.path.join(os.environ.get('APPDATA') or os.path.expanduser('~\\AppData\\Roaming'),
                                      'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup')
        return 'windows', os.path.join(folder, 'storesystem-autostart.vbs')
    if sys.platform == 'darwin':
        folder = test or os.path.expanduser('~/Library/LaunchAgents')
        return 'mac', os.path.join(folder, 'tw.storesystem.autostart.plist')
    if sys.platform.startswith('linux'):
        folder = test or os.path.expanduser('~/.config/autostart')
        return 'linux', os.path.join(folder, 'storesystem.desktop')
    return None, ''


def _vbs_str(s):
    return '"' + s.replace('"', '""') + '"'


def _content(kind):
    py = background_python()
    if kind == 'windows':
        cmd = f'"{py}" "{LAUNCH}" --autostart'
        return ("' 行政管理系統：登入 Windows 後自動在背景開啟。\r\n"
                "' 不要的話：在網頁「🖥️ 系統開關」關掉「開機自動開啟」，或直接刪掉這個檔案。\r\n"
                'Set sh = CreateObject("WScript.Shell")\r\n'
                f'sh.CurrentDirectory = {_vbs_str(ROOT)}\r\n'
                f'sh.Run {_vbs_str(cmd)}, 0, False\r\n')
    if kind == 'mac':
        from xml.sax.saxutils import escape
        args = ''.join(f'\n    <string>{escape(a)}</string>' for a in (py, LAUNCH, '--autostart'))
        return ('<?xml version="1.0" encoding="UTF-8"?>\n'
                '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n'
                '<plist version="1.0">\n<dict>\n'
                '  <!-- 行政管理系統：登入後自動在背景開啟（不要的話在網頁「🖥️ 系統開關」關掉，或刪掉這個檔案） -->\n'
                '  <key>Label</key>\n  <string>tw.storesystem.autostart</string>\n'
                f'  <key>ProgramArguments</key>\n  <array>{args}\n  </array>\n'
                f'  <key>WorkingDirectory</key>\n  <string>{escape(ROOT)}</string>\n'
                '  <key>RunAtLoad</key>\n  <true/>\n'
                '  <key>AbandonProcessGroup</key>\n  <true/>\n'
                '</dict>\n</plist>\n')
    q = lambda s: '"' + s.replace('\\', '\\\\').replace('"', '\\"') + '"'  # noqa: E731
    return ('[Desktop Entry]\nType=Application\nName=行政管理系統\n'
            f'Exec={q(py)} {q(LAUNCH)} --autostart\nPath={ROOT}\nTerminal=false\nX-GNOME-Autostart-enabled=true\n')


def _write(path, text, kind):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + '.tmp'
    if kind == 'windows':  # Windows Script Host：UTF-16＋BOM 才看得懂中文路徑
        with open(tmp, 'w', encoding='utf-16') as f:
            f.write(text)
    else:
        with open(tmp, 'w', encoding='utf-8') as f:
            f.write(text)
    os.replace(tmp, path)


def _setting_file():
    return os.path.join(os.environ.get('WF_AUTOSTART_DIR') or HERE, 'autostart.json')


def _read_setting():
    try:
        with open(_setting_file(), encoding='utf-8') as f:
            v = json.load(f)
        return v if isinstance(v, dict) else {}
    except (OSError, ValueError):
        return {}


def autostart_state():
    kind, path = _entry()
    setting = _read_setting()
    return {
        'supported': bool(kind),
        'platform': kind or sys.platform,
        'on': bool(kind) and os.path.exists(path),
        'wanted': setting.get('on', True) is not False,  # 沒設定過＝要（預設開著）
        'where': path,
        'changedBy': setting.get('by', ''),
        'changedAt': setting.get('at', ''),
    }


def set_autostart(on, by=''):
    """打開／關掉開機自動開啟，並記下來（之後啟動照這個設定）。失敗丟 OSError"""
    kind, path = _entry()
    if not kind:
        raise OSError('這種電腦還不支援開機自動開啟')
    if on:
        _write(path, _content(kind), kind)
    elif os.path.exists(path):
        os.remove(path)
    setting = _setting_file()
    tmp = setting + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump({'on': bool(on), 'by': by, 'at': time.strftime('%Y-%m-%d %H:%M')}, f, ensure_ascii=False)
    os.replace(tmp, setting)
    return autostart_state()


def ensure_autostart():
    """每次啟動都照設定整理一次：要的話寫好（程式資料夾搬過、Python 換過也會跟著更新）；關掉過就不動。
    回傳（狀態, 說明）；寫不進去不擋啟動"""
    st = autostart_state()
    if not st['supported'] or not st['wanted']:
        return st, ''
    kind, path = _entry()
    want = _content(kind)
    try:
        enc = 'utf-16' if kind == 'windows' else 'utf-8'
        with open(path, encoding=enc) as f:
            if f.read() == want:
                return st, ''
    except (OSError, UnicodeError):
        pass
    try:
        _write(path, want, kind)
    except OSError as e:
        return autostart_state(), f'⚠ 沒辦法設定開機自動開啟：{e}'
    return autostart_state(), '新設定' if not st['on'] else '已更新'
