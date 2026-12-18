"""
自動準備環境（server/launch.py 會用；Windows 雙擊 .bat 時）

  - download_node()：從 nodejs.org 下載官方免安裝版 Node.js（LTS），核對官方校驗碼（SHASUMS256.txt）後
    只取出 node 執行檔放到 runtime/node/。不用系統管理員、不改系統設定；runtime/ 刪掉下次會再下載。
  - Windows 防火牆：加一條只開放「這個 python.exe、這個 port、同一個網路（LocalSubnet）」的規則，
    同事才連得進來；網路被 Windows 當成「公用網路」也可以用。要按一次「是」（系統管理員權限），只有第一次。
"""
import base64
import hashlib
import io
import json
import os
import platform
import subprocess
import sys
import tarfile
import urllib.request
import zipfile

NODE_DIST = 'https://nodejs.org/dist'
RULE = '行政管理系統'
OLD_RULES = ('行政管理系統（給同事試用）', '機構行政流程系統（給同事試用）',)  # 改名前建立的規則：一樣認得，重新設定時一起換掉
RULE_DESC = '讓同一個網路、用網路線的同事連到行政管理系統（start.bat 自動加的；不用時可以刪除）'
RUNTIME_README = """這個資料夾是 start.bat 自動下載的「免安裝版」程式：
  python\\   Python（https://www.python.org 官方 embeddable 版）
  node\\     Node.js（https://nodejs.org 官方版，已核對校驗碼）
沒有安裝到系統、也沒有改系統設定。刪掉這個資料夾也沒關係，下次啟動會再自動下載。
"""


def _get(url, timeout=60):
    req = urllib.request.Request(url, headers={'User-Agent': 'storesystem-setup'})
    return urllib.request.urlopen(req, timeout=timeout)


def _node_target():
    """→ (檔名中的平台, 副檔名, index.json 的 files 代號, 壓縮檔裡 node 的路徑格式)"""
    m = platform.machine().lower()
    arch = 'arm64' if m in ('arm64', 'aarch64') else 'x64' if m in ('amd64', 'x86_64', 'x64') else None
    if not arch:
        return None
    if os.name == 'nt':
        return f'win-{arch}', 'zip', f'win-{arch}-zip', '{base}/node.exe'
    if sys.platform == 'darwin':
        return f'darwin-{arch}', 'tar.gz', f'osx-{arch}-tar', '{base}/bin/node'
    return f'linux-{arch}', 'tar.gz', f'linux-{arch}', '{base}/bin/node'


def write_runtime_readme(runtime_dir):
    path = os.path.join(runtime_dir, '說明.txt')
    if os.path.isdir(runtime_dir) and not os.path.exists(path):
        with open(path, 'w', encoding='utf-8') as f:
            f.write(RUNTIME_README)


def download_node(runtime_dir, min_major=18):
    """下載到 runtime_dir/node/，回傳 (node 執行檔, 版本)；失敗丟出 RuntimeError（訊息給人看）"""
    target = _node_target()
    if not target:
        raise RuntimeError(f'這台電腦的處理器（{platform.machine()}）沒有現成的 Node.js 可以下載')
    plat, ext, files_key, member_fmt = target
    try:
        index = json.load(_get(f'{NODE_DIST}/index.json'))
    except Exception as e:
        raise RuntimeError(f'連不到 nodejs.org（{e.__class__.__name__}），請確認這台電腦有網路')
    rel = next((r for r in index if r.get('lts') and files_key in r.get('files', [])
                and int(r['version'].lstrip('v').split('.')[0]) >= min_major), None)
    if not rel:
        raise RuntimeError('nodejs.org 上找不到適合這台電腦的 Node.js')
    ver = rel['version']
    base = f'node-{ver}-{plat}'
    fname = f'{base}.{ext}'
    sums = _get(f'{NODE_DIST}/{ver}/SHASUMS256.txt').read().decode('utf-8')
    want = next((line.split()[0] for line in sums.splitlines() if line.strip().endswith('  ' + fname)), None)
    if not want:
        raise RuntimeError('找不到官方校驗碼，沒有下載')

    node_dir = os.path.join(runtime_dir, 'node')
    os.makedirs(node_dir, exist_ok=True)
    write_runtime_readme(runtime_dir)
    h = hashlib.sha256()
    buf = io.BytesIO()
    with _get(f'{NODE_DIST}/{ver}/{fname}', timeout=120) as res:
        total = int(res.headers.get('Content-Length') or 0)
        shown = -1
        while True:
            chunk = res.read(1 << 16)
            if not chunk:
                break
            h.update(chunk)
            buf.write(chunk)
            if total:
                pct = buf.tell() * 100 // total
                if pct // 10 != shown:
                    shown = pct // 10
                    print(f'\r   下載 Node.js {ver}：{pct}%（{total // (1 << 20)} MB）', end='', flush=True)
    print()
    if h.hexdigest() != want:
        raise RuntimeError('下載的檔案和官方校驗碼不符（可能沒下載完整），沒有使用；請再開一次')

    exe = 'node.exe' if os.name == 'nt' else 'node'
    member = member_fmt.format(base=base)
    buf.seek(0)
    if ext == 'zip':
        with zipfile.ZipFile(buf) as z:
            data = z.read(member)
    else:
        with tarfile.open(fileobj=buf, mode='r:gz') as t:
            data = t.extractfile(member).read()
    path = os.path.join(node_dir, exe)
    tmp = path + '.new'
    with open(tmp, 'wb') as f:
        f.write(data)
    if os.name != 'nt':
        os.chmod(tmp, 0o755)
    os.replace(tmp, path)
    return path, ver


