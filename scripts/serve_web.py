#!/usr/bin/env python3
"""
web-demo 静态服务。

关键点：
1. 必须发 Cache-Control: no-store。
   Python 自带的 SimpleHTTPRequestHandler 只发 Last-Modified、不发任何缓存控制头，
   手机浏览器（尤其是飞书/微信内置 webview）会据此缓存 CSS/JS 且不回来校验，
   表现为「本地改了文件、手机刷新还是旧界面」。排查这类问题先看响应头。

2. 必须 gzip 压缩（2026-11-21 加）。
   走 cloudflared 隧道时裸传很慢：style.css 114KB 要 16 秒、bundle.js 243KB 要 16 秒，
   手机上首屏 CSS 还没下来就先渲染出无样式的纯文本骨架。
   gzip 后总体积从约 450KB 降到约 100KB。排查「打开是纯文本」先看这条。

用法：python3 scripts/serve_web.py [端口]
"""
import gzip
import http.server
import os
import socketserver
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEB_DIR = os.path.join(ROOT, "web-demo")
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8777

# 这些类型压得动，且都是首屏关键资源
COMPRESSIBLE = {
    ".html", ".css", ".js", ".mjs", ".json", ".svg", ".txt", ".webmanifest", ".map",
}
# 小于这个就别压了，HTTP 头开销不划算
MIN_SIZE = 2048


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=WEB_DIR, **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        self.send_header("Access-Control-Allow-Origin", "*")
        super().end_headers()

    def do_GET(self):
        # 只对静态文本资源做 gzip；图片/图标走原始流程
        path = self.translate_path(self.path)
        ext = os.path.splitext(path)[1].lower()
        accepts_gzip = "gzip" in self.headers.get("Accept-Encoding", "")

        if (
            accepts_gzip
            and ext in COMPRESSIBLE
            and os.path.isfile(path)
            and os.path.getsize(path) >= MIN_SIZE
        ):
            try:
                with open(path, "rb") as fh:
                    raw = fh.read()
                packed = gzip.compress(raw, compresslevel=6)
                self.send_response(200)
                self.send_header("Content-Type", self.guess_type(path))
                self.send_header("Content-Encoding", "gzip")
                self.send_header("Content-Length", str(len(packed)))
                self.send_header("Vary", "Accept-Encoding")
                self.end_headers()
                self.wfile.write(packed)
                return
            except (BrokenPipeError, ConnectionResetError):
                return
            except Exception:
                pass   # 压不了就走下面的原始流程

        return super().do_GET()

    def log_message(self, fmt, *args):
        pass   # 别刷屏


class ReusableTCPServer(socketserver.TCPServer):
    allow_reuse_address = True


if __name__ == "__main__":
    with ReusableTCPServer(("0.0.0.0", PORT), NoCacheHandler) as httpd:
        print("serving %s on 0.0.0.0:%d (no-store + gzip)" % (WEB_DIR, PORT), flush=True)
        httpd.serve_forever()
