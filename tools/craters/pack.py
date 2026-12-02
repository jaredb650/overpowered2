#!/usr/bin/env python3
"""
Packs the crater pictures into the atlas the game loads (docs/notes/fx.md, "Craters").

    python3 tools/craters/pack.py [--src tools/out/craters/src] [--quality 80]

Needs Python 3 with Pillow (WebP support) and numpy. Reads one PNG per picture from --src (the generated sources, kept out
of git: they were made with ChatGPT's image tool, see docs/CREDITS.md), named `<tier>-<set>-<n>.png` or `wall-<n>.png`.
Writes:
  public/assets/fx/craters.webp      2048 x 1536, High and Ultra
  public/assets/fx/craters-low.webp  1024 x 768, Low and Medium
  src/render/craterAtlas.ts          where each picture sits (three.js uv, v up)
  tools/out/craters/contact.png      every picture over grey, labelled

Each picture is cleaned (a light halo round the mark is darkened to soot; stray specks of alpha dropped), cropped to a
square round the mark, scaled with premultiplied alpha, and its colour bled out under the transparent part, so the
mips the GPU builds do not fringe dark or light at the edge.

Layout: a grid of 256 px cells, 8 across and 6 down. The nuke-sized marks take 2 x 2 cells (512 px), grenade marks a
quarter cell (128 px), everything else one cell. A grenade mark is 2 m across, a nuke's 36 m: per metre the small ones
still get the most pixels.
"""
import argparse
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SETS = ['concrete', 'dirt', 'metal']
TIERS = ['grenade', 'rocket', 'shell', 'bomb', 'huge']
CELL = 256
COLS, ROWS = 8, 6
W, H = COLS * CELL, ROWS * CELL


def names():
    out = [f'{t}-{s}-{v}' for s in SETS for t in TIERS for v in (1, 2)]
    return out + [f'wall-{i}' for i in range(1, 5)]


def layout(all_names):
    """Pixel box (x, y, size) of each picture, image space (y down)."""
    boxes = {}
    used = np.zeros((ROWS, COLS), bool)
    huge = [n for n in all_names if n.startswith('huge-')]
    spots = [(0, 0), (0, 2), (0, 4), (0, 6), (2, 0), (2, 2)]
    for n, (r, c) in zip(huge, spots):
        boxes[n] = (c * CELL, r * CELL, 2 * CELL)
        used[r:r + 2, c:c + 2] = True
    free = [(r, c) for r in range(ROWS) for c in range(COLS) if not used[r, c]]
    singles = [n for n in all_names if not n.startswith('huge-') and not n.startswith('grenade-')]
    grenades = [n for n in all_names if n.startswith('grenade-')]
    for n in singles:
        r, c = free.pop(0)
        boxes[n] = (c * CELL, r * CELL, CELL)
    q = CELL // 2
    quarters = []
    while len(quarters) < len(grenades):
        r, c = free.pop(0)
        quarters += [(c * CELL + dx, r * CELL + dy) for dy in (0, q) for dx in (0, q)]
    for n, (x, y) in zip(grenades, quarters):
        boxes[n] = (x, y, q)
    return boxes


def clean(im):
    a = np.asarray(im, np.float32) / 255.0
    rgb, al = a[..., :3], a[..., 3]
    al = np.where(al < 4 / 255, 0, al)
    # A light, see-through halo round a mark reads as a white glow on the floor: darken the soft edge towards soot.
    lum = rgb @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    soft = 1 - np.clip((al - 0.12) / (0.75 - 0.12), 0, 1)
    soft = soft * soft * (3 - 2 * soft)
    light = np.clip((lum - 0.25) / 0.45, 0, 1)
    rgb = rgb * (1 - 0.65 * soft * light)[..., None]
    out = np.dstack([rgb, al])
    return Image.fromarray(np.clip(out * 255 + 0.5, 0, 255).astype(np.uint8), 'RGBA')


def crop_square(im):
    a = np.asarray(im)[..., 3]
    ys, xs = np.where(a > 10)
    if len(xs) == 0:
        raise SystemExit('empty picture')
    x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    side = int(max(x1 - x0, y1 - y0) * 1.04) + 2
    left, top = int(round(cx - side / 2)), int(round(cy - side / 2))
    canvas = Image.new('RGBA', (side, side), (0, 0, 0, 0))
    canvas.paste(im, (-left, -top))
    return canvas


def scale(im, size):
    return im.convert('RGBa').resize((size, size), Image.LANCZOS).convert('RGBA')


