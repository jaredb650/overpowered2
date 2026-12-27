#!/usr/bin/env python3
"""Squad chatter clips with the local Breeze TTS 2 (docs/notes/voices.md, "Squad chatter 2: the clip generator").

Renders every row of `src/enemies/outpost/chatter/lines.json` (plus the commander's relayed lines, `tools/voice/relay-lines.json`) in the
soldier voices of `src/enemies/outpost/chatter/personalities.json`, checks every take by speech-to-text, and writes the web clips the
game loads: `public/audio/chatter/<row id>[~slot values].<suffix>.mp3`, mono 24 kHz 32 kbit/s, trimmed, levelled, peak under -1 dBFS.
Nothing here talks to a paid service.

    export PYTHONPATH=<dir with scipy + praat-parselmouth, only for voiceprint.py; this script needs only numpy and faster-whisper>
    /opt/wyoming-whisper/bin/python tools/voice/chatter-breeze.py --port 8091 --voices t4,t5 [--only ch.garrison.contact] [--dry-run]
    /opt/wyoming-whisper/bin/python tools/voice/chatter-breeze.py --manifest          # rebuild manifest.json from the files on disk
    /opt/wyoming-whisper/bin/python tools/voice/chatter-breeze.py --recheck --voices t4,t5   # read every clip back, list mismatches

Which rows go to which voice: a row whose `personality` is null is shared, so every voice says it; a row with a personality is only
for the voice of that personality. The blanks ({dead}, {clock}...) are expanded to every value the game can fill them with, so the
game finds the file (`src/enemies/outpost/chatter/voices.ts`, `clipKey`: the row's blanks in key order, spaces taken out, joined by
'-'); `--check-plan` compares the plan with the t2/t3 clips already there.

Delivery: the row's own `direction` field (Breeze `instruction`), else the burn rows' notes in `burn-directions.json`, else a direction
made from the row's emotion, channel, priority and concept. `cfg_scale` 2.0 to 2.8 over the takes. Levels: -18 LUFS (what the
existing chatter measures, every emotion), screamed burn rows -16, quiet burn rows -20.

A take is checked before it is kept: the words heard must match the row's (a few errors are allowed on long lines, none on short
ones; names, numbers and radio spellings are forgiven), no clipped samples, no long silence inside, a length that fits the words.
A failed take is made again (`--tries`, default 5, a new seed and cfg each time); the best take stands; a clip that never passes is
logged to `<work>/failed.jsonl` and gets no file (the game shows its text). Re-running skips files that exist and failures already
logged (`--retry-failed` tries those again).
"""
import argparse
import difflib
import glob
import hashlib
import json
import os
import re
import sys
import threading
import time
import numpy as np
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import breezelib as bl  # noqa: E402

REPO = os.path.abspath(os.path.join(HERE, '..', '..'))
CHATTER = os.path.join(REPO, 'src', 'enemies', 'outpost', 'chatter')
OUT_DEFAULT = os.path.join(REPO, 'public', 'audio', 'chatter')

# --- The blanks. The same list as src/enemies/outpost/chatter/voices.ts; `--check-plan` proves it against the clips on disk. ---
# The values live in src/enemies/outpost/chatter/slots.json, which voices.ts (VOICED_SLOTS, STAND_IN) reads too; a row may narrow or
# widen a blank with its own `values`, and a row with `"voiced": false` is text only.
with open(os.path.join(CHATTER, 'slots.json')) as _f:
    VALUES = json.load(_f)['values']
SLOT = re.compile(r'\{(\w+)\}')


def slot_keys(text):
    """The row's blanks in key order (sorted, once each), as voices.ts clipKey takes them."""
    return sorted(set(SLOT.findall(text)))


