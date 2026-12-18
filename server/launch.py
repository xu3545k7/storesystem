"""
雙擊啟動系統（Windows 的 start.bat、Mac 的 start.command 都會呼叫這個）

    python server/launch.py

  - 預設只開在有線網路、埠 80（網址不用寫 port，不能用才改 8090）；也列出用電腦名稱的網址；開著的時候電腦不會自己睡著
  - 資料在 server/data/（或 server/storage.json 指定的位置，例如 NAS）
  - 第一次（資料夾是空的）：只建一個系統管理員 admin，暫時密碼顯示在視窗裡，也存在 server/data/管理員暫時密碼.txt
  - 已經有一個在跑 → 列網址、打開網頁就好，不會再開第二個
  - 找不到 Node.js（Windows 需要）→ 自動下載官方免安裝版到 runtime/node/（server/autosetup.py）
    （Python 也是：.bat 找不到 Python 會用 server/get-python.ps1 下載到 runtime/python/）
  - Windows：自動在防火牆開放這個系統（只限同一個網路；要按一次「是」，只有第一次）
  - 系統開在背景（server/background.py）：關掉這個視窗也不會停；訊息記在程式資料夾的「系統紀錄.log」
  - 開機自動開啟（預設開著）：登入電腦後自己在背景開（--autostart，不開網頁、不跳任何視窗）
  - 🔒 server/https/ 有憑證（雙擊 https.command 做的）：http 照常，另外多開 https（443，不能用就 8443～），手機用；
    IP 換了、憑證快到期會自動換新（server/https_cert.py）
關閉、重新啟動：系統管理員在網頁右上角「🛠️ 系統管理 → 🖥️ 系統開關」按（要舊的方式：--foreground，視窗關掉就停）

    python server/launch.py [--foreground] [--autostart] [--restart] [--data 資料夾] [--demo]
    （--restart：網頁按「🔄 重新啟動」時 server.py 叫的，重新找網路位址、同一個 port）
"""
import os
import signal
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
import threading
import traceback
import webbrowser

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.dont_write_bytecode = True  # 不要在 server/ 留下 __pycache__
sys.path.insert(0, HERE)
import safe_console  # noqa: E402  視窗寫不出字（Windows 的 PermissionError 13）也不要當掉，改存「視窗訊息.txt」
safe_console.install()
# 出錯時把訊息存成檔案（視窗裡的字常常沒辦法複製）：程式資料夾裡的「啟動錯誤.txt」
ERROR_FILE = os.path.join(ROOT, '啟動錯誤.txt')


def save_error(text):
    # 程式資料夾不能寫（唯讀、權限不足）→ 改存到桌面／暫存資料夾
    home = os.path.expanduser('~')
    for path in (ERROR_FILE, os.path.join(home, 'Desktop', '啟動錯誤.txt'),
                 os.path.join(os.environ.get('TEMP') or home, '啟動錯誤.txt')):
        try:
            with open(path, 'w', encoding='utf-8') as f:
                f.write(f'{time.strftime("%Y-%m-%d %H:%M:%S")}　{sys.platform}　Python {sys.version.split()[0]}\n資料夾：{ROOT}\n\n{text}\n')
            print(f'\n⚠ 錯誤訊息已存成檔案：{path}\n   把這個檔案（或拍照）傳給幫你架設的人。')
            return
        except OSError:
            continue


def explain(e):
    """把常見的錯誤講成看得懂的話（Windows 的系統訊息在視窗裡常變亂碼）"""
    if isinstance(e, PermissionError):
        where = getattr(e, 'filename', None)
        return ('⚠ 權限不足（PermissionError）' + (f'：{where}' if where else '') + '\n'
                '   常見原因：\n'
                '   1. 程式資料夾不能寫入（放在 C:\\Program Files、唯讀的隨身碟／光碟、別人的共用資料夾，或還在 zip 裡沒解壓縮）\n'
                '      → 整個資料夾複製到「文件」或「桌面」，再雙擊 start.bat\n'
                '   2. 防毒軟體擋住了 runtime 資料夾裡的 python.exe／node.exe\n'
                '      → 在防毒軟體把這個資料夾設成例外，或請電腦管理員幫忙\n'
                '   3. 已經有另一個視窗開著這個系統 → 先關掉那個視窗再開一次')
    return None


try:
    import autosetup  # noqa: E402
    import background  # noqa: E402
    import https_cert  # noqa: E402  🔒 https 憑證（server/https/）
    import lan_info  # noqa: E402
    import server as srv  # noqa: E402  （只拿找引擎的函式；不會啟動伺服器）
