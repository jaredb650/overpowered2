/** A short thermal history on moving material. The fire simulation owns
 * the source. Once a fastening lets go, only the heat already in that
 * piece or a new source at its landing can finish cooking it. */
import { Vector3 as V, type Uint8BufferAttribute } from 'three';
import { EXTRA_BURN, EXTRA_FIRE, EXTRA_OPEN, EXTRA_TEXELS, FIRE_REACH, fireOpenAt } from '../characters/anatomy/glsl';
import { heatEnabled } from '../characters/anatomy/heat';
import { islandPoint } from '../characters/anatomy/islandShape';
import { OpenDepth } from '../characters/anatomy/open';
import type { WoundHit } from '../core/contracts';
import { Gore6 } from '../core/gore6';
import { Family } from './damageFamily';
import type { IslandMotion } from './islandMotion';
import { HUB, LAYER } from './islandSurface';
import type { PeelMotion } from './peelMotion';
import { ROWS } from './peelSurface';
import type { Flesh } from './wounds';

type Motion = PeelMotion | IslandMotion;
const at = new V(), axis = new V();
const unit = (a: number) => Math.max(0, Math.min(1, a));
const ease = (t: number) => t * t * (3 - 2 * t);
export const peelHeatEnabled = () => Gore6.heat && Gore6.identity && heatEnabled();

/** A sample per cross thread of the two strips, or per shared vertex
 * of the six sectors. Allocated on first exposure, never on cold hits. */
export class PeelHeat {
  readonly dose: Float32Array;
  readonly hot: Float32Array;
  readonly arc: Float32Array;
  private readonly target: Float32Array;
  private readonly feed: Float32Array;
  readonly dry = [0, 0];
  private readonly floor = [0, 0];
  private lastHeld = -1;
  active = false;
  dirty = true;

  constructor(readonly rigid: boolean, readonly island: boolean, private readonly samples = -1) {
    const count = island ? LAYER : ROWS * 2;
    this.dose = new Float32Array(count);
    this.hot = new Float32Array(count);
    this.arc = new Float32Array(count);
    this.target = new Float32Array(count);
    this.feed = new Float32Array(count);
  }

  /** A severed sector keeps the pending temperature as well as the
   * visible finish. Samples on the new edge can now cool separately. */
  portion(samples: number): PeelHeat {
    const h = new PeelHeat(this.rigid, true, samples);
    for (let i = 0; i < LAYER; i++) {
      if (!(samples & (1 << i))) continue;
      h.dose[i] = this.dose[i]!;
      h.hot[i] = this.hot[i]!;
      h.arc[i] = this.arc[i]!;
      h.target[i] = this.target[i]!;
      h.feed[i] = this.feed[i]!;
    }
    h.active = true;
    return h;
  }

  /** A pulse scorches one side of a fold. Repeated hits deepen it. */
  flash(i: number, amount: number, energy: boolean): void {
    const gain = energy ? 0.69 : this.rigid ? 0.66 : 1.14;
    this.target[i] = unit(this.target[i]! + gain * amount);
    const light = Math.min(1, amount * 1.8);
    if (energy) this.arc[i] = Math.max(this.arc[i]!, light);
    else this.hot[i] = Math.max(this.hot[i]!, light);
    this.active = this.dirty = true;
  }

  source(i: number, amount: number, ember: number, initial: boolean): void {
    amount = Math.fround(amount);
    if (amount > this.target[i]!) {
      this.target[i] = amount;
      if (initial) this.dose[i] = amount;
      this.active = true;
    }
    const glow = Math.fround(amount * ember);
    if (glow !== this.feed[i]) {
      this.feed[i] = glow;
      this.active = true;
    }
  }

  underfoot(band: number, intensity: number): void {
    if (this.floor[band] === intensity) return;
    this.floor[band] = intensity;
    this.active = true;
  }

