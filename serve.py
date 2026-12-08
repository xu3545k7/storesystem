#!/usr/bin/env python3
"""
本機伺服器（瀏覽器原型 prototype.command 會用它）

和 python3 -m http.server 一樣，只是關閉瀏覽器快取：
改了程式之後，一般重新整理就會載入新版，不會卡在舊畫面。
用法：python3 serve.py [port]（預設 8080）
"""
import http.server
import sys


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        '.js': 'text/javascript',
        '.mjs': 'text/javascript',
        '.svg': 'image/svg+xml',
    }

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store, must-revalidate')
        self.send_header('Expires', '0')
        super().end_headers()


if __name__ == '__main__':
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
    http.server.ThreadingHTTPServer(('', port), NoCacheHandler).serve_forever()
