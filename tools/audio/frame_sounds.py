#!/usr/bin/env python3
"""Build the Frame sound bank from the game's existing sound library.

Run python3 tools/audio/frame_sounds.py with NumPy, SciPy and ffmpeg.
Each impact has a ground or hull contact, a delayed mechanical response
and a quieter layer of texture. All times are in seconds.
"""
from functools import cache
from pathlib import Path
import subprocess
import wave

import numpy as np
from scipy import signal

SFX = Path(__file__).resolve().parents[2] / 'public/audio/sfx'
OUT = SFX / 'frame'
RATE = 44100


def samples(seconds):
    return round(seconds * RATE)


@cache
def source(name):
    if name.startswith('generated/'):
        path = Path(__file__).parent / 'frame' / (name.removeprefix('generated/') + '.mp3')
    else:
        path = SFX / (name if name.endswith('.wav') else name + '.mp3')
    raw = subprocess.check_output(['ffmpeg', '-loglevel', 'error', '-i', path,
                                   '-ac', '1', '-ar', str(RATE), '-f', 'f32le', '-'])
    return np.frombuffer(raw, '<f4').astype(float)


def rms_peak(x):
    # Moving 50 ms window. Give narrow, sharp contacts room to breathe.
    level = np.cumsum(np.r_[0, x*x])
    width = min(samples(.05), len(x))
    return np.sqrt(max(level[width:] - level[:-width]) / width)


def layer(name, gain, speed=1., delay=0., start=0., length=None, band=(34, 11000), attack=.001, tail=.055):
    raw = source(name)[samples(start):]
    if length:
        raw = raw[:samples(length * speed)]
    ratio = round(speed * 100)
    x = signal.resample_poly(raw, 100, ratio)
    x = signal.sosfilt(signal.butter(2, band, 'bandpass', fs=RATE, output='sos'), x)
    t = np.arange(len(x)) / RATE
    x *= np.sin(np.minimum(t / attack, 1) * np.pi / 2)**2
    x *= np.sin(np.minimum((len(x)/RATE - t) / tail, 1) * np.pi / 2)**2
    x *= gain / max(rms_peak(x), np.max(abs(x)) / 8)
    return samples(delay), x


def mix(name, seconds, *layers, loop=False):
    seam = samples(.32) if loop else 0
    n = samples(seconds)
    x = np.zeros(n + seam)
    for offset, part in layers:
        end = min(len(x), offset + len(part))
        x[offset:end] += part[:end-offset]
    if loop:
        # Keep the start of the crossfade on the continuation of the last cycle.
        alpha = np.linspace(0, np.pi / 2, seam)
        x[:seam] = np.sin(alpha) * x[:seam] + np.cos(alpha) * x[n:]
        x = x[:n]
        x = signal.resample_poly(x, 1, 2, padtype='wrap')
    else:
        fade = samples(min(.12, seconds * .28))
        x[-fade:] *= np.cos(np.linspace(0, np.pi/2, fade))**2
    x = np.tanh(x * (.31 / rms_peak(x)))
    x *= .78 / np.max(abs(x))
    if loop:
        # The browser resamples each end independently. Put the wrap inside
        # a quiet few samples so interpolation against zero cannot add a click.
        energy = np.convolve(x[:4096]**2, np.ones(8), 'valid')
        x = np.roll(x, -(int(np.argmin(energy)) + 4))
        with wave.open(str(OUT / f'{name}.wav'), 'wb') as f:
            f.setparams((1, 2, RATE // 2, len(x), 'NONE', 'NONE'))
            f.writeframes(np.round(x * 32767).astype('<i2').tobytes())
    else:
        subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-f', 'f32le', '-ar', str(RATE),
                        '-ac', '1', '-i', '-', '-b:a', '144k', OUT / f'{name}.mp3'],
                       input=x.astype('<f4').tobytes(), check=True)


