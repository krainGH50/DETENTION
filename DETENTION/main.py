#!/usr/bin/env python3
"""DETENTION: NO SCHOOLBACKS ON THE DESK

Entry point. Python starts the desktop window, owns the game state, the clock,
the teacher AI and the synthesised audio. The window itself renders the game
with HTML5 + CSS3 + JavaScript (Canvas) through pywebview.

If pywebview is not available (or fails to start), the game falls back to a
native tkinter renderer that uses exactly the same Python engine.

Usage:
    python main.py                 # normal window
    python main.py --fullscreen    # start fullscreen
    python main.py -f --night 2    # fullscreen, Night 2
    python main.py --tk            # force the tkinter fallback
    python main.py --web           # play in a browser at http://127.0.0.1:8000
    python main.py --web --host 0.0.0.0 --port 8080   # also on the local network
"""

from __future__ import annotations

import argparse
import os
import sys
import time
import traceback
import webbrowser

ROOT = os.path.dirname(os.path.abspath(__file__))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

from engine import GameEngine  # noqa: E402

APP_TITLE = "DETENTION: NO SCHOOLBACKS ON THE DESK"
WEB_ENTRY = os.path.join(ROOT, "web", "index.html")


def load_audio(enabled: bool):
    if not enabled:
        return None
    try:
        from audio import AudioEngine

        audio = AudioEngine(enabled=True)
        return audio if audio.ok else None
    except Exception:
        return None


DEBUG_BRIDGE = bool(os.environ.get("DETENTION_DEBUG"))


class Api:
    """Bridge exposed to JavaScript as window.pywebview.api"""

    def __init__(self, engine: GameEngine, fullscreen: bool = False):
        self.engine = engine
        self.window = None
        self.fullscreen = bool(fullscreen)
        self._frames = 0

    # ------------------------------------------------------------- lifecycle
    def attach(self, window):
        self.window = window

    def init(self):
        return {
            "ok": True,
            "title": APP_TITLE,
            "fullscreen": self.fullscreen,
            "mode": "window" if self.window is not None else "web",
            "audio": bool(self.engine.audio and getattr(self.engine.audio, "ok", False)),
            "version": "1.0",
        }

    # ------------------------------------------------------------------ game
    def frame(self, payload=None):
        payload = payload or {}
        try:
            dt = float(payload.get("dt", 0.016))
        except (TypeError, ValueError):
            dt = 0.016
        keys = payload.get("keys") or {}
        presses = payload.get("presses") or []
        if not isinstance(keys, dict):
            keys = {}
        if not isinstance(presses, list):
            presses = []
        if DEBUG_BRIDGE and self._frames < 5:
            self._frames += 1
            print("[DETENTION] frame %d dt=%.3f keys=%s" % (self._frames, dt, keys), flush=True)
        return self.engine.advance(dt, keys, [str(p) for p in presses])

    def get_state(self):
        return self.engine.state()

    def start(self, night=1):
        try:
            night = int(night)
        except (TypeError, ValueError):
            night = 1
        return self.engine.start(night)

    def retry(self):
        return self.engine.retry()

    def next_night(self):
        return self.engine.next_night()

    def menu(self):
        return self.engine.menu()

    # ------------------------------------------------------------ fullscreen
    def toggle_fullscreen(self):
        return self.set_fullscreen(not self.fullscreen)

    def set_fullscreen(self, value):
        self.fullscreen = bool(value)
        if self.window is not None:
            try:
                self.window.toggle_fullscreen()
            except Exception:
                try:
                    if self.fullscreen:
                        self.window.maximize()
                    else:
                        self.window.restore()
                except Exception:
                    pass
        return self.fullscreen

    def is_fullscreen(self):
        return self.fullscreen

    def quit(self):
        if self.window is not None:
            try:
                self.window.destroy()
            except Exception:
                pass
        return True


# ---------------------------------------------------------------- pywebview


def screen_size():
    """Usable screen size, so the window fits small laptops."""
    try:
        import ctypes

        user32 = ctypes.windll.user32
        return int(user32.GetSystemMetrics(0)), int(user32.GetSystemMetrics(1))
    except Exception:
        try:
            import tkinter as tk

            root = tk.Tk()
            root.withdraw()
            size = (root.winfo_screenwidth(), root.winfo_screenheight())
            root.destroy()
            return size
        except Exception:
            return 1280, 800