def expansions(row):
    """[(clip key, spoken text)] for a row: one entry, or one per combination of its blanks' values."""
    keys = slot_keys(row['text'])
    combos = [{}]
    vals = dict(VALUES, **(row.get('values') or {}))  # a row may narrow a blank to the values its call site really produces
    for k in keys:
        combos = [dict(c, **{k: v}) for c in combos for v in vals[k]]
    out = []
    for c in combos:
        text = SLOT.sub(lambda m: spoken(m.group(1), c[m.group(1)]), row['text'])
        key = row['id'] if not keys else row['id'] + '~' + '-'.join(re.sub(r'\s+', '', c[k]) for k in keys)
        out.append((key, text))
    return out


def spoken(slot, value):
    """How a blank's value is said: a room's stencil name in capitals is read as the word."""
    return value.lower() if slot == 'room' else value


# --- Delivery ---
EMOTION = {
    'calm': 'Calm, level, matter-of-fact, a trained soldier reporting',
    'urgent': 'Urgent and loud, clipped, shouting over gunfire',
    'panic': 'Panicked, breathless, voice cracking, close to screaming',
    'pain': 'In pain, strained, gasping through gritted teeth',
    'afraid': 'Afraid, shaky and rushed, voice trembling',
    'cocky': 'Cocky and smug, a grin in his voice',
    'defiant': 'Defiant and angry, snarling, shouting back',
    'hushed': 'Hushed, whispering, tense, trying not to be heard',
    'grief': 'Grieving, voice breaking, choked with loss',
    'pleading': 'Pleading, desperate, begging, voice shaking',
}


def derive_direction(row):
    d = EMOTION.get(row.get('emotion'), 'Clear, natural soldier delivery')
    if row.get('concept') == 'dying':
        d = 'A dying soldier, weak, barely able to speak, last words'
    elif row.get('channel') == 'scream' and row.get('emotion') == 'pain':
        d = 'Screaming in agony'
    if row.get('radio'):
        d += ', speaking into his radio'
    pr = row.get('priority')
    if pr == 'critical': d += ', intense'
    elif pr == 'idle': d += ', relaxed, off duty, casual'
    return d


def load_json(p):
    with open(p) as f: return json.load(f)


def direction_of(row, burn_dirs, flavour=None):
    d = row.get('direction') or burn_dirs.get(row['id']) or derive_direction(row)
    if flavour and not row.get('direction') and row['id'] not in burn_dirs and row.get('emotion') in ('calm', 'cocky') and row.get('priority') != 'critical':
        d += f', {flavour}'
    return d


def target_lufs(row):
    """-18 for every ordinary line (the existing chatter measures -18.2 in every emotion); screamed burn rows -16, quiet -20."""
    c = row.get('concept', '')
    if c in ('burnFire', 'burnWP'): return -16.0
    if c in ('burnDown', 'burnLast'): return -20.0
    return -18.0


# --- The take check ---
INTERJ = re.compile(r'^(heh+|a+h*|ah+|a+r*g+h*|o+h*|oh+|u+h*|uh+|ugh+|ng+h*|gah|agh|hn+g*|mm+|hm+|ha+|he+|argh+|aah+|ooh+|ow+|eh+|er+|um+)$')
SPELL = {'icefront': 'eyes front', 'metres': 'meters', 'metre': 'meter', 'armour': 'armor', 'grey': 'gray', 'ok': 'okay', 'alright': 'all right', 'kay': 'okay',
         'cheers': 'cheers', 'yeah': 'yeah', 'yep': 'yeah', 'nope': 'no', 'gonna': 'going to', 'gotta': 'got to', 'wanna': 'want to',
         'cause': 'because', 'r6': 'our six', 'rsix': 'our six', 'til': 'until', 'till': 'until', 'mister': 'mr', 'sergeant': 'sarge', 'tick': 'tick'}


CONTRACT = [(re.compile(r"n't$"), ' not'), (re.compile(r"'re$"), ' are'), (re.compile(r"'ll$"), ' will'), (re.compile(r"'ve$"), ' have'),
            (re.compile(r"'d$"), ' would'), (re.compile(r"'m$"), ' am'), (re.compile(r"'s$"), ' is')]