def startup():
    # The second static burst catches the picture dropping out before sync.
    mix('monitor', .56,
        layer('generated/monitor', .8, .73, length=.34, band=(160, 7200)),
        layer('generated/raster', .52, .77, .048, length=.19, band=(550, 6500)),
        layer('generated/raster', .63, .62, .253, length=.30, band=(390, 5900)))
    mix('spool', 1.78,
        layer('generated/spool', 1, 1.07, band=(46, 3700), attack=.07, tail=.30),
        layer('generated/turbine', .48, 1.16, .04, .12, 1.72, (180, 3800), .38, .47))
    mix('link', .72,
        layer('generated/link', 1, .81, band=(230, 4800)),
        layer('generated/link', .26, .61, .025, length=.64, band=(180, 2200)))


def chassis():
    mix('boot', 1.94,
        layer('guns/autocannon_seat', .8, .72),
        layer('office/door_close', 1, .78, .082),
        layer('generated/hydraulics', .33, .92, .12, .17, 1.41, (155, 2700), .16, .53),
        layer('generated/ram', .58, .76, .86, .146),
        layer('generated/valve', .24, .64, 1.01, band=(330, 6500)),
        layer('tiamat_bootup', .66, .89, .12, .11, band=(38, 245), attack=.22),
        layer('guns/autocannon_rack', .51, .77, .68),
        layer('ragdoll/mech_ragdoll_bump_2', .63, .91, .97),
        layer('burn/wp_sizzle_loop_3', .12, .58, 1.02, .3, .7, (950, 6200), .018, .55))
    mix('eject', .95,
        layer('guns/autocannon_out', .9, .76),
        layer('office/door_stop', .65, .69, .06),
        layer('generated/valve', .62, .63, .051, band=(340, 6500)),
        layer('generated/plate', .53, .69, .113),
        layer('ragdoll/mech_ragdoll_bump_1', .65, .86, .23))
    mix('latch', .345, layer('office/door_latch', .7, .81),
        layer('guns/harrow2_bolt_lock', .44, .77, .023),
        layer('ragdoll/ragdoll_armor_thud_3', .91, .95, .04))
    mix('lock', .22, layer('guns/harrow2_bolt_lock', .85, 1.03),
        layer('office/door_latch', .84, 1.11, .043))
    mix('vent', .77, layer('guns/autocannon_out', .72, .76, length=.19),
        layer('generated/valve', .76, .59, .026, band=(540, 6500)),
        layer('vehicles/aircraft_missile_fire', .53, .94, .03, .27, .73, (185, 2400), .015, .57))
    # The idle rumble is chassis conduction. Keep it out of the brighter
    # hydraulic loop so the idle does not double in level during turns.
    mix('core_loop', 3.42,
        layer('generated/idle', 1, 1.04, start=.095, band=(35, 410)),
        layer('generated/hydraulics', .15, .79, start=.12, band=(185, 1800)),
        layer('burn/napalm_burning_loop', .18, .77, start=.34, band=(80, 940)), loop=True)
    mix('servo_loop', 2.8,
        layer('generated/hydraulics', 1, .92, start=.09, band=(160, 3600)),
        layer('ragdoll/mech_ragdoll_scrape_loop', .31, .67, start=.16, band=(310, 2850)),
        layer('guns/minigun_spin_loop', .19, .55, band=(245, 1550)), loop=True)


