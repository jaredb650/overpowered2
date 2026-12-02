#!/usr/bin/env python3
"""
Prepares the owner's seven pain grunts (WAV inside .mp3) as public/audio/sfx/gore2/vox_hit_human_1..7.mp3:
lead-in and tail trimmed, mono, 44.1 kHz, levelled alike by `heard` (the loudest 50 ms, src/audio/analyze.ts `loudness`, which the bank matches a pack by,
averaged in dB with the loudest 250 ms), peaks under -1.5 dBFS, 160 kbit/s like the other voice takes.

  python3 tools/audio/hit-grunts.py <source dir> <out dir> [target loudness]

The sources are COPIES in <source dir>, named shout1.wav .. hit4.wav (see SOURCES). Prints one JSON line per take.
"""
import json, math, subprocess, sys, os
import numpy as np

SOURCES = ['shout1', 'shout3', 'shout4', 'grunt2', 'grunt3', 'grunt4', 'hit4']  # male_shout_pain 1,3,4; grunt_pain 2,3,4; grunt_from_hit 4
SR = 44100

def decode(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype='<f4').astype(np.float64)

def loudness(x, window=0.05):
    """src/audio/analyze.ts `loudness`: 90 Hz high-pass twice, +0.6 presence shelf at 1.8 kHz, loudest 50 ms RMS."""
    hp = math.exp(-2 * math.pi * 90 / SR); sh = 1 - math.exp(-2 * math.pi * 1800 / SR)
    lp1 = lp2 = shelf = 0.0; sq = np.zeros(len(x))
    for i, s in enumerate(x):
        lp1 = lp1 * hp + s * (1 - hp); a = s - lp1
        lp2 = lp2 * hp + a * (1 - hp); b = a - lp2
        shelf += (b - shelf) * sh
        v = b + (b - shelf) * 0.6
        sq[i] = v * v
    w = max(1, int(SR * window))
    c = np.concatenate([[0], np.cumsum(sq)])
    sums = c[w:] - c[:-w] if len(x) >= w else np.array([c[-1]])
    return math.sqrt(sums.max() / min(w, len(x)))

def trim(x):
    peak = np.abs(x).max()
    floor = peak * 10 ** (-42 / 20)           # 42 dB under this take's own peak counts as silence
    env = np.convolve(np.abs(x), np.ones(int(SR * 0.01)) / int(SR * 0.01), mode='same')
    idx = np.nonzero(env > floor)[0]
    a = max(0, idx[0] - int(SR * 0.012)); b = min(len(x), idx[-1] + int(SR * 0.03))
    y = x[a:b].copy()
    n = int(SR * 0.05); y[-n:] *= np.linspace(1, 0, n) ** 2   # 50 ms fade out so the cut tail is never a click
    m = int(SR * 0.003); y[:m] *= np.linspace(0, 1, m)
    return y

def db(v): return 20 * math.log10(max(v, 1e-9))

def heard(x):
    """What the takes are levelled by: the mean, in dB, of the loudest 50 ms (the bank's measure, which a hard grunt's bark
    wins) and the loudest 250 ms (which a held shout wins), so a short grunt is not left 6 dB under a shout by the 50 ms alone."""
    return 10 ** ((db(loudness(x, 0.05)) + db(loudness(x, 0.25))) / 40)

def main():
    src, out = sys.argv[1], sys.argv[2]
    os.makedirs(out, exist_ok=True)
    takes = []
    for name in SOURCES:
        raw = decode(os.path.join(src, name + '.wav'))
        takes.append((name, raw, trim(raw)))
    louds = [heard(t) for _, _, t in takes]
    peaks = [np.abs(t).max() for _, _, t in takes]
    # One loudness for all seven: the quietest take's headroom sets how far up the bank can go (peak -1.5 dBFS).
    ceiling = 10 ** (-1.5 / 20)
    most = min(ceiling / p * l for p, l in zip(peaks, louds))
    target = float(sys.argv[3]) if len(sys.argv) > 3 else most
    target = min(target, most)
    for i, (name, raw, t) in enumerate(takes):
        g = target / louds[i]
        y = np.clip(t * g, -1, 1)
        wav = os.path.join(out, f'vox_hit_human_{i + 1}.wav')
        mp3 = os.path.join(out, f'vox_hit_human_{i + 1}.mp3')
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-b:a', '160k', mp3], input=y.astype('<f4').tobytes(), check=True)
        back = decode(mp3)
        print(json.dumps({'take': i + 1, 'source': name, 'rawSec': round(len(raw) / SR, 3), 'sec': round(len(y) / SR, 3),
            'rawLoudness': round(loudness(raw), 4), 'rawHeard': round(heard(raw), 4), 'rawPeakDb': round(db(np.abs(raw).max()), 1),
            'gainDb': round(db(g), 1), 'heard': round(heard(back), 4), 'loudness': round(loudness(back), 4), 'loud250': round(loudness(back, 0.25), 4), 'peakDb': round(db(np.abs(back).max()), 2)}))
    print(json.dumps({'target': round(target, 4)}))

main()
