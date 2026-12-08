#!/usr/bin/env python3
"""Elite Troops chatter: voices tools/voice/elite-lines.json with the local Breeze TTS 2 and appends its rows to lines.json.

    export PYTHONPATH=<dir with scipy and praat-parselmouth>
    /opt/wyoming-whisper/bin/python tools/voice/elite-voice.py --clips          # voice every missing clip (resumable)
    /opt/wyoming-whisper/bin/python tools/voice/elite-voice.py --rows           # append the rows to lines.json (append-only)
    /opt/wyoming-whisper/bin/python tools/voice/elite-voice.py --recheck        # read every written clip back
    /opt/wyoming-whisper/bin/python tools/voice/elite-voice.py --listen <dir>   # one listening file per voice
    /opt/wyoming-whisper/bin/python tools/voice/chatter-breeze.py --manifest    # rebuild the chatter manifest

One line is one row and one clip: `public/audio/chatter/ch.elite.<key>.<voice>.<n>.<voice>.mp3`, 24 kHz mono 32 kbit/s. Each take is
checked (words by speech-to-text, no clipping, no long silence, a length that fits the words), then the voice's helmet filter is
applied, it is levelled to -18 LUFS (screams -16, as the burn lines) with the peak under -1 dBFS, and the written MP3 is read back.
el1 is meant to be deep: among passing takes its lowest-pitched one is kept. Nothing here talks to a paid service.
"""
import argparse
import hashlib
import importlib.util
import json
import os
import re
import subprocess
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import breezelib as bl  # noqa: E402

spec = importlib.util.spec_from_file_location('cb', os.path.join(HERE, 'chatter-breeze.py'))
cb = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cb)
# "Hah!" is a laugh, not a word: speech-to-text writes it "Ha", "Ah" or leaves it out.
cb.INTERJ = re.compile(r'^(hah+|heh+|a+h*|ah+|a+r*g+h*|o+h*|oh+|u+h*|uh+|huh+|ugh+|ng+h*|gah|agh|hn+g*|mm+|hm+|ha+|he+|argh+|aah+|ooh+|ow+|eh+|er+|um+)$')

REPO = cb.REPO
LINES_JSON = os.path.join(cb.CHATTER, 'lines.json')
SCRIPT = os.path.join(HERE, 'elite-lines.json')
OUT = os.path.join(REPO, 'public', 'audio', 'chatter')
WORK = os.path.join(REPO, 'tools', 'out', 'elite-voices', 'gen')
VOICES = ('el1', 'el2', 'el3', 'el4')
TIERS = ['high', 'medium', 'low', 'desperate']
CFG = [2.3, 2.0, 2.5, 2.2, 2.7, 2.4, 2.1]
# The longest a clip may be: the game gives a voice slot back after 9 s (ui/hud/voices.ts, MAX_PLAY_AGE).
LONGEST = 8.6
# el1's median pitch (Hz) a take should stay under: the point of the deeper take. Shouts and screams run higher.
EL1_PITCH = 150.0


def concept_of(key):
    return 'el' + key[0].upper() + key[1:]


def load_script():
    with open(SCRIPT) as f:
        return json.load(f)


def jobs_of(script):
    """Every line of the script, in the order its rows are appended: by key, then voice, then number."""
    out = []
    for key, k in script['keys'].items():
        for voice in VOICES:
            for n, text in enumerate(k.get(voice, []), 1):
                v = script['voices'][voice]
                rid = f'ch.elite.{key}.{voice}.{n}'
                channel = k.get('channel') or ('radio' if k.get('radio') else 'shout')
                out.append(dict(
                    id=rid, key=key, voice=voice, n=n, text=text, file=f'{rid}.{voice}.mp3', breeze=v['breeze'], helmet=v['helmet'],
                    # A scream is directed on its own: the voice's usual manner ("flat", "unhurried") would talk it out of screaming.
                    direction=f"{k['direction']}." if k.get('alone') else f"{v.get(k['emotion'], v['direction'])}; {k['direction']}.",
                    lufs=float(k.get('lufs', -18.0)),
                    row=dict(concept=concept_of(key), emotion=k['emotion'], channel=channel, priority=k['priority'])))
    return out


