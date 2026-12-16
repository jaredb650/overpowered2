import { Vector3 } from 'three';
import { CG, type Ctx, type PlayOptions, type RayHit, type SurfaceKind } from '../core/contracts';
import { Gore5 } from '../core/gore5';
import { Gore6 } from '../core/gore6';
import { clamp } from '../core/math';
import { WoundTuning } from '../gore/wounds';
import type { Sound } from './bank';
import { EchoPaths } from './echo';
import type { Voice } from './voices';

/** Low gore keeps the existing soundtrack. The player can change it mid-run. */
export const closeSound = () => Gore6.sound && Gore5.sound && WoundTuning.level > 0;

/** Private to the audio system. The two callers own one scratch description each.
 * The engine consumes it immediately, just like the rest of PlayOptions. */
export interface Strike {
  kind: 'strike';
  gear: boolean;
  broken: boolean;
  spread: boolean;
  opening: number;
  hard: number;
  fracture: number;
  dry: number;
  mass: number;
  run: number;
  pulse: number;
}

export interface Landing {
  kind: 'body' | 'fragment';
  wet: boolean;
  pool: boolean;
  speed: number;
  surface: SurfaceKind;
  strength: number;
}

export interface ImpactOptions extends PlayOptions {
  contact?: Strike | Landing;
}

const MAX_TIME = 0.36;
// Seconds after bank trimming. The dry bumps peak up to 210 ms in, the
// sloshes 180–610 ms in. Move just the useful portion into the landing.
const BUMP = [0.063, 0.047, 0.056, 0.023, 0.129, 0.002, 0.04];
const SLOSH = [0.062, 0.169, 0.252, 0.482];
const PROBE_RANGE = 12;
const SPEED = 343;
const up = new Vector3(0, 1, 0);

export function hardFloor(surface: SurfaceKind): boolean {
  return surface === 'grate' || surface === 'metal' || surface === 'armor' || surface === 'energy';
}

/** Keep the sample loops short and independent. A typical contact only
 * copies the first 70–150 ms, some of which plays under a later fade. */
function addGrain(dst: Float32Array, start: number, src: Float32Array, count: number, gain: number,
  pitch: number, attack: number, release: number): void {
  for (let i = 0, k = 0; i < count; i++, k += pitch) {
    const j = k | 0;
    const x = src[j] + (src[j + 1] - src[j]) * (k - j);
    const fade = i < attack ? i / attack : i > count - release ? (count - i) / release : 1;
    dst[start + i] += x * gain * fade;
  }
}

function foldAndScale(dst: Float32Array, other: Float32Array | null, scale: number, attack: number): void {
  if (other) {
    scale *= Math.SQRT1_2;
    for (let i = 0; i < dst.length; i++) dst[i] = (dst[i] + other[i]) * scale;
  } else {
    for (let i = 0; i < dst.length; i++) dst[i] *= scale;
  }
  for (let i = 0; i < attack && i < dst.length; i++) dst[i] *= i / attack;
}

function tamePeaks(dst: Float32Array, fade: number): void {
  // Roll off just the peaks of coincident transients before the master.
  for (let i = 0; i < dst.length; i++) {
    const x = dst[i];
    if (x > 0.72) dst[i] = 0.72 + 0.25 * (x - 0.72) / (x - 0.47);
    else if (x < -0.72) dst[i] = -0.72 - 0.25 * (x + 0.72) / (x + 0.47);
  }
  for (let i = 0; i < fade && i < dst.length; i++) dst[dst.length - 1 - i] *= i / fade;
}

/** Separate the nearest walls from the zone's long, diffuse reverb. Measure
 * excess path from the event, via the wall, back to the ear. A low roof gives
 * an early double, an open yard with a single wall a much later, weaker one.
 * Cache a burst's shape. Never do more than one survey in a 120 ms window. */
export class ContactSpace {
  private readonly hit: RayHit = {
    point: new Vector3(), normal: new Vector3(), distance: 0, surface: 'concrete', collider: null,
  };
  private readonly ray = new Vector3();
  private readonly site = new Vector3();
  private measured = -Infinity;
  readonly delay = [0, 0];
  readonly gain = [0, 0];
  private readonly wall = [0, 0];

