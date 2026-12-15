"""
🌐 公開網址：Cloudflare 臨時通道（trycloudflare.com，不用帳號、不用改路由器）

  系統自己連出去到 Cloudflare，拿到一個 https://….trycloudflare.com 的網址，
  在任何地方用瀏覽器打開都會轉到這台電腦（全程加密）。

  - 開關記在資料夾的 public.json：開著的話，伺服器重開會自動再連（網址會換新的）
  - cloudflared（Cloudflare 官方程式）：找不到就自動下載到 runtime/cloudflared/，先確認是 Cloudflare 簽章才用
  - Cloudflare 說臨時通道是給測試用的、不保證一直穩定；斷了會自動重連（網址可能會變）
"""
import json
import os
import platform
import re
import shutil
import subprocess
import sys
import tarfile
import threading
import time
import urllib.request

URL_RE = re.compile(r'https://[a-z0-9-]+\.trycloudflare\.com')
RELEASE = 'https://github.com/cloudflare/cloudflared/releases/latest/download/'


def _exe_name():
    return 'cloudflared.exe' if os.name == 'nt' else 'cloudflared'


def find(runtime_dir):
    """找 cloudflared：runtime/ 裡自動下載的 → 系統裝好的（PATH、Homebrew）"""
    own = os.path.join(runtime_dir, 'cloudflared', _exe_name())
    if os.path.isfile(own):
        return own
    found = shutil.which('cloudflared')
    if found:
        return found
    for p in ('/opt/homebrew/bin/cloudflared', '/usr/local/bin/cloudflared'):
        if os.path.isfile(p):
            return p
    return None


def _asset():
    arch = platform.machine().lower()
    if os.name == 'nt':
        return 'cloudflared-windows-amd64.exe'  # ARM 的 Windows 也能跑（模擬）
    if sys.platform == 'darwin':
        return 'cloudflared-darwin-arm64.tgz' if arch in ('arm64', 'aarch64') else 'cloudflared-darwin-amd64.tgz'
    return None


def _fetch(url, dest):
    if sys.platform == 'darwin':  # Mac 內建的 Python 不一定有憑證，用系統的 curl 下載
        subprocess.run(['curl', '-fsSL', '--retry', '2', '-o', dest, url], check=True, timeout=600)
        return
    req = urllib.request.Request(url, headers={'User-Agent': 'storesystem-setup'})
    with urllib.request.urlopen(req, timeout=120) as res, open(dest, 'wb') as f:
        shutil.copyfileobj(res, f)