def impacts():
    for i, (shoe, lock, delay, rate) in enumerate([(1, 3, .042, .94), (4, 4, .068, .85),
                                                  (5, 1, .056, .78), (1, 2, .078, .82),
                                                  (4, 5, .047, .9)], 1):
        mix(f'step_{i}', .67,
            layer(f'ragdoll/ragdoll_armor_thud_{i%4+1}', .78, rate),
            layer('tiamat_footstep', .76, 1.63 + i*.05, .004, .037, .48, (49, 220), .007, .26),
            layer('generated/plate', .48, rate-.17, .004, length=.43, band=(135, 5200), tail=.18),
            layer('generated/ram', .5, rate-.1, delay, .149, .34, (95, 3900)),
            layer(f'ragdoll/mech_ragdoll_impact_{shoe}', .31, rate, .008, 0, .29, (130, 4100), .002, .16),
            layer(f'ragdoll/mech_ragdoll_bump_{lock}', .41, .71, delay, band=(180, 5600)),
            layer('generated/valve', .13, rate-.21, delay+.045, .02, .37, (500, 4650), .016, .16))
    for i in range(1, 4):
        mix(f'land_{i}', 1.13,
            layer(f'vehicles/veh_hit_light_{[1,4,7][i-1]}', .85, .86),
            layer(f'stomp_impact_{i}', .95, 1.08, .008, .033, band=(36, 320)),
            layer(f'ragdoll/mech_ragdoll_impact_{i+1}', .54, .73, .038 + .01*i, band=(190, 4600)),
            layer('generated/ram', .69, .7 + .048*i, .063 + .014*i, .148),
            layer('destruction/concrete_destroyed_1', .21, .89, .092, .34, .88, (350, 6100)))
        mix(f'armor_{i}', .74,
            layer(f'vehicles/veh_hit_light_{[4,5,1][i-1]}', .87, .93),
            layer(f'auger/auger_impact_metal_{i}', .8, .88, .006),
            layer(f'ragdoll/mech_ragdoll_bump_{i+2}', .41, .83, .013 + .008*i))
        mix(f'punch_{i}', .7,
            layer(f'ragdoll/ragdoll_armor_thud_{i}', .93, .77),
            layer(f'auger/auger_impact_armor_{i}', .82, 1.04, .008, length=.47, tail=.25),
            layer(f'ragdoll/mech_ragdoll_impact_{i}', .58, .76, .018, band=(140, 5900)),
            layer('generated/ram', .67, .82 + .045*i, .027 + .009*i, .148))
    mix('stomp', 1.92,
        layer('vehicles/veh_hit_light_4', 1, .86),
        layer('stomp_impact_4', 1.1, .97, .003, band=(34, 530)),
        layer('destruction/concrete_destroyed_4', .72, 1.07, .035, .075, 1.67, tail=.82),
        layer('generated/ram', .75, .61, .045, .149),
        layer('generated/plate', .38, .73, .076),
        layer('destruction/concrete_destroyed_1', .35, .9, .153, .4, 1.47, (260, 7500), .02, .72))
    mix('crush', 1.36,
        layer('destruction/sheet_metal_destroyed_3', .92, .86),
        layer('vehicles/veh_hit_heavy_3', .66, 1.08, .02, .03, 1.22, (70, 6800), .006, .83),
        layer('destruction/metal_plate_destroyed_1', .65, 1.12, .14, .49, 1.03, (80, 4200), .01, .5))


def contacts():
    # Original ElevenLabs single hits in tools/audio/frame. Keep the initial crack dry
    # and on frame zero. Let the weight arrive under it, then the hardware rattle.
    mix('roundhouse', 1.02,
        layer('generated/roundhouse', 1.12, .93),
        layer('generated/knuckle', .63, 1.13, .004, length=.28, band=(115, 5600)),
        layer('stomp_impact_4', .91, .85, .012, band=(34, 255)),
        layer('generated/breaker', .62, .73, .042, band=(165, 8200)),
        layer('generated/valve', .27, .58, .078, band=(570, 8200), tail=.4))
    mix('knuckle', .53,
        layer('generated/knuckle', 1, .96),
        layer('auger/auger_impact_armor_2', .56, 1.1, .008, band=(275, 8500)),
        layer('generated/ram', .46, .95, .043, .148, length=.42, tail=.27))
    mix('breaker', .86,
        layer('generated/breaker', 1, .93),
        layer('generated/plate', .71, .85, .004, band=(230, 9700)),
        layer('stomp_impact_1', .68, .97, .013, .018, .55, (39, 240)),
        layer('generated/ram', .49, .74, .073, .148, length=.53, tail=.29))
    mix('shear', .72,
        layer('generated/shear', 1, .88),
        layer('generated/knuckle', .55, 1.14, .003, band=(53, 540)),
        layer('katana/katana_hit_machine_2', .51, 1.03, .009, band=(280, 8800)),
        layer('generated/arc', .31, .79, .038, .83, .47, (340, 8600), .009, .36))


