#!/usr/bin/env python3
"""Generate cut-off execution victim voice clips (Stage D, D1/D4/D5).

Each victim line is spoken in full by Breeze TTS 2, verified with faster-whisper large-v3
BEFORE the chop (word error 0, D4), then chopped mid-word using Whisper word timestamps
anchored to real voiced speech energy with a crisp 10 ms fade-out and no trailing silence.
Encoded to the exact same mono 24 kHz 32 kbit/s -18 LUFS MP3 format as chatter-breeze.py.

Usage:
    PYTHONPATH=/tmp/claude-1003/pp /opt/wyoming-whisper/bin/python tools/voice/exec-victim.py \
        --port 8305 --work tools/out/executions/d-voice/gen --force
"""
import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
import time
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import breezelib as bl  # noqa: E402

REPO = os.path.abspath(os.path.join(HERE, '..', '..'))
CHATTER = os.path.join(REPO, 'src', 'enemies', 'outpost', 'chatter')
OUT_DEFAULT = os.path.join(REPO, 'public', 'audio', 'chatter')

# Full spoken phrase for Breeze TTS + pre-chop STT, chop rule, and acceptable chopped duration bounds.
SPECS = {
    'ch.garrison.execVictim.kneel.1': {
        'spoken': 'Wait, wait, please!',
        'expect_words': ['wait', 'wait', 'please'],
        'chop': ('word', 1, 0.58),          # mid 2nd "wait" -> "Wait, wai—"
        'dur_range': (0.30, 0.90),
    },
    'ch.garrison.execVictim.kneel.2': {
        'spoken': "No, don't shoot!",
        'expect_words': ['no', "don't", 'shoot'],
        'chop': ('word', 1, 0.88),          # end of "don't", cutting off "shoot" -> "No, don't—"
        'dur_range': (0.38, 0.90),
    },
    'ch.garrison.execVictim.dying.1': {
        'spoken': 'Oh fuck!',
        'expect_words': ['oh', 'fuck'],
        'chop': ('word', 1, 0.48),          # mid "fuck" (inside "fu-", before "-ck") -> "Oh fu—"
        'dur_range': (0.28, 0.80),
    },
    'ch.garrison.execVictim.dying.2': {
        'spoken': 'Goddammit!',
        'expect_words': ['goddammit'],      # also accepts "god dammit" / "god damn it"
        'chop': ('goddammit', 0, 0.58),     # mid "Goddammit" -> "Goddam—"
        'dur_range': (0.35, 0.88),
    },
    'ch.garrison.execVictim.panic.1': {
        'spoken': 'Oh shit!',
        'expect_words': ['oh', 'shit'],
        'chop': ('word', 1, 0.50),          # mid "shit" (inside "shi-", before "-t") -> "Oh sh—"
        'dur_range': (0.28, 0.80),
    },
    'ch.garrison.execVictim.panic.2': {
        'spoken': 'Get off me!',
        'expect_words': ['get', 'off', 'me'],
        'chop': ('word', 1, 0.88),          # end of "off", cutting off "me" -> "Get off—"
        'dur_range': (0.26, 0.85),
    },
}

CFG = [2.4, 2.0, 2.6, 2.2, 2.8, 2.3, 2.5, 2.1, 2.7, 2.4, 2.2, 2.6]
STT_PAD = 0.25  # 250 ms silence pad before/after so Whisper word timestamps align accurately on short clips


def clean_word(w):
    return re.sub(r"[^a-z']+", '', w.lower().replace('’', "'")).strip("'")


def match_expected(row_id, words_ts):
    """Return True if Whisper heard the exact spoken phrase (0 word errors)."""
    got = [clean_word(w['word']) for w in words_ts if clean_word(w['word'])]
    if row_id == 'ch.garrison.execVictim.dying.2':
        return ''.join(got) in ('goddammit', 'goddamnit', 'goddamit')
    exp = SPECS[row_id]['expect_words']
    if got == exp:
        return True
    if row_id == 'ch.garrison.execVictim.kneel.2':
        return got in (['no', "don't", 'shoot'], ['no', 'dont', 'shoot'], ['no', 'do', 'not', 'shoot'])
    return False