def row_of(job, script, seconds):
    """The lines.json row for a job. `hold` is his clip's length: his voice is busy that long."""
    k = script['keys'][job['key']]
    return dict(
        id=job['id'], faction='elite', concept=job['row']['concept'], criteria={}, unit=None, personality=None, morale_tier=TIERS,
        text=job['text'], priority=k['priority'], cooldown=k['cooldown'], radio=bool(k.get('radio')),
        interruptible=k['priority'] != 'critical', emotion=k['emotion'], channel=job['row']['channel'], hold=round(seconds + 0.1, 2),
        # The row is bundled into the game, so it carries the moment's short note; the voice's own manner is in elite-lines.json.
        direction=k['direction'], voice=job['voice'])


def pitch(x):
    import parselmouth
    p = parselmouth.Sound(x.astype(np.float64), bl.SR).to_pitch_ac(time_step=0.01, pitch_floor=50, pitch_ceiling=500)
    f = p.selected_array['frequency']
    f = f[f > 0]
    return float(np.median(f)) if len(f) else 0.0


STT = cb.STT
STT_LOCK = cb.STT_LOCK


def check(x, job):
    """(ok, score, reasons, heard) of a take against its line. Lower score is better."""
    reasons = []
    an = bl.analyse(x)
    if an is None:
        return False, 9.9, ['silent'], ''
    text = job['text']
    n = max(1, len(cb.norm_words(text)))
    if an['clipped'] > 2:
        reasons.append(f"clipped {an['clipped']}")
    # The heavy speaks in short statements with a pause between; a big radio moment pauses too.
    gap_ok = 1.25 if job['voice'] == 'el3' or job['key'] in ('advisorTeamWiped', 'mercyShot', 'lastAlive', 'burnBreach') else 0.95
    if an['longest_gap'] > gap_ok:
        reasons.append(f"gap {an['longest_gap']:.1f}s")
    if an['speech'] < 0.10 * n:
        reasons.append(f"short {an['speech']:.2f}s")
    if an['speech'] > min(LONGEST, 0.75 * n + 1.8):
        reasons.append(f"long {an['speech']:.1f}s")
    if an['top'] < -40:
        reasons.append('quiet')
    with STT_LOCK:
        heard = STT.heard(x)
    wok, score, why = cb.words_ok(text, heard, job['row'])
    if not wok:
        reasons.append(why)
    return not reasons, score + 0.05 * len(reasons), reasons, heard


def screaminess(x):
    """How much of a scream a take is, as the burn lines were picked: louder, brighter and higher is more."""
    seg, _ = bl.trim(x)
    spec = np.abs(np.fft.rfft(seg)) ** 2
    centroid = float((spec * np.fft.rfftfreq(len(seg), 1 / bl.SR)).sum() / (spec.sum() + 1e-12))
    return pitch(x) / 100.0 + bl.lufs(seg)[0] / 6.0 + centroid / 700.0


def helmet(x, chain):
    seg, _ = bl.trim(x)
    p = subprocess.run(['ffmpeg', '-v', 'error', '-f', 'f32le', '-ar', str(bl.SR), '-ac', '1', '-i', '-', '-af', chain,
                        '-f', 'f32le', '-ar', str(bl.SR), '-ac', '1', '-'], input=seg.astype('<f4').tobytes(), capture_output=True, check=True)
    return np.frombuffer(p.stdout, dtype='<f4').copy()


def seed_for(job, k):
    return int(hashlib.sha1(f"{job['file']}#{k}".encode()).hexdigest()[:7], 16)


