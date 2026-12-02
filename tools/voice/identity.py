"""Does a saved voice keep its identity over many different lines, and does it stay apart from the others? (docs/notes/voices.md)

Renders a fixed set of test lines (real rows of lines.json from every emotion, plus a few written for the four personalities) in each
Breeze voice given, saves the takes, reads them back through speech-to-text, and measures: words heard against the text; the pooled
pitch, formants and brightness of each voice; the distance between every pair of voices (`dprime`, in units of within-voice spread);
and the leave-one-out nearest-centroid accuracy over all the voices, plain and after the in-game radio band-pass (300 Hz to 3.2 kHz).
Voices that are only game files (`t2`, `t3`) can be given as `name=files:<glob of mp3 clips>`.

    PYTHONPATH=<extra libs> /opt/wyoming-whisper/bin/python tools/voice/identity.py --port 8091 --out tools/out/chatter2/id/x \
        trooper1=files:'public/audio/chatter/{id}.t2.mp3' trooper3 trooper4
"""
import argparse
import importlib.util
import json
import os
import sys
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import numpy as np  # noqa: E402

import breezelib as bl  # noqa: E402
import voiceprint as vp  # noqa: E402

spec = importlib.util.spec_from_file_location('cb', os.path.join(HERE, 'chatter-breeze.py'))
cb = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cb)

# Real rows (id -> why), then lines written for the four personalities (the game's rows for them come with squad chatter 2).
ROW_IDS = None  # picked by emotion from lines.json, deterministic


def pick_rows():
    rows = [r for r in json.load(open(os.path.join(cb.CHATTER, 'lines.json')))
            if '{' not in r['text'] and not r['id'].startswith('ch.garrison.air') and 'burn' not in r['id'] and 3 <= len(r['text'].split()) <= 10]
    want = [('calm', 2), ('urgent', 2), ('panic', 2), ('pain', 2), ('afraid', 1), ('cocky', 1), ('defiant', 1), ('hushed', 1), ('grief', 1), ('pleading', 1)]
    out = []
    for emo, n in want:
        pool = sorted([r for r in rows if r['emotion'] == emo], key=lambda r: r['id'])
        step = max(1, len(pool) // n)
        out += pool[::step][:n]
    return out


EXTRA = [
    dict(id='x.rookie.howitzer', text="Is that— is that a howitzer? On his shoulder?", emotion='afraid', radio=False, channel='shout'),
    dict(id='x.wiseguy.send', text="Oh, sure. Send the one guy. That'll go well.", emotion='cocky', radio=False, channel='shout'),
    dict(id='x.stickler.form', text="That is a violation of regulation seven. I am logging it.", emotion='calm', radio=True, channel='radio'),
    dict(id='x.veteran.flat', text="Seen worse. Not much worse. Keep moving.", emotion='calm', radio=False, channel='shout'),
]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('voices', nargs='+')
    ap.add_argument('--port', type=int, default=8080)
    ap.add_argument('--out', required=True)
    ap.add_argument('--cfg', type=float, default=2.4)
    ap.add_argument('--threads', type=int, default=4)
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    lines = pick_rows() + EXTRA
    stt = bl.Stt()
    results = {}
    for v in a.voices:
        name, _, src = v.partition('=')
        takes = {}
        if src.startswith('files:'):
            pat = src[6:]
            for r in lines:
                p = pat.replace('{id}', r['id'])
                if os.path.exists(p): takes[r['id']] = bl.decode(p)
        else:
            def gen(r):
                path = os.path.join(a.out, f"{name}.{r['id']}.pcm")
                if not os.path.exists(path):
                    open(path, 'wb').write(bl.speak(r['text'], port=a.port, voice_id=name, instruction=cb.derive_direction(r), cfg=a.cfg, seed=7))
                return r['id'], bl.pcm(open(path, 'rb').read())
            with ThreadPoolExecutor(a.threads) as ex:
                takes = dict(ex.map(gen, lines))
        rows = []
        for r in lines:
            if r['id'] not in takes: continue
            x = takes[r['id']]
            if bl.analyse(x) is None: continue
            heard = stt.heard(x) if not src.startswith('files:') else ''
            err, n = cb.word_errors(cb.norm_words(r['text']), cb.norm_words(heard)) if heard else (0, 1)
            d = vp.describe(x, r['text'])
            d_radio = vp.describe(vp.bandpass(x), r['text'])
            rows.append(dict(id=r['id'], emotion=r['emotion'], err=err, n=n, heard=heard, plain=d, radio=d_radio))
        results[name] = rows
    names = list(results)
    summary = {}
    for kind in ('plain', 'radio'):
        groups = {n: [r[kind] for r in results[n]] for n in names}
        print(f'--- {kind} ---')
        for n in names:
            p = vp.pool(groups[n])
            print(n.ljust(10), {k: round(v, 1) for k, v in p.items() if k != 'mfcc'})
        for i in range(len(names)):
            for j in range(i + 1, len(names)):
                print(f'  dprime {names[i]} / {names[j]}: {vp.dprime(groups[names[i]], groups[names[j]]):.2f}')
        acc, conf = vp.loo_accuracy(groups)
        print('  leave-one-out accuracy', round(acc, 3), {k: v for k, v in conf.items()})
        summary[kind] = dict(acc=acc, conf=conf)
    for n in names:
        errs = sum(r['err'] for r in results[n])
        words = sum(r['n'] for r in results[n])
        bad = [(r['id'], r['heard']) for r in results[n] if r['err'] > cb.allowed_errors(r['n'], r['emotion'] == 'panic')]
        print(n, 'word errors', errs, 'of', words, 'failed takes', len(bad), bad[:3])
    json.dump(results, open(os.path.join(a.out, 'results.json'), 'w'))


if __name__ == '__main__':
    main()
