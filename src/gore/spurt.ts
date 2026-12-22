/**
 * Arterial spurts: the Kiln's hose (fx/layers/hose.ts, commit a7789c9) in blood, out of a neck or a limb's stump. Each
 * spurt fires a chain of globs that fall under gravity, drawn as one rope that bends as the body moves. It beats: a
 * strong pulse and an echo, the pause stretching and the push falling as the pressure goes, until it stops. Where a glob
 * lands it leaves blood, through the blood field's own drops.
 *
 * Pooled: `SpurtTuning.max` at once across the world, the oldest given back first.
 */
import * as THREE from 'three';
import { CG, type Ctx, type RayHit } from '../core/contracts';
import { clamp } from '../core/math';
import { BLOOD_STRIDE, bloodHoseWidth } from '../fx/layers/hose';
import type { BloodField } from './blood';

export const SpurtTuning = {
  max: 12,
  /** Globs each spurt can have in the air, and how many it fires a second. */
  globs: 30,
  rate: 34,
  /** A tumbling cut sheds a tighter curve and leaves most of its forward speed behind. */
  tumbleRate: 86,
  tumbleCarry: 0.28,
  /** Seconds a glob lives if it lands on nothing. */
  life: 0.9,
  /** Jet speed in m/s at no pressure and at full, on a strong beat. */
  slow: 1.2,
  fast: 5.2,
  gravity: 9.81,
  /** One heartbeat in seconds at the start; it stretches by this share as the pressure goes. */
  beat: 0.62,
  stretch: 0.9,
  /** Globs further apart than this are two strands. */
  gap: 0.35,
  /**
   * Rays a frame, across every spurt, along the globs' paths: wherever one meets a wall, the floor or a prop, the jet
   * stains it through the stroke joiner so a sweeping jet paints an unbroken line back to the body.
   */
  raysPerFrame: 20,
  stainEvery: 0.08,
  /** Consecutive landings within this distance (m) and time (s) merge into one stretched arterial mark. */
  joinDist: 0.5,
  joinTime: 0.2,
  /** Maximum jump (m) and pause (s) over which the next stroke still anchors to the previous endpoint on the same surface. */
  anchorDist: 1.8,
  anchorTime: 0.55,
  /** Maximum length (m) of one joined stroke before flushing and anchoring the next segment. */
  maxStrokeSpan: 0.58,
  /** Minimum seconds between flushed marks per spurt (keeps rate <= 15 marks/s). */
  markEvery: 0.072,
  /** Landings staying within this radius (m) on the floor for `lingerTime` (s) start a growing pool. */
  lingerDist: 0.15,
  lingerTime: 0.4,
  lingerPoolEvery: 1.6,
  /** Target real blood drops shed per second per full-pressure jet, and hard global cap per frame. */
  dropRate: 14,
  maxDropsPerFrame: 8,
};

const STRIDE = BLOOD_STRIDE;
/** Glob ring stride: x, y, z, vx, vy, vz, age, alive, push, last tested xyz. */
const G = 12;

class Spurt {
  alive = false;
  serial = 0;
  target: THREE.Object3D | null = null;
  owner: THREE.Object3D | null = null;
  readonly offset = new THREE.Vector3();
  readonly axis = new THREE.Vector3();
  /** A lean of its own, so a neck does not jet straight up and fall back down its own column. */
  readonly lean = new THREE.Vector3();
  started = 0;
  ends = 0;
  power = 1;
  bore = 1;
  tumbling = false;
  readonly lastDir = new THREE.Vector3();
  acc = 0;
  /** Glob ring: x y z vx vy vz age alive push. */
  readonly globs = new Float32Array(SpurtTuning.globs * G);
  head = 0;
  nextCheck = 0;
  fired = 0;
  floor = -1e4;
  nextGround = 0;
  emitting = false;
  readonly nozzle = new THREE.Vector3();
  readonly lastNozzle = new THREE.Vector3();
  hasLast = false;
  phase = 0;
  mistInit = false;
  dropAcc = 0;
  dropPick = 0;
  // Pending joined stain stroke state (zero allocations).
  sHas = false;
  sCount = 0;
  sAx = 0;
  sAy = 0;
  sAz = 0;
  sBx = 0;
  sBy = 0;
  sBz = 0;
  sNx = 0;
  sNy = 1;
  sNz = 0;
  sVx = 0;
  sVy = 0;
  sVz = 0;
  sWidth = 0;
  sHow: 'arc' | 'trail' = 'arc';
  sStartTime = -1;
  sEndTime = -1;
  lastMarkAt = -1;
  // Continuity anchor from the last flushed stroke endpoint so sweeping lines never leave gaps.
  aHas = false;
  aX = 0;
  aY = 0;
  aZ = 0;
  aNx = 0;
  aNy = 1;
  aNz = 0;
  aTime = -1;
  // Floor linger tracker for growing pool trigger.
  lHas = false;
  lX = 0;
  lY = 0;
  lZ = 0;
  lSince = 0;
  lNextPool = 0;

