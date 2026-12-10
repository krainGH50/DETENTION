"""Safe tkinter fallback renderer.

Used when pywebview (or its WebView runtime) is not available. It draws the same
game state produced by `engine.GameEngine` with native canvas primitives, so the
game keeps working without HTML.
"""

from __future__ import annotations

import math
import random
import time

from engine import NIGHTS, clock_string

BG = "#05070a"
WALL = "#121a16"
WALL_DARK = "#0a110e"
FLOOR = "#0d0f10"
CHALK = "#d9e4dc"
INK = "#e7eee9"
RED = "#c22b2b"

VERBS = [
    "GO - WENT - GONE",
    "SEE - SAW - SEEN",
    "BREAK - BROKE - BROKEN",
    "FORGET - FORGOT - FORGOTTEN",
    "HIDE - HID - HIDDEN",
    "BEGIN - BEGAN - BEGUN",
    "BITE - BIT - BITTEN",
    "FREEZE - FROZE - FROZEN",
    "FALL - FELL - FALLEN",
    "TEAR - TORE - TORN",
    "STEAL - STOLE - STOLEN",
    "SHAKE - SHOOK - SHAKEN",
]


ROOMS = {
    1: {
        "wall": "#121a16",
        "floor": ("#161d17", "#0b100c"),
        "board": "#0d2318",
        "rim": "#3a2b1c",
        "door": "SALA 6",
        "window": "#0a1520",
        "lamp": "#d8e4cf",
        "title": "UNIT 6 - IRREGULAR VERBS",
    },
    2: {
        "wall": "#151e28",
        "floor": ("#141c24", "#070c11"),
        "board": "#b7c2c6",
        "rim": "#465259",
        "door": "LAB 2",
        "window": "#0a131c",
        "lamp": "#cfe4f0",
        "title": "AULA 07 - ESTRUTURAS DE DADOS",
    },
    3: {
        "wall": "#231d17",
        "floor": ("#181410", "#0a0807"),
        "board": "#0b160f",
        "rim": "#2d2318",
        "door": "SALA 12",
        "window": "#08121e",
        "lamp": "#e8cf9a",
        "title": "AVALIACAO - REDES DE COMUNICACAO",
    },
}


def _mix(c1, c2, k):
    a = int(c1[1:3], 16), int(c1[3:5], 16), int(c1[5:7], 16)
    b = int(c2[1:3], 16), int(c2[3:5], 16), int(c2[5:7], 16)
    return "#%02x%02x%02x" % (
        int(a[0] + (b[0] - a[0]) * k),
        int(a[1] + (b[1] - a[1]) * k),
        int(a[2] + (b[2] - a[2]) * k),
    )