def run_web(engine: GameEngine, api: Api, fullscreen: bool) -> bool:
    """Try to start the rich HTML/CSS/JS window. Return False if it fails."""
    try:
        import webview
    except Exception as exc:
        print("[DETENTION] pywebview indisponivel (%s). A usar tkinter." % exc)
        return False

    if not os.path.isfile(WEB_ENTRY):
        print("[DETENTION] Ficheiro web em falta: %s" % WEB_ENTRY)
        return False

    sw, sh = screen_size()
    win_w = max(940, min(1280, sw - 120))
    win_h = max(600, min(800, sh - 170))

    httpd = None
    try:
        from server import GameHTTPServer

        httpd = GameHTTPServer(api, os.path.join(ROOT, "web"))
        url = httpd.start()
        if DEBUG_BRIDGE:
            print("[DETENTION] UI em %s" % url, flush=True)
        window = webview.create_window(
            APP_TITLE,
            url=url,
            width=win_w,
            height=win_h,
            min_size=(880, 560),
            fullscreen=fullscreen,
            background_color="#04060a",
            text_select=False,
            confirm_close=False,
        )
        api.attach(window)

        webview.start(debug=False)
        return True
    except Exception as exc:
        print("[DETENTION] pywebview falhou (%s). A usar tkinter." % exc)
        if DEBUG_BRIDGE:
            traceback.print_exc()
        return False
    finally:
        if httpd is not None:
            httpd.stop()


def run_web_server(engine: GameEngine, api: Api, host: str, port: int, open_browser: bool = False) -> bool:
    """Serve the game over HTTP so any browser can play it."""
    try:
        from server import GameHTTPServer

        httpd = GameHTTPServer(api, os.path.join(ROOT, "web"), host=host, port=port)
    except OSError as exc:
        print("[DETENTION] Nao consegui abrir a porta %d (%s)." % (port, exc))
        return False

    url = httpd.start()
    print("[DETENTION] Jogo no navegador: %s" % url, flush=True)
    if open_browser:
        try:
            webbrowser.open(url)
        except Exception:
            pass
    if host not in ("127.0.0.1", "localhost"):
        print("[DETENTION] Na rede local abre o IP deste computador na porta %d." % httpd.port, flush=True)
    print("[DETENTION] CTRL+C para parar o servidor.", flush=True)
    try:
        while True:
            time.sleep(0.5)
    except KeyboardInterrupt:
        print("\n[DETENTION] Servidor parado.", flush=True)
    finally:
        httpd.stop()
    return True


def run_tk(engine: GameEngine, fullscreen: bool) -> bool:
    try:
        import ui_tk

        ui_tk.run(engine, fullscreen=fullscreen)
        return True
    except Exception as exc:
        print("[DETENTION] Fallback tkinter falhou: %s" % exc)
        traceback.print_exc()
        return False


# ---------------------------------------------------------------------- main


def parse_args(argv=None):
    parser = argparse.ArgumentParser(
        prog="DETENTION",
        description="DETENTION: NO SCHOOLBACKS ON THE DESK - 3 noites de terror na escola.",
    )
    parser.add_argument("-f", "--fullscreen", action="store_true", help="abrir em ecra inteiro (F11 / ALT+ENTER para alternar)")
    parser.add_argument("--night", type=int, choices=(1, 2, 3), default=1, help="comecar numa noite especifica (1-3)")
    parser.add_argument("--tk", action="store_true", help="forcar o renderizador tkinter (sem pywebview)")
    parser.add_argument("--no-audio", action="store_true", help="sem som")
    parser.add_argument("--no-web", action="store_true", help="igual a --tk")
    parser.add_argument("--web", action="store_true", help="servir o jogo num site local, sem janela")
    parser.add_argument("--host", default="127.0.0.1", help="endereco do site local (0.0.0.0 para a rede local)")
    parser.add_argument("--port", type=int, default=8000, help="porta do site local (padrao 8000)")
    parser.add_argument("--open", action="store_true", help="abrir o navegador ao iniciar o site local")
    return parser.parse_args(argv)


def main(argv=None) -> int:
    args = parse_args(argv if argv is not None else sys.argv[1:])
    audio = load_audio(not args.no_audio)
    engine = GameEngine(audio=audio)
    api = Api(engine, fullscreen=bool(args.fullscreen))

    if args.web:
        ok = run_web_server(engine, api, args.host, args.port, open_browser=args.open)
        if audio is not None:
            audio.shutdown()
        return 0 if ok else 1

    force_tk = args.tk or args.no_web
    started = False
    if not force_tk:
        started = run_web(engine, api, args.fullscreen)
    if not started:
        started = run_tk(engine, args.fullscreen)

    if audio is not None:
        audio.shutdown()
    if not started:
        print("[DETENTION] Nao foi possivel abrir a janela. Verifica Python 3.10+ e as dependencias.")
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
