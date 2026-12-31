import * as THREE from 'three';
import { clamp, rand } from '../core/math';
import type { ImpactSurface, PenetrationFace } from '../core/contracts';
import type { FxCore } from './core';
import { ImpactHistory } from './impactHistory';
import { ChipLayer, type ChipShape } from './layers/chips';
import { FlashLayer } from './layers/flashes';
import { GlassLayer } from './layers/glass';
import { hot, type Rgb } from './layers/shared';
import { SmokeLayer, SmokeMode } from './layers/smoke';
import { StreakLayer } from './layers/streaks';
import { FIRE, SPARK } from './palette';
import { sparkCone, tangents } from './recipes/bursts';
import { glassBreak } from './recipes/glass';
import { impact, SURFACES } from './recipes/impacts';

/** How fast the film's dust and chips run once a burst has opened, and the extra run they get as it opens. */
const PACE = 0.3;
const POP = 0.075;
const POP_FADE = 0.07;

/** Seconds on the particles' clock at film time `t`, for bursts at `marks`. Each opens near full speed, then hangs. */
export function filmClock(t: number, marks: readonly number[]): number {
  let clock = t * PACE;
  for (const at of marks) if (t > at) clock += POP * (1 - Math.exp(-(t - at) / POP_FADE));
  return clock;
}

/** Dust a metre from the lens: turbulent and thin, where the game's own puffs are drawn to read across a room. */
class FilmSmoke extends SmokeLayer {
  override begin(color: Rgb, alpha: number, birth: number, life: number, size0: number, size1: number, drag: number, buoyancy: number, soft: number, mode: SmokeMode): this {
    if (mode !== SmokeMode.Lit) return super.begin(color, alpha, birth, life, size0, size1, drag, buoyancy, soft, mode);
    return super.begin(color, alpha * 0.78, birth, life, size0, size1, drag, buoyancy, soft, SmokeMode.Soot);
  }
}

/** How near the lens a chip may pass. Any closer and a crumb fills the frame. */
const MISS = 0.4;

class FilmChips extends ChipLayer {
  readonly lens = new THREE.Vector3();
  override add(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, sx = 0, sy = 0, sz = 0): void {
    const { lens } = this;
    const dx = lens.x - x, dy = lens.y - y, dz = lens.z - z;
    const v2 = vx * vx + vy * vy + vz * vz;
    const u = v2 > 0 ? Math.max(0, (dx * vx + dy * vy + dz * vz) / v2) : 0;
    if (Math.hypot(dx - vx * u, dy - vy * u, dz - vz * u) > MISS) super.add(x, y, z, vx, vy, vz, size, sx, sy, sz);
  }
}

const BLAST_SMOKE = hot(0x4a4540, 0.9);
const BLAST_STAR = hot(0xffd9a0, 7);

const _t = new THREE.Vector3();
const _b = new THREE.Vector3();
const _way = new THREE.Vector3();

/**
 * The bullet camera's own dust and chips. A round's real burst belongs to the shot, which is over before the replay starts and
 * stands on a frozen clock, so the replay throws the same recipes again on its own: a second set of the layers, a handful of
 * particles each, whose time is the film's. Nothing here marks the world or reaches a system: only the borrowed draw shows it.
 */
export class FilmFx {
  readonly root = new THREE.Group();
  private readonly core: FxCore;
  private readonly chips: FilmChips;
  private readonly smoke: SmokeLayer;
  private readonly streaks: StreakLayer;
  private readonly flashes: FlashLayer;
  private readonly glass: GlassLayer;
  private readonly time = { value: 0 };
  private readonly marks: number[] = [];
  private birth = 0;

