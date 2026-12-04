"""Voices Endless Humans Overtime's own lines with the saved Breeze voices (docs/notes/voices.md, "Overtime lines").

    PY=/opt/wyoming-whisper/bin/python; export PYTHONPATH=<dir with scipy>
    $PY tools/voice/overtime-lines.py --list            what would be voiced; touches nothing, needs no server
    $PY tools/voice/overtime-lines.py                   voice what has no clip yet (Breeze on 127.0.0.1:8080, the owner's go first)
    $PY tools/voice/overtime-lines.py --only auth --force   redo the ids containing the text

What it voices: every voiced line of `src/enemies/commander/overtimeLines.ts` (read through Node 22), and the General's rows in the
chatter table when `--rows <json>` names a file of `{clip, text, direction}` (the trooper-row job hands those over).

- **General Whitcombe** (`overtime_whitcombe`): always through the radio band (300 Hz to 3.2 kHz, baked in). Box lines go to
  `public/audio/voice/<id>.mp3` levelled to the Commander's clips (-21.7 LUFS, his measured average), 64 kbit/s; his net lines to
  `public/audio/chatter/<id>.gwhit.mp3` at the chatter level (-18 LUFS), 32 kbit/s.
- **Item 9** (`overtime_item9`): the script's "faint mechanical edge" (the design job's comb, flanger and bit reduction, mixed under
  the dry voice), `public/audio/chatter/<id>.i9.mp3` at -18 LUFS, 32 kbit/s.

Every take is read back by faster-whisper large-v3 after the radio or the edge, as the player hears it. Up to five takes a line
(seeds 7, 11, 23, 31, 47); the first take that reads back word for word wins, else the closest, and that line is listed as failing.
Delivery: the line's `direction` as the instruction, cfg 2.0 (the design job's test lines). Work files and the report go to
`tools/out/ot-1d/voice/`; the manifests are rewritten after the run.
"""
import argparse
import json
import os
import subprocess
import sys
import concurrent.futures as cf

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import breezelib as bl  # noqa: E402

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(REPO, 'tools', 'out', 'ot-1d', 'voice')
VOICE_DIR = os.path.join(REPO, 'public', 'audio', 'voice')
CHATTER_DIR = os.path.join(REPO, 'public', 'audio', 'chatter')
SEEDS = [7, 11, 23, 31, 47]
CFG = 2.0
RADIO = 'highpass=f=300,lowpass=f=3200'
CYBORG = ('asplit=2[dry][wet];[wet]aecho=0.8:0.7:4|9:0.35|0.25,flanger=delay=1:depth=1.5:regen=30:width=60:speed=0.25,'
          'acrusher=bits=10:mix=0.35:mode=log[w];[dry][w]amix=inputs=2:weights=0.7 0.5:normalize=0')
BOX_LUFS = -21.7  # the Commander's clips, measured: mean of 20, -23.5 to -17.5
FIELD_LUFS = -18.0  # the chatter's level


def export_lines():
    js = ("const m = await import('./src/enemies/commander/overtimeLines.ts');"
          "console.log(JSON.stringify(m.OT_LINES.filter(l => l.voiced).map(l => ({...l, say: m.spokenText(l.text)}))))")
    out = subprocess.run(['node', '--experimental-strip-types', '--no-warnings', '--input-type=module', '-e', js], cwd=REPO,
                         capture_output=True, text=True, check=True).stdout
    return json.loads(out)


def jobs_from(lines, rows):
    jobs = []
    for l in lines:
        general = l['speaker'] == 'theatre'
        if l['bus'] == 'box':
            path, lufs, rate = os.path.join(VOICE_DIR, l['id'] + '.mp3'), BOX_LUFS, '64k'
        else:
            path, lufs, rate = os.path.join(CHATTER_DIR, f"{l['id']}.{'gwhit' if general else 'i9'}.mp3"), FIELD_LUFS, '32k'
        jobs.append(dict(id=l['id'], text=l['say'], direction=l['direction'], voice='overtime_whitcombe' if general else 'overtime_item9',
                         post=RADIO if general else CYBORG, path=path, lufs=lufs, rate=rate))
    for r in rows:
        jobs.append(dict(id=r['clip'], text=r['text'], direction=r['direction'], voice='overtime_whitcombe', post=RADIO,
                         path=os.path.join(CHATTER_DIR, r['clip'] + '.gwhit.mp3'), lufs=FIELD_LUFS, rate='32k'))
    return jobs


