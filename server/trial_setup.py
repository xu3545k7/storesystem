"""
給同事試用：把測試帳號換成新的密碼（start-trial.command／start-trial.bat 會自動執行）

    python3 server/trial_setup.py 8092 server/trial-data
    python3 server/trial_setup.py 8092 server/trial-data --renew   # 已經換過了，再發一組新的暫時密碼（用清單上 admin 的密碼登入）

- 等伺服器開好，試著用 admin / 1234 登入：
  - 登得進去（第一次啟動，或按過「重置假資料」）→ 每個帳號換一組新密碼，存到「資料夾/試用帳號密碼.txt」
  - 登不進去 → 密碼早就換過了，什麼都不改，只告訴你密碼檔在哪
- 只連 127.0.0.1（這台電腦自己），不會對外送任何東西
"""
import json, os, secrets, sys, time, urllib.error, urllib.request

ARGS = [a for a in sys.argv[1:] if not a.startswith('--')]
RENEW = '--renew' in sys.argv
PORT = int(ARGS[0]) if len(ARGS) > 0 else 8092
DATA_DIR = os.path.abspath(ARGS[1]) if len(ARGS) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), 'trial-data')
BASE = f'http://127.0.0.1:{PORT}'
LIST_FILE = os.path.join(DATA_DIR, '試用帳號密碼.txt')
OLD = '1234'
TEMP_DAYS = 30  # 試用的暫時密碼幾天內要登入改掉
# 不用容易看錯的字（0/o、1/l/i）
LETTERS = 'abcdefghjkmnpqrstuvwxyz'
DIGITS = '23456789'


def new_password():
    """好唸、好打的 6 碼：4 個字母 + 2 個數字，例如 kmtq58"""
    return ''.join(secrets.choice(LETTERS) for _ in range(4)) + ''.join(secrets.choice(DIGITS) for _ in range(2))


class Client:
    def __init__(self):
        self.cookie = ''

    def call(self, method, path, body=None):
        data = json.dumps(body).encode('utf-8') if body is not None else None
        req = urllib.request.Request(BASE + '/api' + path, data=data, method=method)
        req.add_header('Origin', BASE)  # 伺服器會擋不是從本系統網頁送出的寫入
        if data is not None:
            req.add_header('Content-Type', 'application/json')
        if self.cookie:
            req.add_header('Cookie', self.cookie)
        try:
            with urllib.request.urlopen(req, timeout=60) as res:
                status, raw, headers = res.status, res.read(), res.headers
        except urllib.error.HTTPError as e:
            status, raw, headers = e.code, e.read(), e.headers
        cookie = headers.get('Set-Cookie')
        if cookie:
            self.cookie = cookie.split(';', 1)[0]
        try:
            return status, json.loads(raw.decode('utf-8') or 'null')
        except ValueError:
            return status, None


def wait_ready(seconds=90):
    """第一次啟動要建立假資料、把密碼雜湊，大約 5～10 秒"""
    end = time.time() + seconds
    while time.time() < end:
        try:
            Client().call('GET', '/auth/me')  # 沒登入會回 401：表示伺服器開好了
            return True
        except (urllib.error.URLError, ConnectionError, OSError):
            time.sleep(0.5)
    return False