except BaseException:
    print(traceback.format_exc())
    save_error(traceback.format_exc())
    sys.exit(1)

# 先試 80（網址不用寫 port：http://192.168.1.23），被佔走或不能用（例如 Mac 只開有線時）再用 8090～8109
PORTS = [int(os.environ['WF_PORT'])] if os.environ.get('WF_PORT') else [80, *range(8090, 8110)]


def listening(port):
    try:
        with socket.create_connection(('127.0.0.1', port), timeout=1):
            return True
    except OSError:
        return False


def is_ours(port):
    """這個 port 上跑的是不是我們的系統（不是別的程式剛好用了同一個 port）"""
    try:
        res = urllib.request.urlopen(f'http://127.0.0.1:{port}/api/auth/me', timeout=3)
        headers, body = res.headers, res.read(2000)
    except urllib.error.HTTPError as e:
        headers, body = e.headers, e.read(2000)
    except Exception:
        return False
    if headers.get('X-Storesystem') == '1':
        return True
    text = body.decode('utf-8', 'replace')  # 舊版沒有那個標頭：看回應長得像不像
    return text.strip() == 'null' or '"UNAUTHORIZED"' in text or '"user"' in text


def can_bind(port, hosts):
    """這幾個位址的這個 port 開不開得起來（Mac 一般帳號不能只在某個位址開 80）"""
    for h in hosts:
        s = socket.socket()
        try:
            if os.name != 'nt':  # 和伺服器一樣：剛關掉的連線（TIME_WAIT）不算被佔走（重新啟動時會遇到）
                s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            s.bind((h, port))
        except OSError:
            return False
        finally:
            s.close()
    return True


def pick_port(hosts):
    """已經在跑的我們的系統優先（不要開第二個）；不然用第一個空著、開得起來的 port"""
    busy = [p for p in PORTS if listening(p)]
    for p in busy:
        if is_ours(p):
            return p
    for p in PORTS:
        if p not in busy and can_bind(p, hosts):
            return p
    return None


def https_args(hosts, port):
    """🔒 server/https/ 有憑證 → 另外開 https（手機用）；自己發的憑證：IP 換了、快到期就先換新。
    回傳（給 server.py 的參數, https 的 port）"""
    if not https_cert.wanted():
        return [], None
    try:
        rows = lan_info.addresses()
    except Exception:
        rows = []
    served = [h for h in hosts if h not in ('127.0.0.1', '0.0.0.0')] or ([r['ip'] for r in rows] if '0.0.0.0' in hosts else [])
    pair = https_cert.ensure(served, [lan_info.computer_name()], log=print, extra_ips=[r['ip'] for r in rows])
    if not pair:
        return [], None
    hp = https_cert.pick_port(hosts, avoid=(port,))
    if not hp:
        print(f'⚠ https 的 port（{https_cert.PORTS[0]}、{https_cert.PORTS[1]}～{https_cert.PORTS[-1]}）都被佔走了，這次只有 http' if len(https_cert.PORTS) > 1
              else f'⚠ https 的 port {https_cert.PORTS[0]} 被佔走了，這次只有 http')
        return [], None
    return ['--https-port', str(hp), '--cert', pair[0], '--key', pair[1]], hp


def open_page(port):
    if not os.environ.get('NO_OPEN'):
        webbrowser.open(lan_info.url('127.0.0.1', port))


def ensure_engine():
    """找得到 JavaScript 引擎就回 True；找不到 Node.js（Windows）→ 自動下載免安裝版"""
    kind, path, problem = srv.find_engine()
    if kind:
        return True
    print('第一次使用：自動下載 Node.js（官方免安裝版，放在 runtime 資料夾，不會改系統設定）…')
    try:
        node, ver = autosetup.download_node(srv.RUNTIME_DIR, srv.NODE_MIN)
        print(f'✅ Node.js {ver} 準備好了。')
    except Exception as e:
        print(f'⚠ 自動下載 Node.js 失敗：{e}')
    kind, path, problem = srv.find_engine()
    if kind:
        print()
        return True
    print(srv.engine_help(problem, path))
    return False


def network_args(wait=0):
    """預設只開在有線網路（資安：Wi-Fi 連不進來）；WF_NETWORK=all 才開放所有網路。
    wait：等網路線接好最多幾秒（開機自動開啟時網路常常還沒好）
    回傳（給 server.py 的參數, 是否只限有線）"""
    if os.environ.get('WF_NETWORK', '').strip().lower() == 'all':
        return ['--lan'], False
    deadline = time.time() + wait
    while True:
        try:
            wired = [r['ip'] for r in lan_info.addresses() if r['kind'] == '有線']
        except Exception:
            wired = []
        if wired or time.time() >= deadline:
            break
        time.sleep(5)
    return (['--bind', ','.join(wired)] if wired else []), True


