"""
🔒 https 憑證：這台電腦自己發，辦公室內網用（固定 IP 最適合）

    雙擊 https.command（Mac）／https.bat（Windows），或：python3 server/https_cert.py

  server/https/ca.pem       根憑證：裝到手機（和其他要用 https 的電腦），設成信任
  server/https/ca-key.pem   根憑證的私鑰：只留在這台，不要給別人、不要放上網
  server/https/cert.pem     伺服器憑證：這台的 IP、電腦名稱.local（IP 換了、快到期，雙擊 start 時自動換新，手機不用重裝）
  server/https/key.pem      伺服器私鑰

  - 根憑證限定只能發「.local、localhost」這兩種名稱（和 IP）：萬一私鑰外流，也拿不去冒充銀行、Google 這類網站
    （nameConstraints；只限名稱不限 IP：舊一點的手機、瀏覽器看不懂 IP 的限制，會整張不認）
  - 有了這個資料夾，雙擊 start、開機自動開啟、網頁的「🔄 重新啟動」都會自動多開 https（http 照常可以用）
  - 要用自己的憑證（公司 IT 發的、mkcert）：放 cert.pem＋key.pem 就好（沒有 ca-key.pem 就不會自動換新）

    python3 server/https_cert.py [--dir 資料夾] [--no-trust] [--no-restart]
"""
import base64
import datetime
import glob
import hashlib
import json
import os
import secrets
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
DIR = os.path.join(HERE, 'https')
CA_NAME = 'Storesystem Office CA'
CA_DAYS = 3650      # 根憑證 10 年
CERT_DAYS = 820     # 伺服器憑證：iPhone 規定最多 825 天
RENEW_DAYS = 30     # 剩不到 30 天：啟動時自動換新
# 預設的 https port：443（網址不用寫 port）；不能用（Mac 一般帳號只開在某個位址時）改 8443～8462
PORTS = [int(os.environ['WF_HTTPS_PORT'])] if os.environ.get('WF_HTTPS_PORT') else [443, *range(8443, 8463)]


def paths(d=None):
    d = d or DIR
    return {'dir': d, 'ca': os.path.join(d, 'ca.pem'), 'ca_key': os.path.join(d, 'ca-key.pem'),
            'cert': os.path.join(d, 'cert.pem'), 'key': os.path.join(d, 'key.pem')}


def has_cert(d=None):
    p = paths(d)
    return os.path.isfile(p['cert']) and os.path.isfile(p['key'])


def can_make(d=None):
    """有自己的根憑證（這個程式發的）→ 可以自動換新伺服器憑證"""
    p = paths(d)
    return os.path.isfile(p['ca']) and os.path.isfile(p['ca_key'])


def wanted(d=None):
    return has_cert(d) or can_make(d)


def find_openssl():
    found = shutil.which('openssl')
    if found:
        return found
    if os.name == 'nt':  # Git for Windows 有附一個
        for base in (os.environ.get('ProgramFiles', r'C:\Program Files'), os.environ.get('ProgramFiles(x86)', r'C:\Program Files (x86)'),
                     os.path.join(os.environ.get('LOCALAPPDATA', ''), 'Programs')):
            for rel in (r'Git\usr\bin\openssl.exe', r'Git\mingw64\bin\openssl.exe'):
                path = os.path.join(base, rel)
                if os.path.isfile(path):
                    return path
    return None


def _run(openssl, args, cwd):
    out = subprocess.run([openssl, *args], cwd=cwd, capture_output=True, timeout=120,
                         creationflags=0x08000000 if os.name == 'nt' else 0)
    if out.returncode != 0:
        raise RuntimeError((out.stderr or out.stdout).decode('utf-8', 'replace').strip()[-800:] or f'openssl {args[0]} 失敗')


def _private_dir(d):
    os.makedirs(d, exist_ok=True)
    if os.name != 'nt':
        os.chmod(d, 0o700)  # 私鑰在裡面：只有這個帳號讀得到


# 根憑證只能發 .local、localhost 的名稱（IP 不限：IP 的限制有些手機看不懂，會整張不認）
CONSTRAINTS = 'permitted;DNS:local, permitted;DNS:localhost'