  constructor(private readonly real: FxCore) {
    const scene = this.root as unknown as THREE.Scene;
    const uniforms = { ...real.uniforms, uTime: this.time };
    this.chips = new FilmChips(scene, uniforms, undefined, true);
    this.smoke = new FilmSmoke(scene, uniforms, real.atlas, 160);
    this.streaks = new StreakLayer(scene, uniforms, 256);
    this.flashes = new FlashLayer(scene, uniforms, 16, 'fx.film.flashes');
    this.glass = new GlassLayer(scene, uniforms);
    if (real.uniforms.uDepth.value) this.smoke.enableSoftDepth();
    const birth = () => this.birth;
    // The recipes draw through a core. This one is the real core with the film's layers and clock, and a world that ignores it.
    this.core = Object.create(real, {
      chips: { value: this.chips }, smoke: { value: this.smoke }, streaks: { value: this.streaks }, flashes: { value: this.flashes },
      glass: { value: this.glass }, takeGlassShards: { value: (count: number) => count },
      impacts: { value: new ImpactHistory(4) },
      now: { get: birth }, birth: { get: birth },
      ctx: { value: { render: { decals: { add() {} } } } },
      floorAt: { value: (x: number, y: number, z: number) => real.floorAt(x, y, z) },
    }) as FxCore;
  }

  /** A fresh film whose bursts open at these film times. */
  start(marks: readonly number[]): void {
    this.clear();
    this.marks.push(...marks);
  }

  /** Books a burst for film time `at`. `way` is the round's, for what it carries on with it out of the far face. `lens` is where it is seen from. */
  burst(at: number, position: THREE.Vector3, normal: THREE.Vector3, way: THREE.Vector3, surface: ImpactSurface, scale: number, face: PenetrationFace, lens: THREE.Vector3): void {
    this.birth = filmClock(at, this.marks);
    this.chips.lens.copy(lens);
    // Close to the lens. A heavy round's dust at its full size is a white screen.
    const size = clamp(scale, 0.45, 1.25);
    impact(this.core, position, normal, surface, size * (face === 'exit' ? 0.8 : 0.6), face);
    if (face === 'exit') this.breakOut(position, normal, way, surface, Math.sqrt(size));
  }

  /** A shell's charge, going off on the far face: a lick of fire out of the hole, a shower, and dark smoke after it. */
  blast(at: number, p: THREE.Vector3, normal: THREE.Vector3, scale: number): void {
    this.birth = filmClock(at, this.marks);
    const { smoke, flashes } = this.core;
    tangents(normal, _t, _b);
    const { x, y, z } = _way.copy(p).addScaledVector(normal, 0.06);
    const throwOut = (v: number, wide: number, spin: number): void => {
      const a = rand(0, 6.2832), c = Math.cos(a) * wide, s = Math.sin(a) * wide;
      smoke.add(x, y, z, (normal.x + _t.x * c + _b.x * s) * v, (normal.y + _t.y * c + _b.y * s) * v, (normal.z + _t.z * c + _b.z * s) * v, spin);
    };
    for (let i = 0; i < 7; i++) {
      const end = scale * rand(0.5, 0.85);
      smoke.begin(BLAST_SMOKE, 0.75, this.birth + 0.03 + i * 0.006, rand(0.6, 1), end * 0.3, end, 6, 0.8, 0.5, SmokeMode.Soot);
      throwOut(rand(2.5, 6) * scale, rand(0.2, 1), rand(-1, 1));
    }
    for (let i = 0; i < 9; i++) {
      const end = scale * rand(0.3, 0.62);
      smoke.begin(i % 3 ? FIRE.orange : FIRE.yellow, 1, this.birth + i * 0.002, rand(0.13, 0.24), end * 0.35, end, 7, 0.6, 0.3, SmokeMode.Fire);
      throwOut(rand(2, 7) * scale, rand(0, 0.9), rand(-2, 2));
    }
    flashes.star(x, y, z, BLAST_STAR, 0.42 * scale, this.birth, 0.035, 4, 0.25, 0.7, 0.5, 8);
    sparkCone(this.core, x, y, z, normal.x, normal.y, normal.z, SPARK.amber, Math.round(34 * scale), this.core.floorAt(x, y, z), 12, 0.7, 0.008, 0.5);
  }