def thrust():
    mix('boost', .88, layer('guns/autocannon_seat', .46, .86),
        layer('vehicles/aircraft_missile_fire', .96, .91, .019, length=.81, tail=.56),
        layer('generated/turbine', .77, .91, .026, .22, .79, (74, 5200), .046, .54),
        layer('stomp_impact_1', .75, 1.25, .007, .018, .4, (39, 210), .002, .22))
    mix('thrust_loop', 3.55,
        layer('generated/turbine', 1, .87, start=.21, band=(60, 6800)),
        layer('warthog_flyby.wav', .61, .61, start=.07, band=(45, 330)),
        layer('burn/napalm_burning_loop', .64, .8, start=.28, band=(42, 1250)), loop=True)
    mix('coast', 1.38,
        layer('generated/turbine', .89, .81, 0, .76, 1.31, (95, 3100), .033, 1.19),
        layer('guns/minigun_spindown', .28, .74, .012, .17, 1.14, (140, 1400), .04, .87),
        layer('generated/valve', .33, .58, .044, band=(670, 6200)))
    mix('dive', .49, layer('guns/autocannon_rack', .77, .95),
        layer('katana/katana_whoosh_low_1', .75, .75, .015),
        layer('rocket_fire', .64, .84, 0, .14, .46, (95, 4600), .045, .25))


def sword():
    mix('blade_loop', 1.92,
        layer('katana/katana_energy_hum', .83, .71, band=(49, 1100)),
        layer('generated/arc', .52, .58, start=.41, band=(520, 6600)),
        layer('burn/napalm_burning_loop', .55, .91, start=.48, band=(105, 1410)), loop=True)
    mix('ready', .34, layer('guns/harrow2_bolt_slap', .7, .81),
        layer('generated/arc', .64, .54, .008, .087, .26, (220, 6800), .005, .18),
        layer('ragdoll/ragdoll_armor_thud_4', .81, 1.09, .01))
    for i in range(1, 4):
        mix(f'blade_{i}', .47,
            layer('generated/blade', .86, .82 + .07*i, band=(43, 7400)),
            layer(f'katana/katana_whoosh_low_{i}', .56, .87, .012),
            layer(f'katana/katana_energy_swing_{1+i%2}', .59, .84, .014, band=(125, 7400)),
            layer('30mmShell_flyBy', .36, .83, 0, .348, .31, (340, 4300), .045, .17),
            layer('generated/arc', .24, .61, .069, i*.39, .28, (440, 6400), .009, .21))
        mix(f'slice_{i}', .59,
            layer(f'katana/katana_hit_machine_{i}', .75, .91, band=(52, 7800)),
            layer('generated/arc', .58, .67, .008, .65*i, .27, (260, 7700), .004, .183),
            layer(f'vehicles/veh_hit_light_{[1,4,5][i-1]}', .68, 1.14, .003, length=.39, tail=.22))
    mix('cleave', .94, layer('katana/katana_dash_slash_1', .79, .79),
        layer('katana/katana_whoosh_low_2', .85, .72),
        layer('vehicles/aircraft_missile_fire', .54, .88, .075, .08, .83, (84, 3100), .035, .61),
        layer('generated/arc', .38, .62, .044, 1.7, .68, (730, 7100), .046, .55))
    mix('impale', .86, layer('guns/autocannon_rack', .68, 1.03),
        layer('generated/arc', .59, .54, .017, .05, .5, (145, 5900), .004, .29),
        layer('vehicles/aircraft_missile_fire', .66, 1.19, .009, length=.7, tail=.48),
        layer('auger/auger_impact_armor_1', .8, .92, .026, length=.61, tail=.34))


if __name__ == '__main__':
    OUT.mkdir(exist_ok=True)
    startup()
    chassis()
    impacts()
    contacts()
    thrust()
    sword()
