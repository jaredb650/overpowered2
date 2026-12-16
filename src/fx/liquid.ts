import * as THREE from 'three';
import { CG, type BloodPuffKind, type RayHit } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { Gore4 } from '../core/gore4';
import { Gore5 } from '../core/gore5';
import { Gore6 } from '../core/gore6';
import { Gore10 } from '../core/gore10';
import { coupleFilm } from './filmTension';
import type { CaughtTip } from '../gore/airContact';
import { OrganFilm } from '../gore/organFilm';
import type { OrganPress, PressedPiece } from '../gore/organSqueeze';
import { inkOf } from './liquidFlight';
import { FilmStretch } from './filmStretch';
import { clamp, smoothstep } from '../core/math';
import type { FxCore } from './core';
import { crossing, type BloodWall, type Landing } from './layers/blood';
import { BLOOD_TONE } from './palette';
import { SheetRunoff } from './runoff';

const SHEETS = 6, FINGERS = 8, SECTIONS = 7;
const GRAVITY = -14, DRAG = 2.2;
const right = new THREE.Vector3(), up = new THREE.Vector3(), axis = new THREE.Vector3();
const radial = new THREE.Vector3(), eye = new THREE.Vector3(), side = new THREE.Vector3();
const left = new THREE.Vector3(), other = new THREE.Vector3(), tangent = new THREE.Vector3();
const before = new THREE.Vector3(), check = new THREE.Vector3(), foot = new THREE.Vector3();

