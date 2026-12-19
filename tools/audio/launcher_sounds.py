"""Rebuild the launcher samples from the game's recordings, with NumPy and ffmpeg.

Run python3 tools/audio/launcher_sounds.py from the project root. The Quiver's
slide is separate so even a sped-up reload can land each metal stop on contact.
"""
from functools import lru_cache
from pathlib import Path
import subprocess

import numpy as np

RATE = 44100
GUNS = Path("public/audio/sfx/guns")
rng = np.random.default_rng(427)


@lru_cache(None)
def recording(name):
    path = (GUNS.parent if name == "rocket_fire" else GUNS) / (name + ".mp3")
    data = subprocess.check_output(["ffmpeg", "-v", "error", "-i", str(path),
                                    "-ac", "1", "-ar", str(RATE), "-f", "f32le", "-"])
    return np.frombuffer(data, dtype="<f4")


def band(x, low, high):
    f = np.fft.rfftfreq(len(x), 1 / RATE)
    gain = (1 - np.exp(-(f / low) ** 4)) / np.sqrt(1 + (f / high) ** 6)
    return np.fft.irfft(np.fft.rfft(x) * gain, len(x))


def layer(t, name, offset, pitch, duration, low=50, high=12000):
    raw = recording(name)
    y = np.interp((offset + t * pitch) * RATE, np.arange(len(raw)), raw, left=0, right=0)
    y = band(y, low, high)
    y *= np.interp(t, [0, .001, duration * .68, duration], [0, 1, 1, 0])
    return y / np.max(abs(y))


def knock(t, freq, decay):
    # Pressure impulse dropping into the resonance of the tube.
    phase = 2 * np.pi * freq * (t + .017 * (1 - np.exp(-t / .012)))
    return (np.sin(phase) + .2 * np.sin(2.04 * phase)) * np.exp(-t / decay)


def save(name, mix):
    y = np.tanh(band(mix, 34, 17000) * 1.65)
    y[:24] *= np.linspace(0, 1, 24)
    y[-500:] *= np.linspace(1, 0, 500)
    y *= .83 / np.max(abs(y))
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ac", "1",
                    "-ar", str(RATE), "-i", "-", "-b:a", "160k", str(GUNS / (name + ".mp3"))],
                   input=y.astype("<f4").tobytes(), check=True)


def launch(name, seconds, pitch, bass, delay, sustain):
    t = np.arange(round(RATE * seconds)) / RATE
    motor = np.maximum(0, t - delay)
    kick = layer(t, "launcher_thump", .015, pitch, .16, 75, 6200)
    report = layer(t, "autocannon_blast", .009, pitch, seconds * .48, 110, 8200)
    exhaust = layer(t, "rocket_fire", .157, pitch, seconds, 95, 9800)
    # The burn opens behind the initial crack. Flutter slows as the motor recedes.
    roar = band(rng.normal(size=len(t)), 80, 460)
    roar *= 1 + .22 * np.sin(2 * np.pi * (39 * motor - 10 * motor ** 2))
    burn = (1 - np.exp(-motor / .018)) * np.exp(-motor / sustain)
    flame = band(rng.normal(size=len(t)), 650, 4600)
    body = knock(t, bass, sustain * .39)
    mix = .75 * kick + .72 * report + .8 * body + .58 * exhaust
    mix += burn * (2.2 * roar + .36 * flame + .23 * knock(motor, bass * 1.55, sustain))
    if name == "sam_launch":
        # Whistle of the second stage rising through the exhaust, then falling away.
        cycles = 320 * motor - 44 * motor ** 2 - 19 * (1 - np.exp(-motor / .085))
        mix += .103 * burn * (np.sin(2 * np.pi * cycles) + .37 * np.sin(4.04 * np.pi * cycles))
    save(name, mix * np.interp(t, [0, seconds * .68, seconds], [1, 1, 0]))


def reload_sounds():
    t = np.arange(round(.31 * RATE)) / RATE
    save("quiver_release", layer(t, "gimlet_rack_bolt", .106, .92, .29)
         + .42 * layer(t, "awl_bolt_close", .117, 1.2, .15))
    # A short scrape and the hiss of the seal just before the missile seats.
    rub = band(rng.normal(size=len(t)), 420, 3000)
    save("quiver_guide", .62 * layer(t, "deuce_shell_in", .002, 1.12, .114)
         + rub * np.interp(t, [0, .018, .092, .135], [0, .23, .65, 0]))
    for i, (metal, offset, pitch, freq) in enumerate([
        ("mattock_shell_in", .103, .91, 145), ("deuce_shell_in", .137, 1.06, 161),
        ("awl_bolt_close", .119, .85, 180), ("gimlet_rack_bolt", .279, .81, 200),
    ], 1):
        seat = layer(t, metal, offset, pitch, .175, 140)
        catch = layer(t, "furrow_round_in", .016, .83 + i * .068, .075, 950)
        ring = np.sin(2 * np.pi * t * freq * 3.23) * np.exp(-t / .037)
        save(f"quiver_seat_{i}", seat + .36 * knock(t, freq, .036) + .11 * ring
             + .45 * np.roll(catch, round(RATE * (.049 - .004 * i))))
    save("quiver_latch", layer(t, "awl_bolt_close", .116, .79, .28)
         + .47 * knock(t, 104, .054)
         + .68 * np.roll(layer(t, "gimlet_rack_bolt", .278, .91, .12), round(RATE * .066)))


if __name__ == "__main__":
    launch("mule_launch", 1.55, .84, 69, .012, .30)
    launch("sam_launch", 1.85, .73, 56, .066, .44)
    launch("quiver_launch", .49, 1.25, 99, .006, .094)
    reload_sounds()
