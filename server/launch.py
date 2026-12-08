"""
雙擊啟動（Windows 的 start-trial.bat、start-backend.bat 會呼叫這個；Mac 也可以用）

    python server/launch.py trial     # 給同事試用：同一個網路的電腦、手機都連得到；資料在 server/trial-data/
    python server/launch.py backend   # 自己用：只有這台電腦連得到；資料在 server/data/

做的事和 Mac 的 start-trial.command、start-backend.command 一樣，另外全部自動準備好：
  - 已經有一個在跑 → 列網址、打開網頁就好，不會再開第二個
  - 找不到 Node.js（Windows 需要）→ 自動下載官方免安裝版到 runtime/node/（server/autosetup.py）
    （Python 也是：.bat 找不到 Python 會用 server/get-python.ps1 下載到 runtime/python/）
  - 試用版、Windows：自動在防火牆開放這個系統（只限同一個網路；要按一次「是」，只有第一次）
  - 試用版：第一次啟動把測試帳號換成新密碼（server/trial_setup.py）、列出有線／Wi-Fi 的網址、開著的時候電腦不會自己睡著
關閉：在這個視窗按 Ctrl + C，或直接關掉視窗
"""
import os
import signal
import socket
import subprocess
import sys
import time
import webbrowser

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.dont_write_bytecode = True  # 不要在 server/ 留下 __pycache__
sys.path.insert(0, HERE)
import autosetup  # noqa: E402
import lan_info  # noqa: E402
import server as srv  # noqa: E402  （只拿找引擎的函式；不會啟動伺服器）

MODES = {
    'trial': {'port': int(os.environ.get('TRIAL_PORT', 8092)), 'data': os.environ.get('TRIAL_DATA', os.path.join(ROOT, 'server', 'trial-data')), 'lan': True},
    'backend': {'port': 8090, 'data': None, 'lan': False},
}


def listening(port):
    try:
        with socket.create_connection(('127.0.0.1', port), timeout=1):
            return True
    except OSError:
        return False


def open_page(port):
    if not os.environ.get('NO_OPEN'):
        webbrowser.open(f'http://127.0.0.1:{port}')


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


def ensure_firewall(port):
    """Windows 試用版：防火牆要開放這個系統，同事才連得進來。回傳 True／False／None（不是 Windows）"""
    if os.name != 'nt':
        return None
    state = autosetup.firewall_state(port)
    if state == 'READY':
        return True
    print('🛡 讓同事連得進來：要在 Windows 防火牆開放這個系統（只開 {port}、只限同一個網路）。'.format(port=port))
    print('   等一下 Windows 會問「要允許此應用程式變更您的裝置嗎？」請按「是」（只有第一次）。')
    state = autosetup.firewall_setup(port)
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
    mode = sys.argv[1] if len(sys.argv) > 1 else 'trial'
    if mode not in MODES:
        sys.exit('用法：python server/launch.py trial｜backend')
    cfg = MODES[mode]
    port = cfg['port']
    url = f'http://127.0.0.1:{port}'

    # 已經有一個在跑（之前開的視窗還沒關）→ 直接打開網頁，不要再開第二個
    if listening(port):
        print('已經在跑了。')
        if cfg['lan']:
            lan_info.show(port)
        else:
            print(f'網址：{url}')
        print('要重新啟動：先到原本那個視窗按 Ctrl + C 關掉，再開一次。')
        open_page(port)
        return 0

    if not ensure_engine():
        return 1
    autosetup.write_runtime_readme(srv.RUNTIME_DIR)

    cmd = [sys.executable, os.path.join(HERE, 'server.py'), str(port)]
    if cfg['lan']:
        cmd += ['--lan', '--keep-awake']
    if cfg['data']:
        cmd += ['--data', os.path.abspath(cfg['data'])]
    if mode == 'trial':
        cmd += ['--demo']  # 試用版：全新的資料夾建立假資料（正式版只建一個系統管理員）

    firewall = None
    if mode == 'trial':
        print('行政管理系統（給同事試用）')
        print('第一次啟動約需 10 秒。')
        firewall = ensure_firewall(port)  # 要在伺服器開始接連線之前（不然 Windows 會先跳出防火牆視窗）
        if sys.platform == 'darwin':
            print('macOS 如果問「要讓 Python 接受連入的連線嗎？」請按「允許」，不然別人連不進來。')
    else:
        print(f'行政管理系統（後端模式）：{url}')
        print('第一次啟動（資料夾是空的）：只建一個系統管理員 admin，暫時密碼會顯示在下面（第一次登入要改）')
    print()

    proc = subprocess.Popen(cmd, cwd=ROOT)
    try:
        if mode == 'trial':
            subprocess.call([sys.executable, os.path.join(HERE, 'trial_setup.py'), str(port), os.path.abspath(cfg['data'])], cwd=ROOT)
            print()
            lan_info.show(port, firewall_ready=firewall)
            print('   連不進去：對方要和這台在同一個辦公室網路（訪客 Wi-Fi 通常不行）；這台電腦不能睡著或闔上。')
        else:
            for _ in range(60):  # 等伺服器開好再打開網頁
                if listening(port) or proc.poll() is not None:
                    break
                time.sleep(0.5)
        if proc.poll() is None:
            print()
            print('關閉：按 Ctrl + C，或直接關掉這個視窗')
            open_page(port)
        return proc.wait()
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
    sys.exit(main())