def ensure_firewall(port, wired=True):
    """Windows：防火牆要開放這個系統，同事才連得進來。回傳 True／False／None（不是 Windows）"""
    if os.name != 'nt':
        return None
    state = autosetup.firewall_state(port, wired=wired)
    if state == 'READY':
        return True
    shown = '、'.join(str(p) for p in port) if isinstance(port, (list, tuple)) else port
    print('🛡 讓同事連得進來：要在 Windows 防火牆開放這個系統（只開 {port}、只限同一個網路{w}）。'.format(port=shown, w='、只限網路線' if wired else ''))
    print('   等一下 Windows 會問「要允許此應用程式變更您的裝置嗎？」請按「是」（只有第一次）。')
    state = autosetup.firewall_setup(port, wired=wired)
    if state == 'READY':
        print('✅ 防火牆設定好了。\n')
        return True
    print('⚠ 防火牆沒有設定好（按了「否」，或這個帳號沒有系統管理員權限）：同事可能連不進來。')
    print('   之後如果跳出「Windows 安全性警訊」，請勾「私人網路」按「允許存取」；或請有管理員權限的人登入再開一次。\n')
    return False


def _quit(*_):
    raise KeyboardInterrupt


def _arg(name):
    if name in sys.argv:
        i = sys.argv.index(name)
        if i + 1 < len(sys.argv):
            return sys.argv[i + 1]
    return None


def running_old_version(port):
    """正在跑的系統是不是舊版程式（git pull、複製新版蓋過去之後還沒重新啟動）→ 是就回傳它的控制檔"""
    ctl = background.read_control(port)
    if not ctl or not ctl.get('token') or not ctl.get('version'):
        return None
    return ctl if ctl['version'] != background.code_version()['fp'] else None


def restart_running(port, ctl):
    """請正在跑的系統重新啟動（用控制檔的鑰匙），等新的開好"""
    req = urllib.request.Request(f'http://127.0.0.1:{port}/api/system/server/restart', data=b'{}', method='POST',
                                 headers={'Content-Type': 'application/json', 'X-Control-Token': ctl['token']})
    try:
        urllib.request.urlopen(req, timeout=10).read()
    except Exception:
        return False
    for _ in range(120):  # 最多 60 秒
        time.sleep(0.5)
        new = background.read_control(port)
        if new and new.get('pid') != ctl.get('pid') and listening(port):
            return True
    return False


def autostart_text(st):
    if not st['supported']:
        return '這種電腦還不能設定開機自動開啟'
    if st['on']:
        return '開著（' + ('登入 Windows 後' if st['platform'] == 'windows' else '登入這台電腦後') + '自動在背景開啟）'
    return '關著（重新開機後要有人雙擊 start 才會開）'


