"""Synthesised audio for DETENTION.

Uses numpy + pygame.mixer to build every sound at runtime, so the game never
needs external .wav/.ogg files. Every call is guarded: if numpy, pygame or the
audio device is missing the game keeps running in silence.
"""

from __future__ import annotations

import math
import threading

try:  # optional dependencies
    import numpy as np
except Exception:  # pragma: no cover
    np = None

try:
    import pygame
except Exception:  # pragma: no cover
    pygame = None


SR = 22050


def _env(n, attack=0.01, release=0.2):
    a = max(1, int(n * attack))
    r = max(1, int(n * release))
    env = np.ones(n, dtype=np.float32)
    env[:a] = np.linspace(0.0, 1.0, a, dtype=np.float32)
    env[-r:] *= np.linspace(1.0, 0.0, r, dtype=np.float32)
    return env


def _to_sound(mono, volume=1.0):
    mono = np.clip(mono, -1.0, 1.0).astype(np.float32) * volume
    stereo = np.repeat(mono.reshape(-1, 1), 2, axis=1)
    pcm = (stereo * 32767.0).astype(np.int16)
    return pygame.sndarray.make_sound(np.ascontiguousarray(pcm))


class AudioEngine:
    """Small synthesiser: background music, steps, chalk, jumpscare screech."""

    def __init__(self, enabled=True):
        self.ok = False
        self.sounds = {}
        self.music_calm = None
        self.music_tense = None
        self.music_ch = None
        self.tension = 0.0
        self.muted = not enabled
        self._lock = threading.Lock()
        if not enabled or np is None or pygame is None:
            return
        try:
            pygame.mixer.pre_init(SR, -16, 2, 512)
            pygame.mixer.init(SR, -16, 2, 512)
            pygame.mixer.set_num_channels(16)
            pygame.mixer.set_reserved(2)
            self._build()
            self.ok = True
        except Exception:
            self.ok = False

    # ------------------------------------------------------------------ build
    def _build(self):
        rng = np.random.default_rng(7)

        # background music only: two loops that crossfade with the danger
        self.music_calm = _to_sound(self._music_calm(rng), 1.0)
        self.music_tense = _to_sound(self._music_tense(rng), 1.0)
        self.music_ch = (pygame.mixer.Channel(0), pygame.mixer.Channel(1))
        self.music_ch[0].play(self.music_calm, loops=-1)
        self.music_ch[1].play(self.music_tense, loops=-1)
        self.music_ch[0].set_volume(0.34)
        self.music_ch[1].set_volume(0.0)

        # heavy footsteps
        n = int(SR * 0.34)
        t = np.arange(n, dtype=np.float32) / SR
        step = 0.55 * np.sin(2 * math.pi * (72 - 30 * t) * t)
        step += 0.30 * rng.standard_normal(n).astype(np.float32) * np.exp(-t * 22)
        self.sounds["step"] = _to_sound(step * _env(n, 0.005, 0.5), 0.9)

        # chair creak
        n = int(SR * 0.5)
        t = np.arange(n, dtype=np.float32) / SR
        creak = 0.25 * np.sin(2 * math.pi * (320 + 90 * np.sin(t * 30)) * t)
        creak *= np.exp(-t * 3.0)
        creak += 0.12 * rng.standard_normal(n).astype(np.float32) * np.exp(-t * 9)
        self.sounds["chair"] = _to_sound(creak, 0.7)

        # chalk on the blackboard
        n = int(SR * 0.45)
        t = np.arange(n, dtype=np.float32) / SR
        chalk = rng.standard_normal(n).astype(np.float32) * 0.28
        chalk = np.convolve(chalk, np.ones(6, dtype=np.float32) / 6.0, mode="same")
        chalk *= 0.6 + 0.4 * np.sin(2 * math.pi * 7.0 * t)
        self.sounds["chalk"] = _to_sound(chalk * _env(n, 0.1, 0.4), 0.55)

        # chalk stops
        n = int(SR * 0.25)
        dull = rng.standard_normal(n).astype(np.float32) * 0.2 * np.exp(-np.arange(n) / (SR * 0.05))
        self.sounds["chalk_stop"] = _to_sound(dull, 0.6)

        # backpack rustle
        n = int(SR * 0.32)
        t = np.arange(n, dtype=np.float32) / SR
        rustle = rng.standard_normal(n).astype(np.float32) * 0.22
        rustle *= 0.4 + np.abs(np.sin(2 * math.pi * 11 * t))
        self.sounds["rustle"] = _to_sound(rustle * _env(n, 0.05, 0.6), 0.7)

        # keyboard click
        n = int(SR * 0.06)
        t = np.arange(n, dtype=np.float32) / SR
        key = (rng.standard_normal(n) * 0.5 + 0.3 * np.sin(2 * math.pi * 1200 * t))
        key *= np.exp(-t * 90)
        self.sounds["key"] = _to_sound(key, 0.55)

        # pencil scratch
        n = int(SR * 0.12)
        t = np.arange(n, dtype=np.float32) / SR
        pencil = rng.standard_normal(n).astype(np.float32) * 0.18
        pencil *= 0.5 + 0.5 * np.sin(2 * math.pi * 18 * t)
        self.sounds["pencil"] = _to_sound(pencil * _env(n, 0.1, 0.5), 0.6)

        # heartbeat
        n = int(SR * 0.3)
        t = np.arange(n, dtype=np.float32) / SR
        beat = np.sin(2 * math.pi * 46 * t) * np.exp(-t * 11)
        beat += 0.6 * np.sin(2 * math.pi * 38 * t) * np.exp(-(((t - 0.14) ** 2) / 0.0009))
        self.sounds["heart"] = _to_sound(beat, 0.75)

        # school bell
        n = int(SR * 1.6)
        t = np.arange(n, dtype=np.float32) / SR
        bell = 0.28 * np.sin(2 * math.pi * 880 * t) + 0.18 * np.sin(2 * math.pi * 1320 * t)
        bell *= np.exp(-t * 1.7)
        bell *= 0.7 + 0.3 * np.sin(2 * math.pi * 22 * t)
        self.sounds["bell"] = _to_sound(bell * _env(n, 0.002, 0.4), 0.7)

        # jumpscare screech: noise + rising saw
        n = int(SR * 1.9)
        t = np.arange(n, dtype=np.float32) / SR
        noise = rng.standard_normal(n).astype(np.float32)
        noise = np.convolve(noise, np.ones(3, dtype=np.float32) / 3.0, mode="same")
        sweep = np.sin(2 * math.pi * (120 + 900 * t ** 0.6) * t)
        scream = (0.55 * noise + 0.5 * sweep) * (0.6 + 0.4 * np.sin(2 * math.pi * 9 * t))
        scream *= _env(n, 0.002, 0.55)
        self.sounds["screech"] = _to_sound(scream, 1.0)

        # low drone for the menu
        n = int(SR * 6)
        t = np.arange(n, dtype=np.float32) / SR
        drone = 0.2 * np.sin(2 * math.pi * 36 * t) + 0.1 * np.sin(2 * math.pi * 54.5 * t)
        drone += 0.03 * rng.standard_normal(n).astype(np.float32)
        fade = int(SR * 1.0)
        drone[:fade] *= np.linspace(0, 1, fade, dtype=np.float32)
        drone[-fade:] *= np.linspace(1, 0, fade, dtype=np.float32)
        self.sounds["drone"] = _to_sound(drone, 0.7)

    # ------------------------------------------------------------------ music
    def _music_calm(self, rng):
        """Slow, cold drone with a music-box melody for the menu and the room."""
        n = SR * 16
        tail = int(SR * 3)
        t = np.arange(n, dtype=np.float32) / SR
        buf = np.zeros(n + tail, dtype=np.float32)

        # low drone with a slow beat between two close notes
        buf[:n] += 0.16 * np.sin(2 * math.pi * 55.0 * t)
        buf[:n] += 0.13 * np.sin(2 * math.pi * 55.5 * t)
        buf[:n] += 0.10 * np.sin(2 * math.pi * 82.5 * t + 0.5)
        buf[:n] += 0.05 * np.sin(2 * math.pi * 110.0 * t)
        # one slow swell per loop
        buf[:n] *= (0.72 + 0.28 * np.sin(2 * math.pi * (1.0 / 16.0) * t)).astype(np.float32)

        # music box, one note every two seconds, in D minor
        notes = [587.33, 523.25, 466.16, 440.00, 392.00, 466.16, 349.23, 392.00]
        for i, f in enumerate(notes):
            start = int(i * 2.0 * SR)
            ln = int(2.6 * SR)
            tt = np.arange(ln, dtype=np.float32) / SR
            tone = np.sin(2 * math.pi * f * tt)
            tone += 0.32 * np.sin(2 * math.pi * f * 2.01 * tt)
            tone += 0.12 * np.sin(2 * math.pi * f * 3.02 * tt)
            tone *= np.exp(-tt * 1.7)
            tone *= _env(ln, 0.004, 0.3)
            buf[start:start + ln] += 0.11 * tone.astype(np.float32)

        # fold the tail back so the loop has no cut
        out = buf[:n].copy()
        out[:tail] += buf[n:n + tail]
        return out

    def _music_tense(self, rng):
        """Dissonant layer: tritone drone, heartbeat and trembling high strings."""
        n = SR * 16
        t = np.arange(n, dtype=np.float32) / SR
        out = np.zeros(n, dtype=np.float32)

        out += 0.15 * np.sin(2 * math.pi * 49.0 * t)
        out += 0.12 * np.sin(2 * math.pi * 69.3 * t + 0.7)
        out += 0.08 * np.sin(2 * math.pi * 103.8 * t)
        out *= (0.7 + 0.3 * np.sin(2 * math.pi * (1.0 / 16.0) * t)).astype(np.float32)

        # a heartbeat every second
        for i in range(16):
            start = int(i * SR)
            ln = int(0.6 * SR)
            tt = np.arange(ln, dtype=np.float32) / SR
            pulse = np.sin(2 * math.pi * 42 * tt) * np.exp(-tt * 10)
            pulse += 0.55 * np.sin(2 * math.pi * 30 * tt) * np.exp(-(((tt - 0.18) ** 2) / 0.0012))
            out[start:start + ln] += 0.20 * pulse.astype(np.float32)

        # high strings with tremolo
        trem = (0.5 + 0.5 * np.sin(2 * math.pi * 6.0 * t)).astype(np.float32)
        out += 0.05 * np.sin(2 * math.pi * 440.0 * t) * trem
        out += 0.03 * np.sin(2 * math.pi * 466.16 * t + 1.1) * trem

        return out

    # ------------------------------------------------------------------- play
    def play(self, name, volume=1.0):
        if not self.ok or self.muted:
            return
        snd = self.sounds.get(name)
        if snd is None:
            return
        try:
            with self._lock:
                snd.set_volume(max(0.0, min(1.0, volume)))
                ch = pygame.mixer.find_channel(True)
                if ch is not None:
                    ch.play(snd)
        except Exception:
            pass

    def set_tension(self, tension, phase):
        if not self.ok:
            return
        try:
            if self.music_ch is not None:
                t = max(0.0, min(1.0, float(tension)))
                if phase == "jumpscare":
                    calm, tense = 0.0, 0.5
                elif phase == "menu":
                    calm, tense = 0.34, 0.0
                else:
                    calm, tense = 0.34 * (1.0 - 0.75 * t), 0.10 + 0.40 * t
                self.music_ch[0].set_volume(max(0.0, calm))
                self.music_ch[1].set_volume(max(0.0, tense))
        except Exception:
            pass

    def shutdown(self):
        if not self.ok:
            return
        try:
            pygame.mixer.stop()
            pygame.mixer.quit()
        except Exception:
            pass
        self.ok = False
