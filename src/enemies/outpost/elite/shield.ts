/**
 * The Bulwark's wide shield as a thing a round can hit. A man's own body already answers to the riot shield rules
 * (shieldRules.ts: anything from the front but his gun arm, shins and feet). This is the rest of it: the 2.2 m face that
 * stands in front of him, so a round meant for a man sheltering behind stops on it too.
 *
 * Three flat panels (a middle and two wings raked back), from `ELITE_SHIELD.bottom` to `.top` above his feet, with a firing
 * port on his gun side. The wings swing back ("fold") where the way is narrow. Pure geometry: no three.js types, no state.
 *
 * A hit here is handed to the ordinary damage path as a hit on the bearer's chest from the front, so every counter in
 * shieldRules.ts works unchanged. Rounds that pierce shields never meet the panels: they go on to whoever is behind.
 */
import type { DamageInfo } from '../../../core/contracts';
import { resolveShieldHit, SHIELD_TUNING } from '../../shieldRules';
import { ELITE_SHIELD } from './plan';

/** Radians a folded wing is swung back from the face: past a right angle, so it adds no width. */
const FOLDED = Math.PI * 0.53;

export interface ShieldHit {
  distance: number;
  /** Metres to the bearer's right of his middle, and above his feet. */
  side: number;
  height: number;
  /** The struck face's outward normal. */
  nx: number;
  nz: number;
}

/** A wing's outer edge in his frame (x to his right, z forward), `fold` 0 open to 1 folded, `sign` 1 the right wing. */
export function wingTip(fold: number, sign: 1 | -1, out: { x: number; z: number } = { x: 0, z: 0 }): { x: number; z: number } {
  const half = ELITE_SHIELD.centre / 2;
  const length = (ELITE_SHIELD.width - ELITE_SHIELD.centre) / 2 / Math.cos(ELITE_SHIELD.cant);
  const angle = ELITE_SHIELD.cant + (FOLDED - ELITE_SHIELD.cant) * fold;
  out.x = sign * (half + length * Math.cos(angle));
  out.z = ELITE_SHIELD.forward - length * Math.sin(angle);
  return out;
}

/** How wide the face is now, side to side. */
export const shieldWidth = (fold: number): number => Math.max(ELITE_SHIELD.centre, wingTip(fold, 1).x * 2);

const _tip = { x: 0, z: 0 };

/**
 * Where the ray (`o`, unit `d`) strikes the face of a shield whose bearer stands at `feet` facing `yaw`, within `max` metres,
 * or null. A ray from the side or behind (shieldRules `facingCos`) never meets it, and one through the firing port goes on.
 */
export function shieldRay(
  feet: { x: number; y: number; z: number }, yaw: number, fold: number,
  o: { x: number; y: number; z: number }, d: { x: number; y: number; z: number }, max: number,
): ShieldHit | null {
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  const len = Math.hypot(d.x, d.y, d.z) || 1;
  if ((fx * d.x + fz * d.z) / len > SHIELD_TUNING.facingCos) return null;
  // Into his frame: x to his right, z forward.
  const rx = -fz, rz = fx;
  const px = o.x - feet.x, pz = o.z - feet.z;
  const ox = px * rx + pz * rz, oz = px * fx + pz * fz;
  const dx = d.x * rx + d.z * rz, dz = d.x * fx + d.z * fz;
  const half = ELITE_SHIELD.centre / 2;
  const face = ELITE_SHIELD.forward;
  let best: ShieldHit | null = null;
  for (let panel = -1; panel <= 1; panel++) {
    let ax: number, az: number, bx: number, bz: number;
    if (panel === 0) {
      ax = -half; az = face; bx = half; bz = face;
    } else {
      wingTip(fold, panel as 1 | -1, _tip);
      ax = panel * half; az = face; bx = _tip.x; bz = _tip.z;
    }
    const ex = bx - ax, ez = bz - az;
    const denom = dx * ez - dz * ex;
    if (Math.abs(denom) < 1e-6) continue;
    const t = ((ax - ox) * ez - (az - oz) * ex) / denom;
    if (t < 0 || t > max || (best && t >= best.distance)) continue;
    const u = ((ax - ox) * dz - (az - oz) * dx) / denom;
    if (u < 0 || u > 1) continue;
    const height = o.y + d.y * t - feet.y;
    if (height < ELITE_SHIELD.bottom || height > ELITE_SHIELD.top) continue;
    const side = ox + dx * t;
    const port = ELITE_SHIELD.port;
    if (panel === 0 && side >= port.from && side <= port.to && height >= port.low && height <= port.high) continue;
    // The outward normal: perpendicular to the panel, on the side the bearer faces.
    let nx = ez, nz = -ex;
    if (nz < 0 || (nz === 0 && nx * panel < 0)) { nx = -nx; nz = -nz; }
    const n = Math.hypot(nx, nz) || 1;
    nx /= n; nz /= n;
    best = { distance: t, side, height, nx: nx * rx + nz * fx, nz: nx * rz + nz * fz };
  }
  return best;
}

const _probe = { source: '', armorPiercing: false, load: undefined, shieldMode: undefined, type: 'bullet' } as unknown as DamageInfo;

/** True when this round goes through a shield and leaves it standing (shieldRules.ts `pierce`): it passes the panels by. */
export function piercesShields(source: string, armorPiercing?: boolean, load?: string, shieldMode?: string): boolean {
  const d = _probe as unknown as Record<string, unknown>;
  d.source = source;
  d.armorPiercing = armorPiercing === true;
  d.load = load;
  d.shieldMode = shieldMode;
  return resolveShieldHit(_probe, null).kind === 'pierce';
}

/**
 * How wide the way is where he stands and a step ahead, from two sideways looks at each (`clear` returns metres free in that
 * direction, up to `reach`). Under `foldUnder` the wings come in.
 */
export function wayWidth(
  feet: { x: number; y: number; z: number }, yaw: number, clear: (x: number, y: number, z: number, dx: number, dz: number, reach: number) => number,
): number {
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  const reach = ELITE_SHIELD.foldUnder / 2 + 0.3;
  let narrowest = Infinity;
  for (const ahead of [0, 1.1]) {
    const x = feet.x + fx * ahead, z = feet.z + fz * ahead, y = feet.y + 1.2;
    const width = clear(x, y, z, -fz, fx, reach) + clear(x, y, z, fz, -fx, reach);
    narrowest = Math.min(narrowest, width);
  }
  return narrowest;
}
