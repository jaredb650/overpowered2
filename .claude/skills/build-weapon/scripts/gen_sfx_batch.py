#!/usr/bin/env python3
"""
Batch-generate weapon SFX takes via ElevenLabs Sound Generation API,
post-process cleanly (correlation-safe mono, 0 ms lead-in auto-trim, peak-normalize,
160 kbit/s 44.1 kHz MP3, exact src/audio/analyze.ts loudness),
and score every take with Earshot (rank + realness).

Usage:
  PATH="/home/jared/.local/bin:$PATH" python3 .claude/skills/build-weapon/scripts/gen_sfx_batch.py \
    --key ~/.config/op2/elevenlabs.key \
    --specs specs.json \
    --out tools/out/review/<weapon>/sfx-takes \
    --takes 4
"""
import argparse, json, math, os, subprocess, time, urllib.error, urllib.request
import numpy as np


def generate_sfx(api_key, text, dur, influence, out_path):
    if os.path.exists(out_path) and os.path.getsize(out_path) > 500:
        return 0
    body = json.dumps({
        "text": text,
        "duration_seconds": dur,
        "prompt_influence": influence,
    }).encode("utf-8")
    for fmt in ("mp3_44100_192", "mp3_44100_128"):
        url = f"https://api.elevenlabs.io/v1/sound-generation?output_format={fmt}"
        req = urllib.request.Request(
            url,
            data=body,
            headers={
                "xi-api-key": api_key,
                "Content-Type": "application/json",
                "Accept": "audio/mpeg",
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=45) as resp:
                data = resp.read()
                cost = int(resp.headers.get("character-cost", "0") or 0)
                with open(out_path, "wb") as f:
                    f.write(data)
                return cost
        except urllib.error.HTTPError as e:
            err_body = e.read().decode("utf-8", "ignore")
            if fmt == "mp3_44100_192" and e.code in (400, 403):
                continue
            raise RuntimeError(f"HTTP {e.code}: {err_body[:300]}")
    raise RuntimeError("Failed both ElevenLabs MP3 output formats")


def analyze_loudness(data, sr=44100):
    """Exact mirror of src/audio/analyze.ts loudness()."""
    window = max(1, int(sr * 0.05))
    hp_coef = math.exp((-2 * math.pi * 90) / sr)
    shelf_coef = 1 - math.exp((-2 * math.pi * 1800) / sr)
    lp1 = lp2 = shelf = 0.0
    sq = np.empty(len(data), dtype=np.float64)
    for i, x in enumerate(data):
        lp1 = lp1 * hp_coef + float(x) * (1 - hp_coef)
        a = float(x) - lp1
        lp2 = lp2 * hp_coef + a * (1 - hp_coef)
        b = a - lp2
        shelf += (b - shelf) * shelf_coef
        v = b + (b - shelf) * 0.6
        sq[i] = v * v
    if len(data) <= window:
        return math.sqrt(float(np.mean(sq)))
    cs = np.cumsum(np.insert(sq, 0, 0.0))
    return math.sqrt(float(np.max(cs[window:] - cs[:-window])) / window)


def trim_and_normalize(raw_mp3, clean_mp3, max_dur, target_peak=0.82):
    raw_st = subprocess.check_output(
        ["ffmpeg", "-v", "error", "-i", raw_mp3, "-f", "f32le", "-acodec", "pcm_f32le", "-ac", "2", "-ar", "44100", "-"]
    )
    st = np.frombuffer(raw_st, dtype=np.float32).reshape(-1, 2)
    L, R = st[:, 0], st[:, 1]
    corr = float(np.corrcoef(L, R)[0, 1]) if np.std(L) > 1e-6 and np.std(R) > 1e-6 else 1.0
    if corr < 0.85:
        x = R if float(np.max(np.abs(R))) >= float(np.max(np.abs(L))) * 0.9 else L
        ch_sel = "pan=mono|c0=c1" if x is R else "pan=mono|c0=c0"
    else:
        x = 0.5 * (L + R)
        ch_sel = "pan=mono|c0=0.5*c0+0.5*c1"

    sr = 44100
    peak = float(np.max(np.abs(x)))
    if peak < 1e-4:
        return {"dur": 0.0, "peak": 0.0, "loud": 0.0, "trim_start_ms": 0.0, "corr": round(corr, 3)}

    above_start = np.where(np.abs(x) > 0.02 * peak)[0]
    i0 = max(0, int(above_start[0]) - int(0.002 * sr)) if len(above_start) else 0
    above_end = np.where(np.abs(x) > 0.01 * peak)[0]
    i1 = min(len(x), int(above_end[-1]) + int(0.025 * sr)) if len(above_end) else len(x)
    i1 = min(i1, i0 + int(max_dur * sr))
    if i1 - i0 < int(0.05 * sr):
        i1 = min(len(x), i0 + int(0.15 * sr))

    t0 = i0 / sr
    dur = (i1 - i0) / sr
    seg_peak = float(np.max(np.abs(x[i0:i1])))
    gain = target_peak / max(seg_peak, 1e-5)
    fade_d = min(0.035, dur * 0.25)
    fade_st = max(0.0, dur - fade_d)

    af = (
        f"{ch_sel},atrim=start={t0:.5f}:duration={dur:.5f},asetpts=PTS-STARTPTS,"
        f"volume={gain:.5f},afade=t=in:st=0:d=0.002,afade=t=out:st={fade_st:.5f}:d={fade_d:.5f}"
    )
    subprocess.check_call(
        ["ffmpeg", "-y", "-v", "error", "-i", raw_mp3, "-af", af, "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "160k", clean_mp3]
    )
    dec = subprocess.check_output(
        ["ffmpeg", "-v", "error", "-i", clean_mp3, "-f", "f32le", "-acodec", "pcm_f32le", "-ac", "1", "-ar", "44100", "-"]
    )
    arr = np.frombuffer(dec, dtype=np.float32)
    return {
        "dur": round(len(arr) / sr, 3),
        "peak": round(float(np.max(np.abs(arr))), 4),
        "loud": round(analyze_loudness(arr, sr), 4),
        "trim_start_ms": round(t0 * 1000, 1),
        "corr": round(corr, 3),
    }


def main():
    ap = argparse.ArgumentParser(description="Generate & Earshot-score weapon SFX takes via ElevenLabs.")
    ap.add_argument("--key", default=os.path.expanduser("~/.config/op2/elevenlabs.key"))
    ap.add_argument("--specs", required=True, help="Path to JSON list of sound specs")
    ap.add_argument("--out", required=True, help="Output directory for takes and manifest.json")
    ap.add_argument("--takes", type=int, default=4, help="Number of takes per sound (default 4)")
    ap.add_argument("--peak", type=float, default=0.82, help="Target peak amplitude (default 0.82)")
    args = ap.parse_args()

    api_key = open(args.key, "r", encoding="utf-8").read().strip()
    specs = json.load(open(args.specs, "r", encoding="utf-8"))
    os.makedirs(args.out, exist_ok=True)

    total_cost = 0
    manifest = {}

    for spec in specs:
        sid = spec["id"]
        sdir = os.path.join(args.out, sid)
        os.makedirs(sdir, exist_ok=True)
        takes = []
        print(f"\n=== {sid} ({args.takes} takes) ===", flush=True)
        for t in range(1, args.takes + 1):
            raw_p = os.path.join(sdir, f"raw_{t}.mp3")
            clean_p = os.path.join(sdir, f"take_{t}.mp3")
            cost = generate_sfx(api_key, spec["prompt"], spec.get("dur", 0.6), spec.get("influence", 0.55), raw_p)
            total_cost += cost
            stats = trim_and_normalize(raw_p, clean_p, spec.get("max_trim", spec.get("dur", 0.6)), args.peak)
            takes.append({"take": t, "file": clean_p, "cost": cost, **stats})
            time.sleep(0.2)

        clean_files = [x["file"] for x in takes]
        rank_j = json.loads(subprocess.check_output(["earshot", "rank", "--json", spec["query"], *clean_files], text=True))
        real_j = json.loads(subprocess.check_output(["earshot", "realness", "--json", *clean_files], text=True))

        rank_map = {r.get("path"): r for r in (rank_j.get("results") or [])}
        real_rows = real_j.get("files") or real_j.get("results") or (real_j if isinstance(real_j, list) else [real_j])
        real_map = {r.get("path"): r for r in real_rows}

        for x in takes:
            rk = rank_map.get(x["file"], {})
            rl = real_map.get(x["file"], {})
            x["rank"] = rk
            x["realness"] = rl
            print(
                f"  t{x['take']}: dur={x['dur']:5.3f}s loud={x['loud']:.4f} "
                f"| z={rk.get('z', 0):4.2f} ({rk.get('verdict', '?'):9s}) "
                f"| p_real={rl.get('p_real', 0):.3f} | like={rk.get('sounds_most_like', '?')}",
                flush=True,
            )

        manifest[sid] = {"spec": spec, "takes": takes}

    out_manifest = os.path.join(args.out, "manifest.json")
    json.dump({"total_cost": total_cost, "sounds": manifest}, open(out_manifest, "w", encoding="utf-8"), indent=2)
    print(f"\nDONE. Total character-cost: {total_cost}. Manifest: {out_manifest}")


if __name__ == "__main__":
    main()