def norm_words(t):
    """The words of a text for comparing: contractions opened ("he's" and "he is" agree), radio spellings made one way."""
    out = []
    for w in bl.words(t):
        if w in ("won't", "can't", "shan't"):
            w = {"won't": 'will not', "can't": 'can not', "shan't": 'shall not'}[w]
        else:
            for rx, rep in CONTRACT:
                if rx.search(w):
                    w = rx.sub(rep, w)
                    break
        for v in w.split():
            out += SPELL.get(v, v).split()
    return out


def similar(a, b):
    if a == b or {a, b} == {'him', 'them'}: return True  # speech-to-text hears "them" for "him" in a shout
    if len(a) >= 4 and len(b) >= 4 and difflib.SequenceMatcher(None, a, b).ratio() >= 0.8: return True
    return False


def word_errors(ref, hyp):
    """Edit distance between word lists where near-spellings count as the same word. Interjections (Ah! Argh!) are not compared."""
    r = [w for w in ref if not INTERJ.match(w)]
    h = [w for w in hyp if not INTERJ.match(w)]
    d = list(range(len(h) + 1))
    for i in range(1, len(r) + 1):
        prev, d[0] = d[0], i
        for j in range(1, len(h) + 1):
            cur = d[j]
            d[j] = min(d[j] + 1, d[j - 1] + 1, prev + (0 if similar(r[i - 1], h[j - 1]) else 1))
            prev = cur
    return d[len(h)], len(r)


def letters(t, keep_s=False):
    """A text as one run of letters: numbers and radio spellings spelled out, interjections and apostrophes dropped. "Pin's out" and
    "Pins out", "Dammit" and "Damn it", "back blast" and "backblast" agree."""
    out = []
    for w in bl.words(t):
        w = SPELL.get(w, w)
        if not keep_s: w = re.sub(r"'s$", '', w)  # "he's switched" is heard "he switched"; "Beam's back" is heard "Beams back"
        if INTERJ.match(w): continue
        out.append(re.sub(r"[^a-z0-9]", '', w))
    return ''.join(out)


def edit_distance(a, b):
    d = list(range(len(b) + 1))
    for i in range(1, len(a) + 1):
        prev, d[0] = d[0], i
        for j in range(1, len(b) + 1):
            cur = d[j]
            d[j] = min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] != b[j - 1]))
            prev = cur
    return d[len(b)]


