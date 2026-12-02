"""Voice measurements for the chatter voices (docs/notes/voices.md, "Squad chatter 2: the four soldier voices").

What it measures, per clip: median pitch and its spread (Praat), the first three formants (Praat Burg), loudness, spectral centroid
and tilt, harmonics-to-noise, speech rate (words per second of active speech, when the text is known) and the mean MFCC vector
(12 coefficients, the c0 level dropped) over the voiced frames. Per voice it pools those; between voices it gives:

  * `dprime`: the distance between two voices' MFCC means in units of the pooled within-voice spread (bigger is more apart);
  * `loo`: leave-one-out nearest-centroid accuracy over a set of voices (does a single clip land with its own voice?).

Any of it can run after the in-game radio band-pass (300 Hz to 3.2 kHz, `--radio`): what the player hears on a radio line.

Needs numpy, scipy and praat-parselmouth (a private venv: `python3 -m venv v; v/bin/pip install numpy scipy praat-parselmouth`).
"""
import json
import os
import subprocess
import sys

import numpy as np
from scipy.fft import dct
from scipy.signal import butter, sosfiltfilt

SR = 24000
RADIO_BAND = (300.0, 3200.0)


def load(path, radio=False):
    """Decode any audio file (or raw s16le 24 kHz PCM when it ends in .pcm) to mono float32 at 24 kHz."""
    if path.endswith('.pcm'):
        x = np.fromfile(path, dtype='<i2').astype(np.float32) / 32768.0
    else:
        raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'],
                             capture_output=True).stdout
        x = np.frombuffer(raw, dtype='<f4').copy()
    return bandpass(x) if radio else x


def bandpass(x):
    sos = butter(4, RADIO_BAND, btype='bandpass', fs=SR, output='sos')
    return sosfiltfilt(sos, x).astype(np.float32)