def bleed(im):
    """Colour under the transparent part: the mark's own colour spread outwards, so filtering never mixes in black."""
    a = np.asarray(im, np.float32) / 255.0
    rgb, al = a[..., :3], a[..., 3:]
    fill = rgb.copy()
    have = (al[..., 0] > 0.02)
    for radius in (2, 4, 8, 16, 32, 64):
        pre = Image.fromarray(np.clip(rgb * al * 255, 0, 255).astype(np.uint8), 'RGB').filter(ImageFilter.GaussianBlur(radius))
        den = Image.fromarray(np.clip(al[..., 0] * 255, 0, 255).astype(np.uint8), 'L').filter(ImageFilter.GaussianBlur(radius))
        p = np.asarray(pre, np.float32) / 255.0
        d = np.asarray(den, np.float32)[..., None] / 255.0
        ok = (d[..., 0] > 0.004) & ~have
        fill[ok] = (p[ok] / d[ok])
        have |= ok
    mean = (rgb * al).sum((0, 1)) / max(al.sum(), 1e-6)
    fill[~have] = mean
    t = np.clip(al / 0.02, 0, 1)
    rgb = fill * (1 - t) + rgb * t
    out = np.dstack([np.clip(rgb, 0, 1), al[..., 0]])
    return Image.fromarray((out * 255 + 0.5).astype(np.uint8), 'RGBA')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--src', default=os.path.join(ROOT, 'tools/out/craters/src'))
    ap.add_argument('--quality', type=int, default=80)
    args = ap.parse_args()
    all_names = names()
    boxes = layout(all_names)
    atlas = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    tiles = {}
    for n in all_names:
        path = os.path.join(args.src, n + '.png')
        if not os.path.exists(path):
            sys.exit(f'missing {path}')
        x, y, size = boxes[n]
        tile = bleed(scale(crop_square(clean(Image.open(path).convert('RGBA'))), size))
        tiles[n] = tile
        atlas.paste(tile, (x, y))
    # Bleed once more across the whole sheet, so cell borders carry colour too.
    atlas = bleed(atlas)
    out_dir = os.path.join(ROOT, 'public/assets/fx')
    os.makedirs(out_dir, exist_ok=True)
    full = os.path.join(out_dir, 'craters.webp')
    low = os.path.join(out_dir, 'craters-low.webp')
    atlas.save(full, 'WEBP', quality=args.quality, method=6, alpha_quality=90)
    bleed(scale_rect(atlas, W // 2, H // 2)).save(low, 'WEBP', quality=args.quality, method=6, alpha_quality=90)

    rects = []
    for n in all_names:
        x, y, size = boxes[n]
        rects.append((x / W, 1 - (y + size) / H, size / W, size / H))
    ts = os.path.join(ROOT, 'src/render/craterAtlas.ts')
    with open(ts, 'w') as f:
        f.write('// Written by tools/craters/pack.py: do not edit by hand. Pictures made with ChatGPT\'s image tool (docs/CREDITS.md).\n')
        f.write('export const CRATER_ATLAS = {\n')
        f.write("  /** High and Ultra. */\n  file: 'assets/fx/craters.webp',\n")
        f.write("  /** Low and Medium: half the size each way. */\n  fileLow: 'assets/fx/craters-low.webp',\n")
        f.write(f'  width: {W},\n  height: {H},\n')
        f.write('  /** `<tier>-<set>-<n>`, or `wall-<n>` for a soot splash on a wall. */\n  names: [\n')
        for i in range(0, len(all_names), 6):
            f.write('    ' + ' '.join(f"'{n}'," for n in all_names[i:i + 6]) + '\n')
        f.write('  ],\n  /** Each picture\'s square: u, v of its lower left corner, its width and height, in three.js uv. */\n  rects: [\n')
        for r in rects:
            f.write('    [' + ', '.join(f'{v:.9g}' for v in r) + '],\n')
        f.write('  ],\n} as const;\n')

    contact(tiles, all_names, os.path.join(ROOT, 'tools/out/craters/contact.png'))
    kb = lambda p: os.path.getsize(p) / 1024
    print(f'{full}: {kb(full):.0f} KB  {low}: {kb(low):.0f} KB')
    print(f'VRAM with mips: full {W * H * 4 * 4 / 3 / 1048576:.1f} MB, low {W * H / 4 * 4 * 4 / 3 / 1048576:.1f} MB')


def scale_rect(im, w, h):
    return im.convert('RGBa').resize((w, h), Image.LANCZOS).convert('RGBA')


def contact(tiles, all_names, path):
    side = 256
    cols = 8
    rows = (len(all_names) + cols - 1) // cols
    sheet = Image.new('RGB', (cols * side, rows * (side + 18)), (60, 60, 60))
    d = ImageDraw.Draw(sheet)
    for i, n in enumerate(all_names):
        t = tiles[n].resize((side, side), Image.LANCZOS) if tiles[n].size[0] != side else tiles[n]
        bg = Image.new('RGBA', (side, side), (128, 128, 128, 255))
        bg.alpha_composite(t)
        x, y = (i % cols) * side, (i // cols) * (side + 18)
        sheet.paste(bg.convert('RGB'), (x, y + 18))
        d.text((x + 4, y + 3), f'{n} ({tiles[n].size[0]} px)', fill=(255, 230, 120))
    os.makedirs(os.path.dirname(path), exist_ok=True)
    sheet.save(path)


if __name__ == '__main__':
    main()
