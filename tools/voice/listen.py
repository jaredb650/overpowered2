"""A listening file per voice (docs/notes/voices.md, "Squad chatter 2"): ten varied lines in one MP3, 0.7 s apart, and a text index
with the start time of each. The same ten lines in every voice, so they can be heard side by side; and one `compare` file with the
same few lines in all four voices in turn.

    PYTHONPATH=<extra libs> /opt/wyoming-whisper/bin/python tools/voice/listen.py --port 8091 --out tools/out/chatter2/voices
"""
import argparse
import importlib.util
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import numpy as np  # noqa: E402

import breezelib as bl  # noqa: E402

spec = importlib.util.spec_from_file_location('cb', os.path.join(HERE, 'chatter-breeze.py'))
cb = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cb)

LINES = [
    ('calm callout', "All callsigns, this is Alpha. East gate is clear. Holding position.", 'Calm, level, matter-of-fact radio callout, speaking into his radio'),
    ('urgent', "Contact left! Two hostiles, behind the wall!", 'Urgent and loud, clipped, shouting over gunfire'),
    ('panic', "He's on top of us! Get him off! Get him off me!", 'Panicked, breathless, voice cracking, close to screaming'),
    ('pain', "My leg! Oh God, my leg! I can't feel it!", 'Screaming in agony'),
    ('afraid', "Stay close. I don't like this. It's too quiet.", 'Afraid, shaky and rushed, voice trembling'),
    ('hushed', "Quiet. Don't move. He's right outside.", 'Hushed, whispering, tense, trying not to be heard'),
    ('grief', "Hale? Hale, say something. Please, say something.", 'Grieving, voice breaking, choked with loss'),
    ('sarcastic', "Oh, great. A man with a howitzer. Nobody mentioned the howitzer.", 'Dry, sarcastic, deadpan, a smirk in his voice'),
    ('procedural', "Contact logged. Form seven to follow. Please do not die before it is filed.", 'Flat, formal, procedural, by the book, speaking into his radio'),
    ('nervous question', "Is it supposed to do that? Is he supposed to do that?", 'Nervous, worried, quick, asking out loud'),
]


def render(voice, port, seed=5, cfg=2.4):
    out = []
    for name, text, direction in LINES:
        x = bl.pcm(bl.speak(text, port=port, voice_id=voice, instruction=direction, cfg=cfg, seed=seed))
        seg, _ = bl.trim(x)
        i, _ = bl.lufs(seg)
        out.append(seg * 10 ** ((-18.0 - i) / 20))
    return out


def join(takes, path, gap=0.7):
    sil = np.zeros(int(gap * bl.SR), dtype=np.float32)
    starts, parts, t = [], [], 0.0
    for x in takes:
        starts.append(t)
        parts += [x, sil]
        t += len(x) / bl.SR + gap
    allx = np.concatenate(parts)
    peak = np.abs(allx).max()
    if peak > 0.89: allx *= 0.89 / peak
    tmp = path + '.f32'
    allx.astype('<f4').tofile(tmp)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(bl.SR), '-ac', '1', '-i', tmp, '-c:a', 'libmp3lame', '-b:a', '64k', path], check=True)
    os.remove(tmp)
    return starts


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--port', type=int, default=8080)
    ap.add_argument('--out', required=True)
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    pers = json.load(open(os.path.join(cb.CHATTER, 'personalities.json')))
    who = {s: p for p, s in pers['personalities'].items()}
    index = ['# Listening files', '', 'Each file: the same ten lines, 0.7 s apart. Start times in seconds.', '']
    all_takes = {}
    for suffix, voice in pers['voices'].items():
        takes = render(voice, a.port)
        all_takes[suffix] = takes
        path = os.path.join(a.out, f'{voice}-{suffix}-{who[suffix]}.mp3')
        starts = join(takes, path)
        index.append(f'## {os.path.basename(path)}  ({voice}, {who[suffix]})')
        for (name, text, _), s in zip(LINES, starts): index.append(f'- {s:5.1f}s  {name}: "{text}"')
        index.append('')
    # The same lines in turn, voice by voice, line by line: 4 voices x the lines 1, 3, 8, 9.
    picks = [0, 2, 7, 8]
    seq, labels = [], []
    for i in picks:
        for suffix in pers['voices']:
            seq.append(all_takes[suffix][i]); labels.append(f'{LINES[i][0]} - {suffix} {who[suffix]}')
    starts = join(seq, os.path.join(a.out, 'compare-all-four.mp3'))
    index += ['## compare-all-four.mp3  (the same line in t2, t3, t4, t5 in turn)']
    index += [f'- {s:5.1f}s  {l}' for s, l in zip(starts, labels)]
    open(os.path.join(a.out, 'index.md'), 'w').write('\n'.join(index) + '\n')
    print('\n'.join(index))


if __name__ == '__main__':
    main()
