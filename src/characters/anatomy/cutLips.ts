import { Vector3 as V } from 'three';
import { SWEEP_LIMIT, SWEEP_RATE } from './traverse';
import { Gore6 } from '../../core/gore6';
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
    add: Add<T>, strip: Strip, spans: FibreSpan[], settled = false, movingFront = false): void {
  const reverse = orderLine(half);
  const width = new V().crossVectors(normal, half).normalize();
  const run = half.clone().normalize(), at = new V();
  const steps = ZONES * 2;
  const samples: Station<T>[] = [];
  const seed = c.cx * 98.4 + c.cy * 53.8 + c.cz * 105.3;
  const depth = Math.min(0.028, 0.43 * c.depth);
  const stock = Math.min(0.034, c.radius);
  const sculpt = Gore6.cutting, lost = 1 - c.muscle, wear = 1 - c.boneIntegrity;
  const grain = (j: number) => 0.5 + 0.5 * Math.sin(seed + j * 4.11 + Math.sin(j * 6.9));
  for (let i = 0; i <= steps; i++) {
    const t = 1.94 * (i / steps - 0.5);
    // Same taper as op2Slot, with a short margin under the intact skin.
    const r = stock * Math.sqrt(1 - t * t) + 0.0015;
    const edge = (side: number) => {
      const margin = sculpt ? 0.0026 + r * (grain(i * 1.37 + side) - 0.44) * (0.18 + 0.14 * lost) : 0.004;
      return fit(at.copy(centre).addScaledVector(half, t).addScaledVector(width, side * (r + margin)));
    };
    samples.push({ left: edge(-1), right: edge(1), r });
  }
  const fraction = (i: number) => reverse ? 1 - i / steps : i / steps;
  const packet = (i: number) => fraction(i) * 0.049;
  // The skin and pressure grid use a length-dependent front. Use the same
  // frame for the last tie, even when the fitted banks are stored in reverse.
  const sweep = movingFront && !settled ? Math.min(SWEEP_LIMIT, half.length() * SWEEP_RATE) : 0;
  // Keep the same sampled silhouette as a moving cut, but share the
  // settled columns along each bank. A broken station still interrupts it.
  const shared = settled ? [new Map<number, number>(), new Map<number, number>()] : undefined;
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
        const bank = shared?.[side === -1 ? 0 : 1], key = 2 * j + +gone;
        const previous = bank?.get(key);
        if (previous !== undefined) return previous;
        const r = samples[j]!.r, turn = grain(j * 1.7 + side), rigid = root.kind === 2;
        const recess = Math.min(depth, r * (0.56 + 0.31 * turn)) * (gone ? 1.33 : 1);
        const v = (across: number, out: number, profile: number, mat: number) => {
          at.copy(root.bind).addScaledVector(width, -side * across).addScaledVector(normal, out);
          return add(root, at, mat, profile, turn);
        };
        if (sculpt) {
          // A cut edge has an exterior, a broken cross section, and torn
          // material receding independently underneath. The rigid shell
          // keeps a thin bevel while the soft backing withdraws further.
          const grainAt = grain(j * 2.03 - side * 3.17);
          const chip = (0.23 + 0.77 * grainAt) * (gone ? 0.27 : 1);
          const lip = Math.min(0.009, r * 0.52) * (0.47 + 0.68 * turn);
          const lift = lip * (rigid ? 0.72 : 0.4) * chip;
          const mat = rigid ? 13 : 10;
          const first = v(-0.004, -0.004, 0, mat);
          if (bank) {
            bank.set(key, first);
            v(lip * chip, lift - 0.0018, 0.28, mat);
            v(r * (0.32 + 0.18 * grainAt), -0.85 * recess, 0.71, 10);
            v(r * (0.68 + 0.29 * turn - 0.35 * wear), -recess - 0.016, 1, 10);
            return first;
          }
          v(-0.001, lift, 0.13, mat);
          v(lip * chip, lift - 0.0018, 0.28, mat);
          v(lip * (chip - 0.16), -0.004 - 0.15 * recess, 0.38, mat);
          v(r * 0.25 + 0.003 * turn, -0.48 * recess, 0.52, 10);
          v(r * (0.32 + 0.18 * grainAt), -0.85 * recess, 0.71, 10);
          v(r * (0.67 + 0.17 * turn - 0.21 * lost), -recess - 0.006, 0.87, 10);
          v(r * (0.68 + 0.29 * turn - 0.35 * wear), -recess - 0.016, 1, 10);
          return first;
        }
        const first = v(-0.002, -0.0034, 0, 10);
        v(0.005, rigid ? -0.0005 : 0.001 + 0.0012 * turn, 0.23, 10);
        v(0.006 + r * 0.21, -recess * 0.39, 0.52, 10);
        v(0.005 + r * 0.37, -recess, 0.81, 10);
        v(0.005 + r * 0.58, -recess - 0.007, 1, 10);
        return first;
      };
      strip(row(l, i), row(r, i + 1), settled ? 4 : sculpt ? 8 : 5);
      if (settled) continue;
      if (sculpt && !gone && i > 0 && i < steps - 1) {
        // One side can lose its inner bundle independently of the other.
        // Its pole is behind the split plate, leaving the surface bevel
        // and the torn deeper end free to part in different directions.
        const tag = grain(i * 1.23 - side * 7);
        if (tag > 0.17 + 0.48 * wear) {
          const bundle = (root: T, dir: number) => {
            const r = Math.min(a.r, b.r);
            const sidePull = r * (0.34 + 0.51 * tag) * (1 - 0.32 * lost);
            const crease = r * (0.39 + 0.16 * nick + 0.095 * dir);
            const v = (t: number, bias: number) => {
              at.copy(root.bind).addScaledVector(width, -side * (0.002 + 0.13 * r + t * sidePull))
                .addScaledVector(normal, -crease + bias * r)
                .addScaledVector(run, (0.009 * (tag - 0.5) - 0.004 * dir) * t);
              return add(root, at, 14, t, 0.31 + tag * 0.56 + 0.08 * dir);
            };
            const start = v(0, -0.14);
            v(0.39, 0.15);
            v(0.82, 0.11 + 0.13 * tag);
            v(1, -0.04);
            v(0.94, -0.26);
            return start;
          };
          const first = bundle(l, -1);
          strip(first, bundle(r, 1), 5);
          spans.push({ key: 'bundle/' + i + '/' + side, first, rows: 5, width: 2, delay: packet(i) + 0.016 });
        }
      }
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
        else spans.push({ key: 'tie/' + zone, grain: seed, first, rows: n + 1, width: 3, side: split ? side : 0,
          delay: packet(i), seam: sweep && split ? 'blade' : undefined, arrival: fraction(i) * sweep });
        last = first;
      }
    }
  }
}