def _mel_bank(n_fft=512, n_mels=26, fmax=SR / 2):
    def hz(m): return 700 * (10 ** (m / 2595) - 1)
    def mel(f): return 2595 * np.log10(1 + f / 700)
    pts = hz(np.linspace(mel(60), mel(fmax), n_mels + 2))
    bins = np.floor((n_fft + 1) * pts / SR).astype(int)
    fb = np.zeros((n_mels, n_fft // 2 + 1))
    for i in range(1, n_mels + 1):
        a, b, c = bins[i - 1], bins[i], bins[i + 1]
        if b > a: fb[i - 1, a:b] = (np.arange(a, b) - a) / (b - a)
        if c > b: fb[i - 1, b:c] = (c - np.arange(b, c)) / (c - b)
    return fb


_FB = _mel_bank()


def frames_of(x, n=512, hop=240):
    pad = np.pad(x, (0, max(0, n - len(x))))
    count = 1 + (len(pad) - n) // hop
    idx = np.arange(n)[None, :] + hop * np.arange(count)[:, None]
    return pad[idx] * np.hanning(n)


def active_mask(x, hop=240, n=512):
    """Frames within 35 dB of the clip's loudest frame."""
    fr = frames_of(x, n, hop)
    rms = 20 * np.log10(np.sqrt((fr ** 2).mean(1)) + 1e-9)
    return rms > rms.max() - 35, rms


def active_seconds(x):
    """Seconds of speech from the first to the last active frame, with any gap over 0.3 s counted as 0.3."""
    on, _ = active_mask(x)
    idx = np.nonzero(on)[0]
    if len(idx) == 0: return 0.0
    gap = 0
    total = 0.0
    for v in on[idx[0]:idx[-1] + 1]:
        if v:
            total += min(gap, 30) * 0.01
            gap = 0
            total += 0.01
        else:
            gap += 1
    return total


def mfcc_frames(x, n=512, hop=240):
    fr = frames_of(x, n, hop)
    spec = np.abs(np.fft.rfft(fr, n=n, axis=1)) ** 2
    mel = np.log(spec @ _FB.T + 1e-10)
    return dct(mel, type=2, axis=1, norm='ortho')[:, 1:13], spec


def praat_features(x):
    import parselmouth
    snd = parselmouth.Sound(x.astype(np.float64), sampling_frequency=SR)
    pitch = snd.to_pitch_ac(time_step=0.01, pitch_floor=70, pitch_ceiling=450, very_accurate=False)
    f0 = pitch.selected_array['frequency']
    f0 = f0[f0 > 0]
    out = dict(f0_med=float(np.median(f0)) if len(f0) else 0.0,
               f0_p10=float(np.percentile(f0, 10)) if len(f0) else 0.0,
               f0_p90=float(np.percentile(f0, 90)) if len(f0) else 0.0,
               voiced=float(len(f0) * 0.01))
    try:
        form = snd.to_formant_burg(time_step=0.01, max_number_of_formants=5, maximum_formant=5500, window_length=0.025)
        ts = np.arange(0.02, snd.duration - 0.02, 0.01)
        vals = {k: [] for k in (1, 2, 3)}
        for t in ts:
            if pitch.get_value_at_time(t) is None or np.isnan(pitch.get_value_at_time(t)): continue
            for k in vals:
                v = form.get_value_at_time(k, t)
                if v and not np.isnan(v): vals[k].append(v)
        for k in vals: out[f'F{k}'] = float(np.median(vals[k])) if vals[k] else 0.0
        hnr = snd.to_harmonicity_cc(time_step=0.01, minimum_pitch=70)
        h = hnr.values[hnr.values > -100]
        out['hnr'] = float(np.median(h)) if len(h) else 0.0
    except Exception:
        out.update(F1=0.0, F2=0.0, F3=0.0, hnr=0.0)
    return out


def describe(x, text=None):
    """All the numbers for one clip."""
    on, rms = active_mask(x)
    mf, spec = mfcc_frames(x)
    n = min(len(on), len(mf))
    on, mf, spec, rms = on[:n], mf[:n], spec[:n], rms[:n]
    freqs = np.fft.rfftfreq(512, 1 / SR)
    loud = on & (rms > rms.max() - 20)
    if loud.sum() == 0: loud = on
    e = spec[loud].sum(1) + 1e-12
    centroid = float(((spec[loud] * freqs).sum(1) / e).mean())
    low = spec[loud][:, freqs < 1000].sum(1)
    high = spec[loud][:, (freqs > 2500) & (freqs < 3500)].sum(1)
    tilt = float(np.mean(10 * np.log10((high + 1e-12) / (low + 1e-12))))
    d = praat_features(x)
    d.update(centroid=centroid, tilt=tilt, active=active_seconds(x),
             rms_db=float(np.mean(rms[loud])), mfcc=mf[loud].mean(0).tolist())
    if text:
        words = [w for w in text.replace('-', ' ').split() if any(c.isalnum() for c in w)]
        d['wps'] = len(words) / max(0.3, d['active'])
    return d


def pool(rows):
    """Pool the per-clip descriptions of one voice: medians for the scalars, the mean MFCC vector."""
    keys = ['f0_med', 'f0_p10', 'f0_p90', 'F1', 'F2', 'F3', 'hnr', 'centroid', 'tilt', 'rms_db', 'wps']
    out = {}
    for k in keys:
        v = [r[k] for r in rows if k in r and r[k] > -90]
        if v: out[k] = float(np.median(v))
    out['mfcc'] = np.mean([r['mfcc'] for r in rows], axis=0).tolist()
    out['n'] = len(rows)
    return out


def dprime(a_rows, b_rows):
    """Distance between two voices in units of the pooled within-voice spread of the clip MFCC means."""
    A = np.array([r['mfcc'] for r in a_rows])
    B = np.array([r['mfcc'] for r in b_rows])
    sd = np.sqrt((A.var(0, ddof=1) + B.var(0, ddof=1)) / 2) + 1e-6
    return float(np.linalg.norm((A.mean(0) - B.mean(0)) / sd))


def loo_accuracy(groups):
    """groups: {voice: [clip rows]} -> (accuracy, confusion {voice: {predicted: count}}) leave-one-out nearest centroid."""
    allx = np.array([r['mfcc'] for rows in groups.values() for r in rows])
    sd = allx.std(0) + 1e-6
    conf = {v: {w: 0 for w in groups} for v in groups}
    right = total = 0
    for v, rows in groups.items():
        for i, r in enumerate(rows):
            best, bd = None, 1e9
            for w, ws in groups.items():
                m = [q['mfcc'] for j, q in enumerate(ws) if not (w == v and j == i)]
                c = np.mean(m, axis=0)
                dist = np.linalg.norm((np.array(r['mfcc']) - c) / sd)
                if dist < bd: best, bd = w, dist
            conf[v][best] += 1
            right += best == v
            total += 1
    return right / max(1, total), conf


def main():
    """`voiceprint.py [--radio] name=file,file,... name2=dir/ ...` prints the pooled numbers, the distances and the accuracy."""
    args = sys.argv[1:]
    radio = '--radio' in args
    specs = [a for a in args if not a.startswith('--')]
    groups = {}
    for s in specs:
        name, files = s.split('=', 1)
        paths = []
        for f in files.split(','):
            if os.path.isdir(f): paths += [os.path.join(f, g) for g in sorted(os.listdir(f)) if g.endswith(('.mp3', '.wav', '.pcm'))]
            else: paths.append(f)
        groups[name] = [describe(load(p, radio)) for p in paths]
    pooled = {k: pool(v) for k, v in groups.items()}
    for k, p in pooled.items():
        print(k, {a: round(b, 1) for a, b in p.items() if a != 'mfcc'})
    names = list(groups)
    for i in range(len(names)):
        for j in range(i + 1, len(names)):
            print(f'dprime {names[i]} vs {names[j]}: {dprime(groups[names[i]], groups[names[j]]):.2f}')
    if len(names) > 1:
        acc, conf = loo_accuracy(groups)
        print('loo accuracy', round(acc, 3), json.dumps(conf))


if __name__ == '__main__':
    main()
