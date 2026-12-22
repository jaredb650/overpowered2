#!/usr/bin/env python3
"""Plots what tools/scripts/hound-film.mjs logged (<kind>-<view>.json): speed of the dog's head and hips and the player's eye.
  python3 tools/scripts/hound-plot.py <out.png> <label>:<file.json>:<contact ms,contact ms...> [...]
One graph a file, contacts as red lines. Prints, for each contact: the head's peak speed in the 200 ms before it, its speed two
frames after, how long after it the hips are at their fastest and have stopped, and how long after it the eye is at its lowest."""
import json, sys
from PIL import Image, ImageDraw

W, H, L = 1500, 330, 56
def dist(a, b): return sum((x - y) ** 2 for x, y in zip(a, b)) ** .5
def load(path):
    rows = json.load(open(path)); out = []
    for a, b in zip(rows, rows[1:]):
        if a['t'] is None or b['t'] is None: continue
        dt = max(1e-3, b['t'] - a['t']); r = dict(t=b['t'], y=b['eye'][1], eye=dist(a['eye'], b['eye']) / dt, pitch=b['pitch'])
        # In two: the piece still in the hand, the lower first to be let go of last.
        pa, pb = (next((x[k] for k in ('upper', 'lower') if a.get(k) and b.get(k)), x) for x in (a, b))
        for k in ('head', 'chest', 'hip'): r[k] = dist(pa[k], pb[k]) / dt if pa.get(k) and pb.get(k) else 0
        out.append(r)
    return out
graphs = [g.split(':') for g in sys.argv[2:]]
img = Image.new('RGB', (W, H * len(graphs)), 'white'); d = ImageDraw.Draw(img)
for n, (label, path, *hits) in enumerate(graphs):
    rows = load(path); hits = [int(h) / 1000 for h in hits[0].split(',')] if hits and hits[0] else []
    y0 = H * (n + 1) - 28; t0 = rows[0]['t']; t1 = max(2.6, rows[-1]['t']); X = lambda t: L + (t - t0) / (t1 - t0) * (W - L - 12); Y = lambda v: y0 - min(v, 20) / 20 * (H - 60)
    for v in (0, 5, 10, 15, 20): d.line([(L, Y(v)), (W - 12, Y(v))], fill='#ddd'); d.text((8, Y(v) - 6), f'{v} m/s', fill='#666')
    for k in range(int(t0 * 10), int(t1 * 10) + 1):
        d.line([(X(k / 10), y0), (X(k / 10), y0 + 4)], fill='#666')
        if k % 2 == 0: d.text((X(k / 10) - 10, y0 + 8), f'{k * 100}', fill='#666')
    for h in hits: d.line([(X(h), H * n + 24), (X(h), y0)], fill='#e33')
    for k, c in (('hip', '#e08a00'), ('chest', '#7a4'), ('head', '#1f6fe0')): d.line([(X(r['t']), Y(r[k])) for r in rows], fill=c, width=2)
    d.line([(X(r['t']), y0 - (r['y'] - .8) / 1.2 * (H - 60)) for r in rows], fill='#999', width=2)
    d.text((L, H * n + 6), f'{label}    blue head, green chest, orange hips (m/s); grey: height of the eye, 0.8 to 2.0 m; red: contact', fill='black')
    for h in hits:
        near = lambda a, b: [r for r in rows if h + a <= r['t'] <= h + b]
        pre, post, eye = near(-.2, .02), near(.034, .07), near(-.02, .2)
        if not pre or not eye: continue
        hips = near(-.05, .3); top = max(hips, key=lambda r: r['hip']); low = min(eye, key=lambda r: r['y'])
        still = next((r['t'] for r in hips if r['t'] > top['t'] and r['hip'] < .35 * top['hip']), None)
        print(f"{label:22s} contact {h*1000:5.0f} ms  head peak {max(r['head'] for r in pre):5.1f} m/s, after {min((r['head'] for r in post), default=0):4.1f}   hips peak {top['hip']:5.1f} at {1000*(top['t']-h):+4.0f} ms, stop {'-' if still is None else f'{1000*(still-h):+4.0f}'} ms   eye lowest {1000*(low['t']-h):+4.0f} ms")
img.save(sys.argv[1])