  sample(ctx: Ctx, point: Vector3, ear: Vector3): void {
    const now = ctx.time.realElapsed;
    const near = this.site.distanceToSquared(point) < 2.25 ** 2;
    if (now - this.measured < 0.12 || (near && now - this.measured < 0.32)) {
      this.gain[0] = near ? this.wall[0] : 0;
      this.gain[1] = near ? this.wall[1] : 0;
      return;
    }
    this.measured = now;
    this.site.copy(point);
    this.gain[0] = this.gain[1] = 0;
    const h = this.hit;
    const d = point.distanceTo(ear);
    const dx = point.x - ear.x, dz = point.z - ear.z;
    const r = Math.hypot(dx, dz);
    const x = r < 0.01 ? 0 : dx / r, z = r < 0.01 ? 1 : dz / r;
    if (ctx.physics?.raycastInto) for (let i = 0; i < 4; i++) {
      const dir = i === 0 ? up : i === 1 ? this.ray.set(x, 0, z)
        : i === 2 ? this.ray.set(z, 0, -x) : this.ray.set(-z, 0, x);
      if (!ctx.physics.raycastInto(point, dir, PROBE_RANGE, CG.World, h)
        || h.distance < 0.18 || h.surface === 'flesh' || h.surface === 'dirt' || h.surface === 'lava') continue;
      const extra = h.distance + h.point.distanceTo(ear) - d;
      const reflect = hardFloor(h.surface) ? 0.38 : h.surface === 'glass' ? 0.32 : 0.25;
      const level = reflect * Math.max(0.3, -h.normal.dot(dir)) / (1 + extra * 0.125);
      const delay = Math.max(0.0025, extra / SPEED);
      // Keep two distinct arrivals. Nearly coincident returns should not
      // make a square room twice as loud as a corridor.
      if (Math.abs(this.delay[0] - delay) < 0.002 && this.gain[0] > 0) {
        this.gain[0] = Math.max(level, this.gain[0]);
      } else if (level > this.gain[0]) {
        this.delay[1] = this.delay[0]; this.gain[1] = this.gain[0];
        this.delay[0] = delay; this.gain[0] = level;
      } else if (level > this.gain[1]) {
        this.delay[1] = delay; this.gain[1] = level;
      }
    }
    this.wall[0] = this.gain[0]; this.wall[1] = this.gain[1];
    h.collider = null;
  }

  reset(): void { this.measured = -Infinity; }

  /** Return only the attack, losing lows and fine detail to the boundary.
   * Use a separate copy so the second tap cannot feed on the first. */
  reflect(mix: Float32Array, src: Float32Array, rate: number, pitch: number, scale: number): void {
    if (this.gain[0] <= 0) return;
    const span = Math.min(mix.length, Math.ceil(0.062 * rate));
    let low = 0, high = 0;
    const a = 1 - Math.exp(-2 * Math.PI * 220 / rate);
    const b = 1 - Math.exp(-2 * Math.PI * 6200 / rate);
    const fade = 0.01 * rate;
    for (let i = 0; i < span; i++) {
      low += a * (mix[i] - low);
      high += b * (mix[i] - high);
      src[i] = (high - low) * (i > span - fade ? (span - i) / fade : 1);
    }
    for (let t = 0; t < 2 && this.gain[t] > 0; t++) {
      const delay = Math.round(this.delay[t] * rate * pitch);
      const level = this.gain[t] * scale, end = Math.min(span, mix.length - delay);
      for (let i = 0; i < end; i++) mix[i + delay] += level * src[i];
    }
  }
}

/**
 * Cut very short pieces of the loaded recordings into the selected positional
 * voice. No second trigger, take selection, graph, timer or recording to load.
 * An output belongs to one pool slot, so a second hit cannot rewrite a playing
 * sound. Only fill the part the voice will use, fading to zero before the cut.
 */
export class ContactAcoustics {
  private readonly outputs = new WeakMap<Voice, AudioBuffer>();
  private readonly mono = new ContactSpace();
  private readonly echoes = new EchoPaths();
  paths: EchoPaths | null = null;
  private readonly work: Float32Array<ArrayBuffer>;
  private readonly source: Float32Array<ArrayBuffer>;
  private length = 0;
  private take = 0;