  /** The pane the shot with this capture tag broke, if it broke one, goes at film time `at`. */
  shatter(at: number, tag: number): void {
    const pane = this.real.brokenPane;
    if (!pane || pane.tag !== tag) return;
    this.birth = filmClock(at, this.marks);
    glassBreak(this.core, pane.center, pane.rotation, pane.half, pane.impact, pane.region);
  }

  /** The far face gives way: broken pieces of it and a plume of its dust, on along the shot. */
  private breakOut(p: THREE.Vector3, normal: THREE.Vector3, way: THREE.Vector3, surface: ImpactSurface, k: number): void {
    const f = SURFACES[surface];
    const { x, y, z } = _way.copy(way).addScaledVector(normal, 0.55).normalize();
    tangents(_way, _t, _b);
    const floor = this.core.floorAt(p.x, p.y, p.z);
    const hard = surface === 'metal' || surface === 'sheet' || surface === 'grate' || surface === 'armor' || surface === 'car';
    const chips = this.core.chips.begin(f.shape, f.chunk, this.birth, 1.6, -13, floor, 0.28, 0.5, 0.75);
    const count = Math.round((hard ? 9 : 26) * k);
    for (let i = 0; i < count; i++) {
      const a = rand(0, 6.2832), wide = rand(0.05, 0.62) ** 1.2;
      const c = Math.cos(a) * wide, s = Math.sin(a) * wide;
      // Most of it is crumbs. A few are pieces.
      const big = i % 6 === 0;
      const v = (big ? rand(2, 4.6) : rand(3, 10)) * k;
      const r = (big ? rand(0.017, 0.03) : rand(0.004, 0.012)) * k * (surface === 'glass' ? 0.7 : 1);
      const o = rand(0, 0.045) * k;
      chips.add(p.x + (_t.x * c + _b.x * s) * o, p.y + (_t.y * c + _b.y * s) * o, p.z + (_t.z * c + _b.z * s) * o,
        (x + _t.x * c + _b.x * s) * v, (y + _t.y * c + _b.y * s) * v + rand(0, 0.7), (z + _t.z * c + _b.z * s) * v,
        r, rand(-14, 14), rand(-14, 14), rand(-14, 14));
    }
    const d = f.dust;
    if (!d) return;
    const smoke = this.core.smoke;
    for (let i = 0; i < 9; i++) {
      const u = i / 8;
      const end = d.size * k * rand(0.32, 0.72) * (0.6 + 0.6 * u);
      const v = d.speed * k * (0.35 + 1.05 * u) * rand(0.85, 1.15);
      const a = rand(0, 6.2832), wide = rand(0, 0.24);
      const c = Math.cos(a) * wide, s = Math.sin(a) * wide;
      smoke.begin(d.tones[i % 3]!, d.alpha * (hard ? 0.4 : 0.8) * (1 - 0.45 * u), this.birth + 0.002 * i, rand(0.7, 1.15), end * 0.2, end, 6.5, d.lift * 0.6,
        rand(0.4, 0.62), SmokeMode.Lit);
      smoke.add(p.x, p.y, p.z, (x + _t.x * c + _b.x * s) * v, (y + _t.y * c + _b.y * s) * v, (z + _t.z * c + _b.z * s) * v, rand(-0.8, 0.8));
    }
  }

  /** Before each borrowed draw. */
  show(t: number): void {
    const now = this.time.value = filmClock(t, this.marks);
    this.chips.sync(now);
    this.smoke.sync(now);
    this.streaks.sync(now);
    this.flashes.sync(now);
    this.glass.ring.sync(now);
  }

  clear(): void {
    this.marks.length = 0;
    this.core.impacts.clear();
    for (const k in this.chips.rings) this.chips.rings[k as ChipShape].clear();
    this.smoke.ring.clear();
    this.streaks.ring.clear();
    this.flashes.ring.clear();
    this.glass.ring.clear();
  }
}
