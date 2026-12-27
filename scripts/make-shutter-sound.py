#!/usr/bin/env python3
"""Makes app/src-tauri/sounds/shutter.wav, the sound of a screenshot: two short clicks of filtered noise.

Made from scratch (no recording), so it has no license of its own. Run: python3 scripts/make-shutter-sound.py
"""
import math
import random
import struct
import wave
from pathlib import Path

RATE = 44100
LENGTH = 0.16
PEAK = 0.35
# start (s), loudness, decay (s), pitch of the body (Hz): the shutter opens, then closes
CLICKS = [(0.002, 0.8, 0.009, 1900), (0.062, 1.0, 0.016, 1300)]

rng = random.Random(1)
out = [0.0] * int(RATE * LENGTH)
for start, gain, decay, pitch in CLICKS:
    low = slow = 0.0
    first = int(start * RATE)
    for i in range(first, len(out)):
        t = (i - first) / RATE
        noise = rng.uniform(-1, 1)
        # band of noise: low-passed, less its slow part
        low += 0.45 * (noise - low)
        slow += 0.08 * (low - slow)
        attack = min(1.0, t / 0.0008)
        body = 0.35 * math.sin(2 * math.pi * pitch * t) * math.exp(-t / (decay * 0.5))
        out[i] += gain * attack * ((low - slow) * math.exp(-t / decay) + body)

fade = int(RATE * 0.01)
for i in range(fade):
    out[-1 - i] *= i / fade
top = max(abs(v) for v in out)
path = Path(__file__).resolve().parent.parent / "app/src-tauri/sounds/shutter.wav"
with wave.open(str(path), "wb") as w:
    w.setnchannels(1)
    w.setsampwidth(2)
    w.setframerate(RATE)
    w.writeframes(b"".join(struct.pack("<h", round(v / top * PEAK * 32767)) for v in out))
