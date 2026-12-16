import { Quaternion, Vector3 } from 'three';
import { CG, type RayHit } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { Gore4 } from '../core/gore4';
import { Gore5 } from '../core/gore5';
import { clamp, smoothstep } from '../core/math';
import type { FxCore } from './core';
import { BLOOD_TONE } from './palette';
import { FixedSurface, type Stain } from './stains';
import { SurfaceFlow } from './surfaceFlow';

const DOWN = new Vector3(0, -1, 0);
const probe = new Vector3(), into = new Vector3(), half = new Vector3(), inverse = new Quaternion();
const center = new Vector3(), side = new Vector3(), left = new Vector3(), right = new Vector3();
const SECTIONS = 10;

class Run {
  readonly wall = new FixedSurface();
  readonly floor = new FixedSurface();
  readonly root = new Vector3();
  readonly face = new Vector3();
  readonly target = new Vector3();
  readonly up = new Vector3();
  start = 0;
  travel = 0;
  release = 0;
  arrive = 0;
  length = 0;
  seed = 0;
  radius = 0;
  falling = false;
  clear(): void {
    this.wall.collider = this.floor.collider = null;
    this.falling = false;
  }
}

/** Only traced sheet tips enter here. A run can end on the wall, reach
 * the ground or detach at a real lip. The last bead never enters StainQueue. */
export class SheetRunoff {
  readonly stats = { live: 0, runs: 0, drips: 0, landed: 0, transfers: 0 };
  private readonly runs = Array.from({ length: 4 }, () => new Run());
  private readonly hit: RayHit = { point: new Vector3(), normal: new Vector3(), distance: 0, surface: 'concrete', collider: null };
  private nextPickup = 0;

  readonly flow: SurfaceFlow;

  constructor(private readonly core: FxCore, private readonly takeProbe: (limit?: number) => boolean) {
    this.flow = new SurfaceFlow(core, takeProbe, this.impression);
  }

  get active(): boolean {
    return !!(this.stats.live || this.flow.stats.live);
  }

  private readonly impression = (now: number, p: Vector3, n: Vector3, size: number): void => {
    // Leave room for ordinary tracks in the impression ring during volleys.
    if (now < this.nextPickup) return;
    this.nextPickup = now + 0.12;
    this.deposit(p, n, size);
  };

  private deposit(p: Vector3, n: Vector3, size: number): void {
    const { gore } = this.core.ctx;
    if (!Gore4.transfer || !DevFlags.wetTransfer || !gore?.sheetDeposit) return;
    // One small impression. It can't reload a pool, splash or emitter.
    gore.sheetDeposit(p, n, size * 0.26, clamp(size * 1.25, 0.10, 0.22));
    this.stats.transfers++;
  }

  readonly land = (now: number, s: Readonly<Stain>, surface: FixedSurface): boolean | void => {
    const { position: p, normal: n, size, beadSeed: seed } = s;
    const { render, physics } = this.core.ctx;
    if (!Gore4.liquid || !DevFlags.liquidSheets || this.core.stains.capturing || seed === undefined ||
        size < 0.10 || now - s.at > 0.24 || !render.decals.bead || render.qualityLevel === 0 ||
        render.dynamicResolution?.starved || center.setFromMatrixPosition(render.camera.matrixWorld).distanceToSquared(p) > 49) return;
    const c = surface.collider;
    if (c && this.flow.feed(s.at, p, n, s.velocity, size, seed, c)) return true;
    if (n.y > 0.97) {
      this.impression(now, p, n, size);
      return;
    }
    if (this.stats.live >= this.runs.length || !c || Math.abs(n.y) > 0.001 ||
        c.shapeType() !== physics.R.ShapeType.Cuboid || !c.halfExtents(half)) return;
    // A continuous upright box face gives us its exact bottom without
    // marching rays or assuming a piece of wall spans a window.
    inverse.copy(surface.rotation).invert();
    if (Math.abs(into.copy(DOWN).applyQuaternion(inverse).y) < 0.999999) return;
    probe.subVectors(p, surface.center).applyQuaternion(inverse);
    into.copy(n).applyQuaternion(inverse);
    if (Math.abs(into.x) > 0.99 ? Math.abs(probe.z) > half.z - 0.025 : Math.abs(probe.x) > half.x - 0.025) return;
    const bottom = surface.center.y - half.y;
    const reach = 0.16 + 3.8 * size + 0.09 * seed;
    const length = Math.min(p.y - bottom, reach);
    if (length < 0.05 || !this.takeProbe(2)) return;
    const run = this.runs.find(r => !r.wall.collider)!;
    run.root.copy(p);
    run.face.copy(n);
    run.radius = clamp(size * 0.075, 0.008, 0.014);
    run.length = length;
    // Search directly under the hanging tip. A sloped sill can receive
    // the sliding head, while a free drop requires a level landing.
    probe.copy(p).addScaledVector(n, run.radius);
    const h = this.hit;
    if (physics.raycastInto(probe, DOWN, length + 2.8, CG.World, h)) {
      if (h.distance < 0.05) return;
      run.length = Math.min(length, h.distance);
      const floor = h.collider;
      const rigid = floor?.parent();
      if (floor && (!rigid || rigid.isFixed()) && (h.normal.y > 0.995 || (Gore5.liquid && h.normal.y >= 0.6 && h.distance <= length))) {
        run.target.copy(h.point);
        run.up.copy(h.normal);
        let arrives = h.distance <= length;
        if (!arrives && p.y - bottom <= reach && h.point.y < bottom - 0.035 && this.takeProbe(2)) {
          // Reject a seam between stacked panels masquerading as a lip.
          probe.y = bottom - 0.012;
          arrives = !physics.raycastInto(probe, into.copy(n).negate(), 0.04, CG.World, h);
        }
        if (arrives) run.floor.hold(floor);
      }
    }
    run.wall.hold(c);
    run.seed = seed;
    run.start = s.at;
    run.travel = 0.22 + run.length * (0.82 + 0.38 * seed);
    run.release = s.at + run.travel + 0.12 + seed * 0.09;
    this.stats.runs++;
    this.stats.live++;
  };

