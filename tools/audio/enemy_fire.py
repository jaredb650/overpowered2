"""Bake positional gunfire from the game's mono weapon takes. Requires NumPy and ffmpeg."""
from pathlib import Path
import subprocess

import numpy as np

RATE = 44100
SFX = Path(__file__).resolve().parents[2] / 'public/audio/sfx'
OUT = SFX / 'gunfire'


def read(name):
    pcm = subprocess.check_output(['ffmpeg', '-loglevel', 'error', '-i', str(SFX / f'{name}.mp3'),
                                   '-ar', str(RATE), '-ac', '1', '-f', 'f32le', '-'])
    return np.frombuffer(pcm, dtype='<f4').astype(float)


def band(x, low, high):
    # Pad both ends to keep the attack out of the tail.
    pad = RATE // 10
    padded = np.pad(x, pad)
    f = np.fft.rfftfreq(len(padded), 1 / RATE)
    gain = (1 - np.exp(-(f / low)**2)) / np.sqrt(1 + (f / high)**6)
    return np.fft.irfft(np.fft.rfft(padded) * gain, len(padded))[pad:-pad]


def match(x):
    # Match the loudest 50 ms within each pack. The game sets the final mix level.
    w = RATE // 20
    power = np.cumsum(np.r_[0, band(x, 100, 18000)**2])
    return x / np.sqrt(np.max(power[w:] - power[:-w]) / w)


def save(name, take, x):
    x = match(np.tanh(match(x) * 0.42)) * 0.222
    x[:12] *= np.linspace(0, 1, 12)
    x[-1600:] *= np.linspace(1, 0, 1600)
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-f', 'f32le', '-ar', str(RATE),
                    '-ac', '1', '-i', '-', '-b:a', '160k', str(OUT / f'{name}_{take}.mp3')],
                   input=x.astype('<f4').tobytes(), check=True)


def rifle(take):
    # Keep the enemy's sharp onset above a lower, longer rifle body and a short wall reflection.
    x = read('guns/harrow_shot')
    t = np.arange(int(0.38 * RATE)) / RATE
    body = np.interp(t * (0.92 + 0.035 * take) * RATE, np.arange(len(x)), x)
    snap = read(f'action/enemy_smg_{take}')
    shot = match(band(body, 60, 2900))
    shot[:len(snap)] += 0.85 * match(band(snap, 650, 12500))
    delay = int(RATE * (0.031 + 0.003 * take))
    shot[delay:] += 0.19 * band(shot, 175, 2200)[:-delay]
    return shot * np.clip((0.38 - t) / 0.15, 0, 1) ** 2


def distant(x, seconds, cutoff, rng):
    # Leave a short, directional report. Scatter reflections in time and roll
    # off their highs faster so a burst has a receding rumble between shots.
    t = np.arange(int(seconds * RATE)) / RATE
    direct = np.interp(t * RATE * rng.uniform(0.84, 0.93), np.arange(len(x)), x, right=0)
    direct = match(band(direct, 75, cutoff) * np.exp(-t / (seconds * 0.21)))
    impulse = rng.normal(size=len(t)) * np.exp(-5.6 * t / seconds) * np.clip((t - 0.019) / 0.04, 0, 1)
    impulse /= np.linalg.norm(impulse)
    for delay, gain in [(0.043, 0.40), (0.081, -0.32), (0.15, 0.21), (0.23, -0.14)]:
        impulse[int(RATE * delay * rng.uniform(0.84, 1.16))] += gain
    n = 2 * len(t)
    echoes = np.fft.irfft(np.fft.rfft(direct, n) * np.fft.rfft(impulse, n), n)[:len(t)]
    return direct + 0.59 * match(band(echoes, 95, 1200)) + 0.22 * match(band(echoes, 65, 360))


if __name__ == '__main__':
    OUT.mkdir(exist_ok=True)
    for i in range(1, 4):
        carbine = rifle(i)
        save('enemy_rifle_close', i, carbine)
        for name, source, length, hz in [
            ('enemy_pistol', read(f'action/enemy_pistol_{i}'), 0.56, 3000),
            ('enemy_smg', read(f'action/enemy_smg_{i}'), 0.46, 3300),
            ('enemy_rifle', carbine, 0.64, 2650),
            ('enemy_shotgun', read(f'action/enemy_shotgun_{i}'), 0.95, 1850),
            ('elite_flail_shot', read('guns/flail_shot'), 0.69, 2100),
            ('enemy_rocket_fire', read('action/enemy_rocket_fire'), 1.18, 1600),
            ('sniper_fire', read('action/sniper_fire'), 1.48, 2450),
        ]:
            save(name + '_far', i, distant(source, length, hz, np.random.default_rng(5800 + hz + i)))