  /** Runs on the existing 120 Hz material clock. Temperature falls much
   * faster than the stiffness changes. Return true on a change to the
   * permanent shape, so cooling alone never has to rebuild the links. */
  step(held: number): boolean {
    if (!this.active && this.lastHeld === held) return false;
    let resize = this.lastHeld < 0;
    this.lastHeld = held;
    let left = 0, right = 0, count = 0, changed = false;
    for (let i = 0; i < this.dose.length; i++) {
      if (!(this.samples & (1 << i))) continue;
      count++;
      const a = this.dose[i]!, h = this.hot[i]!, b = this.arc[i]!;
      const band = this.island || i < ROWS ? 0 : 1;
      const fixed = this.island ? held : held & (1 << band);
      const floor = this.floor[band]!;
      if (!fixed && floor) this.target[i] = Math.min(1, this.target[i]! + floor * (this.rigid ? 0.003 : 0.008));
      const residual = h > 0.004 ? h * (this.rigid ? 0.984 : 0.968) : 0;
      this.hot[i] = Math.max(fixed ? this.feed[i]! : floor, residual);
      this.arc[i] = b > 0.004 ? b * 0.921 : 0;
      const goal = this.target[i]!;
      if (goal > a) {
        resize = true;
        const rate = this.rigid ? 0.023 : 0.062;
        this.dose[i] = Math.min(goal, a + (goal - a) * rate + 0.0013);
      }
      if (this.island || i < ROWS) left += this.dose[i]!;
      else right += this.dose[i]!;
      if (a !== this.dose[i] || h !== this.hot[i] || b !== this.arc[i]) changed = true;
    }
    this.dry[0] = unit(left * 1.93 / (this.island ? count : ROWS));
    this.dry[1] = unit(right * 1.93 / ROWS);
    this.dirty ||= changed;
    this.active = changed;
    return resize;
  }
}

export function heatMaterial(m: Motion): PeelHeat {
  return m.heat ??= new PeelHeat(m.rigid, 'patch' in m, 'patch' in m ? m.samples : -1);
}

/** Evaluate the bind-space burn front and the same local holes that
 * remove the skin. A remote fire or an extinguished source cannot make
 * an unattached scrap light up. Limbs carry the same packed texels. */
export function heatAtRoots(m: Motion, who: Flesh): void {
  const sk = who.mesh?.skeleton, data = sk?.boneMatrices;
  const base = (sk?.bones.length ?? 0) * 16;
  const packed = data instanceof Float32Array && data.length >= base + EXTRA_TEXELS * 4;
  const burn = who.burn ?? 0;
  const opened = packed && (data[base + EXTRA_OPEN * 4 + 1]! > 0.004 || data[base + EXTRA_BURN * 4 + 1]! > 0);
  if (!m.heat && !opened && !(burn > 0.001 && burn <= 1)) return;
  const fire = base + EXTRA_FIRE * 4;
  const origin = packed && data[fire + 3]! > 0.5;
  const ember = packed ? unit(data[fire + 4]!) : 0;
  const island = 'patch' in m;
  for (let k = 0; k < (island ? LAYER : 2); k++) {
    if (island) {
      if (!(m.samples & (1 << k))) continue;
      if (k === HUB) at.copy(m.patch.centre);
      else islandPoint(m.patch, k, at);
    } else {
      if (!(m.held & (1 << k))) continue;
      at.copy(m.origin).addScaledVector(m.frame.side, (k ? 0.6 : -0.6) * m.frame.width);
    }
    const { x, y, z } = at;
    const path = origin ? 0.21 + 0.72 * unit(Math.hypot(x - data[fire]!, y - data[fire + 1]!, z - data[fire + 2]!) / FIRE_REACH) : 0.5;
    const front = burn <= 1 ? ease(unit((burn * 1.45 - 0.2 - path + 0.19) / 0.53)) : 0;
    const open = opened ? fireOpenAt(data, base, x, y, z) : 0;
    const exposure = Math.max(front, ease(unit(open / OpenDepth.skin)));
    if (!m.heat && !exposure) continue;
    const h = heatMaterial(m);
    if (island) h.source(k, exposure, ember, m.age === 0);
    else for (let row = 0; row < ROWS; row++) {
      // A thin free edge takes colour before the thick fastening.
      const t = row / (ROWS - 1);
      h.source(k * ROWS + row, unit(exposure * (1 + t * (m.rigid ? 0.07 : 0.43))), ember, m.age === 0);
    }
  }
}

