"""DETENTION: NO SCHOOLBACKS ON THE DESK
Python game engine: night state, clock, teacher AI, danger rules, audio cues.

The engine owns all game logic. The visual layer (HTML/CSS/JS, or the tkinter
fallback) only draws snapshots of `GameEngine.state()` and sends input back.
"""

from __future__ import annotations

import math
import random

NIGHT_SECONDS = 110.0

NIGHTS = [
    {
        "n": 1,
        "title": "PROFESSORA DE INGLÊS",
        "subtitle": "A Mochila e o Caderno",
        "rule": "Esconde a mochila (ESPAÇO) e estuda (SHIFT) quando ela se aproxima.",
        "jumpscare": "NO SCHOOLBACKS ON THE DESK!",
        "kind": "desk",
        "teacher": "MISS HALLOWAY",
        "room": "SALA 6",
        "roomName": "SALA DE INGLÊS",
    },
    {
        "n": 2,
        "title": "PROFESSOR DE PROGRAMAÇÃO",
        "subtitle": "O Ecrã e a Janela da IA",
        "rule": "Esconde a janela da IA (ESPAÇO) quando ele olha para o teu ecrã.",
        "jumpscare": "USING AI IN MY CLASS?! GET OUT!",
        "kind": "screen",
        "teacher": "MR. VASQUES",
        "room": "LAB 2",
        "roomName": "LABORATÓRIO DE INFORMÁTICA",
    },
    {
        "n": 3,
        "title": "PROFESSOR DE REDES",
        "subtitle": "O Questionário e Copiar do Colega",
        "rule": "Copia do colega (ESPAÇO) só quando ele está de costas.",
        "jumpscare": "COPYING? GO OUT THE WINDOW!",
        "kind": "window",
        "teacher": "MR. FERREIRA",
        "room": "SALA 12",
        "roomName": "SALA DE EXAMES",
    },
]