  resetStainState(): void {
    this.sHas = false;
    this.sCount = 0;
    this.sStartTime = -1;
    this.sEndTime = -1;
    this.lastMarkAt = -1;
    this.aHas = false;
    this.aTime = -1;
    this.lHas = false;
    this.lSince = 0;
    this.lNextPool = 0;
  }
}

const _a = new THREE.Vector3();
const _d = new THREE.Vector3();
const _o = new THREE.Vector3();
const _r = new THREE.Vector3();
const _vel = new THREE.Vector3();
const _strokeVel = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _down = new THREE.Vector3(0, -1, 0);
const _up = new THREE.Vector3(0, 1, 0);
const _land = new THREE.Vector3();
const _strokeA = new THREE.Vector3();
const _strokeB = new THREE.Vector3();
const _strokeN = new THREE.Vector3();
const _dropPos = new THREE.Vector3();
const _dropVel = new THREE.Vector3();
const _hit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };

/** How hard the heart is pushing at `phase` (0..1) of a beat: a strong pulse, then a smaller echo. */
export function heartbeat(phase: number): number {
  return 0.55 + 0.45 * Math.exp(-phase * 6) + 0.2 * Math.exp(-Math.abs(phase - 0.32) * 18);
}

export class SpurtField {
  private readonly spurts: Spurt[] = Array.from({ length: SpurtTuning.max }, () => new Spurt());
  private serial = 0;
  private readonly chain: Float32Array;
  private drawn = false;
  private firstSpurt = 0;
  private putCount = 0;
  private putFirst = true;
  private putHasDir = false;
  private putLx = 0;
  private putLy = 0;
  private putLz = 0;
  private putPdx = 0;
  private putPdy = 0;
  private putPdz = 0;
  /** Stains laid so far, for checks. */
  stains = 0;
  /** Real blood drops shed from tearing/dripping jets, for checks. */
  shedDrops = 0;
  /** Wound mist puffs emitted on strong beats, for checks. */
  mists = 0;
  /** Growing floor pools started by lingering jets, for checks. */
  poolsStarted = 0;
  /** Frame drop budget tracker shared across all spurts. */
  private frameDrops = 0;

  /**
   * `tail` and `tail2` are more rope for the same layer, drawn after the spurts' own: the ribbons flying pieces trail
   * (`trail.ts`) and the hanging beads / thin streams pouring off bodies (`pour.ts`). Each says how many chain points it
   * may add, and appends them into the shared `BLOOD_HOSE` draw call.
   */
  constructor(
    private readonly ctx: Ctx, private readonly blood: BloodField,
    private readonly tail: { readonly points: number; append(chain: Float32Array, count: number): number } | null = null,
    private readonly tail2: { readonly points: number; append(chain: Float32Array, count: number): number } | null = null,
  ) {
    this.chain = new Float32Array((SpurtTuning.max * (SpurtTuning.globs + 1) + (tail?.points ?? 0) + (tail2?.points ?? 0)) * STRIDE);
  }

  /**
   * A spurt out of `target` at `offset`, along `axis` (both in its frame), for `seconds`. `owner` is the body's root: when
   * it leaves the scene the spurt stops. `power` scales the push: 1 a limb, more for a neck. Returns a handle id for
   * damping (hand clutching a wound) or stopping (dressed/cauterised).
   */
  start(
    target: THREE.Object3D, offset: THREE.Vector3, axis: THREE.Vector3, owner: THREE.Object3D,
    seconds: number, power = 1, leanScale = 0.8, bore = 1, motion?: 'tumble',
  ): number {
    let s = this.spurts.find(o => !o.alive);
    if (!s) {
      s = this.spurts[0]!;
      for (const o of this.spurts) if (o.serial < s.serial) s = o;
      if (s.sHas) this.flushStroke(s, this.ctx.time.elapsed, true);
    }
    s.alive = true;
    s.emitting = true;
    s.serial = ++this.serial;
    s.target = target;
    s.owner = owner;
    s.offset.copy(offset);
    s.axis.copy(axis).normalize();
    s.lean.set(Math.sin(s.serial * 2.4), 0, Math.cos(s.serial * 2.4)).multiplyScalar(leanScale);
    s.started = this.ctx.time.elapsed;
    s.ends = s.started + seconds;
    s.power = power;
    s.bore = bore;
    s.tumbling = motion === 'tumble';
    // Lead the first pulse immediately. Subsequent samples keep a fixed spacing in time.
    s.acc = 1;
    s.head = s.nextCheck = 0;
    s.fired = 0;
    s.nextGround = 0;
    s.floor = -1e4;
    s.hasLast = false;
    s.phase = 0;
    s.mistInit = false;
    s.dropAcc = 0;
    s.dropPick = 0;
    s.resetStainState();
    for (let i = 0; i < SpurtTuning.globs; i++) s.globs[i * G + 7] = 0;
    return s.serial;
  }