def letters_agree(ref, heard):
    """The same run of letters, give or take one letter in twelve (so a short line must be exact)."""
    return any(edit_distance(letters(ref, ks), letters(heard)) <= len(letters(ref, ks)) // 12 for ks in (False, True))


def allowed_errors(n, loud):
    """How many word errors a take of n words may have: none under 6 words, one under 12, two under 18... one more for screams."""
    return n // 6 + (1 if loud and n >= 3 else 0)


def words_ok(text, heard, row):
    """(passes, error share, reason) of what was heard against the row's words."""
    err, m = word_errors(norm_words(text), norm_words(heard))
    loud = row.get('channel') == 'scream' or row.get('emotion') in ('panic',) or row.get('concept', '').startswith('burn')
    score = err / max(1, m) if m else 0.0
    if m and err > allowed_errors(m, loud) and not letters_agree(text, heard): return False, score, f'words {err}/{m}'
    return True, score, ''


STT = bl.Stt(os.environ.get('OP2_STT', 'cuda'), os.environ.get('OP2_STT_MODEL'))
STT_LOCK = threading.Lock()  # one speech-to-text pass at a time; generation runs beside it


def check_take(x, text, row, hold=None):
    """(ok, wer-ish score, reasons, heard, analysis). Lower score is better."""
    reasons = []
    an = bl.analyse(x)
    if an is None:
        return False, 9.9, ['silent'], '', None
    n = max(1, len(norm_words(text)))
    if an['clipped'] > 2: reasons.append(f"clipped {an['clipped']}")
    gap_ok = 1.3 if ('...' in text or '—' in text or ' - ' in text) else 0.9
    if row.get('concept') == 'dying' or row.get('emotion') in ('grief', 'pleading'): gap_ok = max(gap_ok, 1.5)  # the dying and the grieving pause
    if an['longest_gap'] > gap_ok: reasons.append(f"gap {an['longest_gap']:.1f}s")
    lo, hi = 0.10 * n, 0.75 * n + 1.8
    if an['speech'] < lo: reasons.append(f"short {an['speech']:.2f}s")
    if an['speech'] > hi: reasons.append(f"long {an['speech']:.1f}s")
    if an['speech'] > 15: reasons.append('over 15 s')
    seg, _ = bl.trim(x)
    loud, _ = bl.lufs(seg)
    target = target_lufs(row)
    crest = 20 * np.log10(max(1e-6, float(np.abs(seg).max()))) - loud  # peak over loudness: a take that is mostly one pop is peak-limited quiet
    if crest + target > 0.0: reasons.append(f'peaky {crest:.0f} dB')
    with STT_LOCK:
        heard = STT.heard(x)
    wok, score, why = words_ok(text, heard, row)
    if not wok: reasons.append(why)
    return not reasons, score + 0.05 * len(reasons), reasons, heard, an


# --- The plan ---
def load_rows(args):
    rows = load_json(os.path.join(CHATTER, 'lines.json'))
    if args.rows_from:
        src = load_json(args.rows_from)
        if isinstance(src, dict): src = src.get('rows', src)
        if src and isinstance(src[0], str):
            keep = set(src)
            rows = [r for r in rows if r['id'] in keep]
        else:
            rows = src
    return rows


def load_relay():
    p = os.path.join(HERE, 'relay-lines.json')
    return load_json(p) if os.path.exists(p) else []


def plan(args, pers):
    """Jobs: dicts with file, suffix, voice, text, row. Fixed lines first, blanks after, so a run cut short still voices most."""
    burn_dirs = load_json(os.path.join(HERE, 'burn-directions.json'))
    rows = load_rows(args) + ([] if args.no_relay else load_relay())
    only = [o for o in args.only.split(',') if o] if args.only else []
    suffixes = [s for s in (args.voices.split(',') if args.voices else list(pers['voices'])) if s]
    by_pers = {}
    for p, s in pers['personalities'].items(): by_pers.setdefault(s, []).append(p)
    fixed, blanks = [], []
    for row in rows:
        if only and not any(row['id'].startswith(o) for o in only): continue
        if row.get('voiced') is False: continue  # text only (slots.json, lines.json)
        if not args.air and row['id'].startswith('ch.garrison.air'): continue  # air radio rows are the pilots' (airRadio.ts)
        if row.get('voice'): continue  # said by someone who is not a trooper, in that voice only (Overtime's General: overtime-lines.py --rows)
        want = row.get('personality')
        want = [want] if isinstance(want, str) else (want or [])
        for suffix in suffixes:
            if want and not any(p in want for p in by_pers.get(suffix, [])): continue
            flav = pers.get('flavour', {}).get(by_pers.get(suffix, [''])[0]) if not args.no_flavour else None
            for key, text in expansions(row):
                job = dict(file=f'{key}.{suffix}.mp3', suffix=suffix, voice=pers['voices'][suffix], text=text, row=row,
                           direction=direction_of(row, burn_dirs, flav), lufs=target_lufs(row))
                (blanks if SLOT.search(row['text']) else fixed).append(job)
    return fixed + blanks


def estimate_mb(jobs, out):
    """Bytes from the same clip in another voice where one exists, else 4 kB a second at 0.42 s a word."""
    total = 0
    for j in jobs:
        sib = [p for p in glob.glob(os.path.join(out, j['file'].rsplit('.', 2)[0] + '.t[23].mp3'))]
        if sib: total += os.path.getsize(sib[0])
        else: total += int((0.42 * len(norm_words(j['text'])) + 0.5) * 4000)
    return total / 1048576


# --- Manifest ---
def write_manifest(out):
    clips = sorted(f[:-4] for f in os.listdir(out) if f.endswith('.mp3'))
    with open(os.path.join(out, 'manifest.json'), 'w') as f:
        f.write(json.dumps({'ext': 'mp3', 'clips': clips}, indent=2) + '\n')
    return len(clips)


CFG = [2.4, 2.0, 2.6, 2.2, 2.8, 2.3, 2.5]


class Servers:
    """Several Breeze servers, each allowed `cap` requests at once (its --parallel over two: a directed line is two streams). A request
    goes to a server with a free place, so the servers all stay busy and none is told it is busy."""

    def __init__(self, ports, cap):
        self.ports = ports
        self.sems = [threading.Semaphore(cap) for _ in ports]
        self.turn = 0
        self.lock = threading.Lock()
        self.count = [0] * len(ports)

    def speak(self, *a, **kw):
        while True:
            with self.lock:
                self.turn += 1
                start = self.turn
            for i in range(len(self.ports)):
                j = (start + i) % len(self.ports)
                if self.sems[j].acquire(blocking=False):
                    try:
                        self.count[j] += 1
                        return bl.speak(*a, port=self.ports[j], **kw)
                    finally:
                        self.sems[j].release()
            time.sleep(0.02)


SERVERS = None


def seed_for(file, k):
    return int(hashlib.sha1(f'{file}#{k}'.encode()).hexdigest()[:7], 16)


def make(job, args, work, led_lock, depth=0):
    """Generate takes until one passes. Writes the clip when it does, else logs the failure. Returns a result dict."""
    out = os.path.join(args.out, job['file'])
    best = None
    for k in range(args.tries):
        cfg = CFG[(k + (args.cfg_shift)) % len(CFG)]
        data = SERVERS.speak(job['text'], voice_id=job['voice'], instruction=job['direction'], cfg=cfg, seed=seed_for(job['file'], k))
        x = bl.pcm(data)
        ok, score, reasons, heard, an = check_take(x, job['text'], job['row'])
        if best is None or score < best['score']:
            best = dict(score=score, x=x, heard=heard, reasons=reasons, ok=ok, take=k, cfg=cfg)
        if ok and score == 0: break
        if ok and k >= 1: break  # a passing take with a forgiven word is kept after one more look
    res = dict(file=job['file'], takes=k + 1, score=round(best['score'], 3), heard=best['heard'], reasons=best['reasons'], cfg=best['cfg'])
    if best['ok']:
        m = bl.encode(best['x'], out, job['lufs'])
        if args.post_check:  # the take as the game will play it: read the written MP3 back (32 kbit/s can turn "Moth" into "Moss")
            ok2 = check_take(bl.decode(out), job['text'], job['row'])[0]
            if not ok2:
                os.remove(out)
                if depth < 3:
                    a2 = argparse.Namespace(**dict(vars(args), cfg_shift=args.cfg_shift + 2 * (depth + 1)))
                    return make(job, a2, work, led_lock, depth + 1)
                best['ok'] = False
                best['reasons'] = best['reasons'] + ['mp3 read back fails']
        res.update(ok=best['ok'], reasons=best['reasons'], lufs=round(m['lufs'], 1), peak=round(m['peak'], 1), dur=round(m['dur'], 2))
        if best['ok'] and job['row'].get('hold') and m['dur'] + 0.1 > job['row']['hold']:
            res['hold_short'] = job['row']['hold']
    else:
        res.update(ok=False)
        os.makedirs(os.path.join(work, 'failed'), exist_ok=True)
        (best['x'] * 32767).astype('<i2').tofile(os.path.join(work, 'failed', job['file'] + '.pcm'))
    with led_lock:
        with open(os.path.join(work, 'ledger.jsonl'), 'a') as f:
            f.write(json.dumps(dict(res, text=job['text'], direction=job['direction'], t=int(time.time()))) + '\n')
    return res


def failed_set(work):
    p = os.path.join(work, 'ledger.jsonl')
    done = {}
    if os.path.exists(p):
        for line in open(p):
            try: r = json.loads(line)
            except Exception: continue
            done[r['file']] = r
    return {f for f, r in done.items() if not r.get('ok')}


def rescue(jobs, args):
    """Judge the failed takes in the ledger again with the current check, from the raw takes kept in <work>/failed, and write the ones
    that now pass. (A take that fails is kept raw so a stricter or looser check can be applied without making it again.)"""
    by_file = {j['file']: j for j in jobs}
    led = threading.Lock()
    saved = still = 0
    for f in sorted(failed_set(args.work)):
        j = by_file.get(f)
        raw = os.path.join(args.work, 'failed', f + '.pcm')
        if j is None or not os.path.exists(raw) or os.path.exists(os.path.join(args.out, f)): continue
        x = np.fromfile(raw, dtype='<i2').astype(np.float32) / 32768.0
        ok, score, reasons, heard, an = check_take(x, j['text'], j['row'])
        if not ok:
            still += 1
            continue
        m = bl.encode(x, os.path.join(args.out, f), j['lufs'])
        with led, open(os.path.join(args.work, 'ledger.jsonl'), 'a') as lf:
            lf.write(json.dumps(dict(file=f, ok=True, takes=0, score=round(score, 3), heard=heard, reasons=[], rescued=True, lufs=round(m['lufs'], 1),
                                     peak=round(m['peak'], 1), dur=round(m['dur'], 2), text=j['text'], t=int(time.time()))) + '\n')
        saved += 1
    print(json.dumps(dict(rescued=saved, still_failing=still)))


def audit_levels(jobs, args):
    """Measure every written clip of the planned voices: true peak over -1 dBFS, or loudness more than 0.6 LU from its target, is listed;
    with --fix the file is deleted (and its ledger entry dropped from consideration) so the next run makes it again."""
    bad, n = [], 0
    for j in jobs:
        p = os.path.join(args.out, j['file'])
        if not os.path.exists(p): continue
        m = bl.measure(p)
        n += 1
        if m['peak'] > -1.0 or abs(m['lufs'] - j['lufs']) > 0.6:
            bad.append(dict(file=j['file'], lufs=round(m['lufs'], 1), peak=round(m['peak'], 1), target=j['lufs']))
            if args.fix: os.remove(p)
    print(json.dumps(dict(measured=n, off_level=len(bad), deleted=bool(args.fix))))
    for b in bad: print('LEVEL', json.dumps(b))


def redo(jobs, args):
    """Make the clips again that `--recheck` listed (<work>/recheck.json): new takes (take numbers 5 and up), each judged raw and then
    again as the written MP3, the way the game will play it. The first that passes both replaces the clip; if none does the clip is
    deleted (the game shows its text) and logged as failed."""
    bad = {b['file'] for b in json.load(open(os.path.join(args.work, 'recheck.json')))}
    todo = [j for j in jobs if j['file'] in bad]
    led = threading.Lock()

    def one(job):
        out = os.path.join(args.out, job['file'])
        for k in range(5, 5 + args.tries):
            x = bl.pcm(bl.speak(job['text'], port=int(str(args.port).split(',')[0]), voice_id=job['voice'], instruction=job['direction'], cfg=CFG[k % len(CFG)],
                                seed=seed_for(job['file'], k)))
            ok, score, reasons, heard, an = check_take(x, job['text'], job['row'])
            if not ok: continue
            new = out + '.new'
            bl.encode(x, new, job['lufs'])
            ok2, _, reasons2, heard2, _ = check_take(bl.decode(new), job['text'], job['row'])
            if ok2:
                os.replace(new, out)
                res = dict(file=job['file'], ok=True, takes=k + 1, redo=True, heard=heard2, text=job['text'])
                break
            os.remove(new)
        else:
            if os.path.exists(out): os.remove(out)
            res = dict(file=job['file'], ok=False, takes=args.tries, redo=True, heard=heard, reasons=reasons, text=job['text'])
        with led, open(os.path.join(args.work, 'ledger.jsonl'), 'a') as lf:
            lf.write(json.dumps(dict(res, t=int(time.time()))) + '\n')
        return res

    with ThreadPoolExecutor(args.workers) as ex:
        rs = list(ex.map(one, todo))
    print(json.dumps(dict(redone=len(rs), installed=sum(r['ok'] for r in rs), removed=[r['file'] for r in rs if not r['ok']])))


def check_plan(jobs, out):
    """The plan's clip names against the clips on disk, voice by voice: what the plan wants that is not there (not made yet, or
    failed), and what is there that the plan would never make (a name the game cannot ask for: a stale value or a renamed row)."""
    suffixes = sorted({j['suffix'] for j in jobs})
    ids = {j['row']['id'] for j in jobs}
    pat = re.compile(r'^(.*)\.(' + '|'.join(map(re.escape, suffixes)) + r')\.mp3$')
    disk = set()
    for f in os.listdir(out):
        m = pat.match(f)
        if m and m.group(1).split('~')[0] in ids: disk.add(f[:-4])
    mine = {j['file'][:-4] for j in jobs}
    print(json.dumps({'plan': len(mine), 'disk': len(disk), 'in plan, not on disk': sorted(mine - disk)[:40], 'n1': len(mine - disk),
                      'on disk, not in plan': sorted(disk - mine)[:40], 'n2': len(disk - mine)}))


def recheck(jobs, args):
    """Read every written clip back through speech-to-text and list the ones that no longer match its text. Results are cached by file
    name and size in <work>/recheck-cache.json, so an interrupted pass (the GPU is shared; a busy card can run out of memory) resumes."""
    cache_path = os.path.join(args.work, 'recheck-cache.json')
    cache = json.load(open(cache_path)) if os.path.exists(cache_path) else {}
    bad, n = [], 0
    for j in jobs:
        p = os.path.join(args.out, j['file'])
        if not os.path.exists(p): continue
        sig = f"{os.path.getsize(p)}:{hashlib.sha1(j['text'].encode()).hexdigest()[:8]}"
        r = cache.get(j['file'])
        if r is not None and r['sig'] == sig:  # judged before: the words are judged again by today's rules, the audio reasons stand
            wok, _, why = words_ok(j['text'], r['heard'], j['row'])
            keep = [x for x in r['reasons'] if not x.startswith(('words', 'peaky'))]
            r = dict(r, ok=wok and not keep, reasons=keep + ([] if wok else [why]))
        if r is None or r['sig'] != sig:
            x = bl.decode(p)
            for attempt in range(30):
                try:
                    ok, score, reasons, heard, an = check_take(x, j['text'], j['row'])
                    break
                except RuntimeError as e:  # out of GPU memory: wait for the other jobs and try again
                    print('retry', j['file'], str(e)[:60], flush=True)
                    STT.model = None  # load it afresh: a failed allocation can leave the card's state odd
                    time.sleep(20)
            else:
                raise RuntimeError('speech-to-text kept failing')
            r = dict(sig=sig, ok=ok, reasons=reasons, heard=heard)
            cache[j['file']] = r
            if len(cache) % 200 == 0: json.dump(cache, open(cache_path, 'w'))
        n += 1
        if not r['ok']: bad.append(dict(file=j['file'], text=j['text'], heard=r['heard'], reasons=r['reasons']))
    json.dump(cache, open(cache_path, 'w'))
    print(json.dumps(dict(checked=n, mismatches=len(bad))))
    for b in bad: print('MISMATCH', json.dumps(b))
    json.dump(bad, open(os.path.join(args.work, 'recheck.json'), 'w'), indent=1)
    return bad


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--port', default='8080', help='the Breeze server port, or several separated by commas (requests are spread over them)')
    ap.add_argument('--streams', type=int, default=0, help='requests at once per server: its --parallel over two (default: --workers over the servers)')
    ap.add_argument('--voices', help='suffixes, e.g. t4,t5 (default: every voice in personalities.json)')
    ap.add_argument('--only', help='row id prefixes, comma separated')
    ap.add_argument('--rows-from', help='a JSON list of row ids, or of full rows (new rows not yet in lines.json)')
    ap.add_argument('--out', default=OUT_DEFAULT)
    ap.add_argument('--work', default=os.path.join(REPO, 'tools', 'out', 'chatter2', 'gen'), help='ledger, failed takes')
    ap.add_argument('--workers', type=int, default=4, help='requests at once: half the server\'s --parallel (a directed stream is two)')
    ap.add_argument('--tries', type=int, default=5)
    ap.add_argument('--cfg-shift', type=int, default=0)
    ap.add_argument('--post-check', action='store_true', help='after writing a clip, read the MP3 back through the check and make it again if it fails')
    ap.add_argument('--dry-run', action='store_true')
    ap.add_argument('--manifest', action='store_true')
    ap.add_argument('--recheck', action='store_true')
    ap.add_argument('--check-plan', action='store_true')
    ap.add_argument('--redo', action='store_true', help='make the clips again that --recheck listed (judged as the written MP3); delete any that never pass')
    ap.add_argument('--audit-levels', action='store_true', help='measure written clips: peak over -1 dBFS or loudness off target (with --fix: delete them to be made again)')
    ap.add_argument('--fix', action='store_true')
    ap.add_argument('--rescue', action='store_true', help='judge the logged failures again from their kept raw takes and write those that now pass')
    ap.add_argument('--retry-failed', action='store_true')
    ap.add_argument('--no-flavour', action='store_true', help="do not add the personality's flavour (personalities.json) to calm and cocky lines")
    ap.add_argument('--no-relay', action='store_true', help="leave out the commander's relayed lines")
    ap.add_argument('--air', action='store_true', help='also the air radio rows (the pilots have their own voices)')
    ap.add_argument('--limit', type=int, help='stop after this many clips (for tests)')
    args = ap.parse_args()
    os.makedirs(args.work, exist_ok=True)
    if args.manifest:
        print(json.dumps({'manifest clips': write_manifest(args.out)}))
        return
    pers = load_json(os.path.join(CHATTER, 'personalities.json'))
    jobs = plan(args, pers)
    if args.check_plan:
        check_plan(jobs, args.out)
        return
    if args.recheck:
        recheck(jobs, args)
        return
    if args.redo:
        redo(jobs, args)
        return
    if args.rescue:
        rescue(jobs, args)
        return
    if args.audit_levels:
        audit_levels(jobs, args)
        return
    skip = failed_set(args.work) if not args.retry_failed else set()
    todo = [j for j in jobs if not os.path.exists(os.path.join(args.out, j['file'])) and j['file'] not in skip]
    if args.limit: todo = todo[:args.limit]
    per = {}
    for j in todo: per[j['suffix']] = per.get(j['suffix'], 0) + 1
    print(json.dumps(dict(planned=len(jobs), todo=len(todo), per_voice=per, estimated_megabytes=round(estimate_mb(todo, args.out), 1),
                          already_failed=len(skip))))
    if args.dry_run or not todo: return
    global SERVERS
    ports = [int(p) for p in str(args.port).split(',') if p]
    cap = args.streams or max(1, args.workers // len(ports))
    SERVERS = Servers(ports, cap)
    args.workers = int(cap * len(ports) * 1.7) + 2  # more threads than places: the ones waiting on the take check do not hold a place
    led = threading.Lock()
    done = ok = 0
    t0 = time.time()
    with ThreadPoolExecutor(args.workers) as ex:
        for r in ex.map(lambda j: make(j, args, args.work, led), todo):
            done += 1
            ok += r['ok']
            if not r['ok']: print('FAIL', r['file'], r['reasons'], repr(r['heard']), flush=True)
            if done % 50 == 0:
                rate = done / (time.time() - t0)
                print(json.dumps(dict(done=done, of=len(todo), ok=ok, per_second=round(rate, 2), eta_min=round((len(todo) - done) / rate / 60))), flush=True)
    print(json.dumps(dict(done=done, ok=ok, failed=done - ok)))


if __name__ == '__main__':
    main()