def make_ca(openssl, d):
    p = paths(d)
    _private_dir(d)
    work = tempfile.mkdtemp(dir=d, prefix='.tmp-')
    try:
        with open(os.path.join(work, 'ca.cnf'), 'w', encoding='utf-8') as f:
            f.write(f"""[req]
distinguished_name = dn
prompt = no
[dn]
CN = {CA_NAME}
O = Storesystem
[v3_ca]
basicConstraints = critical, CA:TRUE, pathlen:0
keyUsage = critical, keyCertSign, cRLSign
subjectKeyIdentifier = hash
nameConstraints = critical, {CONSTRAINTS}
""")
        _run(openssl, ['genrsa', '-out', 'ca-key.pem', '3072'], work)
        _run(openssl, ['req', '-x509', '-new', '-key', 'ca-key.pem', '-sha256', '-days', str(CA_DAYS),
                       '-config', 'ca.cnf', '-extensions', 'v3_ca', '-out', 'ca.pem'], work)
        _secret(os.path.join(work, 'ca-key.pem'))
        os.replace(os.path.join(work, 'ca-key.pem'), p['ca_key'])
        os.replace(os.path.join(work, 'ca.pem'), p['ca'])
    finally:
        shutil.rmtree(work, ignore_errors=True)


def make_cert(openssl, d, ips, names):
    """用自己的根憑證發伺服器憑證（換新也是這個：手機信任的是根憑證，不用重裝）"""
    p = paths(d)
    ips = list(dict.fromkeys(['127.0.0.1', *ips]))
    names = list(dict.fromkeys(['localhost', *[n for n in names if n]]))
    alt = '\n'.join([f'IP.{i} = {ip}' for i, ip in enumerate(ips, 1)] + [f'DNS.{i} = {n}' for i, n in enumerate(names, 1)])
    work = tempfile.mkdtemp(dir=d, prefix='.tmp-')
    try:
        with open(os.path.join(work, 'srv.cnf'), 'w', encoding='utf-8') as f:
            f.write(f"""[req]
distinguished_name = dn
prompt = no
[dn]
CN = Storesystem server
O = Storesystem
[v3_srv]
basicConstraints = critical, CA:FALSE
keyUsage = critical, digitalSignature, keyEncipherment
extendedKeyUsage = serverAuth
subjectKeyIdentifier = hash
authorityKeyIdentifier = keyid, issuer
subjectAltName = @alt
[alt]
{alt}
""")
        _run(openssl, ['genrsa', '-out', 'key.pem', '2048'], work)
        _run(openssl, ['req', '-new', '-key', 'key.pem', '-config', 'srv.cnf', '-out', 'srv.csr'], work)
        _run(openssl, ['x509', '-req', '-in', 'srv.csr', '-CA', p['ca'], '-CAkey', p['ca_key'], '-set_serial', str(secrets.randbits(63) | 1),
                       '-days', str(CERT_DAYS), '-sha256', '-extfile', 'srv.cnf', '-extensions', 'v3_srv', '-out', 'cert.pem'], work)
        _secret(os.path.join(work, 'key.pem'))
        os.replace(os.path.join(work, 'key.pem'), p['key'])
        os.replace(os.path.join(work, 'cert.pem'), p['cert'])
    finally:
        shutil.rmtree(work, ignore_errors=True)


def _secret(path):
    if os.name != 'nt':
        os.chmod(path, 0o600)


def info(cert):
    """憑證的內容：到期日、IP、名稱（讀不出來回 None）"""
    try:
        import ssl
        d = ssl._ssl._test_decode_cert(cert)
    except Exception:
        return None
    try:
        until = datetime.datetime.strptime(d['notAfter'], '%b %d %H:%M:%S %Y %Z').replace(tzinfo=datetime.timezone.utc)
    except (KeyError, ValueError):
        until = None
    alt = d.get('subjectAltName') or ()
    return {'until': until,
            'ips': [v.strip() for k, v in alt if k == 'IP Address'],
            'names': [v.lower() for k, v in alt if k == 'DNS']}


def days_left(cert):
    i = info(cert)
    if not i or not i['until']:
        return None
    return (i['until'] - datetime.datetime.now(datetime.timezone.utc)).days


def needs_renew(cert, ips, names):
    i = info(cert)
    if not i or not i['until']:
        return '讀不出來'
    if (i['until'] - datetime.datetime.now(datetime.timezone.utc)).days < RENEW_DAYS:
        return '快到期了'
    missing = [ip for ip in ips if ip not in i['ips']] + [n for n in names if n and n.lower() not in i['names']]
    return f'沒有包含 {"、".join(missing)}' if missing else ''