  constructor(private readonly ctx: Ctx, private readonly sounds: ReadonlyMap<string, Sound>,
    private readonly rate: number) {
    this.work = new Float32Array(Math.ceil(MAX_TIME * rate));
    this.source = new Float32Array(this.work.length);
  }

  reset(): void { this.mono.reset(); this.echoes.reset(); this.paths = null; }

  /** The sound bank can be missing a take or still be loading. Never apply
   * the wrong take's trim to a partial pack. */
  lead(id: string, take: number, count: number): number {
    const cuts = id === 'ragdoll_bump' ? BUMP : id === 'flesh_slosh' ? SLOSH : null;
    return cuts && cuts.length === count ? cuts[take] : 0;
  }

  lengthFor(id: string, count: number, layer: Strike | Landing, duration: number): number {
    if (layer.kind === 'strike') return duration;
    if (id === 'flesh_slosh') return count === SLOSH.length ? (layer.pool ? 0.35 : 0.28) : duration;
    if (id === 'ragdoll_bump' && count !== BUMP.length) return MAX_TIME;
    if (layer.kind === 'body') return MAX_TIME;
    return Math.min(0.33, 0.14 + 0.16 * layer.strength + 0.035 * clamp(layer.speed / 8));
  }

  get space(): ContactSpace | EchoPaths { return this.paths ?? this.mono; }
  get send(): number { return this.paths?.send ?? 0.62 + 2.4 * (this.mono.gain[0] + this.mono.gain[1]); }

  /** Short, tapered excerpts. The main selector's take drives incidental
   * variation, without changing the secondary pack's next pick. */
  private add(id: string, gain: number, when: number, span: number, pitch = 1, skip = 0): void {
    if (gain <= 0) return;
    const pack = this.sounds.get(id)?.buffers;
    if (!pack?.length) return;
    const b = pack[this.take % pack.length];
    const from = Math.floor(skip * this.rate);
    if (from >= b.length) return;
    const start = Math.floor(when * this.rate);
    const available = Math.min(b.length - from, this.source.length);
    const n = Math.min(Math.floor(span * this.rate), this.length - start, Math.floor((available - 1) / pitch));
    if (n < 2) return;
    const src = this.source;
    b.copyFromChannel(src.subarray(0, Math.ceil((n - 1) * pitch) + 2), 0, from);
    addGrain(this.work, start, src, n, gain, pitch, Math.min(n * 0.2, 0.0015 * this.rate), Math.min(n * 0.42, 0.013 * this.rate));
  }

  private strike(s: Strike): void {
    const scale = (0.74 + 0.32 * s.mass) * (1 - 0.22 * s.run);
    if (s.gear) {
      // Plate on its mount, then a broken fitting rattling free.
      this.add('limb_thud_metal', scale * 0.42, 0, 0.085, s.broken ? 1.28 : 1.65);
      this.add('ragdoll_gear_rattle', scale * (s.broken ? 0.85 : 0.5), s.broken ? 0.028 : 0.003, 0.089, 0.82);
      if (s.broken) this.add('ragdoll_joint_crack', 0.52, 0.012, 0.036, 0.8);
      return;
    }
    // An intact surface lets go in two stages. At an open site the rim
    // gives way sooner, then only a few loose edges answer the hard knock.
    const intact = 1 - s.opening;
    const edge = (intact + 0.46 * s.dry) * (1 - 0.28 * s.run);
    const slack = 0.018 + 0.015 * s.mass + (s.spread ? 0.009 : 0) - 0.01 * s.run;
    this.add('ragdoll_joint_crack', 0.32 * edge + 0.52 * s.hard, 0, 0.026, 0.88 + s.pulse * 0.12);
    this.add('flesh_tear', 0.34 * edge, 0.004, 0.054, 1.26 - 0.36 * s.mass, 0.018);
    this.add('bone_snap', 0.68 * s.hard + 0.17 * s.fracture, 0.009, 0.063, 0.82 + s.pulse * 0.09);
    this.add('wet_slap', scale * (0.2 + 0.32 * s.opening) * (1 - s.dry),
      slack, 0.057, 0.96 - s.opening * 0.24 + s.pulse * 0.1);
  }

