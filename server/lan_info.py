"""
這台電腦在辦公室網路裡的網址（有線、Wi-Fi 各一個；兩個都接就兩個都列）

    python3 server/lan_info.py 8092

- Windows：用 PowerShell 的 Get-NetIPConfiguration，順便看網路是不是被設成「公用網路」（防火牆會擋別人連進來）
- Mac：ifconfig ＋ networksetup（知道哪個是 Wi-Fi、哪個是有線）
- 只讀這台電腦自己的設定，不會對外送任何東西
"""
import os
import re
import socket
import subprocess
import sys

# 虛擬網卡（虛擬機、VPN、藍牙…）：別人連不到，不列
VIRTUAL = re.compile(r'Hyper-V|vEthernet|VirtualBox|VMware|Loopback|Bluetooth|藍牙|TAP-|WireGuard|Tailscale|ZeroTier|WSL|Npcap|Teredo|isatap|utun|awdl|llw|bridge|Thunderbolt Bridge', re.I)


def _usable(ip):
    return ip and not ip.startswith('127.') and not ip.startswith('169.254.')


def _run(cmd, timeout=15):
    try:
        out = subprocess.run(cmd, capture_output=True, timeout=timeout,
                             creationflags=0x08000000 if os.name == 'nt' else 0)  # 背景執行時不要跳出黑色視窗
        return out.stdout.decode('utf-8', 'replace') if out.returncode == 0 else ''
    except Exception:
        return ''


