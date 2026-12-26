/** What the offices and the waiting room are given to look important or patient with: beam seats, sideboards, pictures, coat stands, rugs. */
import { FACE } from '../../kit/geo';
import type { Builder } from './build';
import type { Rgb } from './plan';
import { SKIN } from './plan';
import { item, P, part } from './props';
import { print } from './signage';
import { ART } from './signs/art';

const DARK: Rgb = [0.13, 0.14, 0.16], GILT: Rgb = [0.62, 0.45, 0.2];

/** One moulded seat, front on +z: a bent sheet, its side seen as `[z, y, half width]` from the front lip to the top of its back. */
const SHELL: readonly (readonly [number, number, number])[] = [[0.47, 0.395, 0.215], [0.43, 0.435, 0.235], [0.13, 0.415, 0.235], [0.065, 0.46, 0.235], [-0.02, 0.8, 0.23], [-0.035, 0.85, 0.195]];

function shell(b: Builder, x: number, tint: Rgb): void {
  const g = b.g.use('plaster').tint(...tint), t = 0.012, n = SHELL.length;
  const under = SHELL.map(([z, y], i): [number, number] => {
    const p = SHELL[Math.max(0, i - 1)]!, q = SHELL[Math.min(n - 1, i + 1)]!, l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    return [z - ((q[1] - p[1]) / l) * t, y + ((q[0] - p[0]) / l) * t];
  });
  for (let i = 0; i + 1 < n; i++) {
    const [z0, y0, h0] = SHELL[i]!, [z1, y1, h1] = SHELL[i + 1]!, [w0, v0] = under[i]!, [w1, v1] = under[i + 1]!;
    g.quad(x - h0, y0, z0, x + h0, y0, z0, x + h1, y1, z1, x - h1, y1, z1);
    g.quad(x + h0, v0, w0, x - h0, v0, w0, x - h1, v1, w1, x + h1, v1, w1);
    g.quad(x + h0, y0, z0, x + h0, v0, w0, x + h1, v1, w1, x + h1, y1, z1);
    g.quad(x - h0, v0, w0, x - h0, y0, z0, x - h1, y1, z1, x - h1, v1, w1);
  }
  const [z, y, h] = SHELL[n - 1]!, [w, v] = under[n - 1]!;
  g.quad(x - h, y, z, x + h, y, z, x + h, v, w, x - h, v, w);
  g.tint(1);
}

/** `n` seats bolted to one beam, facing local +z, so that nobody takes one home. Solid. */
export function beamSeats(b: Builder, x: number, y: number, z: number, yaw: number, n: number, tint: Rgb): void {
  item(b, x, y, z, yaw, () => {
    const pitch = 0.52, w = (n * pitch) / 2, g = b.g;
    const legs = [-1, 1].map(s => P(b, { stuff: 'metal', hp: 120, solid: true }, () => {
      const u = s * (w - pitch * 0.62);
      part(b, 'steelDark', DARK, u - 0.025, 0, -0.03, u + 0.025, 0.03, 0.45, false, 0, FACE.noBottom);
      part(b, 'steelDark', DARK, u - 0.02, 0.03, 0.17, u + 0.02, 0.32, 0.23, false, 0, FACE.sides);
    }));
    const beam = P(b, { stuff: 'metal', hp: 200, solid: true, on: legs, need: 2 }, () => part(b, 'steelDark', DARK, -w + 0.06, 0.32, 0.165, w - 0.06, 0.375, 0.235, false, 0));
    for (let i = 0; i < n; i++) P(b, { stuff: 'plastic', hp: 34, solid: true, on: [beam] }, () => {
      const u = (i + 0.5) * pitch - w;
      g.use('steelDark').tint(...DARK).box(u, 0.39, 0.2, 0.1, 0.018, 0.09, FACE.sides);
      shell(b, u, tint);
    });
    b.k.collide(0, 0.42, 0.22, w - 0.03, 0.42, 0.24, 'metal');
  });
}