  private landing(s: Landing): void {
    const metal = hardFloor(s.surface), padded = s.surface === 'dirt' || s.surface === 'flesh';
    const fragment = s.kind === 'fragment';
    const load = 0.54 + 0.46 * s.strength;
    const speed = clamp(s.speed * 0.13);
    // The support speaks first. Thin decks ring, loose grit skips and wet
    // material sticks. Moving metal drags a short tail out of the knock.
    if (metal) {
      this.add('limb_thud_metal', fragment ? 0.54 : 0.32, 0, 0.093, fragment ? 1.57 : 1.13);
      this.add('ragdoll_gear_rattle', 0.51 + speed * 0.49, 0.018, 0.085 + speed * 0.11, 1.05 - speed * 0.23);
    } else if (padded) {
      this.add('ragdoll_rustle', 0.34 * load, 0, 0.084, 0.9, 0.056);
    } else {
      this.add('ragdoll_joint_crack', (s.surface === 'glass' ? 0.55 : 0.26) * load, 0, 0.024, 0.84);
    }
    if (s.pool || s.wet) {
      this.add(s.pool ? 'wet_slap' : 'wet_squelch', (s.pool ? 0.55 : 0.33) * load,
        s.pool ? 0.009 : 0.032, 0.078, fragment ? 1.13 : 0.76);
    } else if (fragment && !padded) {
      this.add('skull_fragments', 0.63 * load, 0.002, 0.03, 1.15, 0.057);
      this.add('skull_fragments', 0.3 * load, 0.036 + 0.055 * load, 0.036, 0.86, 0.054);
    }
  }

  mix(slot: Voice, original: AudioBuffer, layer: Strike | Landing, take: number, at: Vector3,
      ear: Vector3, pitch: number, duration: number, offset: number, pressure = 0): AudioBuffer {
    this.paths = null;
    const n = this.length = Math.min(this.work.length, Math.ceil(duration * this.rate));
    const start = Math.floor(offset * this.rate);
    if (n < 2 || start >= original.length) return original;
    this.take = Math.max(0, take);
    const mix = this.work.subarray(0, n);
    const src = this.source.subarray(0, n);
    mix.fill(0);
    original.copyFromChannel(mix, 0, start);
    if (original.numberOfChannels > 1) {
      src.fill(0);
      original.copyFromChannel(src, 1, start);
    }
    const scale = layer.kind === 'strike' ? 0.9 : layer.pool ? 0.75 : 0.88;
    foldAndScale(mix, original.numberOfChannels > 1 ? src : null, scale, 0.002 * this.rate);
    if (layer.kind === 'strike') this.strike(layer);
    else this.landing(layer);
    if (Gore6.echo && closeSound()) {
      const paths = this.paths = this.echoes;
      paths.sample(this.ctx, at, ear, layer, pressure);
      if (paths.cover) {
        // Only the contact under cover loses its bright edge. The central
        // confirmation, voice lines and other events keep their usual sound.
        const a = 1 - Math.exp(-2 * Math.PI * (900 / paths.cover) / this.rate);
        const gain = 1 - 0.42 * paths.cover;
        let low = 0;
        for (let i = 0; i < mix.length; i++) {
          low += a * (mix[i] - low);
          mix[i] = low * gain;
        }
      }
    } else {
      this.mono.sample(this.ctx, at, ear);
      this.mono.reflect(mix, src, this.rate, pitch, layer.kind === 'strike' ? 1 - layer.run * 0.7 : 0.75);
    }
    tamePeaks(mix, 0.012 * this.rate);
    let output = this.outputs.get(slot);
    if (!output) {
      output = new AudioBuffer({ numberOfChannels: 1, length: this.work.length, sampleRate: this.rate });
      this.outputs.set(slot, output);
    }
    // Rendering time can outlast a cut by a few samples on a pitch glide.
    this.work.fill(0, n);
    output.copyToChannel(this.work, 0);
    return output;
  }
}