# ---------------------------------------------------------------------------
# Windows 防火牆
# ---------------------------------------------------------------------------
def _q(s):
    """PowerShell 單引號字串"""
    return "'" + str(s).replace("'", "''") + "'"


def _encoded(script):
    return base64.b64encode(script.encode('utf-16-le')).decode('ascii')


def _ps(script, timeout=120):
    return subprocess.run(['powershell', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
                           '-EncodedCommand', _encoded(script)], capture_output=True, timeout=timeout,
                          creationflags=0x08000000 if os.name == 'nt' else 0)  # 背景執行時不要跳出黑色視窗


def _rules():
    """PowerShell 陣列：現在的名稱＋改名前的名稱"""
    return '@(' + ', '.join(_q(r) for r in (RULE, *OLD_RULES)) + ')'


def _ports(port):
    """一個 port，或 [http, https] 兩個"""
    return [int(p) for p in (port if isinstance(port, (list, tuple)) else [port]) if p]


def firewall_check_script(port, exe, wired=True):
    iface = "-and (($r | Get-NetFirewallInterfaceTypeFilter).InterfaceType -eq 'Wired')" if wired else ''
    need = ', '.join(f"'{p}'" for p in _ports(port))
    return f"""
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$exe = {_q(exe)}
$need = @({need})
$ok = $false
foreach ($r in @(Get-NetFirewallRule -DisplayName {_rules()} -ErrorAction SilentlyContinue)) {{
  if ($r.Enabled -ne 'True' -or $r.Action -ne 'Allow' -or $r.Direction -ne 'Inbound') {{ continue }}
  $app = ($r | Get-NetFirewallApplicationFilter).Program
  $ports = @(($r | Get-NetFirewallPortFilter).LocalPort)
  $missing = @($need | Where-Object {{ $ports -notcontains $_ }})
  if ($app -ieq $exe -and $missing.Count -eq 0 {iface}) {{ $ok = $true }}
}}
# 之前在防火牆視窗按過「取消」會留下封鎖規則（封鎖比允許優先）
$blocked = @(Get-NetFirewallApplicationFilter | Where-Object {{ $_.Program -ieq $exe }} | Get-NetFirewallRule |
  Where-Object {{ $_.Direction -eq 'Inbound' -and $_.Action -eq 'Block' -and $_.Enabled -eq 'True' }}).Count
if ($ok -and $blocked -eq 0) {{ 'READY' }} elseif ($blocked) {{ 'BLOCKED' }} else {{ 'MISSING' }}
"""


def firewall_setup_script(port, exe, wired=True):
    iface = ' -InterfaceType Wired' if wired else ''  # 資安：只有網路線進得來，Wi-Fi 一律擋
    return f"""
$exe = {_q(exe)}
Get-NetFirewallRule -DisplayName {_rules()} -ErrorAction SilentlyContinue | Remove-NetFirewallRule
Get-NetFirewallApplicationFilter | Where-Object {{ $_.Program -ieq $exe }} | Get-NetFirewallRule |
  Where-Object {{ $_.Direction -eq 'Inbound' -and $_.Action -eq 'Block' }} | Remove-NetFirewallRule
New-NetFirewallRule -DisplayName {_q(RULE)} -Description {_q(RULE_DESC)} -Direction Inbound -Action Allow `
  -Program $exe -Protocol TCP -LocalPort {','.join(str(p) for p in _ports(port))} -RemoteAddress LocalSubnet -Profile Any{iface} | Out-Null
"""


def firewall_state(port, exe=None, wired=True):
    """'READY'（已開放）、'MISSING'、'BLOCKED' 或 'UNKNOWN'（查不到）"""
    try:
        out = _ps(firewall_check_script(port, exe or sys.executable, wired)).stdout.decode('utf-8', 'replace')
    except Exception:
        return 'UNKNOWN'
    for word in ('READY', 'BLOCKED', 'MISSING'):
        if word in out:
            return word
    return 'UNKNOWN'


def firewall_setup(port, exe=None, wired=True):
    """用系統管理員權限加規則（Windows 會問「要允許變更嗎？」）；回傳設定後的狀態"""
    exe = exe or sys.executable
    inner = _encoded(firewall_setup_script(port, exe, wired))
    outer = ("Start-Process -FilePath powershell -Verb RunAs -Wait -WindowStyle Hidden "
             f"-ArgumentList '-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-EncodedCommand','{inner}'")
    try:
        _ps(outer, timeout=600)
    except Exception:
        pass
    return firewall_state(port, exe, wired)
