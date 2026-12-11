"""
視窗輸出不能讓系統當掉：有些 Windows（防毒、遠端桌面、舊版主控台、chcp 65001）
寫字到視窗會丟 PermissionError(13) 或 OSError(22)。
寫不出去就不寫，改存到程式資料夾的「視窗訊息.txt」（暫時密碼、網址才不會不見）。

    import safe_console; safe_console.install()
"""
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FALLBACK = os.path.join(ROOT, '視窗訊息.txt')


class SafeStream:
    def __init__(self, stream):
        self._s = stream
        self._broken = False

    def _fallback(self, text):
        try:
            with open(FALLBACK, 'a', encoding='utf-8') as f:
                f.write(text)
        except OSError:
            pass

    def write(self, text):
        if not self._broken and self._s is not None:
            try:
                return self._s.write(text)
            except (OSError, ValueError):
                self._broken = True
                self._fallback('（視窗沒辦法顯示文字，之後的訊息都存在這裡）\n')
        self._fallback(text)
        return len(text)

    def flush(self):
        if not self._broken and self._s is not None:
            try:
                self._s.flush()
            except (OSError, ValueError):
                self._broken = True

    def reconfigure(self, **kw):
        try:
            self._s.reconfigure(**kw)
        except Exception:
            pass

    def __getattr__(self, name):
        return getattr(self._s, name)


def install():
    for name in ('stdout', 'stderr'):
        s = getattr(sys, name)
        if not isinstance(s, SafeStream):
            setattr(sys, name, SafeStream(s))