class TkGame:
    def __init__(self, root, engine):
        import tkinter as tk

        self.tk = tk
        self.root = root
        self.engine = engine
        self.keys = {"hide": False, "study": False, "left": False, "right": False}
        self.presses = []
        self.last = time.monotonic()
        self.screen = "menu"
        self.selected_night = engine.night
        self.static_pixels = []
        self.buttons = []

        root.title("DETENTION: NO SCHOOLBACKS ON THE DESK")
        root.configure(bg=BG)
        self.canvas = tk.Canvas(root, bg=BG, highlightthickness=0, bd=0)
        self.canvas.pack(fill="both", expand=True)
        self.font = "Consolas"
        self.canvas.focus_set()
        self.canvas.bind("<Button-1>", self.on_click)
        root.bind("<KeyPress>", self.on_key)
        root.bind("<KeyRelease>", self.on_release)
        root.protocol("WM_DELETE_WINDOW", self.close)
        self.render()

    # ------------------------------------------------------------------ input
    def on_key(self, event):
        key = event.keysym
        low = key.lower()
        if low == "f11" or (event.state & 0x20000 and low == "return") or (event.state & 0x8 and low == "return"):
            self.toggle_fullscreen()
            return "break"
        if self.screen == "menu":
            if low == "return" or low == "kp_enter":
                self.begin(self.selected_night)
            elif key in ("1", "2", "3"):
                self.selected_night = int(key)
            return "break"
        if self.screen in ("gameover", "nightwin", "victory"):
            if low == "return":
                self.begin(self.engine.night if self.screen == "gameover" else min(3, self.engine.night + 1))
            elif low == "escape":
                self.to_menu()
            return "break"
        if self.screen == "jumpscare":
            return "break"
        if low == "escape":
            self.to_menu()
        elif low == "space":
            self.keys["hide"] = True
            self.presses.append("space")
        elif low in ("shift_l", "shift_r"):
            self.keys["study"] = True
        elif low in ("a", "left"):
            self.keys["left"] = True
        elif low in ("d", "right"):
            self.keys["right"] = True
        return "break"

    def on_release(self, event):
        low = event.keysym.lower()
        if low == "space":
            self.keys["hide"] = False
        elif low in ("shift_l", "shift_r"):
            self.keys["study"] = False
        elif low in ("a", "left"):
            self.keys["left"] = False
        elif low in ("d", "right"):
            self.keys["right"] = False

    def on_click(self, event):
        for (x0, y0, x1, y1, action) in self.buttons:
            if x0 <= event.x <= x1 and y0 <= event.y <= y1:
                action()
                return

    def toggle_fullscreen(self):
        try:
            self.root.attributes("-fullscreen", not self.root.attributes("-fullscreen"))
        except Exception:
            pass

    def close(self):
        try:
            self.root.destroy()
        except Exception:
            pass

    # ------------------------------------------------------------------- flow
    def begin(self, night):
        if self.engine.phase == "jumpscare":
            return
        audio = self.engine.audio
        self.engine.start(max(1, min(3, night)))
        self.screen = "game"
        self.show_clock = clock_string(0.0)
        if audio is not None:
            audio.play("bell", 0.8)

    def to_menu(self):
        self.engine.menu()
        self.screen = "menu"
        self.selected_night = 1

    def render(self):
        try:
            self.update()
            self.draw()
        except Exception:
            pass
        self.root.after(16, self.render)

    def update(self):
        now = time.monotonic()
        dt = min(0.1, now - self.last)
        self.last = now
        st = self.engine.advance(dt, self.keys, self.presses)
        self.presses = []
        if st["phase"] == "jumpscare":
            self.screen = "jumpscare"
        elif st["phase"] in ("gameover", "nightwin", "victory", "menu"):
            self.screen = st["phase"] if st["phase"] != "menu" else "menu"
        elif st["phase"] == "playing":
            self.screen = "game"
        self.st = st

    # ------------------------------------------------------------------ draw
    def draw(self):
        c = self.canvas
        c.delete("all")
        self.buttons = []
        cw = max(640, c.winfo_width())
        ch = max(420, c.winfo_height())
        self.cw, self.ch = cw, ch

        if self.screen == "menu":
            self.draw_menu(cw, ch)
            return

        self.draw_room(cw, ch)
        self.draw_teacher(cw, ch)
        self.draw_player_desk(cw, ch)
        self.draw_hud(cw, ch)

        if self.screen == "jumpscare":
            self.draw_jumpscare(cw, ch)
        elif self.screen in ("nightwin", "gameover", "victory"):
            self.draw_end(cw, ch)

    # helpers ---------------------------------------------------------------
    def sx(self, v):
        return v * self.cw / 1600.0

    def sy(self, v):
        return v * self.ch / 900.0

    def rect(self, x0, y0, x1, y1, **kw):
        return self.canvas.create_rectangle(self.sx(x0), self.sy(y0), self.sx(x1), self.sy(y1), **kw)

    def text(self, x, y, txt, size=16, fill=CHALK, anchor="nw", font=None, **kw):
        px = max(7, int(size * math.sqrt(self.cw * self.ch) / 900.0))
        return self.canvas.create_text(
            self.sx(x), self.sy(y), text=txt, fill=fill, anchor=anchor,
            font=(font or self.font, px), **kw
        )

    def draw_menu(self, cw, ch):
        c = self.canvas
        c.create_rectangle(0, 0, cw, ch, fill="#04070b", outline="")
        # flickering fluorescent tube
        flick = 1.0 if random.random() > 0.1 else random.uniform(0.3, 0.8)
        c.create_polygon(
            self.sx(60), 0, self.sx(360), 0, self.sx(520), self.sy(560), self.sx(0), self.sy(560),
            fill="#101a16", outline=""
        )
        c.create_rectangle(self.sx(200), self.sy(40), self.sx(700), self.sy(62), fill="#cfd8c8", outline="")

        self.text(70, 64, "DETENTION", size=38, fill="#e3ece2")
        self.text(72, 108, "NO SCHOOLBACKS ON THE DESK", size=14, fill="#8b9a8d")
        self.text(70, 150, "GUIA DE COMO JOGAR", size=18, fill="#c7b273")

        lines = [
            "Sobrevive das 12:00 AM as 6:00 AM. Uma noite = 3 professores, 3 regras.",
            "",
            "NOITE 1 - INGLES: a mochila sobe sozinha para a mesa. Mantem ESPACO para a esconder",
            "  e SHIFT para baixar a cabeca e estudar. A / D olham para os lados.",
            "NOITE 2 - PROGRAMACAO: tens a janela da IA aberta. ESPACO esconde-a quando ele olha.",
            "NOITE 3 - REDES: questionario no quadro. ESPACO copia do colega, mas so quando ele",
            "  esta de costas. Se te apanhar a copiar, vais pela janela.",
            "",
            "F11 / ALT+ENTER: ecra inteiro     ESC: voltar ao menu     ENTER: comecar a aula",
        ]
        y = 184
        for line in lines:
            fill = "#9fb0a2" if line.strip() else BG
            self.text(74, y, line, size=11, fill=fill)
            y += 16

        y += 10
        self.text(74, y, "ESCOLHE A NOITE", size=14, fill="#c7b273")
        y += 26
        x = 74
        for n in NIGHTS:
            w = 250
            unlocked = n["n"] <= getattr(self.engine, "unlocked", 1) or self.screen == "menu"
            sel = n["n"] == self.selected_night
            box = self.rect(x, y, x + w - 16, y + 78, fill="#0d1512" if not sel else "#17251d",
                            outline="#3d5a45" if not sel else "#c7b273", width=2)
            self.text(x + 14, y + 12, "NOITE %d" % n["n"], size=12, fill="#e3ece2")
            self.text(x + 14, y + 34, n["subtitle"], size=9, fill="#8b9a8d")
            self.text(x + 14, y + 54, "ENTER para jogar" if sel else "clica para escolher", size=8, fill="#6d7d70")
            self.buttons.append((self.sx(x), self.sy(y), self.sx(x + w - 16), self.sy(y + 78),
                                 (lambda k=n["n"]: self.select(k))))
            x += w

        btn = self.rect(74, y + 100, 74 + 420, y + 156, fill="#1c3325", outline="#7fbf8c", width=3)
        self.text(74 + 210, y + 128, "COMEÇAR AULA", size=22, fill="#e9f3e7", anchor="center")
        self.buttons.append((self.sx(74), self.sy(y + 100), self.sx(494), self.sy(y + 156),
                             (lambda: self.begin(self.selected_night))))
        # dark figure with glowing eyes, like the web menu scene
        flick2 = 1.0 if random.random() > 0.06 else random.uniform(0.4, 0.8)
        cx = self.sx(1230)
        head_r = self.sx(64)
        head_y = self.sy(300)
        c.create_polygon(cx - 96, self.sy(820), cx - 44, head_y + head_r * 1.4,
                         cx + 44, head_y + head_r * 1.4, cx + 96, self.sy(820),
                         fill="#0a0d0b", outline="")
        c.create_oval(cx - head_r, head_y - head_r, cx + head_r, head_y + head_r,
                      fill="#141a17", outline="#20281f", width=2)
        eye = 5 + 9 * flick2
        for side in (-1, 1):
            ex = cx + side * head_r * 0.42
            c.create_oval(ex - eye, head_y - eye, ex + eye, head_y + eye,
                          fill="#d24a3a", outline="")

        self.text(74, y + 174, "ou prime ENTER", size=11, fill="#6d7d70")
        self.text(1520, 860, "tkinter fallback", size=10, fill="#39463c", anchor="se")

    def select(self, night):
        self.selected_night = night

    def draw_room(self, cw, ch):
        c = self.canvas
        st = self.st
        flick = st["flicker"]
        pal = ROOMS.get(st["night"], ROOMS[1])
        # wall and floor, different for each room
        c.create_rectangle(0, 0, cw, self.sy(560), fill=pal["wall"], outline="")
        for i in range(6):
            col = _mix(pal["floor"][0], pal["floor"][1], i / 5.0)
            c.create_rectangle(0, self.sy(560 + i * 56), cw, self.sy(560 + (i + 1) * 56), fill=col, outline="")

        # blackboard / whiteboard
        self.rect(420, 120, 1180, 430, fill=pal["rim"], outline=pal["rim"], width=9)
        self.rect(430, 130, 1170, 420, fill=pal["board"], outline="")
        bt = self.st["nightTitle"]
        self.text(800, 146, pal["title"], size=16,
                  fill="#1d3a4d" if st["night"] == 2 else "#e3ece2", anchor="center")
        for i, verb in enumerate(VERBS):
            x = 560 if i % 2 == 0 else 1010
            y = 190 + (i // 2) * 32
            self.text(x, y, verb, size=11, fill="#b9cabd")
        self.text(800, 396, "NO BAGS ON THE DESK   ·   I CAN HEAR YOU   ·   STAY - STAYED - STAYED FOREVER",
                  size=11, fill="#8e5a4a", anchor="center")

        # door
        self.rect(70, 220, 250, 545, fill="#0a0f0c", outline="#2c3a30", width=4)
        self.rect(86, 236, 236, 530, fill="#0c130f", outline="#1d2820")
        self.text(160, 275, pal["door"], size=11, fill="#5c6c5e", anchor="center")

        # window with night sky
        self.rect(1240, 150, 1540, 425, fill="#0a1218", outline="#2c3a30", width=5)
        self.rect(1252, 162, 1528, 413, fill=pal["window"], outline="")
        self.canvas.create_oval(self.sx(1380), self.sy(190), self.sx(1440), self.sy(250),
                                fill="#cfd8c8", outline="")
        c.create_line(self.sx(1392), self.sy(162), self.sx(1392), self.sy(413), fill="#26333c", width=3)
        c.create_line(self.sx(1252), self.sy(288), self.sx(1528), self.sy(288), fill="#26333c", width=3)

        # ceiling lights
        for lx in (300, 800, 1250):
            base = pal["lamp"] if flick > 0.8 else "#6c7a6c"
            self.rect(lx - 130, 30, lx + 130, 56, fill=base, outline="")
            c.create_polygon(
                self.sx(lx - 130), self.sy(56), self.sx(lx + 130), self.sy(56),
                self.sx(lx + 260), self.sy(520), self.sx(lx - 260), self.sy(520),
                fill="#1b2a22", outline="", stipple="gray75"
            )

        # desks
        for row in range(3):
            for col in range(4):
                x = 380 + col * 230 - row * 40
                y = 470 + row * 52
                self.rect(x, y, x + 190, y + 26, fill="#1b1712", outline="#2c241c")
                self.rect(x + 18, y + 26, x + 24, y + 96, fill="#14100c", outline="")
                self.rect(x + 166, y + 26, x + 172, y + 96, fill="#14100c", outline="")

        # teacher's board messages (night 3 network quiz)
        if self.st["night"] == 3:
            self.text(800, 300, "REDES: TCP / UDP / IP / DNS / MAC / OSI", size=12, fill="#b9cabd", anchor="center")
            self.text(800, 330, "1. Porta do HTTPS?   2. Camada do IP?", size=11, fill="#9fb0a2", anchor="center")

    def draw_teacher(self, cw, ch):
        t = self.st["teacher"]
        if not t["visible"]:
            return
        c = self.canvas
        x = self.sx(360 + t["x"] * 800)
        scale = 0.55 + 0.75 * t["x"]
        base_y = self.sy(560 + t["x"] * 40)
        h = 300 * scale * self.ch / 900.0
        w = 78 * scale * self.cw / 1600.0
        left = x - w / 2
        look = self.st["look"]

        # each night has a different teacher
        night = self.st["night"]
        if night == 2:
            body, skin, spread, hunch = "#1b2431", "#b09a80", 1.42, 0.0
        elif night == 3:
            body, skin, spread, hunch = "#302d25", "#b3a68c", 1.16, 14.0
        else:
            body, skin, spread, hunch = "#0a0d0c", "#a89d88", 1.0, 0.0

        # body
        c.create_polygon(
            left - 14 * spread, base_y, left + 6, base_y - h,
            x + w / 2 + 6, base_y - h, left + w + 14 * spread, base_y,
            fill=body, outline=""
        )
        # head
        head_y = base_y - h - 34 * scale * self.ch / 900.0
        head_r = 30 * scale * self.cw / 1600.0
        head_y += hunch * 0.4 * scale * self.ch / 900.0
        c.create_oval(x - head_r + look * 4, head_y - head_r, x + head_r + look * 4, head_y + head_r,
                      fill=skin if t["facing"] > 0.4 else body, outline="#20281f", width=2)
        if night == 2 and t["facing"] > 0.4:
            for side in (-1, 1):
                c.create_rectangle(
                    x + side * head_r * 0.44 - head_r * 0.3, head_y - head_r * 0.16,
                    x + side * head_r * 0.44 + head_r * 0.3, head_y + head_r * 0.2,
                    outline="#9fd0e6", width=2
                )
        if night == 3 and t["facing"] > 0.4:
            c.create_rectangle(x - head_r * 0.4, head_y + head_r * 0.1,
                               x + head_r * 0.4, head_y + head_r * 0.32,
                               fill="#6a6252", outline="")
        if t["facing"] > 0.4:
            eye = 3 + t["eyes"] * 7
            for side in (-1, 1):
                c.create_oval(
                    x + side * head_r * 0.42 - eye, head_y - eye * 0.6,
                    x + side * head_r * 0.42 + eye, head_y + eye * 0.6,
                    fill="#e8e2c8" if t["eyes"] < 0.4 else "#d24a3a", outline=""
                )

    def draw_player_desk(self, cw, ch):
        c = self.canvas
        st = self.st
        # desk top
        self.rect(300, 660, 1300, 700, fill="#241b13", outline="#3a2b1c", width=4)
        self.rect(300, 700, 1300, 900, fill="#120f0b", outline="")
        # notebook
        self.rect(560, 690, 1010, 812, fill="#d8d3c2", outline="#8d8877")
        for i in range(5):
            c.create_line(self.sx(580), self.sy(712 + i * 20), self.sx(990), self.sy(712 + i * 20), fill="#a7a291")
        self.text(600, 706, "UNIT 6 - IRREGULAR VERBS", size=10, fill="#4a4638")
        self.text(600, 750, "I have hidden my bag.   She has seen everything.", size=9, fill="#5b5748")

        if st["night"] == 1:
            bag = st["player"]["bag"]
            if bag > 0.02:
                bh = 120 * bag
                self.rect(1020, 700 - bh, 1240, 730 - bh, fill="#1f2a3a", outline="#43536b", width=3)
                self.text(1130, 690 - bh, "MOCHILA", size=11, fill="#9fb0a2", anchor="center")
                if bag > 0.6:
                    self.text(1130, 660 - bh, "ON THE DESK!", size=12, fill=RED, anchor="center")
        elif st["night"] == 2:
            # monitor
            self.rect(1050, 560, 1270, 730, fill="#0a1014", outline="#28343a", width=4)
            open_ai = st["player"]["aiOpen"]
            if open_ai:
                self.rect(1062, 572, 1258, 700, fill="#1f2b3a", outline="")
                self.text(1160, 588, "CHAT IA - HELP ME", size=11, fill="#8fd6ff", anchor="center")
                self.text(1160, 620, "> write my homework", size=9, fill="#bcd6e6")
            else:
                self.rect(1062, 572, 1258, 700, fill="#0c1420", outline="")
                self.text(1160, 588, "main.c  -  production", size=11, fill="#79c39b", anchor="center")
                self.text(1160, 620, "int main(void) { return 0; }", size=9, fill="#8fb6a1")
        else:
            # colleague desk, shaking
            shift = math.sin(time.monotonic() * 14) * 2
            self.rect(120, 640 + shift, 320, 690 + shift, fill="#241b13", outline="#3a2b1c", width=3)
            self.rect(160, 600 + shift, 290, 646 + shift, fill="#2a1f16", outline="#3a2b1c")
            self.text(210, 560 + shift, "COLEGA", size=10, fill="#8b9a8d", anchor="center")

        # looking counter: arrows
        hint = st.get("prompt", "")
        if hint:
            self.text(800, 836, hint, size=13, fill="#8b9a8d", anchor="center")

    def draw_hud(self, cw, ch):
        st = self.st
        c = self.canvas
        self.text(70, 26, "NOITE %d" % st["night"], size=20, fill="#e3ece2")
        self.text(70, 56, st["nightTitle"], size=11, fill="#8b9a8d")
        self.text(70, 74, "%s - %s" % (st.get("teacherName", ""), st.get("room", "")),
                  size=9, fill="#7a7a52")
        self.text(800, 30, st["clock"], size=30, fill="#e3ece2", anchor="center")
        self.text(1530, 30, "F11 ecra inteiro", size=10, fill="#4f5d51", anchor="ne")

        # danger bar
        self.rect(60, 96, 560, 112, fill="#0d1512", outline="#2c3a30")
        self.rect(60, 96, 60 + 500 * st["danger"], 112, fill="#7c2b26" if st["danger"] > 0.55 else "#4e6b4f", outline="")
        self.text(60, 118, "PERIGO", size=10, fill="#8b9a8d")
        # stamina
        if st["night"] == 1:
            self.rect(60, 138, 360, 152, fill="#0d1512", outline="#2c3a30")
            self.rect(60, 138, 60 + 300 * st["player"]["stamina"], 152, fill="#8a8f5a", outline="")
            self.text(60, 158, "CONCENTRACAO", size=10, fill="#8b9a8d")
        # clock line
        self.rect(60, 62, 60 + 300 * st["progress"], 68, fill="#3d5a45", outline="")

        msg = st.get("message", "")
        if msg:
            self.text(800, 800, msg, size=14, fill="#c9b58a", anchor="center")
        teacher = st["teacher"]
        if teacher["visible"] and teacher["state"] in ("loom", "monitor", "behind", "scan"):
            self.text(1530, 70, "ELA/ELE ESTA A OLHAR", size=11, fill=RED, anchor="ne")

    def draw_jumpscare(self, cw, ch):
        st = self.st
        c = self.canvas
        js = st["jumpscare"]
        t = js["t"]
        c.create_rectangle(0, 0, cw, ch, fill="#120404", outline="")
        # huge face growing
        scale = 0.6 + 1.5 * t
        radius = 160 * scale * self.cw / 1600.0
        cx = cw / 2 + math.sin(t * 60) * 12
        cy = ch / 2 - 20
        c.create_oval(cx - radius, cy - radius * 1.25, cx + radius, cy + radius * 1.25,
                      fill="#cfc7b4", outline="#241a16", width=3)
        for side in (-1, 1):
            ex = cx + side * radius * 0.38
            c.create_oval(ex - radius * 0.24, cy - radius * 0.28, ex + radius * 0.24, cy + radius * 0.16,
                          fill="#0b0808", outline="")
            c.create_oval(ex - radius * 0.05, cy - radius * 0.06, ex + radius * 0.05, cy + radius * 0.03,
                          fill="#d24a3a", outline="")
        c.create_arc(cx - radius * 0.5, cy + radius * 0.18, cx + radius * 0.5, cy + radius * 0.95,
                     start=200, extent=140, fill="#1a0d0d", outline="")
        for i in range(8):
            tx = cx - radius * 0.42 + i * radius * 0.12
            c.create_rectangle(tx, cy + radius * 0.34, tx + radius * 0.08, cy + radius * 0.5,
                               fill="#e6dfcc", outline="")
        # static
        for _ in range(120):
            px = random.uniform(0, cw)
            py = random.uniform(0, ch)
            c.create_rectangle(px, py, px + 2, py + 2, fill="#333", outline="")
        size = 38 + 26 * t
        self.text(800, 120, js["text"], size=size, fill="#ff5a4a", anchor="center")

    def draw_end(self, cw, ch):
        c = self.canvas
        c.create_rectangle(0, 0, cw, ch, fill="#04070b", outline="")
        st = self.st
        if self.screen == "nightwin":
            title = "6:00 AM"
            sub = "Sobreviveste a Noite %d." % st["night"]
            hint = "ENTER: proxima noite     ESC: menu"
        elif self.screen == "victory":
            title = "6:00 AM"
            sub = "Sobreviveste as 3 noites. A escola fecha. Ninguem te viu sair."
            hint = "ENTER: repetir Noite 3     ESC: menu"
        else:
            title = "DETENCAO"
            sub = "Falhaste a Noite %d." % st["night"]
            hint = "ENTER: tentar outra vez     ESC: menu"
        self.text(800, 300, title, size=64, fill="#e3ece2", anchor="center")
        self.text(800, 380, sub, size=18, fill="#9fb0a2", anchor="center")
        self.text(800, 460, hint, size=14, fill="#c7b273", anchor="center")


def run(engine, fullscreen=False):
    import tkinter as tk

    root = tk.Tk()
    root.geometry("1180x700")
    root.minsize(900, 600)
    if fullscreen:
        try:
            root.attributes("-fullscreen", True)
        except Exception:
            pass
    TkGame(root, engine)
    root.mainloop()