def fx(x, chain):
    raw = (np.clip(x, -1, 1) * 32767).astype('<i2').tobytes()
    flag = '-filter_complex' if '[' in chain else '-af'
    out = subprocess.run(['ffmpeg', '-v', 'error', '-f', 's16le', '-ar', '24000', '-ac', '1', '-i', '-', flag, chain,
                          '-f', 's16le', '-ar', '24000', '-ac', '1', '-'], input=raw, capture_output=True, check=True).stdout
    return bl.pcm(out)


def take(job, seed, port):
    raw = bl.speak(job['text'], port=port, voice_id=job['voice'], instruction=job['direction'], cfg=CFG, seed=seed)
    x = bl.pcm(raw)
    seg, _ = bl.trim(x)
    return fx(seg, job['post'])


# Whisper writes American spelling; the script is British. Counted as right, as the design job's check did.
US_UK = (('theater', 'theatre'), ('Theater', 'Theatre'), ('armor', 'armour'), ('kilometer', 'kilometre'), ('fulfillment', 'fulfilment'),
         ('meters', 'metres'), ('favor', 'favour'), ('honor', 'honour'), ('authorization', 'authorisation'), ('Authorization', 'Authorisation'),
         ('defense', 'defence'), ('liaison', 'liaison'), ('canceled', 'cancelled'))


# Sound-alikes and spellings that are the same words to a listener: compared the same way on both sides (`--recheck`).
SAME = {'too': 'two', 'to': 'two', 'tonne': 'ton', 'anymore': 'any more', "i've": 'i have', "i'm": 'i am', "it's": 'it is', "that's": 'that is',
        "don't": 'do not', "i'll": 'i will', "you're": 'you are', "you'll": 'you will', "there's": 'there is', "he's": 'he is'}


def same_words(t):
    return ' '.join(SAME.get(w, w) for w in bl.words(t)).split()


def norm_heard(h):
    h = h.replace('Item 9', 'Item nine').replace('item 9', 'item nine').replace('call signs', 'callsigns').replace('call sign', 'callsign').replace('hardcover', 'hard cover')
    for us, uk in US_UK: h = h.replace(us, uk)
    return h


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--list', action='store_true')
    ap.add_argument('--only')
    ap.add_argument('--force', action='store_true')
    ap.add_argument('--rows', help='JSON list of the General\'s chatter rows: {clip, text, direction}')
    ap.add_argument('--port', type=int, default=8080)
    ap.add_argument('--stt', default='cuda')
    ap.add_argument('--workers', type=int, default=4)
    ap.add_argument('--recheck', action='store_true', help='read every shipped clip back and list the ones whose words differ')
    a = ap.parse_args()

    rows = json.load(open(a.rows)) if a.rows else []
    jobs = [j for j in jobs_from(export_lines(), rows) if (not a.only or a.only in j['id'])]
    todo = [j for j in jobs if a.force or not os.path.exists(j['path'])]
    if a.recheck:
        recheck(jobs, a)
        return
    if a.list:
        for j in todo: print(f"{j['id']}\t{j['voice']}\t{os.path.relpath(j['path'], REPO)}\t{j['text']}")
        print(f'{len(todo)} to voice of {len(jobs)}')
        return
    os.makedirs(OUT, exist_ok=True)
    stt = bl.Stt(device=a.stt)
    report_path = os.path.join(OUT, 'report.json')
    report = json.load(open(report_path)) if os.path.exists(report_path) else {}
    pool = cf.ThreadPoolExecutor(a.workers)

    # The first take of every line is asked for at once; retakes as needed.
    first = {j['id']: pool.submit(take, j, SEEDS[0], a.port) for j in todo}
    for n, j in enumerate(todo, 1):
        best = None
        tries = []
        for k, seed in enumerate(SEEDS):
            x = first[j['id']].result() if k == 0 else take(j, seed, a.port)
            heard = norm_heard(stt.heard(x))
            w = bl.wer(bl.words(j['text']), bl.words(heard))
            tries.append(dict(seed=seed, heard=heard, wer=round(w, 3)))
            if best is None or w < best[0]: best = (w, x, seed, heard)
            if w == 0: break
        m = bl.encode(best[1], j['path'], target_lufs=j['lufs'], bitrate=j['rate'])
        report[j['id']] = dict(text=j['text'], voice=j['voice'], path=os.path.relpath(j['path'], REPO), seed=best[2], heard=best[3],
                               wer=round(best[0], 3), takes=len(tries), tries=tries, lufs=round(m['lufs'], 2), peak=round(m['peak'], 2),
                               dur=round(m['dur'], 2))
        flag = '' if best[0] == 0 else f'  FAIL wer {best[0]:.2f}: heard "{best[3]}"'
        print(f"{n}/{len(todo)} {j['id']} take {len(tries)} {m['dur']:.2f}s {m['lufs']:.1f} LUFS{flag}", flush=True)
        if n % 10 == 0: json.dump(report, open(report_path, 'w'), indent=1)
    json.dump(report, open(report_path, 'w'), indent=1)
    pool.shutdown()
    manifests()
    fails = {k: v for k, v in report.items() if v['wer'] > 0}
    print(f'done {len(todo)}; failing the read-back: {len(fails)}')
    for k, v in fails.items(): print(f"FAIL {k}: said \"{v['text']}\" heard \"{v['heard']}\"")