def _verify(path):
    """確認是 Cloudflare 簽章的程式；不是就不用"""
    if os.name == 'nt':
        ps = ("$s = Get-AuthenticodeSignature -FilePath '" + path.replace("'", "''") + "'; "
              "if ($s.Status -eq 'Valid' -and $s.SignerCertificate.Subject -match 'Cloudflare') { 'OK' } else { [string]$s.Status }")
        out = subprocess.run(['powershell', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', ps],
                             capture_output=True, timeout=120, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        text = out.stdout.decode('utf-8', 'replace').strip()
        if text != 'OK':
            raise RuntimeError(f'下載的 cloudflared 簽章不對（{text or "無法檢查"}），沒有使用')
        return
    if sys.platform == 'darwin':
        ok = subprocess.run(['codesign', '--verify', '--strict', path], capture_output=True, timeout=60)
        info = subprocess.run(['codesign', '-dvv', path], capture_output=True, timeout=60)
        text = (info.stdout + info.stderr).decode('utf-8', 'replace')
        if ok.returncode != 0 or 'Authority=Developer ID Application: Cloudflare' not in text:
            raise RuntimeError('下載的 cloudflared 簽章不對，沒有使用（也可以自己安裝：brew install cloudflared）')


def download(runtime_dir):
    asset = _asset()
    if not asset:
        raise RuntimeError('這種電腦沒辦法自動下載 cloudflared，請自己安裝（https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/）')
    folder = os.path.join(runtime_dir, 'cloudflared')
    tmp = folder + '.download'
    shutil.rmtree(tmp, ignore_errors=True)
    os.makedirs(tmp, exist_ok=True)
    try:
        got = os.path.join(tmp, asset)
        _fetch(RELEASE + asset, got)
        exe = os.path.join(tmp, _exe_name())
        if asset.endswith('.tgz'):
            with tarfile.open(got) as t:
                member = next((m for m in t.getmembers() if os.path.basename(m.name) == 'cloudflared' and m.isfile()), None)
                if not member:
                    raise RuntimeError('下載的檔案裡找不到 cloudflared')
                with t.extractfile(member) as src, open(exe, 'wb') as dst:
                    shutil.copyfileobj(src, dst)
            os.remove(got)
            os.chmod(exe, 0o755)
        else:
            os.replace(got, exe)
        _verify(exe)
        shutil.rmtree(folder, ignore_errors=True)
        os.replace(tmp, folder)
        return os.path.join(folder, _exe_name())
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


class Tunnel:
    """一條臨時通道；狀態：off／downloading／starting／ready／error"""

    def __init__(self, port, runtime_dir, state_file, log):
        self.port, self.runtime_dir, self.state_file, self.log = port, runtime_dir, state_file, log
        self.lock = threading.Lock()
        self.on = False
        self.status, self.url, self.error, self.since = 'off', '', '', 0
        self.proc = None
        self.thread = None
        self.gen = 0  # 每次開／關加一：舊的執行緒看到不一樣就收手

    # ---- 狀態 ----
    def snapshot(self):
        with self.lock:
            return {'on': self.on, 'status': self.status, 'url': self.url, 'error': self.error, 'since': self.since,
                    'installed': bool(find(self.runtime_dir))}

    def _set(self, gen, **kw):
        with self.lock:
            if gen != self.gen:
                return False
            for k, v in kw.items():
                setattr(self, k, v)
            return True

    def load(self):
        """伺服器啟動時：上次開著就自動再連"""
        try:
            with open(self.state_file(), encoding='utf-8') as f:
                if json.load(f).get('on'):
                    self.set(True, save=False)
        except (OSError, ValueError):
            pass

    def _save(self):
        path = self.state_file()
        try:
            with open(path + '.tmp', 'w', encoding='utf-8') as f:
                json.dump({'on': self.on}, f)
            os.replace(path + '.tmp', path)
        except OSError as e:
            self.log(f'⚠ 公開網址的開關存不了（{e}）')

    # ---- 開關 ----
    def set(self, on, save=True):
        with self.lock:
            self.gen += 1
            gen = self.gen
            self.on = bool(on)
            proc, self.proc = self.proc, None
            self.url, self.error = '', ''
            self.status = 'starting' if on else 'off'
            self.since = time.time()
        if save:
            self._save()
        self._kill(proc)
        if on:
            self.thread = threading.Thread(target=self._run, args=(gen,), daemon=True)
            self.thread.start()
        else:
            self.log('🌐 公開網址已關閉：只有辦公室網路連得到')
        return self.snapshot()

    def stop(self):
        """伺服器關掉時（不改開關，下次啟動照樣自動連）"""
        with self.lock:
            self.gen += 1
            proc, self.proc = self.proc, None
        self._kill(proc)

    @staticmethod
    def _kill(proc):
        if proc and proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()

    # ---- 背景：下載 → 連線 → 斷了自動重連 ----
    def _run(self, gen):
        wait = 5
        while True:
            with self.lock:
                if gen != self.gen:
                    return
            exe = find(self.runtime_dir)
            if not exe:
                self._set(gen, status='downloading')
                self.log('🌐 第一次使用公開網址：下載 Cloudflare 的 cloudflared（約 40 MB，放在 runtime 資料夾）…')
                try:
                    exe = download(self.runtime_dir)
                    self.log('✅ cloudflared 準備好了（已確認是 Cloudflare 簽章）')
                except Exception as e:
                    msg = str(e) or e.__class__.__name__
                    self._set(gen, status='error', error=f'下載 cloudflared 失敗：{msg}')
                    self.log(f'⚠ 下載 cloudflared 失敗：{msg}')
                    return
            self._set(gen, status='starting', url='')
            try:
                flags = getattr(subprocess, 'CREATE_NO_WINDOW', 0)
                proc = subprocess.Popen([exe, 'tunnel', '--no-autoupdate', '--url', f'http://127.0.0.1:{self.port}'],
                                        stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, stdin=subprocess.DEVNULL, creationflags=flags)
            except OSError as e:
                self._set(gen, status='error', error=f'cloudflared 開不起來：{e}')
                return
            if not self._set(gen, proc=proc):
                self._kill(proc)
                return
            tail = []
            for raw in iter(proc.stderr.readline, b''):
                line = raw.decode('utf-8', 'replace').strip()
                tail = (tail + [line])[-8:]
                m = URL_RE.search(line)
                if m and self._set(gen, status='ready', url=m.group(0), error='', since=time.time()):
                    wait = 5
                    self.log(f'🌐 公開網址：{m.group(0)}　（任何地方都連得到；伺服器重開網址會變）')
            proc.wait()
            with self.lock:
                if gen != self.gen:
                    return
            why = next((t for t in reversed(tail) if 'ERR' in t or 'error' in t.lower()), '')
            self._set(gen, status='starting', url='', error=f'通道斷了，{wait} 秒後重新連線{("（" + why[-120:] + "）") if why else ""}')
            self.log(f'⚠ 公開網址斷線，{wait} 秒後重新連線')
            time.sleep(wait)
            wait = min(wait * 2, 120)