function noise(n: number): number {
  const x = Math.sin(n * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/** Integrate up to the *instant* of pinch even if it falls between frames.
 * Same drag solution used by BloodLayer for the remainder of the flight. */
class Parcel {
  readonly pull = new THREE.Vector3();
  readonly p = new THREE.Vector3();
  readonly v = new THREE.Vector3();

  advance(dt: number): void {
    const e = Math.exp(-DRAG * dt), f = (1 - e) / DRAG;
    this.p.addScaledVector(this.v, f);
    this.p.y += GRAVITY * (dt - f) / DRAG;
    this.v.multiplyScalar(e);
    this.v.y += GRAVITY * f;
  }

  /** Hand off just before an early impact. The particle solver then owns contact. */
  freeTime(floor: number, wall: BloodWall | null, limit: number): number {
    const { p, v } = this;
    let t = crossing(p.y - floor, v.y, GRAVITY, DRAG, limit);
    if (wall) {
      const { nx, ny, nz } = wall;
      t = Math.min(t, crossing((p.x - wall.x) * nx + (p.y - wall.y) * ny + (p.z - wall.z) * nz,
        v.x * nx + v.y * ny + v.z * nz, GRAVITY * ny, DRAG, limit));
    }
    return t < limit ? Math.max(0, t - 0.008) : limit;
  }
}

class Finger {
  readonly sweep = new THREE.Vector3();
  readonly film = Gore6.liquid ? new FilmStretch(SECTIONS, DRAG) : undefined;
  readonly tip = new Parcel();
  readonly root = new Parcel();
  readonly bend = new THREE.Vector3();
  readonly normal = new THREE.Vector3();
  held: CaughtTip | null = null;
  generation = 0;
  caughtAt = 0;
  opening = 0;
  readonly path = Array.from({ length: SECTIONS }, () => new THREE.Vector3());
  seed = 0;
  width = 0;
  ink = 0;
  split = 0;
  tear = 0;
  pinch = 0;
  trace = false;
  struck = false;
  free = false;
}

class Sheet {
  readonly source = new THREE.Vector3();
  readonly fingers = Array.from({ length: FINGERS }, () => new Finger());
  readonly plane: BloodWall = { x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0 };
  wall: BloodWall | null = null;
  floor = 0;
  birth = 0;
  age = 0;
  count = 0;
  tone = 0;
  curtain = false;

  nextPull = Infinity;

  limit(f: Finger, at = this.age): void {
    const t = f.pinch - at;
    f.pinch = at + Math.min(f.held ? t : f.tip.freeTime(this.floor, this.wall, t), f.root.freeTime(this.floor, this.wall, t));
    f.tear = Math.min(f.tear, f.pinch);
  }
}

/** A local surface, not another emitter. Each pair of moving fingers holds a
 * perforating film. The two ends of a loose finger become its actual drops. */
export class LiquidSheets {
  readonly runoff: SheetRunoff;
  readonly organs?: OrganFilm;
  readonly maxPairs = SHEETS * (FINGERS * 2 - 1) * SECTIONS;
  readonly stats = { coupled: 0, live: 0, films: 0, strands: 0, launched: 0, redirected: 0, drops: 0, booked: 0, probes: 0, snags: 0 };
  private readonly sheets = Array.from({ length: SHEETS }, () => new Sheet());
  private readonly probe = new THREE.Vector3();
  private readonly hit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };
  private launches = 0;
  private pulses = 0;
  private checks = 0;
  private readonly gear = Array.from({ length: 2 }, () => ({
    p: new THREE.Vector3(), v: new THREE.Vector3(), radius: 0, seed: 0,
  }));
  private waiting = 0;

  // runStains precedes sync. Reserve at least four of the six support
  // probes for airborne tips before verifying any departing drip.
  private readonly takeProbe = (limit = 6): boolean => {
    if (this.checks >= limit) return false;
    this.checks++;
    this.stats.probes++;
    return true;
  };

  constructor(private readonly core: FxCore) {
    this.runoff = new SheetRunoff(core, this.takeProbe);
    if (Gore6.squeeze) this.organs = new OrganFilm(core, this.runoff);
  }

  private get enabled(): boolean {
    return Gore4.liquid && DevFlags.liquidSheets && !this.core.stains.capturing;
  }

  launch(point: THREE.Vector3, dir: THREE.Vector3, weight: number, half: number, kind: BloodPuffKind): boolean {
    if (!this.enabled || half < 0.12 || dir.lengthSq() < 1e-8) return false;
    const { ctx, bloodNow } = this.core;
    const r = ctx.render;
    eye.setFromMatrixPosition(r.camera.matrixWorld);
    const distance = eye.distanceToSquared(point);
    const cheap = r.qualityLevel === 0 || !!r.dynamicResolution?.starved;
    if (distance > (cheap ? 36 : 144)) return false;
    const close = !cheap && distance < 25;
    const wide = kind === 'shotgun' || kind === 'blowout' || kind === 'gib';

    // First push an earlier sheet. Same-frame pellets never push one another.
    this.pressure(point, dir, wide ? 1.05 : 0.73, 2.4 + 2.2 * weight);
    if (this.launches >= (close ? 2 : 1) || (!close && this.stats.live >= 2)) return false;
    const s = this.sheets.find(sheet => !sheet.count);
    if (!s) return false;
    this.launches++;
    this.stats.probes += 2; // Upper bound. floorAt can be a nav lookup.
    s.floor = this.core.floorAt(point.x, point.y, point.z);
    if (point.y - s.floor < 0.10) return false;
    axis.copy(dir).normalize().negate();
    const w = this.core.wallAlong(point.x, point.y, point.z, axis.x, axis.y, axis.z);
    s.wall = w ? Object.assign(s.plane, w) : null;
    if (w && point.distanceToSquared(this.probe.set(w.x, w.y, w.z)) < 0.01) return false;
    right.set(0, 1, 0).cross(axis);
    if (right.lengthSq() < 1e-5) right.set(1, 0, 0).cross(axis);
    right.normalize();
    up.crossVectors(axis, right);

    s.birth = bloodNow;
    s.source.copy(point);
    s.age = 0;
    s.count = close ? FINGERS : 4;
    s.tone = kind === 'bullet' || kind === 'shotgun' ? BLOOD_TONE.wound : BLOOD_TONE.arterial;
    const seed = noise(point.x * 3.1 + point.z * 17 + point.y + bloodNow * 2.8);
    const scale = clamp(half / 0.46, 0.55, 1.48);
    // Small sheets shear off to one side. A short, thin ligament frees the
    // fresh opening before another contact can cover it.
    const light = kind === 'bullet' ? 1 - smoothstep(0.26, 0.60, weight) : 0;
    const measured = Gore6.liquid && Gore5.liquid && close && r.decals.shapePool;
    s.nextPull = measured && Gore10.tension && (r.qualityLevel ?? 0) >= 2 ? 0.012 : Infinity;
    s.curtain = !!measured && Gore6.curtain && !ctx.viewmodel?.execHands?.execActive;
    const tilt = (seed - 0.5) * (1.45 + light * 0.96);
    // A lifted rim has finite width. Start the film on that arc, keeping
    // the centre legible as the front of the sheet opens. The same parcels
    // are integrated, clipped and handed off all the way to their landings.
    const crown = Gore6.contact && (kind === 'headshot' || kind === 'headburst' || kind === 'limb');
    const rim = Gore5.contact && DevFlags.compression && (crown || kind === 'bullet' || kind === 'shotgun')
      ? ((crown ? 0.027 : 0.013) + 0.012 * weight) * (1 - smoothstep(16, 81, distance)) : 0;
    for (let i = 0; i < s.count; ++i) {
      const f = s.fingers[i]!;
      const q = f.seed = noise(seed + i * 1.37);
      const u = (2 * i - s.count + 1) / (s.count - 1);
      const angle = tilt + (wide ? 1.93 : 1.52 - 0.40 * light) * u + (noise(q + 3) - 0.5) * 0.38;
      radial.copy(right).multiplyScalar(Math.sin(angle)).addScaledVector(up, Math.cos(angle));
      const speed = (2.75 + 2.90 * q) * scale * (1 - 0.15 * light);
      const out = 0.72 + noise(q) * 1.08;
      f.tip.p.copy(point).addScaledVector(axis, 0.055).addScaledVector(radial, 0.035 * scale);
      f.root.p.copy(point).addScaledVector(axis, 0.04);
      if (rim) {
        const edge = rim * (0.74 + 0.45 * q);
        f.root.p.addScaledVector(radial, edge);
        f.tip.p.addScaledVector(radial, edge);
      }
      f.tip.v.copy(radial).multiplyScalar(speed).addScaledVector(axis, out);
      f.root.v.copy(radial).multiplyScalar(speed * (0.20 + 0.32 * noise(q + 2) + 0.12 * light)).addScaledVector(axis, out * 0.68);
      const curl = (0.036 + 0.07 * noise(q + 4)) * (q < 0.48 ? -1 : 1);
      f.bend.crossVectors(radial, axis).multiplyScalar(curl).addScaledVector(axis, 0.03);
      // A narrow fan breaks along the weakest joins first. An intact
      // heavy sheet still begins with all its material connected.
      f.split = light * (i === 1 + Math.floor(seed * (s.count - 1)) ? 1 : 0.13 + 0.61 * noise(q + 9));
      f.width = (0.0063 + 0.0045 * q) * Math.sqrt(scale) * (1 - 0.51 * light);
      // A finger owns its neighbouring film until it pinches. Reserve the
      // two ends at launch, before a pressure wave can change the path.
      f.ink = measured ? inkOf(f.width * 17.2) + (i % 2 ? 0 : inkOf(f.width * 8.8)) : 0;
      this.runoff.stock.issued += f.ink;
      f.tear = (0.105 + noise(q + 1) * 0.056) * (1 - 0.44 * light);
      f.pinch = f.tear + (0.061 + q * 0.042) * (1 - 0.39 * light);
      // Reserve the same lips at 30 and 120 Hz, even if several detach in one tick.
      f.trace = i === 1 || (close && (i === 3 || i === 6));
      f.struck = f.free = false;
      f.held = null;
      s.limit(f);
      if (i && Gore6.liquid && f.film) {
        const prev = s.fingers[i - 1]!;
        f.film.capacity = s.nextPull === Infinity ? 1 : 1 + 5.8 * smoothstep(0.045, 0.54, prev.ink + f.ink);
        f.film.fit(prev, f, 0);
      }
    }
    this.stats.live++;
    this.stats.launched++;
    return true;
  }

  /** Local shear at the current span, never at the old emission point.
   * A strand can be redirected once, without spawning another sheet. */
  pressure(point: THREE.Vector3, dir: THREE.Vector3 | null, radius: number, strength: number): void {
    if (!this.enabled || !(radius > 0 && strength > 0)) return;
    const range = Math.min(2.4, radius);
    if (Gore6.liquid && Gore5.liquid && this.runoff.active && this.pulses < 3) {
      const now = this.core.bloodNow;
      this.runoff.flights.pressure(now, point, dir, range, strength);
      if (this.runoff.hanging.stats.live) this.runoff.hanging.pressure(now, point, dir, range, strength);
      this.runoff.flow.pressure(now, point, dir, range, strength);
      this.runoff.pools.pressure(now, point, dir, range, strength);
    }
    if ((!this.stats.live && !this.runoff.active) || this.pulses >= 3) return;
    this.pulses++;
    if (dir) axis.copy(dir).normalize();
    for (const s of this.sheets) {
      if (!s.count || s.age < 0.012) continue;
      const w = s.wall;
      if (w && (point.x - w.x) * w.nx + (point.y - w.y) * w.ny + (point.z - w.z) * w.nz < -0.02) continue;
      let spare: Finger | undefined, touched: Finger | undefined, hasTrace = false;
      for (let i = 0; i < s.count; ++i) {
        const f = s.fingers[i]!;
        if (f.free || f.struck) continue;
        if (f.trace) spare = f;
        tangent.subVectors(f.tip.p, f.root.p);
        radial.subVectors(point, f.root.p);
        const u = clamp(radial.dot(tangent) / Math.max(1e-6, tangent.lengthSq()));
        radial.negate().addScaledVector(tangent, u);
        const d = radial.length();
        if (d >= range) continue;
        if (d < 1e-6) radial.set(0, 1, 0);
        else radial.multiplyScalar(1 / d);
        if (dir) radial.multiplyScalar(0.36).addScaledVector(axis, 0.83);
        const dv = Math.min(5, strength) * (1 - d * d / (range * range));
        if (!f.held) f.tip.v.addScaledVector(radial, dv * (0.72 + 0.34 * u));
        f.root.v.addScaledVector(radial, dv * (0.94 - 0.50 * u));
        f.tear = Math.min(f.tear, s.age + 0.012 + 0.012 * f.seed);
        f.pinch = Math.min(f.pinch, f.held ? s.age + 0.019 + 0.012 * f.seed : s.age + 0.047 + 0.035 * f.seed);
        f.struck = true;
        touched ??= f;
        if (f.trace) hasTrace = true;
        s.limit(f);
        this.stats.redirected++;
      }
      if (touched && Gore6.liquid) for (let i = 1; i < s.count; i++) {
        const prev = s.fingers[i - 1]!, f = s.fingers[i]!;
        if (!f.free && !prev.free && (prev.struck || f.struck)) f.film?.fit(prev, f, s.age);
      }
      // A grazing hit gets one of the remaining marks, never another slot.
      if (touched && spare && !hasTrace) {
        spare.trace = false;
        touched.trace = true;
      }
    }
  }

  organPress(piece: PressedPiece, hit: OrganPress): boolean {
    const { render } = this.core.ctx;
    // Keep four of six probes for drops that are already airborne.
    if (!this.enabled || !Gore6.squeeze || !Gore6.organs || !Gore6.liquid || !Gore5.liquid ||
        this.checks >= 2 || (render.qualityLevel ?? 0) < 2 || render.dynamicResolution?.starved ||
        !render.decals.shapePool || !piece.alive || piece.dry || !(hit.ink > 0)) return false;
    return this.organs?.press(piece, hit) ?? false;
  }

  /** The wheel has already paid for its film. A measured pool counted
   * pickup as a sink, so undo just the part that returns. Ordinary road
   * stains enter the liquid inventory here for the first time. */
  treadDrop(p: THREE.Vector3, v: THREE.Vector3, ink: number, seed: number, age: number, dose: object | null): boolean {
    const { render, time } = this.core.ctx;
    const { flights, stock, pools } = this.runoff;
    if (!this.enabled || !Gore6.sling || !Gore6.transfer || !Gore6.liquid || !Gore5.liquid ||
        !DevFlags.wetTransfer || !DevFlags.tireTransfer || !DevFlags.shedDrops || !render.decals.shapePool ||
        render.qualityLevel === 0 || render.dynamicResolution?.starved || !(time.playerDt > 0) ||
        flights.stats.live + this.waiting >= (render.qualityLevel === 1 ? 2 : 8) ||
        eye.setFromMatrixPosition(render.camera.matrixWorld).distanceToSquared(p) > 49 ||
        (dose && (!pools.owns(dose) || stock.picked < ink))) return false;
    // Convert the sub-frame crossing from the vehicle's player clock
    // to the liquid clock. syncFrame has not advanced that clock yet.
    const at = this.core.bloodNow + time.realDt * time.slowmo * (1 - age / time.playerDt);
    if (!flights.release(at, p, v, ink, seed, 1.55 + 0.76 * seed, 1, at + 3.6, true)) return false;
    if (dose) stock.picked -= ink;
    else stock.issued += ink;
    return true;
  }

  /** The rig runs before the camera. Reserve one of the existing probes and
   * copy only the two endpoints of the release until the eye has caught up. */
  gearDrop(p: THREE.Vector3, v: THREE.Vector3, radius: number, seed: number): boolean {
    const r = this.core.ctx.render;
    if (!this.enabled || !Gore6.firstPerson || !Gore5.firstPerson || !Gore6.liquid || !Gore5.liquid ||
        !DevFlags.vmBlood || !DevFlags.closeSpatter || !DevFlags.returnSpray || !DevFlags.shedDrops ||
        !r.viewCamera || !r.decals.shapePool || r.qualityLevel === 0 || r.dynamicResolution?.starved ||
        !(radius > 0.0025) || p.z > -0.1 || this.waiting >= this.gear.length ||
        // A spill from the rig can use two of the four slots reserved
        // for spills. Keep the other two available for moving scenery.
        this.runoff.flights.stats.live + this.waiting >= 14 || !this.takeProbe()) return false;
    const q = this.gear[this.waiting++]!;
    q.p.copy(p);
    q.v.copy(v);
    q.radius = radius;
    q.seed = seed;
    return true;
  }

  private releaseGear(now: number): void {
    const { render, physics, player } = this.core.ctx;
    const { camera, viewCamera } = render;
    const kx = viewCamera.projectionMatrix.elements[0]! / camera.projectionMatrix.elements[0]!;
    const ky = viewCamera.projectionMatrix.elements[5]! / camera.projectionMatrix.elements[5]!;
    eye.setFromMatrixPosition(camera.matrixWorld);
    for (let i = 0; i < this.waiting; ++i) {
      const { p, v, radius, seed } = this.gear[i]!;
      // Map both ends by the same projection. The first position matches
      // the departing pixel, then the world owns depth, gravity and time.
      v.add(p).applyMatrix4(viewCamera.matrixWorldInverse);
      p.applyMatrix4(viewCamera.matrixWorldInverse);
      p.x *= kx; p.y *= ky;
      v.x *= kx; v.y *= ky;
      p.applyMatrix4(camera.matrixWorld);
      v.applyMatrix4(camera.matrixWorld).sub(p);
      if (player?.velocity) v.addScaledVector(player.velocity, 0.58);
      v.clampLength(0, 6);
      // Lens changes can shift the apparent width but cannot add liquid.
      const ink = inkOf(Math.min(0.13, radius * 20));
      this.runoff.stock.issued += ink;
      // The viewmodel is drawn over the world. If a wall cuts the space
      // between eye and gear, the drop must start on the player's side.
      axis.subVectors(p, eye);
      const distance = axis.length();
      if (physics.raycastInto(eye, axis.normalize(), distance + 0.005, CG.World, this.hit)) {
        const h = this.hit;
        if (h.distance < 0.075 || h.normal.lengthSq() < 0.9) {
          this.runoff.stock.lost += ink;
          continue;
        }
        p.copy(h.point).addScaledVector(h.normal, 0.004);
        v.addScaledVector(h.normal, -Math.max(0, v.dot(h.normal) + 0.6));
      }
      if (!this.runoff.flights.release(now, p, v, ink, seed, 1.8, 1)) this.runoff.stock.spray += ink;
    }
    this.waiting = 0;
  }

  /** Test scenery only on a prospective skin contact. Check the actual
   * last step and the approach to it. A thin panel crossed earlier
   * mustn't leave a print behind it. Keep four probes for free drops. */
  private readonly clearPath = (source: THREE.Vector3, start: THREE.Vector3, point: THREE.Vector3): boolean => {
    const { physics } = this.core.ctx;
    check.subVectors(point, start);
    const step = check.length();
    if (step < 1e-6 || !this.takeProbe(2) || physics.raycastInto(start, check.normalize(), step, CG.World, this.hit)) return false;
    check.subVectors(start, source);
    const approach = check.length();
    return approach < 1e-6 || (this.takeProbe(2) && !physics.raycastInto(source, check.normalize(), approach, CG.World, this.hit));
  };

  /** Integrate on fixed material times inside a render tick. Fast and
   * slow clients exchange the same impulses. Only the final trajectory
   * gets a contact query, using the whole interval since the last draw. */
  private tension(s: Sheet, age: number): number {
    let from = s.age;
    while (s.nextPull <= age) {
      const t = s.nextPull;
      s.nextPull = t >= 0.12 ? Infinity : t + 0.018;
      for (const f of s.fingers) {
        if (f.free || f.held) continue;
        const dt = Math.min(t, f.pinch) - from;
        if (dt <= 0) continue;
        f.root.advance(dt);
        f.tip.advance(dt);
      }
      from = t;
      const count = coupleFilm(s.fingers, t);
      if (!count) {
        s.nextPull = Infinity;
        break;
      }
      this.stats.coupled += count;
      for (let i = 0; i < s.count; ++i) {
        const f = s.fingers[i]!;
        if (f.free || f.held || t >= f.tear) continue;
        s.limit(f, t);
        const prev = s.fingers[i - 1];
        if (prev && !prev.held && t < prev.tear && f.split < 1) f.film?.fit(prev, f, t);
      }
    }
    return from;
  }

  private advance(s: Sheet, f: Finger, i: number, now: number, age: number, dt: number, scan: boolean): void {
    const tip = f.tip;
    if (dt > 0) f.root.advance(dt);
    if (f.held) {
      before.copy(tip.p);
      if (!f.held.grip(f.generation, tip.p, f.normal) || before.distanceToSquared(tip.p) > 0.24 ** 2) {
        f.pinch = Math.min(f.pinch, age);
      } else if (dt > 0) tip.v.subVectors(tip.p, before).multiplyScalar(1 / dt);
      return;
    }
    if (dt > 0) tip.advance(dt);
    if (!scan || !f.ink || this.checks) return;
    // The satellite on every other root is a separate, paid parcel.
    const root = i % 2 ? 0 : inkOf(f.width * 8.8);
    const held = this.runoff.flights.catchTip(now, s.source, f.sweep, tip.p, f.ink - root, f.seed, this.clearPath);
    if (!held) return;
    f.ink = root;
    f.held = held;
    f.generation = held.generation;
    f.caughtAt = age;
    f.opening = smoothstep(f.tear * 0.32, f.pinch, age);
    if (!held.grip(f.generation, tip.p, f.normal)) f.pinch = Math.min(f.pinch, age);
    tip.v.setScalar(0);
    f.tear = Math.min(f.tear, age + 0.027);
    f.pinch = Math.min(f.pinch, age + 0.049 + 0.026 * f.seed);
    this.stats.snags++;
    this.stats.drops++;
    this.stats.booked++;
  }

  sync(now: number): void {
    this.launches = this.pulses = 0;
    if (this.waiting) this.releaseGear(now);
    if (!this.stats.live && !this.runoff.active && !this.organs?.stats.live) {
      this.checks = 0;
      return;
    }
    const hose = this.core.bloodHose;
    const { ctx } = this.core, r = ctx.render;
    eye.setFromMatrixPosition(r.camera.matrixWorld);
    const scan = this.stats.live && Gore6.curtain && Gore6.streams && Gore6.carried && Gore6.transfer && Gore6.liquid &&
      this.enabled && DevFlags.bloodMap && !!ctx.enemies?.alive?.length && !ctx.viewmodel?.execHands?.execActive &&
      (r.qualityLevel ?? 0) >= 2 && !r.dynamicResolution?.starved;
    this.stats.films = this.stats.strands = 0;
    for (const s of this.sheets) {
      if (!s.count) continue;
      const age = now - s.birth;
      const search = !!scan && s.curtain && age > s.age && age - s.age <= 0.0625;
      if (search) for (const f of s.fingers) f.sweep.copy(f.tip.p);
      if (s.nextPull <= age && ((r.qualityLevel ?? 0) < 2 || r.dynamicResolution?.starved)) s.nextPull = Infinity;
      const advanced = s.nextPull <= age ? this.tension(s, age) : s.age;
      let live = false;
      for (let i = 0; i < s.count; ++i) {
        const f = s.fingers[i]!;
        if (f.free) continue;
        const dt = Math.max(0, Math.min(age, f.pinch) - (f.held ? s.age : advanced));
        this.advance(s, f, i, now, age, dt, search);
        if (age >= f.pinch) {
          f.free = true;
          if (age - f.pinch < 0.95 && !this.core.stains.capturing) {
            if (!f.held) this.drop(s, f, f.tip);
            // A pressure wave may change the flight, never the number of drops.
            if (s.count === FINGERS && i % 2 === 0) this.drop(s, f, f.root);
          } else this.runoff.stock.lost += f.ink;
          f.held = null;
          f.ink = 0;
          continue;
        }
        live = true;
        this.strand(f, age);
        this.stats.strands++;
        const prev = s.fingers[i - 1];
        if (!prev || prev.free || age >= Math.min(prev.tear, f.tear)) continue;
        const tear = Math.min(prev.tear, f.tear);
        const load = smoothstep(Math.min(0.032, tear * 0.42), tear, age);
        const progress = load + (1 - load) * f.split;
        if (progress >= 1) continue;
        const fade = smoothstep(0.16, 0.49, eye.distanceTo(f.tip.p));
        const film = Gore6.liquid && s.count === FINGERS ? f.film : undefined;
        if (f.held || prev.held) film?.fit(prev, f, age);
        const travel = film?.distance(age) ?? 0;
        for (let j = 0; j < SECTIONS; ++j) {
          const a = prev.path[j]!, b = f.path[j]!;
          side.subVectors(b, a).normalize();
          if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
          // The film branch has no end-cap attribute. Carry local area
          // loss in its place, without more triangles or uploads.
          const intact = film ? 1 - film.open(j, travel) : 1;
          hose.filmPair(a, b, side, !j, j / (SECTIONS - 1), progress, -1 - f.seed, fade, intact);
        }
        this.stats.films++;
      }
      s.age = age;
      if (!live) {
        s.count = 0;
        this.stats.live--;
      }
    }
    if (this.runoff.active || this.organs?.stats.live) {
      let spare = this.maxPairs - (this.stats.films + this.stats.strands) * SECTIONS;
      if (this.organs?.stats.live) {
        const r = this.core.ctx.render;
        spare = this.organs.sync(now, eye, spare, this.enabled && Gore6.squeeze && DevFlags.wetStrings &&
          (r.qualityLevel ?? 0) >= 2 && !r.dynamicResolution?.starved);
      }
      // Longer surface strips also fit the original triangle ceiling.
      this.runoff.sync(now, Gore5.liquid ? spare * (SECTIONS - 1) / SECTIONS : spare);
    }
    this.checks = 0;
    hose.finishFilm();
  }

  private strand(f: Finger, age: number): void {
    const pull = f.held ? smoothstep(f.caughtAt, f.pinch, age) : 0;
    const peel = f.held ? f.opening + (1 - f.opening) * pull : smoothstep(f.tear * 0.32, f.pinch, age);
    tangent.subVectors(f.tip.p, f.root.p);
    const length = tangent.length();
    const tension = f.ink || f.held ? clamp(Math.sqrt(0.26 / Math.max(0.06, length)), 0.71, 1.27) : 1;
    const bend = (0.16 * smoothstep(0, 0.029, age) + 0.84 * smoothstep(0.032, 0.15, age)) * (1 - peel * 0.54);
    side.subVectors(eye, f.root.p).cross(tangent).normalize();
    if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
    if (f.held) {
      foot.copy(side).projectOnPlane(f.normal);
      if (foot.lengthSq() < 0.01) foot.copy(side);
      else foot.normalize();
    }
    const fade = smoothstep(0.21, 0.69, eye.distanceTo(f.tip.p));
    for (let j = 0; j < SECTIONS; ++j) {
      const t = j / (SECTIONS - 1);
      const arch = Math.sin(t * Math.PI);
      const curl = arch * (1 + 0.42 * Math.sin(t * 6 - age * 18 + f.seed * 4));
      const p = f.path[j]!.copy(f.root.p).addScaledVector(tangent, t).addScaledVector(f.bend, bend * curl * (1 - pull * 0.82));
      const contact = f.held ? smoothstep(0.49, 0.87, t) * (1 - pull) : 0;
      if (f.held) {
        // The loaded tip flattens against the cloth. The free waist
        // bows and stretches back towards the still-moving root.
        p.lerp(f.tip.p, 0.58 * contact);
        p.y -= arch * pull * Math.min(0.028, length * 0.16);
        const depth = f.normal.dot(f.tip.p) - f.normal.dot(p);
        p.addScaledVector(f.normal, Math.max(0, depth + 0.017 * arch) * smoothstep(0, 0.55, t));
      }
      const belly = 0.19 + 0.81 * Math.sin(11.4 * t + f.seed * 8);
      const lip = smoothstep(0.68, 1, t) + 0.66 * (1 - smoothstep(0, 0.17, t));
      // As the ligament stretches, the waist thins and the two ends
      // gather the mobile material that will become the released drops.
      const gather = f.ink || f.held ? tension * (1 - lip) + (1 + 0.42 * peel) * lip : 1;
      let w = f.width * fade * gather * (0.57 + 0.39 * belly + lip * 0.68) * (1 - peel * (1 - lip * 0.77));
      if (contact) w += f.width * fade * contact * (0.88 + 0.56 * arch);
      const across = contact ? check.copy(side).lerp(foot, contact).normalize() : side;
      left.copy(p).addScaledVector(across, -w);
      other.copy(p).addScaledVector(across, w);
      const cap = length / Math.max(1e-4, f.width);
      this.core.bloodHose.filmPair(left, other, across, !j, t, peel * (1 - 0.67 * contact), -0.1 - 0.3 * f.seed, cap * t, cap * (1 - t));
    }
  }

  private drop(s: Sheet, f: Finger, parcel: Parcel): void {
    const at = s.birth + f.pinch, tip = parcel === f.tip;
    const { p, v } = parcel;
    const half = f.width * (tip ? 1.72 : 0.88);
    if (f.ink) {
      const ink = inkOf(half * 10);
      // Favour full tips over satellites when several sheets break at
      // once. Overload stays in the original particle ring, with only
      // the old traced tips eligible for a supported landing.
      if ((tip || this.runoff.flights.stats.live < 4) &&
          this.runoff.flights.release(at, p, v, ink, f.seed, tip ? 1.28 : 2.05, 0, at + 3.6, false, s.source)) {
        this.stats.drops++;
        this.stats.booked++;
        return;
      }
    }
    const landing = this.core.blood.begin(at, s.floor, s.wall, s.tone).add(
      p.x, p.y, p.z, v.x, v.y, v.z, half, tip ? 0.049 : 0.028, tip ? 1.28 : 2.05,
      0, 0.95, (tip ? 0.51 : 0.26) + 0.23 * f.seed,
    );
    this.stats.drops++;
    if (f.ink) {
      if (tip && f.trace && this.runoff.inlets.live < 16 && landing.ny + Math.abs(landing.nx) + Math.abs(landing.nz) > 0) {
        const s = this.core.stains.book(at + landing.time, landing, half * 10, 'drop', f.seed);
        if (this.runoff.reserve(s, half, true)) {
          this.stats.booked++;
          return;
        }
        if (s) s.live = false;
      }
      this.runoff.stock.spray += inkOf(half * 10);
    } else if (tip && f.trace && this.supported(landing)) {
      this.core.stains.book(at + landing.time, landing, half * 10, 'drop', f.seed, this.hit.collider);
      this.stats.booked++;
    }
  }

  /** Validate the predicted spot against actual static geometry. Don't leave
   * traces in mid-air across stair edges, or fall back to unseeded decals. */
  private supported(l: Landing): boolean {
    if ((!l.nx && !l.ny && !l.nz) || !this.core.ctx.render.decals.bead || !this.takeProbe()) return false;
    axis.set(-l.nx, -l.ny, -l.nz);
    this.probe.set(l.x, l.y, l.z).addScaledVector(axis, -0.055);
    const alignment = Gore5.liquid && l.ny === 1 ? 0.6 : 0.92;
    if (!this.core.ctx.physics.raycastInto(this.probe, axis, 0.086, CG.World, this.hit)
      || this.hit.normal.dot(axis) >= -alignment) return false;
    const { point, normal, collider } = this.hit;
    const body = collider?.parent();
    if (body && !body.isFixed()) return false;
    l.x = point.x; l.y = point.y; l.z = point.z;
    if (l.ny === 1) l.floor = point.y;
    l.nx = normal.x; l.ny = normal.y; l.nz = normal.z;
    return true;
  }

  /** Debug snapshot. The live terms come from the actual owners, not
   * from a balancing correction to the recorded source or loss. */
  balance() {
    let sheet = 0;
    for (const s of this.sheets) for (let i = 0; i < s.count; i++) sheet += s.fingers[i]!.ink;
    const { stock, flights, flow, pools, wallInk } = this.runoff;
    const { issued, residue, spray, lost, picked } = stock;
    const worn = flights.worn;
    const air = flights.ink - worn + this.runoff.inlets.pending, surface = flow.ink + worn + (this.organs?.ink ?? 0), pooled = pools.ink;
    const error = issued - (sheet + air + wallInk + surface + pooled + residue + spray + lost + picked);
    return { issued, sheet, air, wall: wallInk, surface, pooled, residue, spray, lost, picked, error };
  }

  clear(): void {
    this.runoff.clear();
    this.organs?.clear();
    this.waiting = 0;
    for (const s of this.sheets) {
      for (const f of s.fingers) f.held = null;
      s.count = 0;
    }
    this.stats.coupled = this.stats.snags = 0;
    this.launches = this.pulses = this.checks = 0;
    this.stats.live = this.stats.films = this.stats.strands = 0;
    this.stats.launched = this.stats.redirected = this.stats.drops = this.stats.booked = this.stats.probes = 0;
  }
}
