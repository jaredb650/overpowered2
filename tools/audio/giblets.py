"""Render loose flesh foley from the game's own gore3 recordings.
Run with numpy, scipy, soundfile and ffmpeg. Only the MP3s ship.
"""
from functools import lru_cache
from pathlib import Path
import subprocess

import numpy as np
import soundfile as sf
from scipy.signal import butter, sosfilt

SFX = Path(__file__).resolve().parents[2] / 'public/audio/sfx'
RATE = 44100


@lru_cache(None)
def take(name):
    x, rate = sf.read(SFX / 'gore3' / (name + '.mp3'), always_2d=True)
    return x.mean(axis=1), rate


def render(kind, i, duration):
    rng = np.random.default_rng(8253 + i + int(duration * 1000))
    rand = rng.uniform
    out = np.zeros(round(duration * RATE))

    def layer(name, start, offset, length, rate, gain, low=80, high=12500, attack=.003):
        src, sr = take(name)
        a = round(start * RATE)
        t = np.arange(min(len(out) - a, round(length * RATE))) / RATE
        x = np.interp((offset + t * rate) * sr, np.arange(len(src)), src, left=0, right=0)
        x = sosfilt(butter(2, [low, high], 'bandpass', fs=RATE, output='sos'), x)
        x *= np.minimum(1, t / attack) * np.minimum(1, (t[-1] - t) / (length * .32))
        out[a:a + len(t)] += gain * x / np.max(np.abs(x))

    # A yielding thump, with the air squeezed out in a second, higher slap.
    if kind != 'gib_slosh':
        heavy = kind == 'gib_flop'
        weight = 1 if heavy else .59
        speed = rand(.72, .94) if heavy else rand(1.04, 1.34)
        t = np.arange(len(out)) / RATE
        f = rand(73, 96) * speed
        phase = 2 * np.pi * f * (t + .016 * (1 - np.exp(-90 * t)))
        out += weight * (.72 * np.sin(phase) + .23 * np.sin(1.94 * phase)) * (1 - np.exp(-900 * t)) * np.exp(-32 * t)
        num, offset = [(7, 0), (3, .09), (5, 0), (8, .011)][i - 1]
        layer(f'bullet_impact_{num}', 0, offset, .135, speed, .89, 105, 4300, .001)
        layer('blood_splash_short', .004, .095, .19, speed, .68, 320)
        layer('blood_squish_short', rand(.019, .044), .124, .22, speed, .64)
        if heavy:
            layer('blood_spritz_2', rand(.055, .098), 0, .185, rand(.53, .77), .43, 145)
    else:
        # Stretch the pull and let several lobes peel away in quick succession.
        layer('blood_squish_short', 0, .121, .49, rand(.62, .86), .95, 90, 7500, .018)
        layer(f'blood_spray_{i}', .015, [.04, .35, .04][i - 1], .37, .55, .42, 250, 5500, .07)
        for j in range(3):
            layer('blood_spritz_2' if j == 1 else 'blood_splash_short',
                  .045 + j * rand(.11, .16), 0 if j == 1 else .093, .22,
                  rand(.48, .95), [.69, .71, .36][j], 140, 8500)

    # Uneven trails of tiny air pockets. Short rising chirps under real drops.
    for _ in range(round(duration * 48)):
        at = rand(.022, duration - .045)
        level = rand(.09, .35) * (1 - at / duration) ** .65
        a = round(at * RATE)
        t = np.arange(round(.04 * RATE)) / RATE
        f = np.exp(rand(np.log(330), np.log(3200)))
        out[a:a + len(t)] += level * np.sin(2 * np.pi * f * t * (1 + t * rand(3, 17))) * np.exp(-t * (157 + f * .06)) * (1 - np.exp(-2100 * t))
    for j in range(3):
        layer(f'blood_dribble_{[1, 4, 6][j]}', rand(.025, duration * .62), rand(.3, 3.5),
              .19, rand(.55, 1.17), .32 - j * .055, 270)
    out *= np.minimum(1, np.arange(len(out))[::-1] / (.045 * RATE))
    out = np.tanh(out * 1.3)
    out *= .87 / np.max(np.abs(out))
    path = SFX / 'gore' / f'{kind}_{i}.mp3'
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(RATE), '-ac', '1',
                    '-i', '-', '-b:a', '160k', str(path)], input=out.astype('<f4').tobytes(), check=True)


if __name__ == '__main__':
    for sound, lengths in [('gib_flop', [.36, .41, .38, .34]), ('gib_pat', [.22, .19, .21]),
                           ('gib_slosh', [.58, .63, .54])]:
        for index, seconds in enumerate(lengths, 1):
            render(sound, index, seconds)