def main():
    if not wait_ready():
        print('⚠ 伺服器一直沒開好，請看上面的訊息。')
        return 1
    c = Client()
    status, _ = c.call('POST', '/auth/login', {'account': 'admin', 'password': OLD})
    if status != 200 and RENEW and os.path.exists(LIST_FILE):
        # 再發一組：用清單上 admin 的密碼登入（admin 已經改成自己的密碼就登不進去，請在人員清單逐一重設）
        with open(LIST_FILE, encoding='utf-8') as f:
            rows0 = [line.rstrip('\n').split('\t') for line in f]
        pw0 = next((r[3] for r in rows0 if len(r) >= 4 and r[1] == 'admin'), '')
        if pw0:
            status, me = c.call('POST', '/auth/login', {'account': 'admin', 'password': pw0})
            # admin 也還是暫時密碼（還沒登入改過）：先隨便換一個，最後一樣會再發新的暫時密碼
            if status == 200 and ((me or {}).get('user') or {}).get('mustChangePassword'):
                c.call('PATCH', '/auth/me', {'password': new_password() + new_password()})
        if status != 200:
            print('⚠ 清單上 admin 的密碼登不進去（可能已經改成自己的了）。請用 admin 登入，在「👥 人員清單」按「重設密碼」逐一給暫時密碼。')
            return 1
    if status != 200:
        if os.path.exists(LIST_FILE):
            print(f'🔑 帳號密碼照舊，在：{LIST_FILE}')
        else:
            print('🔑 帳號密碼之前已經換過了（找不到密碼檔：請用自己設定的密碼登入）')
        return 0

    status, users = c.call('GET', '/users')
    if status != 200 or not isinstance(users, list):
        print('⚠ 讀不到帳號清單，密碼沒有換（admin 如果還是暫時密碼，要先登入改好）。請用 admin 登入，到「👥 人員清單」按「重設密碼」。')
        return 1
    people = [u for u in users if u.get('account') and not u.get('deleted')]
    # admin 自己放最後換（換了之後這個登入就會失效）
    people.sort(key=lambda u: u.get('account') == 'admin')
    rows, failed = [], []
    for u in people:
        pw = new_password()
        # 暫時密碼：第一次登入要改成自己的；30 天內沒登入就失效（到時候再雙擊 start-trial 不會重發，請在人員清單重設）
        s, out = c.call('PATCH', f'/users/{u["id"]}', {'password': pw, 'temporary': True, 'tempDays': TEMP_DAYS})
        if s == 200:
            rows.append((u.get('name', ''), u['account'], u.get('title') or u.get('role', ''), pw))
        else:
            failed.append(u['account'])

    lines = [
        '行政管理系統：試用帳號密碼',
        f'（{time.strftime("%Y-%m-%d %H:%M")} 產生；只有這台電腦的你看得到這個檔案）',
        '',
        f'這些都是暫時密碼：第一次登入會要求改成自己的密碼；{TEMP_DAYS} 天內沒登入就失效。改過之後，這份清單上的密碼就不能用了。',
        '',
        '姓名\t帳號\t職稱\t暫時密碼',
        *[f'{n}\t{a}\t{t}\t{p}' for n, a, t, p in rows],
        '',
        '‧ admin 是系統管理員，請自己留著用，不要給試用的人（可以「重置假資料」把全部清掉）',
        '‧ 其他帳號一人一個發給同事；忘記或過期了，在「👥 人員清單」按「重設密碼」再給一組暫時密碼',
        '‧ 按過「重置假資料」：密碼會變回 1234，關掉再雙擊 start-trial（Mac：.command；Windows：.bat）就會再換一組新的',
    ]
    if failed:
        lines.append(f'‧ ⚠ 這些帳號沒換成功，請手動改：{"、".join(failed)}')
    os.makedirs(DATA_DIR, mode=0o700, exist_ok=True)
    fd = os.open(LIST_FILE, os.O_WRONLY | os.O_CREAT | os.O_TRUNC | getattr(os, 'O_BINARY', 0), 0o600)
    with os.fdopen(fd, 'w', encoding='utf-8') as f:
        f.write('\n'.join(lines) + '\n')
    os.chmod(LIST_FILE, 0o600)
    print(f'🔑 已把測試帳號換成暫時密碼（原本的 1234 不能用了；第一次登入要改成自己的，{TEMP_DAYS} 天內有效）：')
    for n, a, t, p in rows:
        print(f'   {a:<8} {p}   {n}（{t}）')
    print(f'   這份清單也存在：{LIST_FILE}')
    if failed:
        print(f'   ⚠ 這些帳號沒換成功，請手動改：{"、".join(failed)}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