def transcribe_words(stt, x24k):
    """Transcribe 24 kHz float audio (padded with 0.25 s silence for accurate word boundaries) with faster-whisper large-v3."""
    while stt.model is None:
        from faster_whisper import WhisperModel
        try:
            stt.model = stt._load(WhisperModel)
        except RuntimeError as e:
            if 'out of memory' not in str(e):
                raise
            time.sleep(5)
    from scipy.signal import resample_poly
    pad = np.zeros(int(STT_PAD * bl.SR), dtype=np.float32)
    padded = np.concatenate([pad, x24k, pad])
    x16 = resample_poly(padded, 2, 3).astype(np.float32)
    for attempt in range(12):
        try:
            segs, _ = stt.model.transcribe(
                x16, language='en', beam_size=5,
                condition_on_previous_text=False, vad_filter=False,
                word_timestamps=True,
            )
            segs = list(segs)
            text = ' '.join(s.text.strip() for s in segs).strip()
            wts = []
            for s in segs:
                for w in (s.words or []):
                    cw = clean_word(w.word)
                    if cw:
                        wts.append({
                            'word': cw,
                            'start': max(0.0, float(w.start) - STT_PAD),
                            'end': max(0.0, float(w.end) - STT_PAD),
                        })
            return text, wts
        except RuntimeError as e:
            if 'out of memory' not in str(e) or attempt == 11:
                raise
            time.sleep(2.0 + attempt)
    return '', []