def ensure(ips, names=(), d=None, log=print, extra_ips=()):
    """啟動前：憑證在不在、IP 換了沒、快到期沒（自己發的就自動換新）。回傳 (憑證, 私鑰) 或 None（沒有要開 https）"""
    p = paths(d)
    if not wanted(d):
        return None
    if can_make(d):
        why = needs_renew(p['cert'], ips, names) if has_cert(d) else '還沒有伺服器憑證'
        if why:
            openssl = find_openssl()
            if openssl:
                try:
                    make_cert(openssl, p['dir'], [*ips, *extra_ips], names)
                    log(f'🔒 https 憑證換新了（{why}）；手機不用重裝')
                except Exception as e:
                    log(f'⚠ https 憑證沒辦法換新（{why}）：{e}')
            else:
                log(f'⚠ https 憑證要換新（{why}），但找不到 openssl')
    if not has_cert(d):
        return None
    left = days_left(p['cert'])
    if left is not None and left < RENEW_DAYS and not can_make(d):
        log(f'⚠ https 憑證 {max(left, 0)} 天後到期，請換新（{p["cert"]}）')
    return p['cert'], p['key']


def fingerprint(pem_path):
    """SHA-256 指紋（手機安裝時可以對照）"""
    with open(pem_path, encoding='ascii') as f:
        b64 = ''.join(line.strip() for line in f if line.strip() and not line.startswith('-----'))
    h = hashlib.sha256(base64.b64decode(b64)).hexdigest().upper()
    return ':'.join(h[i:i + 2] for i in range(0, len(h), 2))


def can_bind(port, hosts):
    for h in hosts:
        s = socket.socket()
        try:
            if os.name != 'nt':
                s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            s.bind((h, port))
        except OSError:
            return False
        finally:
            s.close()
    return True


def pick_port(hosts, avoid=()):
    for port in PORTS:
        if port not in avoid and can_bind(port, hosts):
            return port
    return None


# ---------- 雙擊 https.command ----------

def _addresses():
    sys.path.insert(0, HERE)
    import lan_info
    rows = lan_info.addresses()
    return rows, lan_info.computer_name()


def trust_here(p):
    """這台電腦自己也信任（這台用 https 打開時不會跳警告）。Mac 會問登入密碼、Windows 會問「是否安裝」"""
    if sys.platform == 'darwin':
        ok = subprocess.run(['security', 'verify-cert', '-c', p['cert'], '-p', 'ssl', '-s', '127.0.0.1', '-q'], capture_output=True)
        if ok.returncode == 0:
            return '已經信任了'
        print('   等一下 Mac 會跳出視窗要你輸入「登入密碼」（讓這台 Mac 信任這張根憑證），請輸入並按「更新設定」。')
        keychain = os.path.expanduser('~/Library/Keychains/login.keychain-db')
        out = subprocess.run(['security', 'add-trusted-cert', '-r', 'trustRoot', '-p', 'ssl', '-k', keychain, p['ca']], capture_output=True)
        return '✅ 這台 Mac 信任了' if out.returncode == 0 else f'⚠ 沒有設定成信任（{out.stderr.decode("utf-8", "replace").strip() or "按了取消？"}）；這台用 http 打開就好'
    if os.name == 'nt':
        print('   等一下 Windows 會問「是否要安裝此憑證」，請按「是」。')
        out = subprocess.run(['certutil', '-user', '-addstore', 'Root', p['ca']], capture_output=True)
        return '✅ 這台電腦信任了' if out.returncode == 0 else '⚠ 沒有設定成信任（按了「否」？）；這台用 http 打開就好'
    return ''


def _running():
    """正在跑的系統（控制檔）：[(port, 內容)]"""
    out = []
    for path in glob.glob(os.path.join(HERE, '.control-*.json')):
        try:
            with open(path, encoding='utf-8') as f:
                ctl = json.load(f)
            port = int(ctl['port'])
            with socket.create_connection(('127.0.0.1', port), timeout=1):
                out.append((port, ctl))
        except Exception:
            continue
    return out


def _restart(port, ctl):
    req = urllib.request.Request(f'http://127.0.0.1:{port}/api/system/server/restart', data=b'{}', method='POST',
                                 headers={'Content-Type': 'application/json', 'X-Control-Token': ctl.get('token', '')})
    try:
        urllib.request.urlopen(req, timeout=10).read()
    except Exception:
        return None
    for _ in range(120):
        time.sleep(0.5)
        try:
            with open(os.path.join(HERE, f'.control-{port}.json'), encoding='utf-8') as f:
                new = json.load(f)
        except (OSError, ValueError):
            continue
        if new.get('pid') != ctl.get('pid'):
            return new
    return None


