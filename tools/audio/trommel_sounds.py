#!/usr/bin/env python3
"""The Trommel's and every rotary gun's sound files (2026-12-04), from the owner's five minigun recordings.
Offline only; needs ffmpeg and numpy. docs/notes/audio.md, "The Trommel".

  python3 -I tools/audio/trommel_sounds.py <folder of the owner's files> public/audio/sfx/guns

The folder holds dry.mp3, wet.mp3, up.mp3, loop.mp3 and down.mp3 (copies of his files, renamed). Writes trommel_shot,
trommel_shot_last, minigun_spinup, minigun_spin_loop and minigun_spindown (.mp3, mono 44.1 kHz 160 kbit/s) and prints the gains.
"""
import json, os, subprocess, sys, tempfile, wave
import numpy as np
SR = 44100
SRC, OUT = sys.argv[1], sys.argv[2]
TMP = tempfile.mkdtemp()
def load(k):
    r = subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', os.path.join(SRC, f'{k}.mp3'), '-f', 'f32le', '-ac', '2', '-ar', str(SR), '-'], capture_output=True, check=True)
    return np.frombuffer(r.stdout, dtype=np.float32).reshape(-1, 2).astype(np.float64)
TRIM_TH = 0.03            # the approved demo's onset threshold (fraction of peak, either channel)
PEAK = 10 ** (-1 / 20)    # every file peaks at -1 dBFS
SHORT_FADE = (0.09, 0.13) # dry round: half-cosine fade 90 -> 130 ms after onset, cut there (owner's choice)
DOWN_FADE = 0.04          # spin-down ends on a step: 40 ms fade
WET_FADE = 0.06
LOOP_XFADE = 0.06         # loop crossfaded into itself (equal power) so the seam is clean whatever the trim
def onset(x):
    m = np.abs(x).max(1); return int(np.argmax(m > m.max() * TRIM_TH))
def mono(x): return (x[:, 0] + x[:, 1]) / 2
def fade_out(y, sec):
    n = int(sec * SR); y = y.copy(); y[-n:] *= 0.5 * (1 + np.cos(np.linspace(0, np.pi, n))); return y
def write(name, y):
    pcm = np.clip(y, -1, 1)
    wav = os.path.join(TMP, f'{name}.wav')
    with wave.open(wav, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((pcm * 32767).round().astype('<i2').tobytes())
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', wav, '-c:a', 'libmp3lame', '-b:a', '160k', '-ac', '1', '-ar', '44100', f'{OUT}/{name}.mp3'], check=True)
info = {}
# --- shots: each normalised on its own, gains recorded so the catalog can keep the demo's raw balance
dry = load('dry'); s = onset(dry); d = mono(dry)[s:]
a, b = int(SHORT_FADE[0] * SR), int(SHORT_FADE[1] * SR)
f = np.ones(b); f[a:b] = 0.5 * (1 + np.cos(np.linspace(0, np.pi, b - a)))
d = d[:b] * f
wet = load('wet'); s2 = onset(wet); w = fade_out(mono(wet)[s2:], WET_FADE)
gd = PEAK / np.abs(d).max(); gw = PEAK / np.abs(w).max()
info['trommel_shot'] = dict(trim_ms=s / SR * 1000, len=len(d) / SR, gain_db=20 * np.log10(gd))
info['trommel_shot_last'] = dict(trim_ms=s2 / SR * 1000, len=len(w) / SR, gain_db=20 * np.log10(gw))
write('trommel_shot', d * gd); write('trommel_shot_last', w * gw)
# --- spin: one common gain for the three (they keep their recorded balance), the loudest (the loop) peaks at -1 dBFS
up = load('up'); u = mono(up)[onset(up):]
dn = load('down'); dw = fade_out(mono(dn)[onset(dn):], DOWN_FADE)
lp = load('loop'); L = mono(lp)[onset(lp):]
n = len(L); X = int(LOOP_XFADE * SR); t = np.linspace(0, np.pi / 2, X)
loop = L[:n - X].copy(); loop[:X] = L[:X] * np.sin(t) + L[n - X:] * np.cos(t)
gs = PEAK / max(np.abs(u).max(), np.abs(loop).max(), np.abs(dw).max())
for k, y in [('minigun_spinup', u), ('minigun_spin_loop', loop), ('minigun_spindown', dw)]:
    info[k] = dict(len=len(y) / SR, samples=len(y), gain_db=20 * np.log10(gs), peak_db=20 * np.log10(np.abs(y * gs).max()))
    write(k, y * gs)
info['_raw'] = dict(dry_gain_db=20 * np.log10(gd), wet_gain_db=20 * np.log10(gw), spin_gain_db=20 * np.log10(gs))
print(json.dumps(info, indent=1))