def make(job, args, lock):
    out = os.path.join(OUT, job['file'])
    takes = []
    scream = job['row']['channel'] == 'scream'
    deep = job['voice'] == 'el1' and not scream
    for k in range(args.first_take, args.first_take + args.tries):
        data = args.servers.speak(job['text'], voice_id=job['breeze'], instruction=job['direction'], cfg=CFG[k % len(CFG)],
                                  seed=seed_for(job, k))
        x = bl.pcm(data)
        ok, score, reasons, heard = check(x, job)
        f0 = pitch(x) if ok else 0.0
        final = None
        if ok:
            part = out + f'.take{k}.mp3'
            m = bl.encode(helmet(x, job['helmet']), part, job['lufs'])
            ok2, score2, reasons2, heard2 = check(bl.decode(part), job)  # the take as the game plays it
            if ok2 and m['peak'] <= -0.9 and abs(m['lufs'] - job['lufs']) <= 1.0 and m['dur'] <= LONGEST + 0.2:
                final = dict(path=part, m=m, heard=heard2, f0=f0, score=score2, take=k, scream=screaminess(x) if scream else 0.0)
            else:
                reasons = reasons2 or [f"file peak {m['peak']} lufs {m['lufs']} dur {m['dur']:.1f}"]
                os.remove(part)
        takes.append(dict(ok=final is not None, final=final, score=score, reasons=reasons, heard=heard, take=k, x=x))
        good = [t['final'] for t in takes if t['ok']]
        # Enough once one passes; el1 asks for a low one (up to four passing takes to choose from); a scream hears all its takes.
        if good and not scream and (not deep or min(g['f0'] for g in good) <= EL1_PITCH or len(good) >= 4):
            break
    good = [t['final'] for t in takes if t['ok']]
    res = dict(file=job['file'], text=job['text'], voice=job['voice'], takes=len(takes))
    if good:
        if scream:
            best = max(good, key=lambda g: g['scream'])
        elif deep:
            best = min(good, key=lambda g: (g['f0'] > EL1_PITCH, round(g['score'], 1), g['f0']))
        else:
            best = min(good, key=lambda g: round(g['score'], 2))
        os.replace(best['path'], out)
        for g in good:
            if os.path.exists(g['path']):
                os.remove(g['path'])
        res.update(ok=True, heard=best['heard'], f0=round(best['f0']), lufs=round(best['m']['lufs'], 1), peak=round(best['m']['peak'], 1),
                   dur=round(best['m']['dur'], 2), take=best['take'])
    else:
        worst = min(takes, key=lambda t: t['score'])
        os.makedirs(os.path.join(WORK, 'failed'), exist_ok=True)
        (np.clip(worst['x'], -1, 1) * 32767).astype('<i2').tofile(os.path.join(WORK, 'failed', job['file'] + '.pcm'))
        res.update(ok=False, heard=worst['heard'], reasons=worst['reasons'])
    with lock, open(os.path.join(WORK, 'ledger.jsonl'), 'a') as f:
        f.write(json.dumps(res) + '\n')
    return res


def clips(script, args):
    jobs = jobs_of(script)
    if args.only:
        jobs = [j for j in jobs if any(j['id'].startswith(o) for o in args.only.split(','))]
    todo = [j for j in jobs if not os.path.exists(os.path.join(OUT, j['file']))]
    print(json.dumps(dict(planned=len(jobs), todo=len(todo))), flush=True)
    if not todo:
        return
    os.makedirs(WORK, exist_ok=True)
    args.servers = cb.Servers([int(p) for p in args.port.split(',')], args.streams)
    lock = threading.Lock()
    done = ok = 0
    t0 = time.time()
    with ThreadPoolExecutor(args.streams * len(args.port.split(',')) + 3) as ex:
        for r in ex.map(lambda j: make(j, args, lock), todo):
            done += 1
            ok += r['ok']
            if not r['ok']:
                print('FAIL', r['file'], r['reasons'], repr(r['heard']), flush=True)
            if done % 25 == 0:
                rate = done / (time.time() - t0)
                print(json.dumps(dict(done=done, of=len(todo), ok=ok, eta_min=round((len(todo) - done) / rate / 60, 1))), flush=True)
    print(json.dumps(dict(done=done, ok=ok, failed=done - ok, minutes=round((time.time() - t0) / 60, 1))))


def rows(script):
    """Append the script's rows after the last row of lines.json; a row already there (by id) is never moved or rewritten."""
    jobs = jobs_of(script)
    with open(LINES_JSON) as f:
        body = f.read()
    have = {r['id'] for r in json.loads(body)}
    new = []
    missing = []
    for j in jobs:
        if j['id'] in have:
            continue
        p = os.path.join(OUT, j['file'])
        if not os.path.exists(p):
            missing.append(j['file'])
            continue
        new.append(row_of(j, script, bl.measure(p)['dur']))
    if missing:
        sys.exit(f'{len(missing)} clips missing, no rows written: {missing[:8]}')
    if new:
        body = body.rstrip()
        assert body.endswith(']')
        body = body[:-1].rstrip()
        add = ''.join(',\n  ' + json.dumps(r, ensure_ascii=False, separators=(',', ':')) for r in new)
        with open(LINES_JSON, 'w') as f:
            f.write(body + add + '\n]\n')
    print(json.dumps(dict(appended=len(new), already=len(jobs) - len(new))))