def main(argv):
    def arg(name):
        return argv[argv.index(name) + 1] if name in argv[:-1] else None
    d = os.path.abspath(arg('--dir')) if arg('--dir') else DIR
    p = paths(d)
    print('🔒 設定 https（辦公室內網用，這台電腦自己發憑證）\n')
    if has_cert(d) and not can_make(d):
        print(f'這個資料夾已經放了自己的憑證（cert.pem＋key.pem，不是這裡發的）：{d}')
        print('要改用這裡發的，先把那兩個檔案移走再執行一次。')
        return 1
    openssl = find_openssl()
    if not openssl:
        print('⚠ 找不到 openssl（做憑證要用）。')
        print('   Windows：安裝 Git for Windows（https://git-scm.com，裡面附 openssl）再執行一次；')
        print('   或改用 mkcert 做好 cert.pem、key.pem 放進這個資料夾：' + d)
        return 1
    rows, name = _addresses()
    ips = [r['ip'] for r in rows]
    if not ips:
        print('⚠ 這台電腦現在沒有接上網路：先接上網路線再執行一次（憑證要寫上這台的 IP）。')
        return 1
    fresh = not can_make(d)
    try:
        if fresh:
            make_ca(openssl, d)
        make_cert(openssl, d, ips, [name] if name else [])
    except Exception as e:
        print(f'⚠ 做憑證失敗：{e}')
        return 1
    i = info(p['cert']) or {}
    print(('✅ 建好了這台的根憑證（10 年）和伺服器憑證' if fresh else '✅ 伺服器憑證換新了（根憑證沒變：手機裝過的不用重裝）'))
    print(f'   憑證上的位址：{"、".join([*i.get("ips", []), *i.get("names", [])])}')
    if i.get('until'):
        print(f'   伺服器憑證到 {i["until"]:%Y-%m-%d}（快到期時雙擊 start 會自動換新）')
    print(f'   根憑證的指紋（SHA-256）：{fingerprint(p["ca"])}')
    print(f'   放在：{d}（ca-key.pem 是私鑰，不要給別人）\n')
    if '--no-trust' not in argv:
        note = trust_here(p)
        if note:
            print(f'   {note}\n')
    https_port = None
    running = [] if '--no-restart' in argv or d != DIR else _running()
    for port, ctl in running:
        print('系統正在跑：重新啟動' + ('，套用新的憑證' if ctl.get('https') else '，開啟 https') + '（大約 10 秒，大家會斷線一下）…')
        new = _restart(port, ctl)
        https_port = (new or {}).get('https') or None
        print('✅ 重新啟動好了。' if new else '⚠ 沒有重新啟動成功：請系統管理員在網頁「🛠️ 系統管理 → 🖥️ 系統開關」按「🔄 重新啟動」。')
        if new and not https_port:
            print('⚠ 重新啟動了但沒有開 https：請關掉系統再雙擊 start 開一次（要經過 start 才會開 https）。')
    if not running:
        print('雙擊 start（或重新開機自動開啟）就會同時開 https。')
    wired = [r['ip'] for r in rows if r['kind'] == '有線'] or ips
    sys.path.insert(0, HERE)
    import lan_info
    if https_port:
        print('\n👉 手機用這個網址（https）：')
        for ip in wired:
            print(f'     {lan_info.url(ip, https_port, "https")}')
        if name:
            print(f'     {lan_info.url(name, https_port, "https")}（用電腦名稱；有些網路查不到）')
    print('\n📱 手機第一次要先裝「根憑證」（每支手機一次就好）：')
    print('   拿到憑證：手機用現在的網址（http）登入 → 首頁的「🔒 怎麼改」（或「👤 我的帳號 → 🔔 通知設定 → 🔒 改用 https」）→「📥 下載憑證」；')
    print('             或在這台 Mac 用 AirDrop 傳 ca.pem 給 iPhone（最安全）')
    print('   iPhone／iPad：下載後到「設定 → 已下載描述檔 → 安裝」，')
    print('                 再到「設定 → 一般 → 關於本機 → 憑證信任設定」，把「Storesystem Office CA」打開')
    print('   Android：在「設定」搜尋「憑證」→ 安裝憑證 → CA 憑證 → 選剛下載的 storesystem-ca')
    print('   裝好後用 https 網址打開（' + ('上面列的' if https_port else '雙擊 start 後視窗裡會列出，網頁「🖥️ 系統開關」也看得到') + '）；')
    print('   iPhone 再按「分享 → 加入主畫面」，從主畫面打開，到「👤 我的帳號」開啟系統通知。')
    print('   其他電腦不用裝：照常用 http 網址。')
    if sys.platform == 'darwin' and '--no-reveal' not in argv:
        subprocess.run(['open', '-R', p['ca']], capture_output=True)  # 在 Finder 選好 ca.pem（方便 AirDrop）
    return 0


if __name__ == '__main__':
    sys.dont_write_bytecode = True
    sys.exit(main(sys.argv[1:]))
