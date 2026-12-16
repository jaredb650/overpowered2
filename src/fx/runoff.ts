import { Quaternion, Vector3 } from 'three';
import { CG, type RayHit } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { Gore4 } from '../core/gore4';
import { Gore5 } from '../core/gore5';
import { Gore6 } from '../core/gore6';
import { Gore10 } from '../core/gore10';
import { HangingDrops } from './pendant';
import { HOPS, Inventory, LiquidFlights, inkOf, sizeOf, type Collider } from './liquidFlight';
import { LiquidPools } from './liquidPools';
import { clamp, smoothstep } from '../core/math';
import type { FxCore } from './core';
import { BLOOD_TONE } from './palette';
import { FixedSurface, type Stain } from './stains';
import { SurfaceFlow } from './surfaceFlow';

const DOWN = new Vector3(0, -1, 0);
const eye = new Vector3(), velocity = new Vector3(), at = new Vector3(), turn = new Quaternion();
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
  ink = 0;
  edge = false;
  hops = 0;
  until = 0;
  carried = false;
  falling = false;
  slip = 0;

  /** Tangential impact sends the head sideways first. Viscous drag
   * damps the skid while gravity pulls it down the face. */
  offset(distance: number): number {
    return this.slip * (1 - Math.exp(-distance * 13));
  }

  clear(): void {
    this.ink = 0;
    this.wall.collider = this.floor.collider = null;
    this.falling = false;
  }
}

/** Supported sheet and stream landings. A run can end on a wall, reach
 * a second face or detach at a lip. No returning drop can issue ink. */
export class SheetRunoff {
  readonly stats = { live: 0, runs: 0, drips: 0, landed: 0, transfers: 0 };
  private readonly runs = Array.from({ length: 4 }, () => new Run());
  private readonly hit: RayHit = { point: new Vector3(), normal: new Vector3(), distance: 0, surface: 'concrete', collider: null };
  private nextPickup = 0;
  private batch = 0;
  readonly inlets = { live: 0, queued: 0, landed: 0, pending: 0 };

  readonly flow: SurfaceFlow;
  readonly stock = new Inventory();
  readonly flights: LiquidFlights;
  readonly pools: LiquidPools;
  readonly hanging: HangingDrops;
  private readonly surface = new FixedSurface();
  private readonly overflow: Stain = { at: 0, floor: 0, captured: false, live: false, position: new Vector3(),
    normal: new Vector3(), velocity: new Vector3(), size: 0, how: 'drop' };

  constructor(private readonly core: FxCore, private readonly takeProbe: (limit?: number) => boolean) {
    this.flights = new LiquidFlights(core, this.stock, takeProbe, this.receive);
    this.hanging = new HangingDrops(core, this.stock, this.flights, takeProbe);
    this.pools = new LiquidPools(core, this.stock, this.flights, takeProbe, this.overLip);
    this.flow = new SurfaceFlow(core, takeProbe, this.impression, this.stock, this.flights, this.pools);
  }

  /** A full bank can turn down the same box. Use the regular wall
   * contact, so its thin wake, hanging tip and fall share one owner. */
  private readonly overLip = (now: number, c: Collider, p: Vector3, n: Vector3, ink: number, seed: number): boolean => {
    if (Math.abs(n.y) > 0.001) return false;
    const s = this.overflow;
    s.at = now;
    s.position.copy(p);
    s.normal.copy(n);
    s.velocity.copy(DOWN);
    s.size = sizeOf(ink);
    s.beadSeed = seed;
    this.surface.hold(c);
    const accepted = this.land(now, s, this.surface, ink, HOPS - 1, now + 2.0);
    this.surface.collider = null;
    return !!accepted;
  };

