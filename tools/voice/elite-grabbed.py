#!/usr/bin/env python3
"""What an Elite says when the player has him off the floor in the body slam (executions/scenes/elite.ts `eliteSlam`).

He is cut off half way through his last word by the slam itself (`comms:cut` at the kill). Lines differ in length, so every clip
is padded at its head until the middle of that word is CUT seconds in (`GRABBED_CUT`, executions/voice.ts): one cue, started that
long before the blow, times them all. The clip holds the whole line; the row's text stops where he does.

    PYTHONPATH=<dir with scipy and praat-parselmouth> /opt/wyoming-whisper/bin/python tools/voice/elite-grabbed.py [--port 8080]
    /opt/wyoming-whisper/bin/python tools/voice/chatter-breeze.py --manifest
"""
import argparse
import importlib.util
import json
import os
import sys


HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import breezelib as bl  # noqa: E402


def load(name, file):
    spec = importlib.util.spec_from_file_location(name, os.path.join(HERE, file))
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


ev = load('ev', 'elite-voice.py')
xv = load('xv', 'exec-victim.py')
CUT = 2.3
# The slam takes hold of him about this long before its blow: nobody speaks sooner.
LONGEST = 2.25
LINES = {
    'el1': ['Get your hands off me, vermin!', 'You dare lay hands on me, vermin!', 'Unhand me, you filthy vermin!'],
    'el2': ['Get your hands off me, vermin!', 'Put me down, you little vermin!', 'Let go of me, you filthy vermin!'],
    'el3': ['Get your hands off me, vermin!', 'Put me down, vermin!', 'Let go of me, vermin!'],
    'el4': ['Get your hands off me, vermin!', 'Hands off the armor, vermin!', 'Put me down, you stupid vermin!'],
}
NOTE = 'being hoisted off the ground by an enemy he despises: shouting, furious, strained, fast, outraged, no pauses'


# The voices whose usual manner is slow and grand talk themselves out of a struggle: for this they are only told what is happening.
ROUSED = {
    'el1': 'A very deep, rough-voiced war commander ROARING with rage and effort as he is lifted off his feet, straining, breath bursting out, words tumbling out fast',
    'el3': 'A huge man with a very low gravelly voice BELLOWING in fury as he is heaved off the ground, straining and grunting, fast, no pauses between words',
    'el4': 'A cocky special-operations soldier suddenly hoisted off his feet, shouting in outrage and disbelief, strained, voice rising, fast',
}


def middle(x):
    """Seconds to the middle of the last word, if that word is heard as vermin."""
    _, words = xv.transcribe_words(ev.STT, x)
    if not words or not words[-1]['word'].startswith('vermin'):
        return None
    return (words[-1]['start'] + words[-1]['end']) / 2


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--port', default='8080')
    ap.add_argument('--tries', type=int, default=10)
    ap.add_argument('--only', help='row id prefixes, comma separated')
    args = ap.parse_args()
    voices = ev.load_script()['voices']
    servers = ev.cb.Servers([int(args.port)], 1)
    rows = []
    for voice, lines in LINES.items():
        v = voices[voice]
        for n, text in enumerate(lines, 1):
            rid = f'ch.elite.grabbed.{voice}.{n}'
            if args.only and not any(rid.startswith(o) for o in args.only.split(',')):
                continue
            out = os.path.join(ev.OUT, f'{rid}.{voice}.mp3')
            job = dict(id=rid, key='grabbed', voice=voice, text=text, file=os.path.basename(out),
                       row=dict(concept='elGrabbed', emotion='defiant', channel='shout', priority='critical'))
            good = []
            for k in range(args.tries):
                direction = f'{ROUSED[voice]}.' if voice in ROUSED else f"{v.get('urgent', v['direction'])}; {NOTE}."
                x = bl.pcm(servers.speak(text, voice_id=v['breeze'], instruction=direction, cfg=ev.CFG[k % len(ev.CFG)], seed=ev.seed_for(job, k)))
                ok, score, why, heard = ev.check(x, job)
                if not ok:
                    continue
                y = ev.helmet(x, v['helmet'])
                y, _ = bl.trim(y)
                mid = middle(y)
                if mid is None or mid > LONGEST:
                    continue
                good.append((ev.screaminess(y), mid, y, k))
                if len(good) >= 6:
                    break
            if not good:
                print('FAIL', rid, text)
                continue
            # The angriest take that is quick enough.
            _, mid, y, k = max(good, key=lambda g: g[0])
            m = bl.encode(y, out, -16.0, lead_in=CUT - mid)
            heard = middle(bl.decode(out))
            print(rid, 'take', k, 'lead', round(CUT - mid, 2), 'cut heard at', None if heard is None else round(heard, 2), 'lufs', round(m['lufs'], 1))
            rows.append(dict(id=rid, faction='elite', concept='elGrabbed', criteria={}, unit=None, personality=None, morale_tier=ev.TIERS,
                             text=text.replace('vermin!', 'ver—'), priority='critical', cooldown=0, radio=False, interruptible=True, emotion='defiant',
                             channel='shout', hold=round(m['dur'] + 0.1, 2), direction=NOTE, voice=voice))
    with open(ev.LINES_JSON) as f:
        body = f.read().rstrip()
    have = {r['id'] for r in json.loads(body)}
    new = [r for r in rows if r['id'] not in have]
    if new:
        add = ''.join(',\n  ' + json.dumps(r, ensure_ascii=False, separators=(',', ':')) for r in new)
        with open(ev.LINES_JSON, 'w') as f:
            f.write(body[:-1].rstrip() + add + '\n]\n')
    print('rows appended', len(new))


if __name__ == '__main__':
    main()
