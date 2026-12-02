"""Voice design search for the chatter voices (docs/notes/voices.md, "Squad chatter 2").

Breeze invents a voice from a description (voice design: an `instruction` and no `voice_id`); the seed gives different voices from the
same description. This reads a JSON file of prompts, renders every prompt x seed x cfg reading the same reference text, and for each
take writes the numbers it is judged on (words heard against the text, pitch, formants, brightness, loudness) to
`<out>/candidates.json`, with the PCM beside it. A later step picks winners and saves them with `--save-voice` (see the notes).

    PYTHONPATH=<extra libs> /opt/wyoming-whisper/bin/python tools/voice/design.py prompts.json --out tools/out/chatter2/design/r1 \
        --port 8091 --seeds 1-24 --cfg 1.0,2.2

prompts.json: { "refText": "...", "prompts": { "<name>": "<description>", ... } }
"""
import argparse
import json
import os
import sys
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np  # noqa: E402

import breezelib as bl  # noqa: E402
import voiceprint as vp  # noqa: E402


def seeds_of(s):
    out = []
    for part in s.split(','):
        if '-' in part:
            a, b = part.split('-')
            out += list(range(int(a), int(b) + 1))
        else:
            out.append(int(part))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('prompts')
    ap.add_argument('--out', required=True)
    ap.add_argument('--port', type=int, default=8080)
    ap.add_argument('--seeds', default='1-8')
    ap.add_argument('--cfg', default='1.0')
    ap.add_argument('--threads', type=int, default=6)
    a = ap.parse_args()
    spec = json.load(open(a.prompts))
    os.makedirs(a.out, exist_ok=True)
    cands_path = os.path.join(a.out, 'candidates.json')
    cands = json.load(open(cands_path)) if os.path.exists(cands_path) else {}
    jobs = [(n, p, s, float(c)) for n, p in spec['prompts'].items() for s in seeds_of(a.seeds) for c in a.cfg.split(',')]
    jobs = [j for j in jobs if f'{j[0]}.s{j[2]}.c{j[3]}' not in cands]

    def gen(j):
        n, p, s, c = j
        key = f'{n}.s{s}.c{c}'
        path = os.path.join(a.out, key + '.pcm')
        data = bl.speak(spec['refText'], port=a.port, instruction=p, cfg=c, seed=s)
        open(path, 'wb').write(data)
        return key, path, j

    stt = bl.Stt()
    with ThreadPoolExecutor(a.threads) as ex:
        for key, path, j in ex.map(gen, jobs):
            x = bl.pcm(open(path, 'rb').read())
            an = bl.analyse(x)
            if an is None:
                cands[key] = dict(prompt=j[0], seed=j[2], cfg=j[3], dead=True)
                continue
            heard = stt.heard(x)
            d = vp.describe(x, spec['refText'])
            d.update(prompt=j[0], seed=j[2], cfg=j[3], heard=heard,
                     wer=round(bl.wer(bl.words(spec['refText']), bl.words(heard)), 3), dur=an['speech'], clipped=an['clipped'])
            cands[key] = d
            print(key, 'wer', d['wer'], 'f0', round(d['f0_med']), 'F1', round(d['F1']), 'cent', round(d['centroid']), 'dur',
                  round(an['speech'], 1), flush=True)
            json.dump(cands, open(cands_path, 'w'))
    json.dump(cands, open(cands_path, 'w'))


if __name__ == '__main__':
    main()
