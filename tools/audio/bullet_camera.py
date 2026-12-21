"""Render the two bullet camera packs with Python, NumPy, SciPy and ffmpeg.

Run from the repo root. The cuts use the original files, before the game
removes leading silence. Each row gives a source, placement and cut-in in
milliseconds, length in the mix, initial playback rate and relative level.
"""
from functools import lru_cache
from pathlib import Path
import subprocess

import numpy as np
from scipy.signal import butter, sosfilt

SFX = Path("public/audio/sfx")
RATE = 44100
OUT = SFX / "bulletcam"

# Each cut has its own rate. Keep the sharp fibres close to their natural
# speed while drawing out the movement underneath them. No pitched synth hits.
WOUNDS = [
    [
        ("bullet_impact_8", 0, 23, 252, .88, 0),
        ("exec_knife_twist_2", 22, 9, 368, .68, -4),
        ("exec_elbow_snap_2", 98, 362, 130, .79, -6),
        ("torso_gib_1", 116, 175, 885, .58, -7),
        ("blood_dribble_3", 425, 380, 638, .76, -16),
    ], [
        ("bullet_impact_3", 0, 94, 360, .95, 0),
        ("exec_knife_rip_1", 12, 20, 476, .74, -6),
        ("exec_chop_break_2", 66, 7, 168, .67, -5),
        ("blood_spray_3", 150, 80, 662, .84, -7),
        ("exec_bleed_gush_1", 293, 10, 520, .61, -11),
    ], [
        ("exec_knife_stab_1", 0, 0, 242, .87, 0),
        ("bullet_impact_hard", 7, 90, 528, .81, -3),
        ("exec_neck_snap_1", 51, 118, 340, .91, -6),
        ("blood_squish_short", 132, 137, 696, .73, -5),
        ("blood_dribble_6", 504, 785, 589, .7, -17),
    ], [
        ("bullet_impact_7", 0, 0, 350, .77, 0),
        ("exec_takedown_pull_2", 16, 0, 558, .68, -5),
        ("exec_elbow_snap_1", 92, 122, 246, .87, -7),
        ("blood_spray_1", 237, 38, 686, .69, -9),
    ], [
        ("bullet_impact_2", 0, 123, 245, .85, 0),
        ("exec_chop_break_1", 17, 0, 346, .97, -3),
        ("exec_head_strain_1", 78, 34, 502, .7, -6),
        ("torso_gib_2", 161, 276, 703, .64, -7),
        ("blood_dribble_1", 388, 16, 724, .84, -17),
    ], [
        ("bullet_impact_6", 0, 248, 308, .92, 0),
        ("exec_takedown_stab_1", 10, 0, 181, .76, -3),
        ("exec_knife_rip_2", 57, 0, 234, .53, -6),
        ("exec_elbow_snap_2", 95, 59, 327, .74, -6),
        ("blood_spray_short", 145, 90, 622, .6, -6),
        ("blood_dribble_5", 528, 384, 549, .88, -18),
    ],
]

