import { Vector3 as V } from 'three';
import type { DamageCell } from './damageMemory';
import type { FibreSpan } from './fibreMotion';
import { orderLine, ZONES } from './incision';

interface Station<T> {
  left: T | null;
  right: T | null;
  r: number;
}
type Root = { bind: V; kind: number };
type Add<T> = (root: T, p: V, material: number, t: number, tone: number) => number;
type Strip = (a: number, b: number, width: number) => void;

/** Fit both lips to the actual exterior even though the original line
 * comes from the animated collision rig. Skip a ledge or missing support
 * independently on either side. No tube across a gap between body parts. */
export function cutLips<T extends Root>(c: DamageCell, centre: V, normal: V, half: V, fit: (at: V) => T | null,
    add: Add<T>, strip: Strip, spans: FibreSpan[]): void {
  const reverse = orderLine(half);
  const width = new V().crossVectors(normal, half).normalize();
  const run = half.clone().normalize(), at = new V();
  const steps = ZONES * 2;
  const samples: Station<T>[] = [];
  const seed = c.cx * 98.4 + c.cy * 53.8 + c.cz * 105.3;
  const depth = Math.min(0.028, 0.43 * c.depth);
  const stock = Math.min(0.034, c.radius);
  for (let i = 0; i <= steps; i++) {
    const t = 1.94 * (i / steps - 0.5);
    // Same taper as op2Slot, with a short margin under the intact skin.
    const r = stock * Math.sqrt(1 - t * t) + 0.0015;
    const edge = (side: number) => fit(at.copy(centre).addScaledVector(half, t).addScaledVector(width, side * (r + 0.004)));
    samples.push({ left: edge(-1), right: edge(1), r });
  }
  const grain = (j: number) => 0.5 + 0.5 * Math.sin(seed + j * 4.11 + Math.sin(j * 6.9));
  const packet = (i: number) => (reverse ? 1 - i / steps : i / steps) * 0.049;
  for (let i = 0; i < steps; i++) {
    const a = samples[i]!, b = samples[i + 1]!, zone = i >> 1;
    const gone = !!(c.breaks & (1 << zone)), deep = !!(c.breaks & (256 << zone));
    if (deep) continue;
    for (const side of [-1, 1]) {
      const l = side === -1 ? a.left : a.right, r = side === -1 ? b.left : b.right;
      if (!l || !r || l.bind.distanceToSquared(r.bind) > (0.022 + half.length() * 2 / steps) ** 2) continue;
      // A small rolled lip, with each cross-section planted beneath
      // the original surface. The curved lining continues into the slot.
      const nick = grain(2 * i + side);
      const peeled = !gone && l.kind !== 2 && r.kind !== 2 && nick > 0.24 && i > 0 && i < steps - 1;
      const row = (root: T, j: number) => {
        const r = samples[j]!.r, turn = grain(j * 1.7 + side), rigid = root.kind === 2;
        const recess = Math.min(depth, r * (0.56 + 0.31 * turn)) * (gone ? 1.33 : 1);
        const v = (across: number, out: number, profile: number, mat: number) => {
          at.copy(root.bind).addScaledVector(width, -side * across).addScaledVector(normal, out);
          return add(root, at, mat, profile, turn);
        };
        const first = v(-0.002, -0.0034, 0, 10);
        v(0.005, rigid ? -0.0005 : 0.001 + 0.0012 * turn, 0.23, 10);
        v(0.006 + r * 0.21, -recess * 0.39, 0.52, 10);
        v(0.005 + r * 0.37, -recess, 0.81, 10);
        v(0.005 + r * 0.58, -recess - 0.007, 1, 10);
        return first;
      };
      strip(row(l, i), row(r, i + 1), 5);
      if (!peeled) continue;
      const fold = (root: T, sign: number) => {
        const strength = stock * (0.2 + 0.47 * nick) * (0.94 + sign * (0.11 + 0.13 * grain(i)));
        const v = (w: number, h: number, t: number) => {
          at.copy(root.bind).addScaledVector(width, side * w).addScaledVector(normal, h)
            .addScaledVector(run, t * (0.003 * sign + 0.006 * (nick - 0.5)));
          return add(root, at, root.kind === 1 ? 1 : 3, t, 0.23 + 0.56 * nick);
        };
        const first = v(0, -0.003, 0);
        v(-strength * 0.47, 0.001, 0.24);
        v(-strength * 0.61, strength * 0.61, 0.64);
        v(strength * (0.31 - nick * 0.55), strength, 0.96);
        return first;
      };
      const first = fold(l, -1);
      strip(first, fold(r, 1), 4);
      spans.push({ key: 'score/' + i + '/' + side, first, rows: 4, width: 2, delay: packet(i) });
    }
    // Stagger the remaining fibres along the deeper layer. A few hold
    // through the first passage. A return can release either half.
    if (!(i & 1) || !a.left || !a.right || a.left.bind.distanceTo(a.right.bind) > a.r * 2.7 + 0.012) continue;
    const seed = grain(i + 13);
    const split = gone || seed < 0.64 || c.hits > 1;
    const radius = Math.min(0.0038, a.r * 0.16) * (0.45 + seed * 0.6);
    for (let side = -1; side <= (split ? 1 : -1); side += 2) {
      const root = side < 0 ? a.left : a.right, far = side < 0 ? a.right : a.left;
      const n = split ? 4 : 8;
      const length = split ? 0.21 + grain(i * 5 + side) * (gone ? 0.06 : 0.22) : 1;
      let last = -1;
      for (let j = 0; j <= n; j++) {
        const t = j / n, free = split ? t : 4 * t * (1 - t);
        const bow = Math.sin(7.4 * t + i * 2.97) * free;
        const size = radius * (1 - 0.56 * free + 0.22 * bow);
        const v = (k: number) => {
          at.lerpVectors(root.bind, far.bind, length * t)
            .addScaledVector(run, (0.0028 + seed * 0.004) * bow + size * k)
            .addScaledVector(normal, -0.007 - 0.002 * seed + free * (split ? 0.005 : -0.003) + (k ? 0 : size * 0.69));
          return add(t * length > 0.5 ? far : root, at, 6, free, k ? 0.2 : 0.66 + 0.3 * seed);
        };
        const first = v(-1);
        v(0); v(1);
        if (j) strip(last, first, 3);
        else spans.push({ key: 'tie/' + zone, first, rows: n + 1, width: 3, side: split ? side : 0, delay: packet(i) });
        last = first;
      }
    }
  }
}
