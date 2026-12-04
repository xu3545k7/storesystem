"""
給同事試用：把測試帳號換成新的密碼（start-trial.command／start-trial.bat 會自動執行）

    python3 server/trial_setup.py 8092 server/trial-data

- 等伺服器開好，試著用 admin / 1234 登入：
  - 登得進去（第一次啟動，或按過「重置假資料」）→ 每個帳號換一組新密碼，存到「資料夾/試用帳號密碼.txt」
  - 登不進去 → 密碼早就換過了，什麼都不改，只告訴你密碼檔在哪
- 只連 127.0.0.1（這台電腦自己），不會對外送任何東西
"""
import json, os, secrets, sys, time, urllib.error, urllib.request

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8092
DATA_DIR = os.path.abspath(sys.argv[2]) if len(sys.argv) > 2 else os.path.join(os.path.dirname(os.path.abspath(__file__)), 'trial-data')
BASE = f'http://127.0.0.1:{PORT}'
LIST_FILE = os.path.join(DATA_DIR, '試用帳號密碼.txt')
OLD = '1234'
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
    if status != 200:
        if os.path.exists(LIST_FILE):
            print(f'🔑 帳號密碼照舊，在：{LIST_FILE}')
        else:
            print('🔑 帳號密碼之前已經換過了（找不到密碼檔：請用自己設定的密碼登入）')
        return 0

    status, users = c.call('GET', '/users')
    if status != 200 or not isinstance(users, list):
        print('⚠ 讀不到帳號清單，密碼沒有換，請手動到「👥 人員清單」改密碼。')
        return 1
    people = [u for u in users if u.get('account') and not u.get('deleted')]
    # admin 自己放最後換（換了之後這個登入就會失效）
    people.sort(key=lambda u: u.get('account') == 'admin')
    rows, failed = [], []
    for u in people:
        pw = new_password()
        s, out = c.call('PATCH', f'/users/{u["id"]}', {'password': pw})
        if s == 200:
            rows.append((u.get('name', ''), u['account'], u.get('title') or u.get('role', ''), pw))
        else:
            failed.append(u['account'])

    lines = [
        '行政管理系統：試用帳號密碼',
        f'（{time.strftime("%Y-%m-%d %H:%M")} 產生；只有這台電腦的你看得到這個檔案）',
        '',
        '姓名\t帳號\t職稱\t密碼',
        *[f'{n}\t{a}\t{t}\t{p}' for n, a, t, p in rows],
        '',
        '‧ admin 是系統管理員，請自己留著用，不要給試用的人（可以「重置假資料」把全部清掉）',
        '‧ 其他帳號一人一個發給同事；在「🗺️ 組織圖」點人名可以改名字、改密碼',
        '‧ 按過「重置假資料」：密碼會變回 1234，關掉再雙擊 start-trial（Mac：.command；Windows：.bat）就會再換一組新的',
    ]
    if failed:
        lines.append(f'‧ ⚠ 這些帳號沒換成功，請手動改：{"、".join(failed)}')
    os.makedirs(DATA_DIR, mode=0o700, exist_ok=True)
    fd = os.open(LIST_FILE, os.O_WRONLY | os.O_CREAT | os.O_TRUNC | getattr(os, 'O_BINARY', 0), 0o600)
    with os.fdopen(fd, 'w', encoding='utf-8') as f:
        f.write('\n'.join(lines) + '\n')
    os.chmod(LIST_FILE, 0o600)
    print('🔑 已把測試帳號換成新的密碼（原本的 1234 不能用了）：')
    for n, a, t, p in rows:
        print(f'   {a:<8} {p}   {n}（{t}）')
    print(f'   這份清單也存在：{LIST_FILE}')
    if failed:
        print(f'   ⚠ 這些帳號沒換成功，請手動改：{"、".join(failed)}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