def main():
    try:
        sys.stdout.reconfigure(line_buffering=True)  # 訊息一行一行馬上出現（和伺服器的訊息順序才對）
    except Exception:
        pass
    restart = '--restart' in sys.argv         # 從網頁「🔄 重新啟動」：重新找網路位址，其他和開機自動開啟一樣
    auto = '--autostart' in sys.argv or restart  # 開機自動開啟：不開網頁、不問防火牆、等網路
    foreground = '--foreground' in sys.argv   # 舊的方式：視窗關掉系統就停
    signal.signal(signal.SIGINT, signal.default_int_handler)
    for name in ('SIGTERM', 'SIGHUP', 'SIGBREAK'):
        if hasattr(signal, name):
            signal.signal(getattr(signal, name), _quit)
    if auto:  # 沒有視窗：訊息寫到「系統紀錄.log」
        try:
            sys.stdout = sys.stderr = open(background.log_path(), 'a', encoding='utf-8', buffering=1)
        except OSError:
            pass
        print(time.strftime('%Y-%m-%d %H:%M:%S'), '從網頁重新啟動' if restart else '開機自動開啟')
    net, wired_only = network_args(wait=0 if restart else 180 if auto else 0)
    hosts = ['0.0.0.0'] if net == ['--lan'] else ['127.0.0.1', *(net[1].split(',') if net else [])]
    port = pick_port(hosts)
    for _ in range(20 if restart else 0):  # 重新啟動：舊的可能還在放開 port，等一下再試
        if port is not None:
            break
        time.sleep(1)
        port = pick_port(hosts)
    if port is None:
        ports = f'{PORTS[0]}' if len(PORTS) == 1 else f'{PORTS[0]}、{PORTS[1]}～{PORTS[-1]}'
        print(f'⚠ {ports} 都被別的程式佔走了，沒辦法啟動。請關掉一些程式再試一次。')
        save_error(f'{ports} 都被別的程式佔走了')
        return 1
    url = lan_info.url('127.0.0.1', port)

    # 開機自動開啟：照設定整理（預設開著；網頁上關掉過就不動）
    try:
        auto_state, auto_note = background.ensure_autostart()
    except Exception as e:  # 只是方便用，出問題不擋啟動
        auto_state, auto_note = {'supported': False, 'on': False, 'platform': ''}, f'⚠ 開機自動開啟沒有設定好：{e}'

    # 已經有一個在跑 → 直接打開網頁，不要再開第二個；程式更新過（git pull）的話先重新啟動套用新版
    if listening(port):
        if auto:
            return 0
        old = running_old_version(port)
        ctl = background.read_control(port) or {}
        # 🔒 做好了 https 憑證，正在跑的還沒開 https → 重新啟動一次就有
        no_https = not old and ctl.get('token') and https_cert.wanted() and not ctl.get('https') and not ctl.get('httpsTried')
        if old or no_https:
            print('🆕 程式更新過了（例如 git pull），正在跑的還是舊版：自動重新啟動套用新版（大約 10 秒，大家會斷線一下）…' if old
                  else '🔒 https 憑證準備好了，正在跑的還沒開 https：自動重新啟動（大約 10 秒，大家會斷線一下）…')
            if restart_running(port, old or ctl):
                print('✅ 已經換成新版了。' if old else '✅ 重新啟動好了。')
            else:
                print('⚠ 沒有重新啟動成功：請系統管理員在網頁「🛠️ 系統管理 → 🖥️ 系統開關」按「🔄 重新啟動」。')
                print(f'   訊息紀錄：{background.log_path()}')
        else:
            print('✅ 系統已經在背景執行了。')
        lan_info.show(port, wired_only=wired_only, https_port=(background.read_control(port) or {}).get('https'))
        print(f'   開機自動開啟：{autostart_text(auto_state)}')
        print('   要關閉或重新啟動：系統管理員登入網頁 → 右上角「🛠️ 系統管理」→「🖥️ 系統開關」')
        open_page(port)
        return 0

    if not ensure_engine():
        return 1
    try:
        autosetup.write_runtime_readme(srv.RUNTIME_DIR)
    except OSError:
        pass  # 只是說明檔，寫不進去不影響

    extra = []
    if _arg('--data'):
        extra += ['--data', os.path.abspath(_arg('--data'))]
    if '--demo' in sys.argv:
        extra.append('--demo')
    secure, https_port = https_args(hosts, port)
    cmd = [sys.executable, os.path.join(HERE, 'server.py'), str(port), *net, '--keep-awake', *secure, *extra]
    print('行政管理系統')
    print('第一次（資料夾是空的）：只建一個系統管理員 admin，暫時密碼會顯示在下面（第一次登入要改）')
    firewall = None
    fw_ports = [port, https_port] if https_port else port
    if net and not auto:
        firewall = ensure_firewall(fw_ports, wired_only)  # 要在伺服器開始接連線之前（不然 Windows 會先跳出防火牆視窗）
    elif net and os.name == 'nt':
        firewall = autosetup.firewall_state(fw_ports, wired=wired_only) == 'READY'
    if sys.platform == 'darwin' and net and not auto:
        print('macOS 如果問「要讓 Python 接受連入的連線嗎？」請按「允許」，不然別人連不進來。')
    print()
    if foreground:
        return run_foreground(cmd, port, url, firewall, wired_only, https_port)

    # 開在背景：關掉這個視窗也不會停；伺服器的訊息寫到「系統紀錄.log」，開好之前一邊照樣顯示在這裡
    log_file = background.log_path()
    start_at = os.path.getsize(log_file) if os.path.exists(log_file) else 0
    proc = background.spawn(cmd, log_file, env={**os.environ, 'WF_VIA_LAUNCH': '1'})  # 從網頁重新啟動時經過這裡重找網路
    seen = start_at

    def show_new():
        nonlocal seen
        try:
            with open(log_file, 'rb') as f:
                f.seek(seen)
                chunk = f.read()
        except OSError:
            return ''
        seen += len(chunk)
        text = chunk.decode('utf-8', 'replace')
        if text and not auto:
            sys.stdout.write(text.split('啟動 =====\n', 1)[-1] if '===== ' in text else text)
            sys.stdout.flush()
        return text

    for _ in range(120):  # 等伺服器開好再列網址、打開網頁（最多 60 秒）
        show_new()
        if listening(port) or proc.poll() is not None:
            break
        time.sleep(0.5)
    time.sleep(0.3)
    show_new()
    if proc.poll() is not None or not listening(port):
        try:
            with open(log_file, 'rb') as f:
                f.seek(start_at)
                tail = f.read().decode('utf-8', 'replace')
        except OSError:
            tail = ''
        save_error('伺服器沒有開起來，訊息：\n\n' + tail[-6000:])
        return proc.poll() or 1
    if auto:
        print(time.strftime('%H:%M:%S'), f'已在背景開啟：{url}' + (f'（https：{https_port}）' if https_port else ''))
        return 0
    print()
    lan_info.show(port, firewall_ready=firewall, wired_only=wired_only, https_port=https_port)
    print(f'   這台電腦自己用：{url}')
    print('   連不進去：對方要和這台在同一個辦公室網路' + ('、用網路線' if wired_only else '（訪客 Wi-Fi 通常不行）') + '；這台電腦不能睡著或闔上。')
    print()
    print('✅ 系統在背景執行中：關掉這個視窗也不會停。')
    print(f'   開機自動開啟：{autostart_text(auto_state)}' + (f'　{auto_note}' if auto_note.startswith('⚠') else ''))
    print('   要關閉或重新啟動：系統管理員登入網頁 → 右上角「🛠️ 系統管理」→「🖥️ 系統開關」')
    print(f'   訊息紀錄：{log_file}')
    open_page(port)
    return 0