/** Direct fire and shock use the *current* position of the folded rows,
 * including a released edge in the path of a later surface contact. */
export function flashMaterial(m: Motion, hit: WoundHit): void {
  const island = 'patch' in m;
  const radius = Math.max(0.015, hit.radius);
  const reach = radius + (island ? m.patch.radius * 1.6 : m.frame.width + m.frame.length);
  if (m.leaves.every(l => l.centre.distanceToSquared(hit.point) > reach * reach)) return;
  axis.copy(hit.travel ?? hit.dir).normalize();
  for (let i = 0; i < (island ? LAYER : 2 * ROWS); i++) {
    if (island) {
      if (!(m.samples & (1 << i))) continue;
      at.copy(m.p[i]!);
    } else at.lerpVectors(m.p[i * 2]!, m.p[i * 2 + 1]!, 0.41);
    at.sub(hit.point);
    const depth = at.dot(axis);
    // The raised edge can sit several centimetres ahead of the wound.
    // Keep a much shorter reach into the surface behind it.
    if (depth < -0.094 || depth > 0.042) continue;
    const r2 = at.lengthSq() - (depth < 0 ? 0.88 : 0.53) * depth * depth;
    const amount = unit(1 - r2 / (radius * radius));
    if (amount > 0.015) heatMaterial(m).flash(i, amount * amount, hit.family === Family.energy);
  }
}

/** Keep the source texture, UVs and two material bits. Atlas corners
 * already fetch the finish from the texture. The spare bytes hold their
 * heat. Exposed non-atlas walls use the normal material channels. */
export class HeatedFinish {
  private readonly original: Uint8Array;
  private readonly surface: Uint8Array;
  constructor(private readonly tint: Uint8BufferAttribute, private readonly mat: Uint8BufferAttribute) {
    this.original = new Uint8Array(tint.array);
    this.surface = new Uint8Array(mat.array);
    for (let i = 0; i < mat.count; i++) {
      const code = this.surface[4 * i + 3]!;
      if (code >= 252) mat.setXYZW(i, 0, 0, 0, (code - 4) / 255);
    }
  }

  colour(i: number, amount: number, hot: number, arc: number, rim: number, rigid: boolean): void {
    if (!(amount > 0 || hot > 0 || arc > 0)) return;
    const j = i * 4, base = this.original, surface = this.surface;
    const grain = (base[j]! * 7 + base[j + 3]! * 13) % 47 / 46;
    const coal = ease(unit(amount * 1.45 + amount * (grain - 0.5) * 0.53));
    const edge = (0.13 + 0.87 * rim) * (0.42 + 0.58 * grain);
    const glow = hot * edge, blue = arc * edge;
    const scale = (1 - coal * 0.94) / 255;
    const ash = coal * (0.042 + grain * 0.105 * rim) * (1 - 0.83 * hot);
    this.tint.setXYZ(i, unit(base[j]! * scale + ash + glow * 0.95 + blue * 0.39),
      unit(base[j + 1]! * scale + ash * 0.87 + glow * 0.36 + blue * 0.68),
      unit(base[j + 2]! * scale + ash * 0.77 + glow * 0.07 + blue));
    if (surface[j + 3]! >= 252) {
      this.mat.setXYZ(i, coal, glow, blue);
      return;
    }
    this.mat.setX(i, surface[j]! / 255 * (1 - coal) + coal * (rigid ? 0.59 : 0.93));
    this.mat.setZ(i, unit(surface[j + 2]! / 255 * (1 - coal) + glow * 0.49 + blue * 0.82));
  }

  upload(): void {
    this.tint.needsUpdate = this.mat.needsUpdate = true;
  }
}