  /** A door might have slid under the lip during the run. Recheck the
   * flight before spending one instance, then let the particle own it. */
  private release(r: Run, now: number): void {
    const { render, physics } = this.core.ctx;
    if (Gore5.liquid) render.decals.runoff?.(r.root, r.face, r.length, r.radius * 1.8, r.seed, DOWN);
    else render.decals.runoff?.(r.root, r.face, r.length, r.radius * 2.8, r.seed);
    r.arrive = r.release;
    const lip = r.root.y - r.length;
    const fall = lip - r.target.y;
    if (!r.floor.collider || fall <= 0.035) return;
    probe.set(r.target.x, lip, r.target.z);
    if (now - r.release > 0.95 || !this.takeProbe() ||
        !physics.raycastInto(probe, DOWN, fall + 0.01, CG.World, this.hit) ||
        this.hit.collider !== r.floor.collider || Math.abs(this.hit.distance - fall) > 0.005) {
      r.floor.collider = null;
      return;
    }
    const l = this.core.blood.begin(r.release, r.target.y, null, BLOOD_TONE.wound).add(
      r.target.x, lip, r.target.z, 0, -0.18, 0, r.radius, 0.045, 1.45, 0, 0.95, 0.26 + 0.22 * r.seed,
    );
    r.arrive += l.time;
    r.falling = true;
    this.stats.drips++;
  }

  /** Called after sheets draw so active impacts always own their pairs. */
  sync(now: number, pairs: number): void {
    for (const r of this.runs) {
      if (!r.wall.collider) continue;
      if (Gore4.liquid && DevFlags.liquidSheets && !this.core.stains.capturing &&
          (r.falling || r.wall.valid()) && (!r.floor.collider || r.floor.valid())) {
        if (now < r.release) {
          if (pairs >= SECTIONS) {
            this.draw(r, now);
            pairs -= SECTIONS;
          }
          continue;
        }
        if (!r.falling) this.release(r, now);
        if (now < r.arrive) continue;
        if (r.floor.collider && now - r.arrive < 0.24) {
          const size = r.radius * 11;
          // A ramp interrupting the wall receives the actual head, including
          // its downward impulse. Free drops on the old path stay terminal.
          if (r.falling || r.up.y > 0.995 ||
              !this.flow.feed(r.arrive, r.target, r.up, DOWN, size, r.seed, r.floor.collider, true)) {
            this.core.ctx.render.decals.bead?.(r.target, r.up, size, r.seed);
            if (r.up.y > 0.97) this.deposit(r.target, r.up, size);
          }
          this.stats.landed++;
        }
      }
      r.clear();
      this.stats.live--;
    }
    if (this.flow.stats.live) this.flow.sync(now, pairs);
  }

  private draw(r: Run, now: number): void {
    const age = now - r.start;
    const length = r.length * smoothstep(0, r.travel, age);
    if (length < 0.001) return;
    const gather = smoothstep(r.travel, r.release - r.start, age);
    side.crossVectors(r.face, DOWN).normalize();
    // Keep the trail fixed in surface coordinates as its head advances.
    // Reserve the final three sections for the narrowing neck and bulb.
    const tip = Math.min(length * 0.45, r.radius * 3.5);
    for (let j = 0; j < SECTIONS; j++) {
      const end = SECTIONS - 1 - j;
      const d = end >= 3 ? (length - tip) * j / (SECTIONS - 4) : length - tip * end / 3;
      const wave = Math.sin(d * 29 + r.seed * 18);
      const width = r.radius * (end < 2 ? 1 + gather * 0.22 : end === 2 ? 0.52 - gather * 0.35 : 0.45 + 0.1 * wave);
      center.copy(r.root).addScaledVector(DOWN, d).addScaledVector(side, Math.sin(d * 14) * wave * r.radius * 0.31);
      center.addScaledVector(r.face, end < 2 ? 0.004 + gather * (r.radius - 0.004) : 0.003);
      left.copy(center).addScaledVector(side, -width);
      right.copy(center).addScaledVector(side, width);
      this.core.bloodHose.filmPair(left, right, side, !j, d * 12, -1, width, d / width, (length - d) / width);
    }
  }

  clear(): void {
    this.flow.clear();
    for (const r of this.runs) r.clear();
    this.stats.live = this.stats.runs = this.stats.drips = this.stats.landed = this.stats.transfers = 0;
    this.nextPickup = 0;
  }
}
