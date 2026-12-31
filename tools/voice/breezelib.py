"""Shared pieces for the Breeze TTS 2 chatter tools (docs/notes/voices.md, "Squad chatter 2").

  * `speak`        one request to the local Breeze server, raw 24 kHz s16le PCM back (retries a busy server)
  * `Stt`          faster-whisper large-v3 on the GPU, the same install the burn lines used
  * `words`, `wer` the take check's word comparison (case, punctuation and "radio style" spellings ignored)
  * `analyse`      the numbers a take is judged on: clipping, silences, length, loudness
  * `encode`       trim, level, limit and write the game MP3 (mono 24 kHz 32 kbit/s, like the rest of the chatter)

Run it with the speech-to-text venv: `PYTHONPATH=<dir with scipy and praat-parselmouth> /opt/wyoming-whisper/bin/python ...`. Only
numpy is needed here; scipy and parselmouth are for `voiceprint.py`.
"""
import glob
import os
import random
import re
import subprocess
import time
import http.client
import urllib.error
import urllib.request
import uuid

import numpy as np

SR = 24000
WHISPER_DIR = os.environ.get('OP2_WHISPER') or '/opt/wyoming-whisper/data/faster-whisper-large-v3'
if not os.path.isdir(WHISPER_DIR):
    # The same model as Hugging Face keeps it, or the medium one beside it: good enough to tell a wrong word from a right one.
    for _p in ('~/.cache/huggingface/hub/models--Systran--faster-whisper-large-v3', '/opt/wyoming-whisper/data/models--Systran--faster-whisper-medium'):
        _found = sorted(glob.glob(os.path.expanduser(_p) + '/snapshots/*/model.bin'))
        if _found:
            WHISPER_DIR = os.path.dirname(_found[-1])
            break


def speak(text, port=8080, voice_id=None, instruction=None, cfg=None, seed=None, temperature=None, timeout=180, wait=900):
    """Raw PCM bytes (24 kHz mono s16le) for one request. `voice_id=None` is voice design (the instruction describes a voice)."""
    fields = {'text': text}
    if voice_id: fields['voice_id'] = voice_id
    if instruction: fields['instruction'] = instruction
    if cfg is not None: fields['cfg_scale'] = str(cfg)
    if seed is not None: fields['seed'] = str(seed)
    if temperature is not None: fields['temperature'] = str(temperature)
    boundary = uuid.uuid4().hex
    body = b''
    for k, v in fields.items():
        body += f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode()
    body += f'--{boundary}--\r\n'.encode()
    last = None
    deadline = time.time() + wait
    attempt = 0
    while time.time() < deadline:
        attempt += 1
        req = urllib.request.Request(f'http://127.0.0.1:{port}/v1/audio/speech', data=body,
                                     headers={'Content-Type': f'multipart/form-data; boundary={boundary}'})
        try:
            return urllib.request.urlopen(req, timeout=timeout).read()
        except urllib.error.HTTPError as e:
            if e.code == 409:  # every slot busy: wait a little and ask again
                time.sleep(0.2 + random.random() * 0.8)
                continue
            raise
        except (urllib.error.URLError, ConnectionError, TimeoutError, http.client.HTTPException, OSError) as e:
            last = e
            time.sleep(min(10.0, 1.0 + attempt))
    raise RuntimeError(f'breeze server gave up: {last}')


def pcm(data):
    return np.frombuffer(data, dtype='<i2').astype(np.float32) / 32768.0


def words(t):
    """The words a take is compared on: lower case, punctuation gone, numbers and the radio's habits spelled one way."""
    t = t.lower().replace('’', "'").replace('-', ' ')
    t = re.sub(r"[^a-z0-9' ]+", ' ', t)
    t = re.sub(r'(\d)([a-z])', r'\1 \2', t)  # "40B" is "40 B", as a script writes "40-B"
    out = []
    for w in t.split():
        w = w.strip("'")
        if w: out.extend(NUMBER.get(w, w).split())  # "21" is two words, "twenty one", as the script writes it
    return out


_ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen',
         'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen']
_TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']
# digits as words (0 to 99, "hundred" for 100), and the spellings that vary between a script and a transcript
NUMBER = {str(i): (_ONES[i] if i < 20 else _TENS[i // 10] + ('' if i % 10 == 0 else ' ' + _ONES[i % 10])) for i in range(100)}
NUMBER.update({'100': 'one hundred', 'okay': 'ok', 'alright': 'all right'})
# whole hundreds to 9900, as a script says them: "1800" is "eighteen hundred" (a time), "200" "two hundred"
NUMBER.update({str(h * 100): NUMBER[str(h)] + ' hundred' for h in range(2, 100)})


def wer(ref, hyp):
    """Word error rate of `hyp` against `ref` (both lists of words)."""
    r, h = ref, hyp
    d = list(range(len(h) + 1))
    for i in range(1, len(r) + 1):
        prev, d[0] = d[0], i
        for j in range(1, len(h) + 1):
            cur = d[j]
            d[j] = min(d[j] + 1, d[j - 1] + 1, prev + (r[i - 1] != h[j - 1]))
            prev = cur
    return d[len(h)] / max(1, len(r))


class Stt:
    """faster-whisper large-v3 on the GPU (int8_float16). Loads on first use."""

    def __init__(self, device='cuda', model=None):
        self.device = device
        self.model_dir = model or WHISPER_DIR
        self.model = None

    def _load(self, WhisperModel):
        return WhisperModel(self.model_dir, device=self.device, compute_type='int8_float16' if self.device == 'cuda' else 'int8',
                            **({} if self.device == 'cuda' else {'cpu_threads': int(os.environ.get('OP2_STT_THREADS', '8'))}))

    def heard(self, x24k):
        """The words heard in a 24 kHz float array."""
        while self.model is None:
            from faster_whisper import WhisperModel
            try:
                self.model = self._load(WhisperModel)
            except RuntimeError as e:
                if 'out of memory' not in str(e): raise
                time.sleep(5)
        from scipy.signal import resample_poly
        x16 = resample_poly(x24k, 2, 3).astype(np.float32)
        for attempt in range(12):
            try:
                segs, _ = self.model.transcribe(x16, language='en', beam_size=5, condition_on_previous_text=False, vad_filter=False)
                return ' '.join(s.text.strip() for s in segs).strip()
            except RuntimeError as e:  # the GPU is shared: another job's burst can leave no room for a moment
                if 'out of memory' not in str(e) or attempt == 11: raise
                time.sleep(2.0 + attempt)


def lufs(x, sr=SR):
    """Integrated loudness (ebur128) and sample peak in dBFS of a float array."""
    if 0 < len(x) < int(1.5 * sr):  # ebur128 cannot measure under 0.4 s ("Up." read -70 LUFS): repeat the take, same loudness
        x = np.tile(x, int(np.ceil(1.5 * sr / len(x))))
    p = subprocess.run(['ffmpeg', '-hide_banner', '-nostats', '-f', 'f32le', '-ar', str(sr), '-ac', '1', '-i', '-', '-af',
                        'ebur128=peak=true', '-f', 'null', '-'], input=x.astype('<f4').tobytes(), capture_output=True)
    e = p.stderr.decode('utf8', 'replace')
    i = re.findall(r'I:\s+(-?[\d.]+) LUFS', e)
    pk = re.findall(r'Peak:\s+(-?[\d.]+|-inf) dBFS', e)
    return (float(i[-1]) if i else -99.0), (float(pk[-1]) if pk and pk[-1] != '-inf' else -99.0)


def analyse(x):
    """What a take is judged on, from the raw float samples. None when it is silent."""
    n = 240  # 10 ms
    if len(x) < n * 4: return None
    fr = x[: len(x) // n * n].reshape(-1, n)
    rms = 20 * np.log10(np.sqrt((fr ** 2).mean(1)) + 1e-9)
    top = float(rms.max())
    on = rms > max(-50.0, top - 42)
    idx = np.nonzero(on)[0]
    if len(idx) == 0: return None
    a, b = int(idx[0]), int(idx[-1])
    longest = run = 0
    for v in on[a:b + 1]:
        run = 0 if v else run + 1
        longest = max(longest, run)
    seg = x[a * n:(b + 1) * n]
    return dict(first=a, last=b, speech=(b - a + 1) * 0.01, total=len(x) / SR, longest_gap=longest * 0.01,
                peak=float(np.abs(x).max()), clipped=int((np.abs(x) >= 0.995).sum()),
                jumps=int((np.abs(np.diff(seg)) > 0.6).sum()), top=top)


def trim(x, lead=0.03, tail=0.10):
    """The take cut to its speech (frames within 42 dB of the loudest, floor -50 dBFS), `lead` s before it and `tail` s after,
    5 ms fade in and 30 ms fade out."""
    n = 240
    fr = x[: len(x) // n * n].reshape(-1, n)
    rms = 20 * np.log10(np.sqrt((fr ** 2).mean(1)) + 1e-9)
    on = np.nonzero(rms > max(-50.0, rms.max() - 42))[0]
    a = max(0, on[0] * n - int(lead * SR))
    b = min(len(x), (on[-1] + 1) * n + int(tail * SR))
    seg = x[a:b].copy()
    fi, fo = int(0.005 * SR), int(0.030 * SR)
    seg[:fi] *= np.linspace(0, 1, fi)
    seg[-fo:] *= np.linspace(1, 0, fo)
    return seg, a / SR


def encode(x, path, target_lufs=-18.0, bitrate='32k', limit=0.84, max_peak=-1.0, lead_in=0.0):
    """Trim, level to `target_lufs` by ebur128, limit at -1.5 dBFS and write the MP3. The written file is measured and, if the limiter
    and the MP3 coder left it over `max_peak` it is written again with the limiter's ceiling lower (the loudness kept); if its loudness
    is off by more than 0.25 LU, written again with the gain corrected. `lead_in`: seconds of silence put before it. Returns the measures
    of the file that stands."""
    seg, lead = trim(x)
    i0, _ = lufs(seg)
    gain = target_lufs - i0
    delay = f',adelay={round(lead_in * 1000)}:all=1' if lead_in > 0 else ''
    tmp = path + '.f32'
    part = path + '.part'  # written whole, then moved into place: a stopped run never leaves half a clip that a resume would trust
    seg.astype('<f4').tofile(tmp)
    try:
        for attempt in range(4):
            subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', tmp, '-af',
                            f'volume={gain:.2f}dB,alimiter=limit={limit:.3f}:level=false:attack=2:release=60{delay}', '-ac', '1', '-ar', str(SR),
                            '-c:a', 'libmp3lame', '-b:a', bitrate, '-f', 'mp3', part], check=True)
            m = measure(part)
            redo = False
            if m['peak'] > max_peak and attempt < 3:  # the MP3 coder overshoots the limiter: pull the ceiling down
                limit *= 0.9
                redo = True
            elif abs(m['lufs'] - target_lufs) > 0.25 and attempt < 3:
                gain += target_lufs - m['lufs']
                redo = True
            if not redo: break
        os.replace(part, path)
    finally:
        for f in (tmp, part):
            if os.path.exists(f): os.remove(f)
    return m


def decode(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True).stdout
    return np.frombuffer(raw, dtype='<f4').copy()


def measure(path):
    """Loudness, peak and length of a written clip (decoded)."""
    x = decode(path)
    i, pk = lufs(x)
    return dict(lufs=i, peak=pk, dur=len(x) / SR)


def write_wav(x, path):
    """A 24 kHz mono 16-bit WAV of the float samples `x` (silence at both ends is cut to 0.1 s)."""
    seg, _ = trim(x, lead=0.1, tail=0.1)
    pcm16 = (np.clip(seg, -1, 1) * 32767).astype('<i2').tobytes()
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', str(SR), '-ac', '1', '-i', '-', path], input=pcm16, check=True)
    return len(seg) / SR


def register_voice(wav, ref_text, port=8080, name=None, description=None):
    """Register a reference clip with the server. With a `name` it is saved as `<name>.breeze` in the server's voices folder; without
    one it is cached in memory only (gone on restart). Returns the voice id to pass as `voice_id`."""
    import json
    cmd = ['curl', '-sf', '-X', 'POST', f'http://127.0.0.1:{port}/v1/voices', '-F', f'ref_audio=@{wav}', '--form-string', f'ref_text={ref_text}']
    if name: cmd += ['--form-string', f'name={name}']
    if description: cmd += ['--form-string', f'description={description}']
    out = subprocess.run(cmd, capture_output=True, text=True)
    if out.returncode != 0: raise RuntimeError(f'register failed: {out.stderr or out.stdout}')
    return json.loads(out.stdout).get('id') or json.loads(out.stdout).get('voice_id')