def run_foreground(cmd, port, url, firewall, wired_only, https_port=None):
    """舊的方式（--foreground）：伺服器跟著這個視窗，Ctrl + C 或關掉視窗就停"""
    # 伺服器的錯誤訊息（stderr）一邊照樣顯示、一邊記下來：沒開起來就存成「啟動錯誤.txt」
    proc = subprocess.Popen(cmd, cwd=ROOT, stderr=subprocess.PIPE)
    errs = []

    def pump():
        for raw in iter(proc.stderr.readline, b''):
            line = raw.decode('utf-8', 'replace')
            errs.append(line)
            del errs[:-200]
            try:
                sys.stderr.write(line)
                sys.stderr.flush()
            except Exception:
                pass
    reader = threading.Thread(target=pump, daemon=True)
    reader.start()
    try:
        for _ in range(60):  # 等伺服器開好再列網址、打開網頁
            if listening(port) or proc.poll() is not None:
                break
            time.sleep(0.5)
        if proc.poll() is None:
            print()
            lan_info.show(port, firewall_ready=firewall, wired_only=wired_only, https_port=https_port)
            print(f'   這台電腦自己用：{url}')
            print('   連不進去：對方要和這台在同一個辦公室網路' + ('、用網路線' if wired_only else '（訪客 Wi-Fi 通常不行）') + '；這台電腦不能睡著或闔上。')
        if proc.poll() is None:
            print()
            print('關閉：按 Ctrl + C，或直接關掉這個視窗')
            open_page(port)
        code = proc.wait()
        reader.join(timeout=2)
        if code not in (0, None) and errs:
            save_error('伺服器沒有開起來，訊息：\n\n' + ''.join(errs))
        return code
    except KeyboardInterrupt:
        # Ctrl + C 會同時送給伺服器，等它好好收尾（關掉引擎）；沒收到的話（例如只有這個程式被結束）就叫它關
        for step in (lambda: None, proc.terminate, proc.kill):
            step()
            try:
                proc.wait(timeout=5)
                break
            except (subprocess.TimeoutExpired, KeyboardInterrupt):
                continue
        return 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except SystemExit:
        raise
    except BaseException as e:
        detail = traceback.format_exc()
        if getattr(e, 'winerror', None) or getattr(e, 'errno', None):
            detail += f'\n（errno={getattr(e, "errno", None)} winerror={getattr(e, "winerror", None)} filename={getattr(e, "filename", None)!r}）\n'
        hint = explain(e)
        try:
            print(detail)
            if hint:
                print(hint)
        except Exception:
            pass
        save_error((hint + '\n\n' if hint else '') + detail)
        sys.exit(1)