def clock_string(progress: float) -> str:
    total = max(0.0, min(1.0, progress)) * 6.0 * 60.0
    hour = int(total // 60)
    minute = int(total % 60)
    if hour >= 6:
        hour, minute = 5, 59
    display = 12 if hour == 0 else hour
    return "%d:%02d AM" % (display, minute)


def _clamp(v, lo=0.0, hi=1.0):
    return lo if v < lo else hi if v > hi else v


def _approach(cur, target, step):
    if cur < target:
        return min(target, cur + step)
    return max(target, cur - step)


class GameEngine:
    def __init__(self, audio=None):
        self.audio = audio
        self.night = 1
        self.unlocked = 1
        self.phase = "menu"          # menu | playing | jumpscare | nightwin | gameover | victory
        self.elapsed = 0.0
        self.progress = 0.0
        self.time = 0.0              # always-running ambience clock
        self.tension = 0.0
        self.message = "Prepara-te. O relógio só anda para a frente."
        self.message_t = 3.0
        self._sfx_cd = {}
        self._flicker = 1.0
        self._reset_night(1, keep_phase="menu")

    # ------------------------------------------------------------------ setup
    def _reset_night(self, night: int, keep_phase="playing"):
        self.night = max(1, min(3, int(night)))
        self.phase = keep_phase
        self.elapsed = 0.0
        self.progress = 0.0
        self.flash = 0.0
        self.shake = 0.0
        self.static = 0.12
        self.jumpscare = {"text": "", "kind": "desk", "t": 0.0}
        self.quiz = 0.0

        # player
        self.bag = 0.0               # night 1: how much of the backpack is on the desk
        self.study = 0.0             # night 1: head down, studying
        self.stamina = 1.0
        self.ai_open = True          # night 2
        self.copying = False         # night 3
        self.look = 0.0
        self.look_target = 0.0

        # teacher
        self.teacher = {
            "x": 0.15,
            "target": 0.15,
            "state": "board",
            "state_t": 4.0,
            "facing": 0.0,           # 0 = away from player, 1 = looking at player
            "screen_look": 0.0,
            "visible": True,
            "eyes": 0.0,
            "head": 0.0,
        }
        self.alert = 0.0             # night 1 suspicion (0..1)
        self.exposure = 0.0          # night 2 (0..1)
        self.caught = 0.0            # night 3 (0..1)
        self.tension = 0.0
        self.message = {
            1: "Ela escreve no quadro. A mochila sobe sozinha.",
            2: "Ele está no corredor. A janela da IA está aberta.",
            3: "Ele de costas. Copia agora, rápido.",
        }[self.night]
        self.message_t = 3.5
        self._plan_teacher(endless=True)

    def start(self, night: int = 1):
        self._reset_night(night, keep_phase="playing")
        self._cue("bell")
        return self.state()

    def retry(self):
        return self.start(self.night)

    def menu(self):
        self.phase = "menu"
        self.jumpscare = {"text": "", "kind": "desk", "t": 0.0}
        self.shake = 0.0
        self.flash = 0.0
        self._reset_night(1, keep_phase="menu")
        return self.state()

    def next_night(self):
        if self.night >= 3:
            self.phase = "victory"
            return self.state()
        return self.start(self.night + 1)

    # ------------------------------------------------------------------ audio
    def _cue(self, name, vol=1.0, cooldown=0.0):
        if self.audio is None:
            return
        if cooldown > 0.0:
            last = self._sfx_cd.get(name, -999.0)
            if self.time - last < cooldown:
                return
            self._sfx_cd[name] = self.time
        try:
            self.audio.play(name, vol)
        except Exception:
            pass

    # ------------------------------------------------------------- main input
    def advance(self, dt: float, keys=None, presses=None):
        dt = max(0.0, min(0.1, float(dt or 0.0)))
        keys = keys or {}
        presses = presses or []
        self.time += dt
        self.message_t = max(0.0, self.message_t - dt)
        self.shake = max(0.0, self.shake - dt * 2.2)
        self.flash = max(0.0, self.flash - dt * 2.6)
        self.look = _approach(self.look, self.look_target, dt * 3.0)
        self._flicker = 1.0 if random.random() > 0.06 else random.uniform(0.35, 0.75)

        if self.phase == "playing":
            self.elapsed += dt
            self.progress = _clamp(self.elapsed / NIGHT_SECONDS)
            if self.night == 1:
                self._tick_night1(dt, keys, presses)
            elif self.night == 2:
                self._tick_night2(dt, keys, presses)
            else:
                self._tick_night3(dt, keys, presses)

            if self.phase == "playing":
                self._tick_teacher_common(dt)
                if self.progress >= 1.0:
                    if self.night == 3 and self.quiz < 0.45:
                        self._empty_quiz()
                    else:
                        self._finish_night()

        elif self.phase == "jumpscare":
            self.jumpscare["t"] = min(1.0, self.jumpscare["t"] + dt * 0.85)
            self.shake = min(1.0, self.shake + dt * 1.4)
            self.static = min(0.85, self.static + dt * 0.8)
            if self.jumpscare["t"] >= 0.999:
                self.phase = "gameover"
                self.message = "Falhaste a Noite %d." % self.night
                self.message_t = 5.0
        else:
            self.static = 0.10 + 0.03 * math.sin(self.time * 3.0)

        self._audio_mix(dt)
        return self.state()

    # ------------------------------------------------------------ common bits
    def _tick_teacher_common(self, dt):
        t = self.teacher
        t["state_t"] -= dt
        t["x"] = _approach(t["x"], t["target"], dt * 0.40)
        t["eyes"] = _clamp(t["eyes"] + (1.0 if t["facing"] > 0.45 else -1.0) * dt * 0.6)
        t["head"] += dt * 0.8

    def _plan_teacher(self, endless=False):
        n = self.night
        t = self.teacher
        if n == 1:
            states = ["board", "walk", "loom", "board", "loom"]
        elif n == 2:
            states = ["corridor", "patrol", "monitor", "behind", "patrol", "monitor"]
        else:
            states = ["board", "patrol", "scan", "board", "scan", "patrol"]
        t["_plan"] = list(states)
        t["state"] = t["_plan"].pop(0)
        self._enter_state(t["state"])

    def _next_state(self):
        t = self.teacher
        if not t.get("_plan"):
            self._plan_teacher(endless=True)
            return
        t["state"] = t["_plan"].pop(0)
        self._enter_state(t["state"])

    def _enter_state(self, state):
        t = self.teacher
        p = self.progress
        if state in ("board", "blackboard"):
            t["state_t"] = random.uniform(4.0, 7.0) * (1.0 - 0.35 * p)
            t["target"] = 0.07
            t["facing"] = 0.0
            t["screen_look"] = 0.0
            t["visible"] = True
            self._cue("chalk", 0.5, 1.5)
        elif state == "walk":
            t["state_t"] = random.uniform(2.5, 4.0)
            t["target"] = random.uniform(0.35, 0.62)
            t["facing"] = 0.25
            t["screen_look"] = 0.0
            t["visible"] = True
        elif state == "loom":
            t["state_t"] = random.uniform(2.2, 3.6) * (1.0 - 0.3 * p)
            t["target"] = 0.95
            t["facing"] = 1.0
            t["screen_look"] = 0.4
            t["visible"] = True
            self._cue("step", 0.9)
        elif state == "corridor":
            t["state_t"] = random.uniform(2.2, 4.0)
            t["target"] = 0.02
            t["facing"] = 0.0
            t["screen_look"] = 0.0
            t["visible"] = False
        elif state == "patrol":
            t["state_t"] = random.uniform(3.0, 5.0)
            t["target"] = random.uniform(0.3, 0.72)
            t["facing"] = 0.35
            t["screen_look"] = 0.2
            t["visible"] = True
            self._cue("step", 0.7)
        elif state == "monitor":
            t["state_t"] = random.uniform(2.6, 4.2)
            t["target"] = 0.88
            t["facing"] = 0.9
            t["screen_look"] = 1.0
            t["visible"] = True
            self._cue("step", 0.8)
        elif state == "behind":
            t["state_t"] = random.uniform(1.8, 3.0)
            t["target"] = 1.0
            t["facing"] = 1.0
            t["screen_look"] = 1.0
            t["visible"] = True
            t["x"] = 0.98
            self._cue("chair", 0.8)
        elif state == "scan":
            t["state_t"] = random.uniform(1.8, 3.2)
            t["target"] = random.uniform(0.55, 0.8)
            t["facing"] = 1.0
            t["screen_look"] = 0.5
            t["visible"] = True
            self._cue("step", 0.6)
        elif state == "return":
            t["state_t"] = 2.0
            t["target"] = 0.2
            t["facing"] = 0.2
            t["screen_look"] = 0.0
            t["visible"] = True

    # ----------------------------------------------------------------- night 1
    def _tick_night1(self, dt, keys, presses):
        p = self.progress
        t = self.teacher
        holding = bool(keys.get("hide"))
        studying = bool(keys.get("study")) and self.stamina > 0.03
        if keys.get("left"):
            self.look_target = max(-1.0, self.look_target - dt * 2.2)
        if keys.get("right"):
            self.look_target = min(1.0, self.look_target + dt * 2.2)

        # backpack slides onto the desk by itself
        rise = 0.075 + 0.085 * p
        if holding:
            self.bag = max(0.0, self.bag - dt * 0.62)
            if self.bag > 0.05 and random.random() < dt * 2.0:
                self._cue("rustle", 0.35, 0.5)
        else:
            self.bag = min(1.0, self.bag + dt * rise)

        # head down / study
        if studying:
            self.study = min(1.0, self.study + dt * 1.8)
            self.stamina = max(0.0, self.stamina - dt * 0.20)
        else:
            self.study = max(0.0, self.study - dt * 1.0)
            self.stamina = min(1.0, self.stamina + dt * 0.28)

        # teacher transitions
        if t["state_t"] <= 0.0:
            self._next_state()

        # she looks up from the board when the bag is visible
        if t["state"] == "board" and self.bag > 0.8:
            self.alert = min(1.0, self.alert + dt * 0.30)
            self._cue("chalk_stop", 0.6, 3.0)

        # at the desk: check compliance
        loom = t["state"] == "loom" and t["x"] > 0.72
        if loom:
            bad = self.bag > 0.32 or self.study < 0.35
            glow = 0.6 + 0.4 * self.alert
            t["eyes"] = _clamp(self.alert * glow)
            if bad:
                rate = 0.80 + 0.80 * self.bag + 0.60 * (1.0 - self.study)
                self.alert = min(1.2, self.alert + dt * rate)
                self._cue("heart", 0.5, 0.55)
            else:
                self.alert = max(0.0, self.alert - dt * 1.2)
        else:
            self.alert = max(0.0, self.alert - dt * 0.50)

        if self.alert >= 1.0:
            self._jumpscare(NIGHTS[0]["jumpscare"], "desk")
        elif 0.55 < self.alert < 0.58 or (self.alert > 0.75 and random.random() < dt * 1.5):
            self.message = "I CAN HEAR YOU."
            self.message_t = 1.4

    # ----------------------------------------------------------------- night 2
    def _tick_night2(self, dt, keys, presses):
        p = self.progress
        t = self.teacher
        if "space" in presses:
            self.ai_open = not self.ai_open
            self._cue("key", 0.7)
            self.message = "IA escondida. Código normal." if not self.ai_open else "IA aberta outra vez."
            self.message_t = 1.6
        if keys.get("left"):
            self.look_target = max(-1.0, self.look_target - dt * 2.2)
        if keys.get("right"):
            self.look_target = min(1.0, self.look_target + dt * 2.2)

        if t["state_t"] <= 0.0:
            self._next_state()

        watching = t["screen_look"] > 0.45 and t["facing"] > 0.5
        if watching and self.ai_open:
            rate = 0.75 + 1.10 * t["screen_look"]
            if t["state"] == "behind":
                rate *= 1.9
            self.exposure = min(1.2, self.exposure + dt * rate)
            t["eyes"] = _clamp(t["eyes"] + dt * 1.5)
            self._cue("heart", 0.6, 0.5)
            if self.exposure > 0.4:
                self.message = "Ele está a olhar para o teu monitor."
                self.message_t = 0.5
        else:
            self.exposure = max(0.0, self.exposure - dt * 0.85)

        if keys.get("hide") and random.random() < dt * 5.0:
            self._cue("key", 0.25, 0.12)

        if self.exposure >= 1.0:
            self._jumpscare(NIGHTS[1]["jumpscare"], "screen")

    # ----------------------------------------------------------------- night 3
    def _tick_night3(self, dt, keys, presses):
        p = self.progress
        t = self.teacher
        if t["state_t"] <= 0.0:
            self._next_state()
        if keys.get("left"):
            self.look_target = max(-1.0, self.look_target - dt * 2.2)
        if keys.get("right"):
            self.look_target = min(1.0, self.look_target + dt * 2.2)

        copying = bool(keys.get("hide"))
        self.copying = copying
        if copying:
            self.quiz = min(1.0, self.quiz + dt * (0.10 + 0.035 * p))
            if random.random() < dt * 4.0:
                self._cue("pencil", 0.3, 0.25)

        # he looks at the desks
        watching = t["state"] in ("scan", "patrol") and t["facing"] > 0.55
        if t["state"] == "scan" and t["x"] > 0.5:
            watching = True
        if copying and watching:
            self.caught = min(1.2, self.caught + dt * 1.00)
            t["eyes"] = _clamp(t["eyes"] + dt * 1.6)
            self._cue("heart", 0.6, 0.45)
            if self.caught > 0.35:
                self.message = "STOP. He is looking."
                self.message_t = 0.4
        else:
            self.caught = max(0.0, self.caught - dt * 1.1)

        if self.caught >= 1.0:
            self._jumpscare(NIGHTS[2]["jumpscare"], "window")

    # ----------------------------------------------------------------- endings
    def _jumpscare(self, text, kind):
        if self.phase != "playing":
            return
        self.phase = "jumpscare"
        self.jumpscare = {"text": text, "kind": kind, "t": 0.0}
        self.shake = 1.0
        self.flash = 1.0
        self.static = 0.6
        self.tension = 1.0
        self.message = text
        self.message_t = 6.0
        self._cue("screech", 1.0)

    def _empty_quiz(self):
        self.phase = "gameover"
        self.progress = 1.0
        self.message = "6:00 AM, mas o questionário foi entregue quase em branco."
        self.message_t = 8.0
        self._cue("bell", 0.5)

    def _finish_night(self):
        self.progress = 1.0
        self.unlocked = max(self.unlocked, min(3, self.night + 1))
        self._cue("bell", 0.9)
        if self.night >= 3:
            self.phase = "victory"
            self.message = "6:00 AM. Sobreviveste às três noites."
        else:
            self.phase = "nightwin"
            self.message = "6:00 AM. Sobreviveste à Noite %d." % self.night

    # ------------------------------------------------------------------- audio
    def _audio_mix(self, dt):
        if self.audio is None:
            return
        danger = self.danger()
        self.tension = _clamp(self.tension + (danger - self.tension) * min(1.0, dt * 2.0))
        try:
            self.audio.set_tension(self.tension, self.phase)
        except Exception:
            pass
        if self.night == 1 and self.bag > 0.85 and random.random() < dt * 0.9:
            self._cue("rustle", 0.5, 1.0)
        if self.phase == "playing" and self.teacher.get("state") == "monitor":
            if random.random() < dt * 0.4:
                self._cue("step", 0.5, 1.2)

    def danger(self) -> float:
        if self.night == 1:
            return _clamp(max(self.alert, self.bag * 0.45))
        if self.night == 2:
            return _clamp(self.exposure)
        return _clamp(self.caught)

    # ------------------------------------------------------------------- state
    def state(self) -> dict:
        meta = NIGHTS[self.night - 1]
        t = self.teacher
        prompt = ""
        if self.phase == "playing":
            if self.night == 1:
                prompt = "ESPAÇO: esconder a mochila   ·   SHIFT: estudar"
            elif self.night == 2:
                prompt = "ESPAÇO: esconder/mostrar a IA"
            else:
                prompt = "ESPAÇO: copiar do colega"
        return {
            "phase": self.phase,
            "night": self.night,
            "nightTitle": meta["title"],
            "nightSubtitle": meta["subtitle"],
            "teacherName": meta["teacher"],
            "room": meta["room"],
            "roomName": meta["roomName"],
            "clock": clock_string(self.progress),
            "progress": round(self.progress, 5),
            "elapsed": round(self.elapsed, 3),
            "danger": round(self.danger(), 4),
            "tension": round(self.tension, 4),
            "flicker": round(self._flicker, 3),
            "shake": round(self.shake, 3),
            "flash": round(self.flash, 3),
            "static": round(self.static, 3),
            "look": round(self.look, 4),
            "message": self.message if self.message_t > 0 else "",
            "prompt": prompt,
            "jumpscare": dict(self.jumpscare),
            "unlocked": self.unlocked,
            "player": {
                "bag": round(self.bag, 4),
                "study": round(self.study, 4),
                "stamina": round(self.stamina, 4),
                "aiOpen": bool(self.ai_open),
                "copying": bool(self.copying),
                "quiz": round(self.quiz, 4),
            },
            "teacher": {
                "x": round(t["x"], 4),
                "state": t["state"],
                "facing": round(t["facing"], 4),
                "screenLook": round(t["screen_look"], 4),
                "visible": bool(t["visible"]),
                "eyes": round(t["eyes"], 4),
                "head": round(t["head"], 3),
            },
            "nights": [
                {
                    "n": n["n"],
                    "title": n["title"],
                    "subtitle": n["subtitle"],
                    "rule": n["rule"],
                    "teacher": n["teacher"],
                    "room": n["room"],
                }
                for n in NIGHTS
            ],
        }