def recheck(jobs, a):
    """The whisper check on what ships: each written clip decoded and read back, as the player hears it (after the radio or the edge).
    Spelling and sound-alikes count as right (US_UK, SAME); anything else is listed."""
    stt = bl.Stt(device=a.stt)
    rows, bad = [], []
    for j in jobs:
        if not os.path.exists(j['path']):
            bad.append(dict(id=j['id'], missing=True))
            continue
        heard = norm_heard(stt.heard(bl.decode(j['path'])))
        strict = bl.wer(bl.words(j['text']), bl.words(heard))
        loose = bl.wer(same_words(j['text']), same_words(heard))
        m = bl.measure(j['path'])
        r = dict(id=j['id'], text=j['text'], heard=heard, strict=round(strict, 3), wer=round(loose, 3), lufs=round(m['lufs'], 2),
                 peak=round(m['peak'], 2), dur=round(m['dur'], 2))
        rows.append(r)
        if loose > 0: bad.append(r)
    os.makedirs(OUT, exist_ok=True)
    json.dump(rows, open(os.path.join(OUT, 'recheck.json'), 'w'), indent=1)
    sounds = [r for r in rows if r['strict'] > 0 and r['wer'] == 0]
    lufs = [r['lufs'] for r in rows]
    print(f"rechecked {len(rows)} of {len(jobs)}: {len(rows) - len([b for b in bad if not b.get('missing')])} word for word "
          f"({len(sounds)} of them by spelling or a sound-alike), {len(bad)} failing; loudness {min(lufs)} to {max(lufs)} LUFS, "
          f"peaks at most {max(r['peak'] for r in rows)} dBFS")
    for r in sounds: print(f"  sound-alike {r['id']}: heard \"{r['heard']}\"")
    for b in bad: print(f"  FAIL {b}")


def manifests():
    """Adds this pass's clips that are on disk to both manifests, sorted, the rest of each list untouched (the voice list on disk holds
    files the game does not list, so it is never rebuilt from the folder)."""
    for d, mine in ((VOICE_DIR, lambda f: f.startswith('ot.')), (CHATTER_DIR, lambda f: f.endswith('.gwhit.mp3') or f.endswith('.i9.mp3'))):
        path = os.path.join(d, 'manifest.json')
        m = json.load(open(path))
        have = set(m['clips'])
        have.update(f[:-4] for f in os.listdir(d) if f.endswith('.mp3') and mine(f))
        m['clips'] = sorted(have)
        with open(path, 'w') as f:
            f.write(json.dumps(m, indent=2) + '\n')


if __name__ == '__main__':
    main()