  /** Updates jet pressure of a running spurt by handle (e.g. clutching hand cuts carotid jet in half). */
  setPower(id: number, power: number): void {
    if (id <= 0) return;
    for (const s of this.spurts) {
      if (s.alive && s.serial === id) {
        s.power = Math.max(0.05, power);
        return;
      }
    }
  }

  /**
   * A heartbeat now on a running spurt: its beat starts over (the strong pulse comes this frame) at this push. A caller that
   * keeps its own heart (the katana disarm's throat, gore/katana.ts) pumps the rope in step with its squirts this way.
   */
  pulse(id: number, power: number): void {
    if (id <= 0) return;
    for (const s of this.spurts) {
      if (s.alive && s.serial === id) {
        s.phase = 0;
        s.power = Math.max(0.05, power);
        return;
      }
    }
  }

  /** Stops emission on a running spurt by handle (dressed/cauterised); globs already airborne finish falling. */
  stop(id: number): void {
    if (id <= 0) return;
    for (const s of this.spurts) {
      if (s.alive && s.serial === id) {
        s.ends = Math.min(s.ends, this.ctx.time.elapsed);
        s.emitting = false;
        return;
      }
    }
  }

  /** Keep the current pulse and airborne chain through a cut mesh's handoff
   * to a skinned ragdoll. Its inverse bind maps mesh space into this bone. */
  reanchor(id: number, target: THREE.Object3D, owner: THREE.Object3D, inverseBind: THREE.Matrix4): void {
    for (const s of this.spurts) {
      if (!s.alive || !s.emitting || s.serial !== id) continue;
      s.offset.applyMatrix4(inverseBind);
      s.axis.transformDirection(inverseBind);
      s.target = target;
      s.owner = owner;
      return;
    }
  }

  /** Stops every spurt pumping out of `target` (the Y-split takes the neck a stab was pumping from). */
  stopOn(target: THREE.Object3D): void {
    for (const s of this.spurts) if (s.alive && s.target === target) this.stop(s.serial);
  }

  /** Detach from a recycled body immediately. A wave sweep also discards its airborne stains. */
  forget(owner: THREE.Object3D, sweep = false): void {
    for (const s of this.spurts) {
      if (!s.alive || s.owner !== owner) continue;
      s.target = s.owner = null;
      s.emitting = false;
      if (sweep) {
        s.alive = false;
        s.resetStainState();
      }
    }
  }

  /** Caps remaining pumping time on a spurt (e.g. heart stops on death, pressure fades quickly). */
  clampRemaining(id: number, maxSeconds: number, powerScale = 0.7): void {
    if (id <= 0) return;
    const limit = this.ctx.time.elapsed + maxSeconds;
    for (const s of this.spurts) {
      if (s.alive && s.serial === id) {
        if (s.ends > limit) s.ends = limit;
        s.power = Math.max(0.15, s.power * powerScale);
        return;
      }
    }
  }

  private warming = 0;

  /** Draws the blood rope once, out of sight, so its program is compiled at load. */
  warm(): void {
    this.warming = 2;
  }

  /** Spurts still pumping. */
  get pumping(): number {
    let n = 0;
    for (const s of this.spurts) if (s.alive && s.emitting) n++;
    return n;
  }

  /** Spurts with anything still in the air. */
  get live(): number {
    let n = 0;
    for (const s of this.spurts) if (s.alive) n++;
    return n;
  }

  private tryShedDrop(
    s: Spurt,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    size: number,
  ): boolean {
    if (s.dropAcc < 1 || this.frameDrops >= SpurtTuning.maxDropsPerFrame) return false;
    s.dropAcc -= 1;
    this.frameDrops++;
    this.shedDrops++;
    _dropPos.set(x, y, z);
    _dropVel.set(vx, vy, vz);
    this.ctx.fx.bloodJetDrop?.(_dropPos, _dropVel, size, s.floor > -1e3 ? s.floor : undefined);
    return true;
  }