def recheck(script):
    """Every written clip of the script: there, not silent, not clipped, level and peak right, and the words heard again."""
    bad = []
    stats = {v: dict(clips=0, bytes=0, seconds=0.0, lufs=[], peak=[], f0=[]) for v in VOICES}
    for j in jobs_of(script):
        p = os.path.join(OUT, j['file'])
        if not os.path.exists(p):
            bad.append(dict(file=j['file'], why=['missing']))
            continue
        x = bl.decode(p)
        m = bl.measure(p)
        ok, score, reasons, heard = check(x, j)
        if m['peak'] > -0.9:
            reasons.append(f"peak {m['peak']}")
        if abs(m['lufs'] - j['lufs']) > 1.0:
            reasons.append(f"lufs {m['lufs']}")
        s = stats[j['voice']]
        s['clips'] += 1
        s['bytes'] += os.path.getsize(p)
        s['seconds'] += m['dur']
        s['lufs'].append(m['lufs'] - j['lufs'])
        s['peak'].append(m['peak'])
        if j['row']['channel'] != 'scream':
            s['f0'].append(pitch(x))
        if reasons:
            bad.append(dict(file=j['file'], why=reasons, text=j['text'], heard=heard))
    summary = {v: dict(clips=s['clips'], mb=round(s['bytes'] / 1048576, 2), minutes=round(s['seconds'] / 60, 1),
                       lufs_off_min=round(min(s['lufs']), 2), lufs_off_max=round(max(s['lufs']), 2), peak_max=max(s['peak']),
                       pitch_median=round(float(np.median(s['f0']))), pitch_p90=round(float(np.percentile(s['f0'], 90))))
               for v, s in stats.items() if s['clips']}
    total = sum(s['bytes'] for s in stats.values())
    print(json.dumps(dict(voices=summary, total_clips=sum(s['clips'] for s in stats.values()), total_mb=round(total / 1048576, 2),
                          problems=len(bad)), indent=1))
    for b in bad:
        print('PROBLEM', json.dumps(b))
    os.makedirs(WORK, exist_ok=True)
    with open(os.path.join(WORK, 'recheck.json'), 'w') as f:
        json.dump(dict(voices=summary, problems=bad), f, indent=1)


def listen(script, folder):
    """One MP3 per voice with every line of it in script order, 0.6 s apart, and an index with the start times."""
    os.makedirs(folder, exist_ok=True)
    gap = np.zeros(int(0.6 * bl.SR), dtype=np.float32)
    index = ['# Elite voices: every line, per voice (as the game plays them)', '']
    for v in VOICES:
        parts, at = [], 0.0
        index += [f"## {v} ({script['voices'][v]['breeze']})", '']
        for j in jobs_of(script):
            if j['voice'] != v:
                continue
            p = os.path.join(OUT, j['file'])
            if not os.path.exists(p):
                continue
            x = bl.decode(p)
            index.append(f"- {int(at // 60)}:{at % 60:04.1f} `{j['key']}` {j['text']}")
            parts += [x, gap]
            at += (len(x) + len(gap)) / bl.SR
        index.append('')
        path = os.path.join(folder, f"{v}-{script['voices'][v]['breeze']}-all-lines.mp3")
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(bl.SR), '-ac', '1', '-i', '-', '-ac', '1', '-c:a',
                        'libmp3lame', '-b:a', '64k', path], input=np.concatenate(parts).astype('<f4').tobytes(), check=True)
        print(path, f'{at / 60:.1f} min')
    with open(os.path.join(folder, 'index.md'), 'w') as f:
        f.write('\n'.join(index) + '\n')


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--clips', action='store_true')
    ap.add_argument('--rows', action='store_true')
    ap.add_argument('--recheck', action='store_true')
    ap.add_argument('--listen')
    ap.add_argument('--only', help='row id prefixes, comma separated')
    ap.add_argument('--port', default='8080')
    ap.add_argument('--streams', type=int, default=2, help="requests at once per server: its --parallel over two")
    ap.add_argument('--tries', type=int, default=6)
    ap.add_argument('--first-take', type=int, default=0, help='start at this take number (new seeds for a retry)')
    args = ap.parse_args()
    script = load_script()
    if args.clips:
        clips(script, args)
    if args.rows:
        rows(script)
    if args.recheck:
        recheck(script)
    if args.listen:
        listen(script, args.listen)


if __name__ == '__main__':
    main()