FRACTURES = [
    [
        ("exec_skull_puncture_1", 0, 0, 227, .93, -1),
        ("head_burst_1", 20, 12, 889, .7, 0),
        ("exec_elbow_snap_1", 49, 361, 282, .79, -4),
        ("blood_spray_4", 223, 184, 591, .74, -9),
        ("blood_dribble_4", 482, 1154, 654, .78, -16),
    ], [
        ("exec_skull_through_2", 0, 0, 389, .82, 0),
        ("exec_neck_snap_2", 18, 76, 300, .94, -2),
        ("torso_gib_3", 82, 22, 450, .68, -4),
        ("exec_head_rip_2", 183, 12, 594, .61, -8),
        ("skull_fragments", 357, 16, 648, .77, -16),
    ], [
        ("bullet_impact_9", 0, 116, 363, .89, -2),
        ("exec_chop_break_2", 26, 0, 156, .87, -1),
        ("head_burst_3", 38, 64, 865, .76, 0),
        ("exec_knife_twist_1", 62, 82, 425, .56, -7),
        ("blood_dribble_2", 518, 682, 530, .8, -14),
    ], [
        ("head_burst_4", 0, 0, 650, .92, 0),
        ("exec_skull_puncture_2", 12, 0, 470, .81, -1),
        ("exec_head_rip_1", 111, 0, 323, .66, -4),
        ("blood_spray_2", 135, 552, 824, .68, -9),
    ], [
        ("exec_skull_through_1", 0, 0, 341, .96, 0),
        ("exec_elbow_snap_1", 35, 0, 307, .71, -2),
        ("head_burst_5", 80, 25, 952, .64, -2),
        ("exec_bleed_gush_2", 172, 53, 550, .71, -10),
        ("blood_dribble_1", 610, 485, 574, .82, -16),
    ], [
        ("exec_chop_break_1", 0, 0, 403, .91, -1),
        ("exec_head_pop_1", 9, 0, 241, .77, -3),
        ("head_burst_2", 39, 39, 763, .78, 0),
        ("skull_fragments", 127, 0, 620, .67, -6),
        ("torso_gib_1", 270, 485, 790, .72, -10),
    ],
]


@lru_cache(None)
def source(name):
    path = SFX / ("exec" if name.startswith("exec_") else "gore3") / (name + ".mp3")
    raw = subprocess.check_output(["ffmpeg", "-v", "error", "-i", str(path),
                                   "-ar", str(RATE), "-ac", "1", "-f", "f32le", "-"])
    return np.frombuffer(raw, dtype="<f4")


def band(x, low, high):
    return sosfilt(butter(2, [low, high], "bandpass", fs=RATE, output="sos"), x)


def samples(ms):
    return round(ms * RATE / 1000)


def cut(name, offset, length, rate, db):
    x = source(name)
    t = np.arange(samples(length)) / RATE
    # Ease down in the sustain. Leave the first contact sharp and remove
    # rumble and brittle top end from the more distant secondary sounds.
    pos = samples(offset) + RATE * rate * (t - .17 * (t - .11 * (1 - np.exp(-t / .11))))
    y = np.interp(pos, np.arange(len(x)), x, right=0)
    y = band(y, 43 if db >= -4 else 114, 12800 if db >= -3 else 7900)
    y *= np.interp(t, [0, .0015, t[-1] * .63, t[-1]], [0, 1, 1, 0])
    # Match the strongest 30 ms, retaining the crest of individual cracks.
    energy = np.cumsum(np.r_[0., y ** 2])
    window = samples(30)
    rms = np.sqrt(np.max(energy[window:] - energy[:-window]) / window)
    return y * (10 ** (db / 20)) / max(rms, .0001)


def render(name, layers):
    out = np.zeros(max(samples(at) + samples(length) for _, at, _, length, _, _ in layers))
    for src, at, offset, length, rate, db in layers:
        x = cut(src, offset, length, rate, db)
        out[samples(at):samples(at) + len(x)] += x
    y = band(np.tanh(out * .37), 37, 15500)
    y[:44] *= np.linspace(0, 1, 44)
    y[-882:] *= np.linspace(1, 0, 882)
    # Match the decoded loudest 50 ms to within 1.2 dB across each bank.
    peak = {"cam_wound_3": .64, "cam_wound_4": .72, "cam_wound_5": .91,
            "cam_fracture_6": .92}.get(name, .78)
    y *= peak / np.max(abs(y))
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(RATE),
                    "-ac", "1", "-i", "-", "-b:a", "192k", str(OUT / (name + ".mp3"))],
                   input=y.astype("<f4").tobytes(), check=True)


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    for group, performances in [("wound", WOUNDS), ("fracture", FRACTURES)]:
        for number, layers in enumerate(performances, 1):
            render(f"cam_{group}_{number}", layers)