/** A low sideboard in wood, its back on local -z: four doors on brass knobs, a plinth. Solid. */
export function credenza(b: Builder, x: number, y: number, z: number, yaw: number, wood: Rgb, w = 1.9): void {
  item(b, x, y, z, yaw, () => {
    const d = 0.46, h = 0.76, pale: Rgb = [wood[0] * 1.35, wood[1] * 1.35, wood[2] * 1.35];
    const body = P(b, { stuff: 'wood', hp: 260, solid: true, paper: 10 }, () => {
      part(b, 'rubber', DARK, -w / 2 + 0.05, 0, 0.03, w / 2 - 0.05, 0.08, d - 0.05, false, 0, FACE.sides);
      part(b, 'wood', [wood[0] * 0.6, wood[1] * 0.6, wood[2] * 0.6], -w / 2, 0.08, 0, w / 2, h - 0.03, d - 0.02, false, 0, FACE.sides | FACE.ny);
    });
    for (let i = 0; i < 4; i++) P(b, { stuff: 'wood', hp: 60, solid: true, on: [body] }, () => {
      const dw = w / 4, u = -w / 2 + i * dw, k = u + (i % 2 ? 0.045 : dw - 0.045);
      part(b, 'wood', pale, u + 0.004, 0.085, d - 0.02, u + dw - 0.004, h - 0.036, d, false, 0.0101);
      b.g.use('brass').tint(0.9).cyl(k, 0.46, d, k, 0.46, d + 0.022, 0.011, 0.014, 6);
      b.g.tint(1);
    });
    P(b, { stuff: 'wood', hp: 120, solid: true, on: [body] }, () => part(b, 'wood', pale, -w / 2 - 0.02, h - 0.03, 0, w / 2 + 0.02, h, d + 0.02, false, 0.011));
    b.k.collide(0, h / 2, d / 2, w / 2, h / 2, d / 2, 'concrete');
  });
}

/** Something framed on a wall, facing local +z, `k` times its printed size: a gilt moulding, or a dark one. */
export function picture(b: Builder, x: number, y: number, z: number, yaw: number, id: string, k = 1, frame: Rgb = GILT): void {
  item(b, x, y, z, yaw, () => {
    const a = ART[id]!, w = (a.w * k) / 2, h = (a.h * k) / 2, g = b.g;
    P(b, { stuff: 'wood', hp: 24, solid: true, paper: 1, hang: { at: [-w * 0.9, h, 0.01], axis: [0, 0, 1], angle: -1.1 } }, () => {
      // Four mitred lengths, each sloping in to the picture.
      const o = 0.055, ring = (e: number, c: number): [number, number, number][] => [[-w - e, -h - e, c], [w + e, -h - e, c], [w + e, h + e, c], [-w - e, h + e, c]];
      const rings = [ring(o, 0), ring(o, 0.03), ring(o * 0.55, 0.036), ring(0, 0.012)];
      g.use('plaster').tint(...frame);
      for (let k = 0; k < 3; k++) for (let i = 0; i < 4; i++) g.quad(...rings[k]![i]!, ...rings[k]![(i + 1) % 4]!, ...rings[k + 1]![(i + 1) % 4]!, ...rings[k + 1]![i]!);
      print(b, id, 0.0125, { k });
      g.tint(1);
    });
  }, { thin: true, anchor: [0, 0, 0], skin: SKIN });
}

/** A coat stand. No coat: nobody is in. */
export function coatStand(b: Builder, x: number, y: number, z: number): void {
  item(b, x, y, z, 0.4, () => {
    const g = b.g;
    P(b, { stuff: 'wood', hp: 40, solid: true }, () => {
      g.use('wood').tint(0.2, 0.12, 0.075).cyl(0, 0.1, 0, 0, 1.78, 0, 0.022, 0.018, 7, false);
      for (let i = 0; i < 4; i++) {
        b.k.push(0, 0, 0, (i * Math.PI) / 2);
        g.quad(-0.016, 0.24, 0.015, 0.016, 0.24, 0.015, 0.016, 0.16, 0.015, -0.016, 0.16, 0.015);
        g.tube([0, 0.2, 0.01, 0, 0.13, 0.14, 0, 0.015, 0.27], 0.016, 4);
        g.tube([0, 1.6, 0.015, 0, 1.63, 0.1, 0, 1.72, 0.14], 0.009, 3);
        b.k.pop();
      }
      g.tint(1);
    });
  }, { thin: true, anchor: [0, 0.02, 0] });
}

/** A rug laid over the carpet: a field, a pale line round it and a dark hem. */
export function rug(b: Builder, x0: number, z0: number, x1: number, z1: number, y: number, tint: Rgb): void {
  b.finish('weave', [tint[0] * 0.55, tint[1] * 0.55, tint[2] * 0.55], { x0, z0, x1, z1 }, y + 0.012, 9);
  b.finish('weave', [0.62, 0.54, 0.4], { x0: x0 + 0.14, z0: z0 + 0.14, x1: x1 - 0.14, z1: z1 - 0.14 }, y + 0.0145, 9);
  b.finish('weave', tint, { x0: x0 + 0.2, z0: z0 + 0.2, x1: x1 - 0.2, z1: z1 - 0.2 }, y + 0.017, 9);
}