  get active(): boolean {
    return !!(this.stats.live || this.flow.stats.live || this.hanging.stats.live || this.flights.stats.live || this.pools.stats.live);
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

  /** A big ballistic strand already owns its impact mark and sound.
   * Trace the mobile fraction on that exact booking. A saturated sheet
   * may use the same path for one of its original quiet marks. */
  reserve(s: Stain | undefined, halfWidth: number, issued = false): boolean {
    const { render } = this.core.ctx;
    if (!s?.live || s.inlet || s.captured || !Gore6.liquid || !Gore5.liquid || !Gore4.liquid || !DevFlags.liquidSheets ||
        this.inlets.live >= 16 || halfWidth < 0.009 || !render.decals.shapePool ||
        render.qualityLevel === 0 || render.dynamicResolution?.starved ||
        eye.setFromMatrixPosition(render.camera.matrixWorld).distanceToSquared(s.position) > 49) return false;
    s.ink = inkOf(issued ? halfWidth * 10 : Math.min(0.20, halfWidth * 9.2));
    s.batch = this.batch;
    s.inlet = this.arrive;
    if (!issued) this.stock.issued += s.ink;
    this.inlets.pending += s.ink;
    this.inlets.queued++;
    this.inlets.live++;
    return true;
  }

  private readonly arrive = (now: number | null, s: Stain): void => {
    if (s.batch !== this.batch) return;
    const { render, physics } = this.core.ctx;
    const ink = s.ink!;
    this.inlets.live--;
    this.inlets.pending = this.inlets.live ? this.inlets.pending - ink : 0;
    const quiet = s.beadSeed !== undefined;
    const n = s.normal;
    probe.copy(s.position).addScaledVector(n, 0.045);
    const h = this.hit;
    if (now === null || now - s.at > 0.18 || !Gore6.liquid || !Gore5.liquid || !Gore4.liquid ||
        !DevFlags.liquidSheets || this.core.stains.capturing || render.qualityLevel === 0 || render.dynamicResolution?.starved ||
        eye.setFromMatrixPosition(render.camera.matrixWorld).distanceToSquared(s.position) > 64 ||
        !this.takeProbe(2) || !physics.raycastInto(probe, into.copy(n).negate(), 0.085, CG.World, h) ||
        !h.collider || h.normal.dot(n) < 0.75) {
      if (quiet || now === null) this.stock.lost += ink;
      else this.stock.residue += ink;
      return;
    }
    this.inlets.landed++;
    const mobile = quiet ? ink : ink * 0.56;
    this.stock.residue += ink - mobile;
    // The queue has already delivered the ordinary impact. Reuse its
    // vectors after that callback, and don't create another splash.
    s.position.copy(h.point);
    s.normal.copy(h.normal);
    s.size = sizeOf(mobile);
    s.beadSeed ??= Math.abs(h.point.x * 3.1 + h.point.z * 17 + s.at * 2.8) % 1;
    this.receive(now, s, h.collider, mobile, 0, s.at + 3.2, undefined, quiet);
  };

  /** A tracked landing has one owner. If no run or pool can take it,
   * it ends as a quiet trace, with no second source in the stain queue. */
  private readonly receive = (now: number, s: Stain, c: Collider, ink: number, hops: number, until: number,
    outlet?: object, respond = true): void => {
    const { position: p, normal: n, velocity: v, beadSeed: seed, size } = s;
    this.surface.hold(c);
    const carried = hops < HOPS && s.at + 0.12 < until && this.land(now, s, this.surface, ink, hops, until);
    if (!carried && !this.pools.collect(now, p, n, v, ink, seed!, c, false, hops, undefined, outlet)) {
      this.core.ctx.render.decals.bead?.(p, n, size, seed!);
      this.stock.residue += ink;
    }
    if (respond && !hops && DevFlags.splashback) this.core.splashback?.land(now, s);
    this.surface.collider = null;
  };

  readonly land = (now: number, s: Readonly<Stain>, surface: FixedSurface, ink = 0, hops = 0, until = 0): boolean | void => {
    const { position: p, normal: n, size, beadSeed: seed } = s;
    const { render, physics } = this.core.ctx;
    if (!Gore4.liquid || !DevFlags.liquidSheets || this.core.stains.capturing || seed === undefined ||
        size < (ink ? 0.068 : 0.10) || now - s.at > 0.24 || !render.decals.bead || render.qualityLevel === 0 ||
        render.dynamicResolution?.starved || center.setFromMatrixPosition(render.camera.matrixWorld).distanceToSquared(p) > 49) return;
    const c = surface.collider;
    if (c && ink && n.y < -0.6 && this.hanging.catch(s.at, c, p, n, ink, seed, hops, until)) return true;
    if (c && ink && n.y > 0.8 && this.pools.impact(now, p, n, s.velocity, ink, seed, c, hops, until)) return true;
    if (c && this.flow.feed(s.at, p, n, s.velocity, size, seed, c, false, ink, hops, until)) return true;
    if (n.y > 0.97) {
      if (!ink) this.impression(now, p, n, size);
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
    if (length < 0.05 || !this.takeProbe(ink ? undefined : 2)) return;
    const run = this.runs.find(r => !r.wall.collider)!;
    run.root.copy(p);
    run.face.copy(n);
    run.radius = clamp(size * 0.075, 0.008, 0.014);
    run.length = length;
    run.edge = p.y - bottom <= reach;
    run.carried = false;
    side.crossVectors(n, DOWN).normalize();
    const room = Math.abs(into.x) > 0.99 ? half.z - Math.abs(probe.z) : half.x - Math.abs(probe.x);
    const slide = Math.min(0.085, Math.max(0, room - run.radius * 1.4));
    run.slip = ink ? clamp(s.velocity.dot(side) * 0.028, -slide, slide) : 0;
    // Search directly under the hanging tip. A sloped sill can receive
    // the sliding head, while a free drop requires a level landing.
    probe.copy(p).addScaledVector(n, run.radius).addScaledVector(side, run.offset(length));
    const h = this.hit;
    if (physics.raycastInto(probe, DOWN, length + 2.8, CG.World, h)) {
      if (h.distance < 0.05) return;
      run.length = Math.min(length, h.distance);
      const floor = h.collider;
      const rigid = floor?.parent();
      if (!ink && floor && (!rigid || rigid.isFixed()) && (h.normal.y > 0.995 || (Gore5.liquid && h.normal.y >= 0.6 && h.distance <= length))) {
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
    run.ink = ink;
    run.hops = hops;
    run.until = until;
    run.wall.hold(c);
    run.seed = seed;
    run.start = s.at;
    run.travel = 0.22 + run.length * (0.82 + 0.38 * seed);
    run.release = s.at + run.travel + 0.12 + seed * 0.09;
    this.stats.runs++;
    this.stats.live++;
    if (ink) return true;
  };

  /** A wet face follows translation and yaw while the head runs down it.
   * The contact below is measured again at release, including a panel
   * inserted while the bead was moving. */
  private follow(r: Run, now: number): boolean | 'waiting' {
    const s = r.wall, c = s.collider!;
    if (!c.isValid() || !c.isEnabled()) return false;
    c.translation(at);
    c.rotation(turn);
    if (!s.center.equals(at) || !s.rotation.equals(turn)) {
      inverse.copy(s.rotation).invert().premultiply(turn);
      if (Math.abs(inverse.x) + Math.abs(inverse.z) > 0.001) {
        // The wall is tipping away. Detach its visible tip in the new
        // pose instead of discarding the dose or drawing a vertical
        // streak through the box. Keep the original travel budget.
        const d = r.length * smoothstep(0, r.travel, now - r.start);
        side.crossVectors(r.face, DOWN).normalize();
        probe.copy(r.root).addScaledVector(DOWN, d).addScaledVector(side, r.offset(d)).addScaledVector(r.face, r.radius);
        probe.sub(s.center).applyQuaternion(inverse).add(at);
        velocity.copy(r.face).applyQuaternion(inverse).multiplyScalar(0.15).addScaledVector(DOWN, 0.18);
        if (this.flights.release(now, probe, velocity, r.ink, r.seed, 1.45, r.hops + 1, r.until)) {
          r.ink = 0;
          this.stats.drips++;
        } else if (now < r.until && r.hops < HOPS) {
          // The flight slots filled after this wall accepted the dose.
          // Keep its original local anchor and retry until its deadline.
          return 'waiting';
        }
        return false;
      }
      r.root.sub(s.center).applyQuaternion(inverse).add(at);
      r.face.applyQuaternion(inverse);
      s.center.copy(at);
      s.rotation.copy(turn);
      r.carried = true;
    }
    return true;
  }

  private drain(r: Run, now: number): boolean {
    if (now - r.release > 0.24 || now >= r.until) return true;
    if (!this.takeProbe()) return false;
    const h = this.hit;
    side.crossVectors(r.face, DOWN).normalize();
    probe.copy(r.root).addScaledVector(r.face, r.radius).addScaledVector(side, r.offset(r.length));
    const obstruction = this.core.ctx.physics.raycastInto(probe, DOWN, r.length + 0.034, CG.World, h);
    if (obstruction) r.length = Math.min(h.distance, r.length);
    if (!r.carried && r.length > 0.012) {
      // Save the bend and straight portion in the existing stain ring.
      // Both endpoints stay on the actual face.
      const bend = Math.abs(r.slip) > 0.016 && r.length > 0.13 ? 0.092 : r.length;
      at.copy(r.root);
      for (let d = bend; ; d = r.length) {
        center.copy(r.root).addScaledVector(DOWN, d).addScaledVector(side, r.offset(d));
        velocity.subVectors(center, at);
        const len = velocity.length();
        this.core.ctx.render.decals.runoff?.(at, r.face, len, r.radius * (d === bend ? 1.68 : 1.86), r.seed, velocity.normalize());
        if (d === r.length) break;
        at.copy(center);
      }
    }
    const ink = r.ink * 0.92 * Math.exp(-0.72 * r.length);
    this.stock.residue += r.ink - ink;
    r.ink = 0;
    if (obstruction && h.normal.y >= 0.6 && h.collider) {
      const c = h.collider;
      if (!this.flow.feed(r.release, h.point, h.normal, DOWN, sizeOf(ink), r.seed, c, true, ink, r.hops + 1, r.until) &&
          !this.pools.collect(now, h.point, h.normal, DOWN, ink, r.seed, c, false, r.hops + 1)) {
        this.core.ctx.render.decals.bead?.(h.point, h.normal, sizeOf(ink), r.seed);
        this.stock.residue += ink;
      }
      this.stats.landed++;
      return true;
    }
    if (r.edge && !obstruction) {
      probe.y -= r.length;
      // A thin wet edge can turn under. Require the same solid on
      // the return probe so an open gap stays an ordinary free fall.
      const c = r.wall.collider!;
      if (Gore10.hang && ink > 0.045 && r.hops + 1 < HOPS && r.until - r.release > 0.32 &&
          c.halfExtents(half) && half.y < 0.14 && this.takeProbe()) {
        at.copy(probe).addScaledVector(r.face, -0.042).addScaledVector(DOWN, 0.034);
        if (this.core.ctx.physics.raycastInto(at, into.copy(DOWN).negate(), 0.047, CG.World, h) && h.collider === c &&
            this.hanging.catch(r.release, c, h.point, h.normal, ink, r.seed, r.hops + 1, r.until)) return true;
      }
      velocity.copy(r.face).multiplyScalar(0.07).addScaledVector(DOWN, 0.18);
      if (this.flights.release(r.release, probe, velocity, ink, r.seed, 1.45, r.hops + 1, r.until)) {
        this.stats.drips++;
        return true;
      }
    }
    this.stock.residue += ink;
    return true;
  }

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
    const render = this.core.ctx.render;
    const enabled = Gore4.liquid && Gore5.liquid && Gore6.liquid && DevFlags.liquidSheets && !this.core.stains.capturing &&
      render.qualityLevel !== 0 && !render.dynamicResolution?.starved;
    eye.setFromMatrixPosition(render.camera.matrixWorld);
    if (this.flights.stats.live) pairs = this.flights.sync(now, eye, enabled, pairs);
    const spills = this.flights.stats.spills;
    for (const r of this.runs) {
      if (!r.wall.collider) continue;
      const measured = !!r.ink;
      const tracking = measured && enabled && this.follow(r, now);
      if (tracking === 'waiting') continue;
      if (Gore4.liquid && DevFlags.liquidSheets && !this.core.stains.capturing &&
          (measured ? tracking && eye.distanceToSquared(r.root) < 64 :
            (r.falling || r.wall.valid()) && (!r.floor.collider || r.floor.valid()))) {
        if (now < r.release) {
          if (pairs >= SECTIONS) {
            this.draw(r, now);
            pairs -= SECTIONS;
          }
          continue;
        }
        if (r.ink) {
          if (!this.drain(r, now)) continue;
        } else if (!r.falling) this.release(r, now);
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
      this.stock.lost += r.ink;
      r.clear();
      this.stats.live--;
    }
    if (this.hanging.stats.live) pairs = this.hanging.sync(now, eye, enabled, pairs);
    if (this.flow.stats.live) pairs = this.flow.sync(now, pairs);
    // New drops already have part of a frame in flight. Cover that
    // interval now, so a long tick cannot skip the next surface.
    if (spills !== this.flights.stats.spills) pairs = this.flights.sync(now, eye, enabled, pairs, true);
    if (this.pools.stats.live) {
      this.pools.sync(now);
      this.pools.drawCrowns(now, pairs);
    }
  }

  get wallInk(): number {
    let total = this.hanging.ink;
    for (const r of this.runs) total += r.ink;
    return total;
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
      center.copy(r.root).addScaledVector(DOWN, d).addScaledVector(side, r.offset(d) + Math.sin(d * 14) * wave * r.radius * 0.31);
      center.addScaledVector(r.face, end < 2 ? 0.004 + gather * (r.radius - 0.004) : 0.003);
      left.copy(center).addScaledVector(side, -width);
      right.copy(center).addScaledVector(side, width);
      this.core.bloodHose.filmPair(left, right, side, !j, d * 12, -1, width, d / width, (length - d) / width);
    }
  }

  clear(): void {
    this.flow.clear();
    this.hanging.clear();
    this.flights.clear();
    this.pools.clear();
    this.stock.clear();
    this.batch++;
    this.inlets.live = this.inlets.queued = this.inlets.landed = this.inlets.pending = 0;
    for (const r of this.runs) r.clear();
    this.stats.live = this.stats.runs = this.stats.drips = this.stats.landed = this.stats.transfers = 0;
    this.nextPickup = 0;
  }
}