def _windows():
    ps = ("[Console]::OutputEncoding = [Text.Encoding]::UTF8; "
          "Get-NetIPConfiguration | Where-Object { $_.IPv4Address -and $_.NetAdapter.Status -eq 'Up' } | ForEach-Object { "
          "'{0}|{1}|{2}|{3}|{4}' -f $_.InterfaceAlias, $_.IPv4Address[0].IPAddress, $_.NetProfile.NetworkCategory, "
          "$_.NetAdapter.PhysicalMediaType, $_.NetAdapter.InterfaceDescription }")
    out = _run(['powershell', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', ps], timeout=30)
    rows = []
    for line in out.splitlines():
        parts = line.strip().split('|')
        if len(parts) < 5:
            continue
        alias, ip, category, media, desc = parts[:5]
        if not _usable(ip) or VIRTUAL.search(alias) or VIRTUAL.search(desc):
            continue
        kind = 'Wi-Fi' if '802.11' in media or re.search(r'wi-?fi|wireless|wlan|無線', alias + desc, re.I) else '有線' if '802.3' in media else alias
        rows.append({'kind': kind, 'name': alias, 'ip': ip, 'public': category.strip() == 'Public'})
    return rows


def _mac():
    ports = {}
    port = None
    for line in _run(['networksetup', '-listallhardwareports']).splitlines():
        if line.startswith('Hardware Port:'):
            port = line.split(':', 1)[1].strip()
        elif line.startswith('Device:') and port:
            ports[line.split(':', 1)[1].strip()] = port
    rows, dev = [], None
    for line in _run(['ifconfig']).splitlines():
        m = re.match(r'^(\S+):', line)
        if m:
            dev = m.group(1)
            continue
        m = re.match(r'^\s+inet (\d+\.\d+\.\d+\.\d+)', line)
        if not m or not dev or not _usable(m.group(1)):
            continue
        name = ports.get(dev, dev)
        if VIRTUAL.search(name) or VIRTUAL.search(dev):
            continue
        kind = 'Wi-Fi' if re.search(r'wi-?fi|airport', name, re.I) else '有線' if re.search(r'ethernet|lan|thunderbolt|usb', name, re.I) else name
        rows.append({'kind': kind, 'name': name, 'ip': m.group(1), 'public': False})
    return rows


def _fallback():
    """拿不到網卡資訊時：只列出位址"""
    ips = []
    try:
        ips = [a[4][0] for a in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET)]
    except OSError:
        pass
    try:  # 對外連線會用的那一張（不會真的送出任何東西）
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(('10.255.255.255', 1))
        ips.insert(0, s.getsockname()[0])
        s.close()
    except OSError:
        pass
    seen, rows = set(), []
    for ip in ips:
        if _usable(ip) and ip not in seen:
            seen.add(ip)
            rows.append({'kind': '', 'name': '', 'ip': ip, 'public': False})
    return rows


def addresses():
    rows = _windows() if os.name == 'nt' else _mac() if sys.platform == 'darwin' else []
    rows = rows or _fallback()
    order = {'有線': 0, 'Wi-Fi': 1}
    return sorted(rows, key=lambda r: order.get(r['kind'], 2))


def url(host, port, scheme='http'):
    """網址：80（http 預設）就不用寫 port，比較好記"""
    default = 443 if scheme == 'https' else 80
    return f'{scheme}://{host}' if int(port) == default else f'{scheme}://{host}:{port}'


def computer_name():
    """用電腦名稱連的網址（不用記 IP）：Windows 用電腦名稱（網域裡會是完整名稱），Mac 用「名稱.local」。
    名稱裡有中文、空白等不適合當網址的字就不列"""
    name = ''
    if sys.platform == 'darwin':
        name = _run(['scutil', '--get', 'LocalHostName'], timeout=5).strip()
        name = f'{name}.local' if name else ''
    else:
        name = socket.gethostname()
        if os.name == 'nt' and os.environ.get('USERDNSDOMAIN'):  # 加入網域的電腦：完整名稱（網域 DNS 查得到）
            name = f'{name}.{os.environ["USERDNSDOMAIN"]}'
    name = name.lower()
    return name if re.fullmatch(r'[a-z0-9]([a-z0-9.-]*[a-z0-9])?', name) and name != 'localhost' else ''


def copy_to_clipboard(text):
    if os.environ.get('NO_CLIPBOARD'):
        return False
    cmd = ['clip'] if os.name == 'nt' else ['pbcopy'] if sys.platform == 'darwin' else None
    if not cmd:
        return False
    try:
        subprocess.run(cmd, input=text.encode('ascii'), timeout=5, check=True)
        return True
    except Exception:
        return False


def show(port, firewall_ready=None, wired_only=False, https_port=None):
    """firewall_ready=True：防火牆已經用 LocalSubnet 規則開放（公用網路也可以），不用提醒網路類型
    wired_only=True：資安要求只開有線，只列有線的網址
    https_port：另外開的 https（手機用，要先裝根憑證）"""
    rows = addresses()
    if wired_only:
        rows = [r for r in rows if r['kind'] == '有線']
        if not rows:
            print('⚠ 這台電腦沒有接網路線：現在只有這台電腦自己能用（為了資安，Wi-Fi 不開放）。')
            print('   接上網路線後：系統管理員在網頁「🛠️ 系統管理 → 🖥️ 系統開關」按「🔄 重新啟動」，就會列出給同事的網址。')
            return rows
    if not rows:
        print('⚠ 這台電腦現在沒有接上網路（Wi-Fi 或網路線），別人連不到。')
        return rows
    kinds = {r['kind'] for r in rows}
    print('👉 給同事的網址（用瀏覽器打開）：')
    for r in rows:
        label = f'{r["kind"]}（{r["name"]}）' if r['name'] and r['name'] != r['kind'] else (r['kind'] or '')
        print(f'     {url(r["ip"], port)}' + (f'    ← {label}' if label else ''))
    if copy_to_clipboard(url(rows[0]['ip'], port)):
        print('   （第一個網址已經複製好，可以直接貼給同事）')
    name = computer_name()
    if name:
        print(f'   比較好記的：{url(name, port)}（用電腦名稱；有些網路查不到，連不到就用上面的）')
    if https_port:
        print('🔒 手機用 https（才收得到跳出的通知；每支手機要先裝一次根憑證，見 https.command 的說明）：')
        for r in rows:
            print(f'     {url(r["ip"], https_port, "https")}')
    if wired_only:
        print('   🔌 只開在有線網路：同事也要用網路線連公司網路，Wi-Fi 連不進來（資安要求）。')
    elif {'有線', 'Wi-Fi'} <= kinds:
        print('   這台同時接了有線和 Wi-Fi：用網路線的人給「有線」的網址，用 Wi-Fi 的人給「Wi-Fi」的網址（同一個系統、同一份資料）。')
    else:
        other = '也連上 Wi-Fi（網路線不用拔）' if kinds == {'有線'} else '也接上網路線（Wi-Fi 不用關）' if kinds == {'Wi-Fi'} else '同時接上那個網路'
        print('   有人在另一個網路（例如有人用網路線、有人只連 Wi-Fi）：先請他試上面的網址；')
        print(f'   連不到的話，讓這台電腦{other}，關掉再開一次，就會多一個那個網路的網址。')
    public = [r for r in rows if r['public']] if firewall_ready is not True else []
    if public:
        names = '、'.join(f'「{r["name"]}」' for r in public)
        print(f'⚠ Windows 把{names}設成「公用網路」，防火牆會擋別人連進來。')
        print('   請改成私人網路：設定 → 網路和網際網路 → 點那個網路（乙太網路或 Wi-Fi）→ 網路設定檔類型 → 選「私人網路」。')
    return rows


if __name__ == '__main__':
    show(int(sys.argv[1]) if len(sys.argv) > 1 else 8092)