  private flushStroke(s: Spurt, now: number, force = false): boolean {
    if (!s.sHas) return false;
    if (!force && s.lastMarkAt >= 0 && now - s.lastMarkAt < SpurtTuning.markEvery) return false;
    _strokeA.set(s.sAx, s.sAy, s.sAz);
    _strokeB.set(s.sBx, s.sBy, s.sBz);
    _strokeN.set(s.sNx, s.sNy, s.sNz);
    _strokeVel.set(s.sVx, s.sVy, s.sVz);
    this.blood.bleedStroke(_strokeA, _strokeB, _strokeN, s.sWidth, _strokeVel, s.sHow);
    this.stains++;
    s.lastMarkAt = now;
    s.aHas = true;
    s.aX = s.sBx;
    s.aY = s.sBy;
    s.aZ = s.sBz;
    s.aNx = s.sNx;
    s.aNy = s.sNy;
    s.aNz = s.sNz;
    s.aTime = s.sEndTime;
    s.sHas = false;
    s.sCount = 0;
    return true;
  }

  private recordLanding(
    s: Spurt,
    point: THREE.Vector3,
    normal: THREE.Vector3,
    vel: THREE.Vector3,
    pressure: number,
    now: number,
  ): void {
    const t = SpurtTuning;
    const drive = clamp(pressure * s.power, 0.12, 1.5);
    const width = 0.28 + 0.28 * Math.sqrt(drive);
    const how: 'arc' = 'arc';

    // Linger pool check on floors: staying within 15 cm for > 0.4 s starts a growing pool.
    if (normal.y > 0.6) {
      if (s.lHas && Math.hypot(point.x - s.lX, point.y - s.lY, point.z - s.lZ) <= t.lingerDist) {
        if (now - s.lSince >= t.lingerTime && now >= s.lNextPool) {
          this.blood.pool(point, 0.48 + 0.42 * drive, 2.8);
          this.poolsStarted++;
          s.lNextPool = now + t.lingerPoolEvery;
        }
      } else {
        s.lHas = true;
        s.lX = point.x;
        s.lY = point.y;
        s.lZ = point.z;
        s.lSince = now;
      }
    } else {
      s.lHas = false;
    }

    // Stroke joiner: consecutive landings within <= 0.5 m and <= 0.2 s on the same surface merge into one mark.
    if (s.sHas) {
      const samePlane = s.sNx * normal.x + s.sNy * normal.y + s.sNz * normal.z > 0.94
        && Math.abs((point.x - s.sAx) * s.sNx + (point.y - s.sAy) * s.sNy + (point.z - s.sAz) * s.sNz) < 0.035;
      const distEnd = Math.hypot(point.x - s.sBx, point.y - s.sBy, point.z - s.sBz);
      const dtEnd = now - s.sEndTime;
      const distStart = Math.hypot(point.x - s.sAx, point.y - s.sAy, point.z - s.sAz);
      const canMerge = samePlane && distEnd <= t.joinDist + 1e-4 && dtEnd <= t.joinTime + 1e-4;
      if (canMerge && distStart <= t.maxStrokeSpan) {
        s.sBx = point.x;
        s.sBy = point.y;
        s.sBz = point.z;
        s.sVx = vel.x;
        s.sVy = vel.y;
        s.sVz = vel.z;
        s.sWidth = Math.max(s.sWidth, width);
        s.sHow = how;
        s.sEndTime = now;
        s.sCount++;
        if (distStart >= 0.35) this.flushStroke(s, now, false);
        return;
      }
      // Cannot extend further cleanly: try to flush pending stroke if rate cap allows.
      if (this.flushStroke(s, now, false)) {
        // Flushed! Fall through to seed the new stroke anchored to the flushed endpoint.
      } else if (canMerge && distStart <= 1.15) {
        // Rate-limited while sweeping along the same surface: keep stretching so nothing drops.
        s.sBx = point.x;
        s.sBy = point.y;
        s.sBz = point.z;
        s.sVx = vel.x;
        s.sVy = vel.y;
        s.sVz = vel.z;
        s.sWidth = Math.max(s.sWidth, width);
        s.sEndTime = now;
        s.sCount++;
        return;
      } else {
        // Never bridge a floor and wall, two stair treads, or a jump across the room.
        // Keep the latest contact pending until the next mark is due.
        s.sHas = false;
      }
    }

    // Start a new pending stroke, anchored seamlessly to the previous flushed endpoint on the same surface.
    const anchorOk = s.aHas
      && s.aNx * normal.x + s.aNy * normal.y + s.aNz * normal.z > 0.94
      && Math.abs((point.x - s.aX) * s.aNx + (point.y - s.aY) * s.aNy + (point.z - s.aZ) * s.aNz) < 0.035
      && now - s.aTime <= t.anchorTime + 1e-4
      && Math.hypot(point.x - s.aX, point.y - s.aY, point.z - s.aZ) <= t.anchorDist + 1e-4;
    s.sHas = true;
    s.sCount = anchorOk ? 2 : 1;
    s.sAx = anchorOk ? s.aX : point.x;
    s.sAy = anchorOk ? s.aY : point.y;
    s.sAz = anchorOk ? s.aZ : point.z;
    s.sBx = point.x;
    s.sBy = point.y;
    s.sBz = point.z;
    s.sNx = normal.x;
    s.sNy = normal.y;
    s.sNz = normal.z;
    s.sVx = vel.x;
    s.sVy = vel.y;
    s.sVz = vel.z;
    s.sWidth = width;
    s.sHow = how;
    s.sStartTime = now;
    s.sEndTime = now;
    if (anchorOk) {
      const span = Math.hypot(s.sBx - s.sAx, s.sBy - s.sAy, s.sBz - s.sAz);
      if (span >= 0.35) this.flushStroke(s, now, false);
    }
  }

