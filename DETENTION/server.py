"""Local HTTP server: serves the web UI and a JSON API for the Python engine.

The desktop window loads http://127.0.0.1:<port>/ and talks to Python with
fetch(). This keeps a single source of truth (the Python engine) while the
HTML/CSS/JS layer only draws and sends input.
"""

from __future__ import annotations

import json
import mimetypes
import os
import posixpath
import threading
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


class GameHTTPServer:
    def __init__(self, api, web_root: str, host: str = "127.0.0.1", port: int = 0):
        self.api = api
        self.web_root = os.path.abspath(web_root)
        self.host = host
        self.httpd = ThreadingHTTPServer((host, int(port)), self._handler_class())
        self.httpd.daemon_threads = True
        self.port = self.httpd.server_address[1]
        self.url = "http://%s:%d/" % (host, self.port)
        self._thread = None

    # ------------------------------------------------------------------ life
    def start(self):
        self._thread = threading.Thread(target=self.httpd.serve_forever, name="detention-http", daemon=True)
        self._thread.start()
        return self.url

    def stop(self):
        try:
            self.httpd.shutdown()
        except Exception:
            pass
        try:
            self.httpd.server_close()
        except Exception:
            pass

    # -------------------------------------------------------------- handlers
    def _handler_class(self):
        outer = self

        class Handler(BaseHTTPRequestHandler):
            server_version = "DETENTION/1.0"
            protocol_version = "HTTP/1.1"

            def log_message(self, fmt, *args):  # keep the console clean
                return

            def do_GET(self):
                path = urllib.parse.urlparse(self.path).path
                if path in ("/", "/index.html"):
                    return outer._send_static(self, "/index.html")
                if path.startswith("/api/"):
                    return outer._handle_api(self, path, {})
                return outer._send_static(self, path)

            def do_OPTIONS(self):
                self.send_response(204)
                self.send_header("Access-Control-Allow-Origin", "*")
                self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
                self.send_header("Access-Control-Allow-Headers", "Content-Type")
                self.send_header("Content-Length", "0")
                self.end_headers()

            def do_POST(self):
                path = urllib.parse.urlparse(self.path).path
                try:
                    size = int(self.headers.get("Content-Length") or 0)
                except (TypeError, ValueError):
                    size = 0
                raw = self.rfile.read(size) if size > 0 else b""
                try:
                    body = json.loads(raw.decode("utf-8")) if raw else {}
                except Exception:
                    body = {}
                if not isinstance(body, dict):
                    body = {}
                return outer._handle_api(self, path, body)

        return Handler

    def _handle_api(self, handler, path, body):
        route = path.replace("/api/", "", 1).strip("/")
        try:
            if route == "init":
                data = self.api.init()
            elif route == "frame":
                data = self.api.frame(body)
            elif route == "state":
                data = self.api.get_state()
            elif route == "start":
                data = self.api.start(body.get("night", 1))
            elif route == "retry":
                data = self.api.retry()
            elif route == "next":
                data = self.api.next_night()
            elif route == "menu":
                data = self.api.menu()
            elif route == "fullscreen":
                value = body.get("value")
                browser = getattr(self.api, "window", None) is None
                if value is None:
                    data = {"fullscreen": bool(self.api.toggle_fullscreen()), "browser": browser}
                else:
                    data = {"fullscreen": bool(self.api.set_fullscreen(bool(value))), "browser": browser}
            elif route == "quit":
                self._send_json(handler, {"ok": True}, 200)
                try:
                    self.api.quit()
                except Exception:
                    pass
                return
            else:
                return self._send_json(handler, {"ok": False, "error": "unknown route"}, 404)
        except Exception as exc:  # never let the UI hang on a bad request
            return self._send_json(handler, {"ok": False, "error": str(exc)}, 500)
        return self._send_json(handler, data, 200)

    # ----------------------------------------------------------------- output
    def _send_json(self, handler, payload, status=200):
        try:
            blob = json.dumps(payload).encode("utf-8")
        except Exception:
            blob = b'{"ok": false}'
        try:
            handler.send_response(status)
            handler.send_header("Content-Type", "application/json; charset=utf-8")
            handler.send_header("Content-Length", str(len(blob)))
            handler.send_header("Cache-Control", "no-store")
            handler.send_header("Access-Control-Allow-Origin", "*")
            handler.end_headers()
            handler.wfile.write(blob)
        except Exception:
            pass

    def _send_static(self, handler, path):
        rel = urllib.parse.unquote(path).lstrip("/")
        if not rel or rel.endswith("/"):
            rel = "index.html"
        full = os.path.abspath(os.path.join(self.web_root, rel))
        if not (full == self.web_root or full.startswith(self.web_root + os.sep)):
            return self._send_error(handler, 403)
        if not os.path.isfile(full):
            return self._send_error(handler, 404)

        ctype = mimetypes.guess_type(full)[0] or "application/octet-stream"
        if ctype.startswith("text/") or ctype in ("application/javascript", "application/json"):
            ctype += "; charset=utf-8"
        try:
            with open(full, "rb") as fh:
                data = fh.read()
        except Exception:
            return self._send_error(handler, 500)

        try:
            handler.send_response(200)
            handler.send_header("Content-Type", ctype)
            handler.send_header("Content-Length", str(len(data)))
            handler.send_header("Cache-Control", "no-store")
            handler.end_headers()
            handler.wfile.write(data)
        except Exception:
            pass

    def _send_error(self, handler, status):
        text = {403: "forbidden", 404: "not found", 500: "server error"}.get(status, "error")
        body = text.encode("utf-8")
        try:
            handler.send_response(status)
            handler.send_header("Content-Type", "text/plain; charset=utf-8")
            handler.send_header("Content-Length", str(len(body)))
            handler.end_headers()
            handler.wfile.write(body)
        except Exception:
            pass