def rms_frames(x, hop=240):
    """10 ms RMS dBFS curve."""
    fr = x[:len(x) // hop * hop].reshape(-1, hop)
    return 20 * np.log10(np.sqrt((fr ** 2).mean(1)) + 1e-9)


def speech_bounds(rms, hop=240):
    top = float(rms.max())
    on = np.nonzero(rms > max(-50.0, top - 42.0))[0]
    if len(on) == 0:
        return None
    return int(on[0]) * hop, int(on[-1] + 1) * hop, top


def active_span_in(rms, t_start, t_end, top, hop=240):
    """Find the actual voiced speech [a_s, b_s] inside [t_start, t_end] (10 ms frames within 28 dB of top)."""
    i0 = max(0, int(np.floor(t_start * bl.SR / hop)))
    i1 = min(len(rms), int(np.ceil(t_end * bl.SR / hop)))
    if i1 <= i0:
        return None
    thr = max(-40.0, top - 28.0)
    on = np.nonzero(rms[i0:i1] > thr)[0]
    if len(on) == 0:
        return None
    return (i0 + int(on[0])) * hop / bl.SR, (i0 + int(on[-1]) + 1) * hop / bl.SR


def compute_chop_sec(row_id, words_ts, rms, top, speech_start_s, speech_end_s):
    """Compute mid-word chop timestamp anchored to actual voiced speech energy inside the target word."""
    kind, idx, frac = SPECS[row_id]['chop']
    if kind == 'goddammit':
        if len(words_ts) == 1:
            w = words_ts[0]
            w_start, w_end, use_frac = w['start'], w['end'], frac
        elif len(words_ts) == 2:
            w = words_ts[1]
            w_start, w_end, use_frac = w['start'], w['end'], 0.55
        else:
            w = words_ts[1]
            w_start, w_end, use_frac = w['start'], w['end'], 0.85
        nxt_start = words_ts[2]['start'] if len(words_ts) >= 3 else None
    else:
        w = words_ts[idx]
        w_start, w_end, use_frac = w['start'], w['end'], frac
        nxt_start = words_ts[idx + 1]['start'] if idx + 1 < len(words_ts) else None

    # Anchor to actual voiced audio inside the word's window (ignoring Whisper's leading/trailing silence)
    span = active_span_in(rms, max(0.0, w_start - 0.03), min(speech_end_s, w_end + 0.03), top)
    if span is None:
        return None
    a_s, b_s = span
    if nxt_start is not None and nxt_start > a_s + 0.08:
        b_s = min(b_s, nxt_start - 0.01)
    dur = b_s - a_s
    if dur < 0.07:
        return None
    cut = a_s + dur * use_frac

    # Never clamp silently into a gap: must stay inside real speech and under D1 1.0 s budget
    cut = min(cut, speech_end_s - 0.025)
    if cut - speech_start_s > 0.90:
        return None
    return cut


def chop_audio(x, speech_start_samp, cut_sec, lead=0.02, fade_in=0.005, fade_out=0.010):
    """Slice from `speech_start - lead` to `cut_sec`, with 5 ms fade-in and crisp 10 ms fade-out (0 tail)."""
    a = max(0, speech_start_samp - int(lead * bl.SR))
    b = min(len(x), int(round(cut_sec * bl.SR)))
    if b <= a + int(0.20 * bl.SR):
        return None
    seg = x[a:b].copy()
    fi = min(int(fade_in * bl.SR), len(seg) // 4)
    fo = min(int(fade_out * bl.SR), len(seg) // 3)
    if fi > 1:
        seg[:fi] *= np.linspace(0.0, 1.0, fi, dtype=np.float32)
    if fo > 1:
        seg[-fo:] *= np.linspace(1.0, 0.0, fo, dtype=np.float32)
    return seg


def encode_pretrimmed(seg, path, target_lufs=-18.0, bitrate='32k', limit=0.84, max_peak=-1.0):
    """Exact same ffmpeg loudness + limiter + 32k mono MP3 encoder as breezelib.encode, without adding trim tail."""
    i0, _ = bl.lufs(seg)
    gain = target_lufs - i0
    tmp = path + '.f32'
    part = path + '.part'
    seg.astype('<f4').tofile(tmp)
    try:
        for attempt in range(5):
            subprocess.run([
                'ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(bl.SR), '-ac', '1', '-i', tmp,
                '-af', f'volume={gain:.2f}dB,alimiter=limit={limit:.3f}:level=false:attack=2:release=60',
                '-ac', '1', '-ar', str(bl.SR), '-c:a', 'libmp3lame', '-b:a', bitrate, '-f', 'mp3', part,
            ], check=True)
            m = bl.measure(part)
            redo = False
            if m['peak'] > max_peak and attempt < 4:
                limit *= 0.9
                redo = True
            elif abs(m['lufs'] - target_lufs) > 0.25 and attempt < 4:
                gain += target_lufs - m['lufs']
                redo = True
            if not redo:
                break
        os.replace(part, path)
    finally:
        for f in (tmp, part):
            if os.path.exists(f):
                os.remove(f)
    return m


def seed_for(file, k):
    return int(hashlib.sha1(f'execVictim4:{file}#{k}'.encode()).hexdigest()[:7], 16)


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--port', type=int, default=8305)
    ap.add_argument('--voices', help='comma-separated suffixes (default: all in personalities.json)')
    ap.add_argument('--only', help='comma-separated row id prefixes')
    ap.add_argument('--out', default=OUT_DEFAULT)
    ap.add_argument('--work', default=os.path.join(REPO, 'tools', 'out', 'executions', 'd-voice', 'gen'))
    ap.add_argument('--tries', type=int, default=12)
    ap.add_argument('--force', action='store_true', help='regenerate even if clip exists')
    args = ap.parse_args()

    os.makedirs(args.work, exist_ok=True)
    raw_dir = os.path.join(args.work, 'victim-raw')
    os.makedirs(raw_dir, exist_ok=True)

    rows = json.load(open(os.path.join(CHATTER, 'lines.json')))
    pers = json.load(open(os.path.join(CHATTER, 'personalities.json')))
    suffixes = args.voices.split(',') if args.voices else list(pers['voices'].keys())
    only = [o for o in (args.only.split(',') if args.only else []) if o]

    victim_rows = [r for r in rows if r['id'] in SPECS and (not only or any(r['id'].startswith(o) for o in only))]
    stt = bl.Stt()
    ledger_path = os.path.join(args.work, 'victim-ledger.jsonl')
    if args.force and not args.only and not args.voices and os.path.exists(ledger_path):
        os.remove(ledger_path)

    done = ok_count = 0
    for row in victim_rows:
        rid = row['id']
        spec = SPECS[rid]
        spoken = spec['spoken']
        min_d, max_d = spec['dur_range']
        direction = row['direction'] + ', fast and continuous, no pause between words'
        for suffix in suffixes:
            voice = pers['voices'][suffix]
            fname = f'{rid}.{suffix}.mp3'
            out_path = os.path.join(args.out, fname)
            if os.path.exists(out_path) and not args.force:
                print('SKIP', fname, flush=True)
                continue
            done += 1
            chosen = None
            last_err = ''
            for k in range(args.tries):
                cfg = CFG[k % len(CFG)]
                seed = seed_for(fname, k)
                data = bl.speak(spoken, port=args.port, voice_id=voice, instruction=direction, cfg=cfg, seed=seed)
                x = bl.pcm(data)
                an = bl.analyse(x)
                if an is None:
                    last_err = 'silent'
                    continue
                if an['clipped'] > 48 or an['jumps'] > 0:
                    last_err = f"audio quality clipped={an['clipped']} jumps={an['jumps']}"
                    continue
                if an['speech'] > 2.8:
                    last_err = f"too slow raw={an['speech']:.2f}s"
                    continue
                heard, wts = transcribe_words(stt, x)
                if not match_expected(rid, wts):
                    last_err = f"stt mismatch heard={heard!r} words={[w['word'] for w in wts]}"
                    continue
                rms = rms_frames(x)
                bounds = speech_bounds(rms)
                if bounds is None:
                    last_err = 'no speech bounds'
                    continue
                s0, s1, top = bounds
                cut_sec = compute_chop_sec(rid, wts, rms, top, s0 / bl.SR, s1 / bl.SR)
                if cut_sec is None:
                    last_err = f"chop out of bounds words={[(w['word'], round(w['start'],2), round(w['end'],2)) for w in wts]}"
                    continue
                seg = chop_audio(x, s0, cut_sec)
                if seg is None:
                    last_err = 'chop too short'
                    continue
                seg_dur = len(seg) / bl.SR
                if not (min_d <= seg_dur <= max_d):
                    last_err = f'chop dur {seg_dur:.2f}s outside [{min_d}, {max_d}]'
                    continue
                san = bl.analyse(seg)
                if san and san['longest_gap'] > 0.26:
                    last_err = f"seg pause too long gap={san['longest_gap']:.2f}s"
                    continue
                # Guarantee active voiced speech right before the 10 ms fade-out; nudge +/- 60 ms inside the word if needed
                thr = max(-34.0, top - 18.0)
                def tail_db(sg):
                    tw = sg[-int(0.050 * bl.SR):-int(0.010 * bl.SR)]
                    return float(20 * np.log10(np.sqrt(float((tw ** 2).mean())) + 1e-9))
                tail_rms = tail_db(seg)
                if tail_rms < thr:
                    for off in (-0.03, 0.03, -0.06, 0.06, -0.09):
                        c2 = cut_sec + off
                        if c2 > s1 / bl.SR - 0.025 or c2 - s0 / bl.SR > max_d: continue
                        s2 = chop_audio(x, s0, c2)
                        if s2 is not None and min_d <= len(s2) / bl.SR <= max_d:
                            t2 = tail_db(s2)
                            if t2 > tail_rms:
                                seg, cut_sec, tail_rms = s2, c2, t2
                if tail_rms < thr:
                    last_err = f'tail too quiet {tail_rms:.1f} dB (top {top:.1f} dB)'
                    continue
                chosen = dict(x=x, seg=seg, heard=heard, wts=wts, cut_sec=cut_sec, s0=s0 / bl.SR,
                              tail_rms=round(tail_rms, 1), top=round(top, 1), takes=k + 1, cfg=cfg, seed=seed)
                break

            if chosen is None:
                print('FAIL', fname, last_err, flush=True)
                with open(ledger_path, 'a') as f:
                    f.write(json.dumps(dict(file=fname, row_id=rid, ok=False, error=last_err, spoken=spoken, t=int(time.time()))) + '\n')
                continue

            bl.write_wav(chosen['x'], os.path.join(raw_dir, f'{rid}.{suffix}.raw.wav'))
            m = encode_pretrimmed(chosen['seg'], out_path, target_lufs=-18.0)
            ok = m['dur'] <= 1.0 and m['peak'] <= -1.0
            if ok:
                ok_count += 1
            rec = dict(
                file=fname, row_id=rid, display=row['text'], spoken=spoken,
                heard_pre_chop=chosen['heard'], wer_pre_chop=0.0,
                words=chosen['wts'], speech_start=round(chosen['s0'], 3), chop_sec=round(chosen['cut_sec'], 3),
                tail_rms_db=chosen['tail_rms'], top_rms_db=chosen['top'],
                takes=chosen['takes'], cfg=chosen['cfg'], seed=chosen['seed'],
                lufs=round(m['lufs'], 2), peak=round(m['peak'], 2), dur=round(m['dur'], 3),
                ok=ok, t=int(time.time()),
            )
            with open(ledger_path, 'a') as f:
                f.write(json.dumps(rec) + '\n')
            print(f"{'OK' if ok else 'WARN'} {fname:36s} dur={rec['dur']:.2f}s tail={rec['tail_rms_db']:5.1f}dB (top {rec['top_rms_db']:5.1f}) lufs={rec['lufs']:.1f} peak={rec['peak']:.1f} takes={chosen['takes']} heard={chosen['heard']!r}", flush=True)

    print(json.dumps(dict(done=done, ok=ok_count, failed=done - ok_count)))


if __name__ == '__main__':
    main()