  private putPoint(x: number, y: number, z: number, age: number, serial: number, push: number, bore: number): boolean {
    const c = this.chain;
    const o = this.putCount * STRIDE;
    let split = false;
    if (!this.putFirst) {
      const dx = x - this.putLx, dy = y - this.putLy, dz = z - this.putLz;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > SpurtTuning.gap) {
        split = true;
      } else if (this.putHasDir && dist > 1e-4) {
        // A fresh systolic pulse overtaking the slower diastolic tail folds the ribbon backward: split into clean arcs.
        const inv = 1 / dist;
        if (this.putPdx * dx * inv + this.putPdy * dy * inv + this.putPdz * dz * inv < 0.1) split = true;
      }
      if (!split && dist > 1e-4) {
        this.putPdx = dx / dist;
        this.putPdy = dy / dist;
        this.putPdz = dz / dist;
        this.putHasDir = true;
      } else if (split) {
        this.putHasDir = false;
      }
    }
    c[o] = x;
    c[o + 1] = y;
    c[o + 2] = z;
    c[o + 3] = age;
    c[o + 4] = serial * 0.35;
    c[o + 5] = this.putFirst || split ? 1 : 0;
    // The hose accepts a negative physical diameter. Give a severed aorta
    // more volume without speeding the pulse until the strand tears apart.
    c[o + 6] = bore === 1 ? push : -bloodHoseWidth(age, push) * bore;
    this.putLx = x;
    this.putLy = y;
    this.putLz = z;
    this.putFirst = false;
    this.putCount++;
    return split;
  }

  update(dt: number): void {
    const now = this.ctx.time.elapsed;
    const t = SpurtTuning;
    this.putCount = 0;
    this.frameDrops = 0;
    const c = this.chain;
    let rays = t.raysPerFrame;
    let activeLeft = 0;
    for (const s of this.spurts) if (s.alive) activeLeft++;
    const camPos = (this.ctx.render?.camera as { position?: THREE.Vector3 } | undefined)?.position;
    const hasCam = camPos !== undefined;
    const camX = hasCam ? camPos.x : 0;
    const camY = hasCam ? camPos.y : 0;
    const camZ = hasCam ? camPos.z : 0;
    const maxRayDistSq = 75 * 75;
    // Each frame a different spurt asks first, so the ray budget is shared out over them.
    this.firstSpurt = (this.firstSpurt + 1) % this.spurts.length;
    for (let si = 0; si < this.spurts.length; si++) {
      const s = this.spurts[(si + this.firstSpurt) % this.spurts.length]!;
      if (!s.alive) continue;
      let spurtRays = activeLeft > 0 ? Math.ceil(rays / activeLeft) : 0;
      activeLeft--;
      const gone = s.owner !== null && s.owner.parent === null;
      const life = clamp((now - s.started) / Math.max(1e-3, s.ends - s.started));
      const pressure = (1 - life) ** 1.3;
      const caliber = 0.30 + 0.70 * Math.pow(1 - life, 0.65);
      s.emitting = !gone && now < s.ends && s.target !== null;
      let curPush = 0.44 * s.power * caliber;
      let beatStart = false;
      if (s.emitting) {
        s.target!.updateWorldMatrix(true, false);
        s.nozzle.copy(s.offset).applyMatrix4(s.target!.matrixWorld);
        s.target!.matrixWorld.decompose(_o, _q, _r);
        // The cut end whips about: two slow sways out of step, so the jet never holds still.
        const k = now - s.started;
        _d.copy(s.axis).applyQuaternion(_q).add(s.lean);
        _d.x += Math.sin(k * 7.3 + s.serial) * 0.18;
        _d.y += Math.sin(k * 5.1 + s.serial * 2) * 0.14;
        _d.z += Math.cos(k * 6.2 + s.serial) * 0.18;
        _d.normalize();
        // The body's own motion goes into every glob, so a jet from a falling man falls with him.
        _a.set(0, 0, 0);
        if (s.hasLast && dt > 0) _a.subVectors(s.nozzle, s.lastNozzle).divideScalar(dt).clampLength(0, s.tumbling ? 14 : 6);
        if (!s.hasLast) s.lastDir.copy(_d);
        s.lastNozzle.copy(s.nozzle);
        s.hasLast = true;
        const period = t.beat * (1 + life * t.stretch);
        const prevPhase = s.phase;
        if (dt > 0) s.phase = (s.phase + dt / period) % 1;
        beatStart = !s.mistInit || s.phase < prevPhase;
        const beat = heartbeat(s.phase);
        const beatPush = 0.44 + 0.56 * clamp((beat - 0.55) / 0.45, 0, 1);
        curPush = beatPush * s.power * caliber;
        // A rotating cut can turn almost a quarter turn in one slow frame. Sample its sweep more
        // densely in the same ring, and let the moving head outrun the blood it sheds.
        const rate = s.tumbling ? t.tumbleRate : t.rate;
        const inherit = s.tumbling ? t.tumbleCarry : 1;
        s.acc = Math.min(t.globs, s.acc + dt * rate);
        while (dt > 0 && s.acc >= 1) {
          s.acc -= 1;
          const g = s.head * G;
          s.head = (s.head + 1) % t.globs;
          // Spawn at the instant this glob left the moving cut. A long frame may contain
          // multiple births: give each its own phase and partial first integration step.
          const age = Math.min(dt, s.acc / rate);
          const pulse = heartbeat((s.phase + 1 - age / period) % 1);
          const speed = (t.slow + (t.fast - t.slow) * pressure) * pulse * s.power;
          s.globs[g] = s.globs[g + 9] = s.nozzle.x - _a.x * age;
          s.globs[g + 1] = s.globs[g + 10] = s.nozzle.y - _a.y * age;
          s.globs[g + 2] = s.globs[g + 11] = s.nozzle.z - _a.z * age;
          const dir = s.tumbling ? _r.lerpVectors(_d, s.lastDir, age / dt).normalize() : _d;
          s.globs[g + 3] = dir.x * speed + _a.x * inherit;
          s.globs[g + 4] = dir.y * speed + _a.y * inherit;
          s.globs[g + 5] = dir.z * speed + _a.z * inherit;
          s.globs[g + 6] = age - dt;
          s.globs[g + 7] = 1;
          s.globs[g + 8] = (0.44 + 0.56 * clamp((pulse - 0.55) / 0.45)) * s.power * caliber;
          s.fired++;
        }
        if (s.tumbling) s.lastDir.copy(_d);
      }
      const refPt = s.emitting ? s.nozzle : s.lastNozzle;
      const farSpurt = hasCam
        && ((refPt.x - camX) ** 2 + (refPt.y - camY) ** 2 + (refPt.z - camZ) ** 2 > maxRayDistSq);
      if (farSpurt) spurtRays = 0;
      if (dt > 0 && s.emitting && beatStart) {
        s.mistInit = true;
        if (!farSpurt && pressure > 0.12) {
          this.ctx.fx.bloodJetMist?.(s.nozzle, _d, clamp(pressure * s.power, 0.2, 1.3));
          this.mists++;
        }
      }
      if (now >= s.nextGround && !farSpurt && spurtRays > 0) {
        rays--;
        spurtRays--;
        s.nextGround = now + 0.3;
        _a.copy(refPt);
        _a.y += 0.3;
        s.floor = this.ctx.physics.raycastInto(_a, _down, 4, CG.World, _hit) ? _hit.point.y : -1e4;
      }
      if (!farSpurt && dt > 0) {
        const dropDrive = s.emitting ? clamp(pressure * Math.min(s.power, 1.35), 0.15, 1.25) : 0.3;
        s.dropAcc = Math.min(s.dropAcc + dt * t.dropRate * dropDrive, 4);
      }
      // Rotate through the ring. Sweep from the last tested position so a missed turn
      // in a crowd never leaves a hole in the path through a thin wall.
      let any = false;
      const first = s.nextCheck;
      for (let k = 0; k < t.globs; k++) {
        const i = (first + k) % t.globs;
        const g = i * G;
        if (s.globs[g + 7] === 0) continue;
        _o.set(s.globs[g]!, s.globs[g + 1]!, s.globs[g + 2]!);
        const step = Math.max(0, dt + Math.min(0, s.globs[g + 6]!));
        s.globs[g] = _o.x + s.globs[g + 3]! * step;
        s.globs[g + 1] = _o.y + (s.globs[g + 4]! - 0.5 * t.gravity * step) * step;
        s.globs[g + 2] = _o.z + s.globs[g + 5]! * step;
        s.globs[g + 4] = s.globs[g + 4]! - t.gravity * step;
        s.globs[g + 6] = Math.max(0, s.globs[g + 6]! + dt);
        if (spurtRays > 0 && rays > 0) {
          _a.set(s.globs[g + 9]!, s.globs[g + 10]!, s.globs[g + 11]!);
          _r.set(s.globs[g]! - _a.x, s.globs[g + 1]! - _a.y, s.globs[g + 2]! - _a.z);
          const len = _r.length();
          if (len >= 0.075 || (len > 1e-4 && s.globs[g + 1]! <= s.floor)) {
            rays--;
            spurtRays--;
            s.nextCheck = (i + 1) % t.globs;
            s.globs[g + 9] = s.globs[g]!;
            s.globs[g + 10] = s.globs[g + 1]!;
            s.globs[g + 11] = s.globs[g + 2]!;
            if (this.ctx.physics.raycastInto(_a, _r.multiplyScalar(1 / len), len, CG.World, _hit)) {
              s.globs[g + 7] = 0;
              _vel.set(s.globs[g + 3]!, s.globs[g + 4]!, s.globs[g + 5]!);
              this.recordLanding(s, _hit.point, _hit.normal, _vel, pressure, now);
              continue;
            }
          }
        }
        if (s.globs[g + 1]! <= s.floor) {
          s.globs[g + 7] = 0;
          const prevY = _o.y;
          const curY = s.globs[g + 1]!;
          const frac = prevY > s.floor && prevY > curY ? clamp((prevY - s.floor) / (prevY - curY), 0, 1) : 1;
          _land.set(
            _o.x + (s.globs[g]! - _o.x) * frac,
            s.floor,
            _o.z + (s.globs[g + 2]! - _o.z) * frac,
          );
          _vel.set(s.globs[g + 3]!, s.globs[g + 4]!, s.globs[g + 5]!);
          this.recordLanding(s, _land, _up, _vel, pressure, now);
          continue;
        }
        if (s.globs[g + 6]! > t.life) {
          s.globs[g + 7] = 0;
          if (!farSpurt) {
            // Aged far tip tears apart into real flying drops.
            const seed = s.serial * 13.7 + i * 3.1 + s.fired * 0.7;
            this.tryShedDrop(
              s,
              s.globs[g]!,
              s.globs[g + 1]!,
              s.globs[g + 2]!,
              s.globs[g + 3]! * 0.85 + Math.sin(seed) * 0.45,
              s.globs[g + 4]! * 0.85 + Math.cos(seed * 1.3) * 0.25,
              s.globs[g + 5]! * 0.85 + Math.cos(seed) * 0.45,
              0.75 + 0.45 * clamp(s.globs[g + 8]!, 0.2, 1.2),
            );
          }
          continue;
        }
        any = true;
      }
      // Flush pending stain stroke when idle for joinTime, or when a multi-hit segment is ready for its next tick.
      if (s.sHas) {
        const idleFlush = now - s.sEndTime >= t.joinTime;
        const span = Math.hypot(s.sBx - s.sAx, s.sBy - s.sAy, s.sBz - s.sAz);
        const sweepReady = s.sCount >= 2 && span >= 0.16 && (s.lastMarkAt < 0 || now - s.lastMarkAt >= t.markEvery);
        const holdReady = s.sCount >= 2 && now - s.sStartTime >= 0.18;
        if (idleFlush || sweepReady || holdReady || (!any && !s.emitting)) {
          this.flushStroke(s, now, !any && !s.emitting);
        }
      }
      if (!any && !s.emitting) {
        s.alive = false;
        s.target = null;
        s.owner = null;
        continue;
      }
      // The chain, newest first: the nozzle, then each glob in the order it left.
      this.putFirst = true;
      this.putHasDir = false;
      this.putLx = 0;
      this.putLy = 0;
      this.putLz = 0;
      this.putPdx = 0;
      this.putPdy = 0;
      this.putPdz = 0;
      let activeGlobs = 0;
      if (s.emitting) this.putPoint(s.nozzle.x, s.nozzle.y, s.nozzle.z, 0, s.fired, curPush, s.bore);
      for (let k = 1; k <= t.globs; k++) {
        const i = (s.head - k + t.globs) % t.globs;
        const g = i * G;
        if (s.globs[g + 7] === 0) {
          // A glob gone in the middle of the chain is a break in it.
          this.putFirst = true;
          this.putHasDir = false;
          continue;
        }
        activeGlobs++;
        const split = this.putPoint(
          s.globs[g]!,
          s.globs[g + 1]!,
          s.globs[g + 2]!,
          s.globs[g + 6]!,
          s.fired - k,
          s.globs[g + 8]!, s.bore,
        );
        if (split && !farSpurt && s.dropAcc >= 1) {
          // Where the rope tears between pulses, shed a real flying blood drop.
          const seed = s.serial * 7.1 + k * 2.3 + s.fired * 0.5;
          this.tryShedDrop(
            s,
            s.globs[g]!,
            s.globs[g + 1]!,
            s.globs[g + 2]!,
            s.globs[g + 3]! * 0.8 + Math.sin(seed) * 0.48,
            s.globs[g + 4]! * 0.78 - 0.2,
            s.globs[g + 5]! * 0.8 + Math.cos(seed) * 0.48,
            0.72 + 0.45 * clamp(s.globs[g + 8]!, 0.2, 1.2),
          );
        }
      }
      // Slow underside dribble off the arching rope toward the end of each beat (or when drop budget is full).
      if (!farSpurt && activeGlobs >= 3 && s.dropAcc >= 1 && (s.phase > 0.42 || !s.emitting || s.dropAcc >= 2.2)) {
        const targetRank = Math.max(2, Math.floor(activeGlobs * (0.35 + ((s.dropPick++ * 0.29) % 0.55))));
        let seen = 0;
        for (let k = 1; k <= t.globs; k++) {
          const i = (s.head - k + t.globs) % t.globs;
          const g = i * G;
          if (s.globs[g + 7] === 0) continue;
          if (++seen >= targetRank) {
            const seed = s.serial * 11.3 + s.dropPick * 4.7;
            this.tryShedDrop(
              s,
              s.globs[g]! + Math.sin(seed) * 0.018,
              s.globs[g + 1]! - 0.024,
              s.globs[g + 2]! + Math.cos(seed) * 0.018,
              s.globs[g + 3]! * 0.65 + Math.sin(seed * 1.7) * 0.28,
              Math.min(s.globs[g + 4]! * 0.45, 0) - 0.55,
              s.globs[g + 5]! * 0.65 + Math.cos(seed * 1.7) * 0.28,
              0.72 + 0.42 * clamp(s.globs[g + 8]!, 0.2, 1.2),
            );
            break;
          }
        }
      }
    }
    let count = this.putCount;
    // Preserve the fine wound streams before long-distance trails can fill the shared mesh.
    if (this.tail2) count = this.tail2.append(c, count);
    if (this.tail) count = this.tail.append(c, count);
    if (this.warming > 0 && count === 0) {
      // A short rope far under the world, for a frame or two: the layer's program compiles now, not on the first neck
      // opened or the first body burst in a fight.
      this.warming--;
      for (let i = 0; i < 3; i++) {
        c[i * STRIDE] = i * 0.1;
        c[i * STRIDE + 1] = -500 - i * 0.2;
        c[i * STRIDE + 2] = 0;
        c[i * STRIDE + 3] = i * 0.1;
        c[i * STRIDE + 4] = i * 0.35;
        c[i * STRIDE + 5] = i === 0 ? 1 : 0;
        c[i * STRIDE + 6] = 1;
      }
      count = 3;
    }
    if (count > 0 || this.drawn) this.ctx.fx.bloodHose?.(c, count);
    this.drawn = count > 0;
  }

  clear(): void {
    for (const s of this.spurts) {
      s.alive = false;
      s.emitting = false;
      s.target = null;
      s.owner = null;
      s.resetStainState();
    }
    this.serial = 0;
    this.stains = 0;
    this.shedDrops = 0;
    this.mists = 0;
    this.poolsStarted = 0;
    this.warming = 0;
    this.firstSpurt = 0;
    if (this.drawn) this.ctx.fx.bloodHose?.(this.chain, 0);
    this.drawn = false;
  }
}

