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
關閉：在這個視窗按 Ctrl + C，或直接關掉視窗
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


def network_args():
    """預設只開在有線網路（資安：Wi-Fi 連不進來）；WF_NETWORK=all 才開放所有網路。
    回傳（給 server.py 的參數, 是否只限有線）"""
    if os.environ.get('WF_NETWORK', '').strip().lower() == 'all':
        return ['--lan'], False
    try:
        wired = [r['ip'] for r in lan_info.addresses() if r['kind'] == '有線']
    except Exception:
        wired = []
    return (['--bind', ','.join(wired)] if wired else []), True


def ensure_firewall(port, wired=True):
    """Windows：防火牆要開放這個系統，同事才連得進來。回傳 True／False／None（不是 Windows）"""
    if os.name != 'nt':
        return None
    state = autosetup.firewall_state(port, wired=wired)
    if state == 'READY':
        return True
    print('🛡 讓同事連得進來：要在 Windows 防火牆開放這個系統（只開 {port}、只限同一個網路{w}）。'.format(port=port, w='、只限網路線' if wired else ''))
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


def main():
    try:
        sys.stdout.reconfigure(line_buffering=True)  # 訊息一行一行馬上出現（和伺服器的訊息順序才對）
    except Exception:
        pass
    # Ctrl + C、關掉視窗、被結束：都要把伺服器一起好好關掉
    signal.signal(signal.SIGINT, signal.default_int_handler)
    for name in ('SIGTERM', 'SIGHUP', 'SIGBREAK'):
        if hasattr(signal, name):
            signal.signal(getattr(signal, name), _quit)
    net, wired_only = network_args()
    hosts = ['0.0.0.0'] if net == ['--lan'] else ['127.0.0.1', *(net[1].split(',') if net else [])]
    port = pick_port(hosts)
    if port is None:
        ports = f'{PORTS[0]}' if len(PORTS) == 1 else f'{PORTS[0]}、{PORTS[1]}～{PORTS[-1]}'
        print(f'⚠ {ports} 都被別的程式佔走了，沒辦法啟動。請關掉一些程式再試一次。')
        save_error(f'{ports} 都被別的程式佔走了')
        return 1
    url = lan_info.url('127.0.0.1', port)

    # 已經有一個在跑（之前開的視窗還沒關）→ 直接打開網頁，不要再開第二個
    if listening(port):
        print('已經在跑了。')
        lan_info.show(port, wired_only=wired_only)
        print('要重新啟動：先到原本那個視窗按 Ctrl + C 關掉，再開一次。')
        open_page(port)
        return 0

    if not ensure_engine():
        return 1
    try:
        autosetup.write_runtime_readme(srv.RUNTIME_DIR)
    except OSError:
        pass  # 只是說明檔，寫不進去不影響

    cmd = [sys.executable, os.path.join(HERE, 'server.py'), str(port), *net, '--keep-awake']
    print('行政管理系統')
    print('第一次（資料夾是空的）：只建一個系統管理員 admin，暫時密碼會顯示在下面（第一次登入要改）')
    firewall = ensure_firewall(port, wired_only) if net else None  # 要在伺服器開始接連線之前（不然 Windows 會先跳出防火牆視窗）
    if sys.platform == 'darwin' and net:
        print('macOS 如果問「要讓 Python 接受連入的連線嗎？」請按「允許」，不然別人連不進來。')
    print()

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
            lan_info.show(port, firewall_ready=firewall, wired_only=wired_only)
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
