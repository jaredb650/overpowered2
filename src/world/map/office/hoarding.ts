/**
 * The hoarding over the lane: one poster, AUNTIE's, pasted in sheets on both sides of a steel face, a frame round it and lamps on arms
 * along the top. The face itself, what holds it and how it falls are parkour.ts's.
 */
import * as THREE from 'three';
import type { Ctx } from '../../../core/contracts';
import { fetchAsset } from '../../../core/fetchAsset';
import { mulberry32 } from '../../../core/math';
import { FACE } from '../../kit/geo';
import type { Builder } from './build';
import type { Rgb } from './plan';
import { at, item, P } from './props';
import { print } from './signage';
import { ART } from './signs/art';
import { box, type C2D, line } from './signs/pictures';

/** Metres. Narrower than the face, whose ends stand behind the parapets of both roofs: the poster's small print must clear them. */
const PAPER = { w: 11.6, h: 5.631, up: 0.14 } as const;
const FRAME: Rgb = [0.24, 0.27, 0.28];

export function hoarding(b: Builder, S: { x0: number; x1: number; y0: number; y1: number; z: number; t: number }): void {
  const cx = (S.x0 + S.x1) / 2, cy = (S.y0 + S.y1) / 2, h = S.y1 - S.y0;
  for (const yaw of [0, Math.PI]) at(b, cx, cy, S.z, yaw, () => {
    const z = S.t / 2;
    b.g.use('hoarding').tint(1).quadRect(-PAPER.w / 2, PAPER.up - PAPER.h / 2, z + 0.008, PAPER.w / 2, PAPER.up + PAPER.h / 2, 0, 0, 1, 1);
    b.g.use('steelDark').tint(...FRAME);
    for (const s of [-1, 1]) {
      b.g.bevel(0, PAPER.up + s * (PAPER.h / 2 + 0.05), z + 0.02, PAPER.w / 2 + 0.12, 0.055, 0.033, 0.012);
      b.g.bevel(s * (PAPER.w / 2 + 0.05), PAPER.up, z + 0.02, 0.055, PAPER.h / 2 + 0.02, 0.033, 0.012);
    }
    b.g.tint(1);
    for (const u of [-4.95, -1.65, 1.65, 4.95]) item(b, u, h / 2, 0, 0, () => P(b, { stuff: 'lamp', hp: 14 }, () => {
      b.g.use('steelDark').tint(0.4).tube([0, -0.02, 0.1, 0, 0.3, 0.3, 0, 0.42, 0.75, 0, 0.36, 1.15], 0.022, 5);
      b.k.push(0, 0.32, 1.2, 0, 0, -0.55);
      b.g.bevel(0, 0, 0, 0.46, 0.05, 0.11, 0.018);
      b.g.use('lampWarm').tint(0.8).box(0, -0.052, 0, 0.42, 0.003, 0.08, FACE.ny);
      b.k.pop();
      b.g.tint(1);
    }), { thin: true, anchor: [0, -0.2, 0] });
    if (!b.day) b.k.light(0, h / 2 - 1.4, 4.6, 0xffe2b8, 140, 15);
  });
  const id = 'contractor', a = ART[id]!;
  item(b, cx, S.y0 - 0.17, S.z, 0, () => P(b, { stuff: 'metal', hp: 40, solid: true, hang: { at: [-0.4, 0.15, 0], axis: [0, 0, 1], angle: -1.1 } }, () => {
    b.g.use('steel').tint(0.6).box(0, 0, 0, a.w / 2 + 0.01, a.h / 2 + 0.01, 0.006);
    for (const s of [-1, 1]) b.g.box(s * 0.36, 0.16, 0, 0.012, 0.05, 0.004);
    for (const yaw of [0, Math.PI]) at(b, 0, 0, 0, yaw, () => print(b, id, 0.0075));
  }), { thin: true, anchor: [0, 0.4, 0] });
}

/** The joints between the sheets, and where the paste did not take. */
function pasted(c: C2D, w: number, h: number): void {
  const rng = mulberry32(41), cols = 8;
  for (let i = 0; i < cols; i++) for (const y of [0, h / 2]) {
    const x = (i * w) / cols;
    // No two sheets come off the press or fade quite alike.
    box(c, `rgba(${rng() < 0.5 ? '255,248,226' : '40,34,24'},${rng() * 0.035})`, x, y, w / cols, h / 2);
    for (let n = 0; n < 5; n++) {
      const u = x + rng() * (w / cols), v = y + rng() * h * 0.42, l = 250 + rng() * 900, lean = (rng() - 0.5) * 0.5;
      line(c, 'rgba(30,26,20,.10)', 16, u, v, u + l * lean, v + l);
      line(c, 'rgba(255,250,236,.16)', 16, u + 18, v, u + 18 + l * lean, v + l);
    }
  }
  for (let i = 1; i < cols; i++) { const x = (i * w) / cols; line(c, 'rgba(28,24,18,.34)', 9, x, 0, x, h); line(c, 'rgba(255,250,236,.28)', 12, x + 11, 0, x + 11, h); }
  line(c, 'rgba(28,24,18,.34)', 9, 0, h / 2, w, h / 2);
  line(c, 'rgba(255,250,236,.28)', 12, 0, h / 2 + 11, w, h / 2 + 11);
  // Rain has run down it from the top edge.
  for (let i = 0; i < 130; i++) { const l = h * (0.05 + rng() * rng() * 0.6), x = rng() * w; for (const k of [1, 0.6, 0.3]) box(c, `rgba(52,46,36,${0.015 + rng() * 0.03})`, x, 0, 10 + rng() * 40, l * k); }
}

/**
 * One texture for both faces, 2048 x 994, or half that where the graphics ask for small textures. The board is bare paper until the
 * picture is down, and stays so if it never comes.
 */
export function hoardingPaper(ctx: Ctx): THREE.Material {
  const size = (ctx.render.textureScale ?? 1) < 1 ? 1024 : 2048, canvas = document.createElement('canvas'), w = PAPER.w * 1000, h = PAPER.h * 1000;
  canvas.width = size;
  canvas.height = Math.round((size * h) / w);
  const c = canvas.getContext('2d')!, map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  c.scale(canvas.width / w, canvas.height / h);
  box(c, '#e6dcc4', 0, 0, w, h);
  pasted(c, w, h);
  // fetchAsset has reported a failure by the time it throws.
  void fetchAsset(new URL('./signs/auntie.webp', import.meta.url).href, async r => createImageBitmap(await r.blob())).then(picture => {
    c.imageSmoothingQuality = 'high';
    c.drawImage(picture, 0, 0, w, h);
    picture.close();
    pasted(c, w, h);
    map.needsUpdate = true;
  }).catch(() => {});
  const m = new THREE.MeshStandardMaterial({ map, metalness: 0, roughness: 1, color: 0xd9d9d9, vertexColors: true }), p = ctx.render.materials?.patch?.(m);
  return p instanceof THREE.Material ? p : m;
}
