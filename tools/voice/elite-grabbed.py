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
# (what is spoken, what the feed shows of it). One insult each about vermin, the rest his own; no two voices share a line.
LINES = {
    'el1': [('You dare lay hands on me, vermin!', 'You dare lay hands on me, ver—'),
            ('I kneel to no one, heretic!', 'I kneel to no one, here—'),
            ('You cannot break the faithful!', 'You cannot break the faith—'),
            ('My brothers will hunt you forever!', 'My brothers will hunt you fore—'),
            ('Put me down and die with honor!', 'Put me down and die with hon—')],
    'el2': [('Get your hands off me, vermin!', 'Get your hands off me, ver—'),
            ("I'm gonna rip your throat out, you bastard!", "I'm gonna rip your throat out, you bas—"),
            ('Put me down and fight me, coward!', 'Put me down and fight me, cow—'),
            ("Oh, you're dead! You're so dead, contractor!", "Oh, you're dead! You're so dead, contrac—"),
            ('Quit squeezing, you stupid gorilla!', 'Quit squeezing, you stupid goril—')],
    'el3': [('Let go of me, vermin!', 'Let go of me, ver—'),
            ('Nobody lifts me! Nobody!', 'Nobody lifts me! Nobo—'),
            ('Too heavy for you, weakling!', 'Too heavy for you, weak—'),
            ("I'll crush your skull, insect!", "I'll crush your skull, ins—"),
            ('Wrong man to pick up, stupid!', 'Wrong man to pick up, stu—')],
    'el4': [('Put me down, you stupid vermin!', 'Put me down, you stupid ver—'),
            ('Buy me a drink first, asshole!', 'Buy me a drink first, ass—'),
            ('You know what this armor costs, buddy?', 'You know what this armor costs, bud—'),
            ('You are making a very big mistake!', 'You are making a very big mis—'),
            ("Seriously? You're hugging me, sweetheart?", "Seriously? You're hugging me, sweet—")],
}
NOTE = 'being hoisted off the ground by an enemy he despises: shouting, furious, strained, fast, outraged, no pauses'


# The voices whose usual manner is slow and grand talk themselves out of a struggle: for this they are only told what is happening.
ROUSED = {
    'el1': 'A very deep, rough-voiced war commander ROARING with rage and effort as he is lifted off his feet, straining, breath bursting out, words tumbling out fast',
    'el3': 'A huge man with a very low gravelly voice BELLOWING in fury as he is heaved off the ground, straining and grunting, fast, no pauses between words',
    'el4': 'A cocky special-operations soldier suddenly hoisted off his feet, shouting in outrage and disbelief, strained, voice rising, fast',
}

_FIGHT = 'He is being crushed in a bear hug and lifted off his feet: he grunts, fights for breath and forces the words out in a hoarse furious scream, fast'
STRUGGLE = {
    'el1': f'A very deep, rough, booming male voice at the top of his lungs. {_FIGHT}.',
    'el2': f'A raspy, vicious shock trooper. {_FIGHT}.',
    'el3': f'A huge man, very low gravelly voice. {_FIGHT}.',
    'el4': f'A cocky special-operations soldier. {_FIGHT}.',
}


def middle(x):
    """Seconds to the middle of the last word (the take's words are checked before this)."""
    _, words = xv.transcribe_words(ev.STT, x)
    if not words:
        return None
    return (words[-1]['start'] + words[-1]['end']) / 2


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--port', default='8080')
    ap.add_argument('--tries', type=int, default=10)
    ap.add_argument('--first-take', type=int, default=0, help='other seeds than the takes already tried')
    ap.add_argument('--struggle', action='store_true', help='more fight in it')
    ap.add_argument('--force', action='store_true', help='make clips again that are there')
    ap.add_argument('--only', help='row id prefixes, comma separated')
    args = ap.parse_args()
    voices = ev.load_script()['voices']
    servers = ev.cb.Servers([int(args.port)], 1)
    rows = []
    for voice, lines in LINES.items():
        v = voices[voice]
        for n, (text, shown) in enumerate(lines, 1):
            rid = f'ch.elite.grabbed.{voice}.{n}'
            if args.only and not any(rid.startswith(o) for o in args.only.split(',')):
                continue
            out = os.path.join(ev.OUT, f'{rid}.{voice}.mp3')
            row = dict(id=rid, faction='elite', concept='elGrabbed', criteria={}, unit=None, personality=None, morale_tier=ev.TIERS,
                       text=shown, priority='critical', cooldown=0, radio=False, interruptible=True, emotion='defiant',
                       channel='shout', direction=NOTE, voice=voice)
            if os.path.exists(out) and not args.force:
                rows.append(row | dict(hold=round(bl.measure(out)['dur'] + 0.1, 2)))
                continue
            job = dict(id=rid, key='grabbed', voice=voice, text=text, file=os.path.basename(out),
                       row=dict(concept='elGrabbed', emotion='defiant', channel='shout', priority='critical'))
            good = []
            for k in range(args.first_take, args.first_take + args.tries):
                direction = f'{ROUSED[voice]}.' if voice in ROUSED else f"{v.get('urgent', v['direction'])}; {NOTE}."
                if args.struggle:
                    direction = STRUGGLE[voice]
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
            rows.append(row | dict(hold=round(m['dur'] + 0.1, 2)))
    if args.only:
        return
    with open(ev.LINES_JSON) as f:
        body = f.read().rstrip()
    # These rows are the last of the table: written again whole, nothing before them moves.
    lines = [l for l in body[:-1].rstrip().split('\n') if '"concept":"elGrabbed"' not in l]
    lines[-1] = lines[-1].rstrip(',')
    add = ''.join(',\n  ' + json.dumps(r, ensure_ascii=False, separators=(',', ':')) for r in rows)
    with open(ev.LINES_JSON, 'w') as f:
        f.write('\n'.join(lines) + add + '\n]\n')
    print('rows', len(rows))


if __name__ == '__main__':
    main()
