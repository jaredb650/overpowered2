import * as THREE from 'three';
import { rand } from '../core/math';
import { CG, type EmitterHandle, type EmitterPreset, type RayHit } from '../core/contracts';
import type { FxCore } from './core';
import { BLOOD_TONE, SMOKE, SPARK } from './palette';
import { hot } from './layers/shared';
import { SmokeMode } from './layers/smoke';
import { crossing, type Landing } from './layers/blood';
import {
  FlurryStainBudget,
  KNEE_FLURRY_DROP_STAIN_MULT,
  KNEE_FLURRY_DROP_STAIN_RATE,
  KNEE_FLURRY_STAIN_SPACING,
} from './flurryStains';
import { burnPuff } from './recipes/misc';
import { STAIN_SCALE } from './stains';

/** Hard cap. Attaching past it recycles the oldest emitter. */
const CAP = 64;

/** Metres between airborne blood-trail beats on 150 m/s Knee Flurry pieces (2–3 beats/frame at 60 Hz, <= 1.5 m gap). */
export const FLURRY_TRAIL_SPACING = 0.85;
/** Max airborne blood-trail beats per frame per flurry piece (+1 over the 60 Hz 3-beat budget so 33 ms frames stay <= 1.5 m). */
export const FLURRY_TRAIL_MAX_BEATS = 4;

/** Seconds between trail beats, from the first game. */
const TRAIL_STEP = 0.06;
/** Supersonic 105 mm shell beats: rapid tunnel of Mach vapor rings every ~4.5 m at 190 m/s. */
const HOWITZER_STEP = 0.024;
const HOWITZER_WAKE_STEP = 0.02;

const HELLFIRE_GAS = hot(0xff6600, 2.2);
const HELLFIRE_GAS_2 = hot(0xffaa00, 2.4);
const EXHAUST = hot(0xff9030, 5);
const HOWITZER_FLASH = hot(0xffe8b0, 5.5);

interface Slot {
  preset: EmitterPreset;
  target: THREE.Object3D | null;
  hasOffset: boolean;
  offset: THREE.Vector3;
  hasDir: boolean;
  dir: THREE.Vector3;
  last: THREE.Vector3;
  /** 0 = runs until stopped. */
  duration: number;
  age: number;
  acc: number;
  acc2: number;
  beat: number;
  /** Floor height sampled on the last heartbeat. */
  floor: number;
  /** Accumulated travel distance (m) for Knee Flurry path-streak floor stains (`KNEE_FLURRY_STAIN_SPACING`). */
  pathDist: number;
  /** Shared per-flurry stain budget captured at attach time for `flurryBloodTrail`. */
  flurryBudget: FlurryStainBudget | null;
  /** Unique emitter id inside `flurryBudget` for per-lane fairness. */
  emitterId: number;
  primed: boolean;
  /** False for a free-standing Object3D, which is allowed to have no parent. */
  parented: boolean;
  generation: number;
  live: boolean;
}

class Handle implements EmitterHandle {
  constructor(private readonly slot: Slot, private readonly generation: number) {}

  stop(): void {
    if (this.alive) {
      this.slot.live = false;
      this.slot.target = null;
      this.slot.flurryBudget = null;
    }
  }

  get alive(): boolean {
    return this.slot.live && this.slot.generation === this.generation;
  }
}

const _p = new THREE.Vector3();
const _prev = new THREE.Vector3();
const _vel = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _pt = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _wallDir = new THREE.Vector3();
const _wallHit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };
const _pathLanding: Landing = { time: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, nx: 0, ny: 1, nz: 0 };

function isAttachedToScene(obj: THREE.Object3D, scene?: THREE.Object3D | null): boolean {
  let r: THREE.Object3D = obj;
  while (r.parent) r = r.parent;
  return r === scene || !!(r as THREE.Scene).isScene;
}

function ensureWorldMatrix(obj: THREE.Object3D, updated: Set<THREE.Object3D>): void {
  if (updated.has(obj)) return;
  if (obj.parent) ensureWorldMatrix(obj.parent, updated);
  obj.updateWorldMatrix(false, false);
  updated.add(obj);
}

function updateChainWorldMatrix(obj: THREE.Object3D): void {
  if (obj.parent) updateChainWorldMatrix(obj.parent);
  obj.updateWorldMatrix(false, false);
}

export class EmitterPool {
  private readonly slots: Slot[] = [];
  private readonly updatedMatrices = new Set<THREE.Object3D>();
  private cursor = 0;

  constructor(private readonly core: FxCore) {
    for (let i = 0; i < CAP; i++) {
      this.slots.push({
        preset: 'smokeTrail', target: null, hasOffset: false,
        offset: new THREE.Vector3(), hasDir: false, dir: new THREE.Vector3(),
        last: new THREE.Vector3(), duration: 0, age: 0, acc: 0, acc2: 0,
        beat: 0, floor: -1e6, pathDist: 0, flurryBudget: null, emitterId: 0,
        primed: false, parented: false, generation: 0, live: false,
      });
    }
  }

  attach(target: THREE.Object3D, preset: EmitterPreset, offset?: THREE.Vector3, seconds?: number, dir?: THREE.Vector3): EmitterHandle {
    let slot: Slot | undefined;
    for (let i = 0; i < CAP; i++) {
      const s = this.slots[(this.cursor + i) % CAP]!;
      if (!s.live) {
        slot = s;
        break;
      }
    }
    if (!slot) {
      slot = this.slots[this.cursor]!;
      this.cursor = (this.cursor + 1) % CAP;
    }
    slot.generation++;
    slot.live = true;
    slot.preset = preset;
    slot.target = target;
    slot.hasOffset = !!offset;
    if (offset) slot.offset.copy(offset);
    slot.hasDir = !!dir && dir.lengthSq() > 1e-8;
    if (slot.hasDir && dir) slot.dir.copy(dir).normalize();
    slot.duration = seconds ?? 0;
    slot.age = 0;
    slot.acc = preset === 'flurryBloodTrail' ? FLURRY_TRAIL_SPACING * 0.5 : TRAIL_STEP;
    slot.acc2 = 0;
    slot.beat = 0;
    slot.pathDist = preset === 'flurryBloodTrail' ? rand(0, KNEE_FLURRY_STAIN_SPACING) : 0;
    slot.flurryBudget = preset === 'flurryBloodTrail' ? this.core.flurryStains : null;
    slot.emitterId = slot.flurryBudget ? slot.flurryBudget.registerEmitter() : 0;
    if (preset === 'flurryBloodTrail') {
      // Prime release world position immediately so the very first 150 m/s physics step (2.5 m)
      // emits continuous blood beats from the release point with zero initial blind gap.
      updateChainWorldMatrix(target);
      if (slot.hasOffset) target.localToWorld(slot.last.copy(slot.offset));
      else target.getWorldPosition(slot.last);
      slot.primed = true;
    } else {
      slot.primed = false;
    }
    slot.parented = target.parent !== null && isAttachedToScene(target, this.core.ctx.render?.scene);
    return new Handle(slot, slot.generation);
  }

  update(): void {
    const { dt, realDt, paused } = this.core.ctx.time;
    if (paused) return;
    const scene = this.core.ctx.render?.scene;
    const updated = this.updatedMatrices;
    updated.clear();
    for (let i = 0; i < CAP; i++) {
      const s = this.slots[i]!;
      if (!s.live) continue;
      if (!s.target || (s.parented && !isAttachedToScene(s.target, scene))) {
        // A despawned target (or detached root ancestor) stops its emitter, so nobody needs to remember to.
        s.live = false;
        s.target = null;
        continue;
      }
      s.age += dt;
      if (s.duration > 0 && s.age >= s.duration) {
        s.live = false;
        s.target = null;
        continue;
      }
      ensureWorldMatrix(s.target, updated);
      if (s.hasOffset) _p.copy(s.offset).applyMatrix4(s.target.matrixWorld);
      else _p.setFromMatrixPosition(s.target.matrixWorld);
      if (!s.primed) {
        s.primed = true;
        s.last.copy(_p);
      }
      _prev.copy(s.last);
      s.last.copy(_p);

      switch (s.preset) {
        case 'rocketTrail': this.rocket(s, realDt, 0.35, 1, SMOKE.trail, true); break;
        case 'smokeTrail': this.rocket(s, realDt, 0.3, 1.2, SMOKE.light, false); break;
        case 'airstrikeTrail': this.rocket(s, realDt, 1, 1.8, SMOKE.trail, true); break;
        case 'hellfireTrail': this.hellfire(s, realDt); break;
        case 'fireTrail': this.fire(s, realDt, dt); break;
        case 'sparkTrail': this.spark(s, realDt); break;
        case 'shellTrail': this.shell(s, realDt); break;
        case 'howitzerTrail': this.howitzer(s, realDt); break;
        case 'bloodTrail': this.bloodTrail(s, dt); break;
        case 'flurryBloodTrail': this.flurryBloodTrail(s, dt); break;
        case 'stumpSpray': this.stump(s, dt); break;
        case 'burning': this.burning(s, dt); break;
      }
    }
  }

  /** Trail beats run on real time on purpose: in SLOWMO the projectile crawls and the puffs pack 4x denser. */
  private rocket(s: Slot, realDt: number, size: number, life: number, color: typeof SMOKE.trail, hot_: boolean): void {
    const core = this.core;
    this.travel(realDt);
    s.acc += realDt;
    while (s.acc >= TRAIL_STEP) {
      s.acc -= TRAIL_STEP;
      this.along(s.acc, realDt, 0.3);
      core.puffs.puff(_pt.x + rand(-0.05, 0.05), _pt.y + rand(-0.05, 0.05), _pt.z + rand(-0.05, 0.05),
        rand(-0.25, 0.25), rand(0.5, 1.5), rand(-0.25, 0.25), color, 0.6, core.birth, life, size);
    }
    if (hot_) {
      s.acc2 += realDt;
      if (s.acc2 >= 0.02) {
        s.acc2 = 0;
        this.along(0, realDt, 0.18);
        core.puffs.begin(EXHAUST, 0.95, core.now, 0.05, size * 0.72, 0.12, 1, 0, 0.2, SmokeMode.Glow)
          .add(_pt.x, _pt.y, _pt.z, 0, 0, 0);
      }
    }
  }

  private hellfire(s: Slot, realDt: number): void {
    const core = this.core;
    this.travel(realDt);
    s.acc += realDt;
    while (s.acc >= TRAIL_STEP) {
      s.acc -= TRAIL_STEP;
      this.along(s.acc, realDt, 0.3);
      core.puffs.puff(_pt.x, _pt.y, _pt.z, rand(-0.25, 0.25), rand(0.5, 1.5), rand(-0.25, 0.25), HELLFIRE_GAS, 0.6, core.birth, 1.2, 0.4, true);
      if (Math.random() < 0.5) {
        core.puffs.puff(_pt.x, _pt.y, _pt.z, rand(-0.25, 0.25), rand(0.5, 1.5), rand(-0.25, 0.25), HELLFIRE_GAS_2, 0.6, core.birth, 0.8, 0.3, true);
      }
      core.puffs.begin(EXHAUST, 0.95, core.now, 0.05, 0.4, 0.12, 1, 0, 0.2, SmokeMode.Glow)
          .add(_pt.x, _pt.y, _pt.z, 0, 0, 0);
    }
  }

  /** A fireball in flight leaves a trail. Something on fire and barely moving burns. */
  private fire(s: Slot, realDt: number, dt: number): void {
    const core = this.core;
    this.travel(realDt);
    if (_vel.lengthSq() < 36) {
      this.burning(s, dt);
      return;
    }
    s.acc += realDt;
    while (s.acc >= 0.035) {
      s.acc -= 0.035;
      this.along(s.acc, realDt, 0.15);
      burnPuff(core, _pt.x, _pt.y, _pt.z, 0.34);
    }
  }

  private spark(s: Slot, realDt: number): void {
    const core = this.core;
    this.travel(realDt);
    s.acc += realDt;
    while (s.acc >= 0.02) {
      s.acc -= 0.02;
      this.along(s.acc, realDt, 0.1);
      const st = core.streaks.begin(SPARK.yellow, core.birth, 0.4, -20, -1e6, 0.02, 0.5);
      st.add(_pt.x, _pt.y, _pt.z, -_dir.x * 6 + rand(-3, 3), -_dir.y * 6 + rand(-1, 3), -_dir.z * 6 + rand(-3, 3), 0.032);
    }
  }

  /** Rings every 60 ms and cubes every 30 ms, so a shell flying at 200 m/s strings pulses 13 m apart. */
  private shell(s: Slot, realDt: number): void {
    const core = this.core;
    this.travel(realDt);
    s.acc += realDt;
    while (s.acc >= TRAIL_STEP) {
      s.acc -= TRAIL_STEP;
      this.along(s.acc, realDt, 0.2);
      core.trailRings.add(_pt.x, _pt.y, _pt.z, _dir.x, _dir.y, _dir.z, core.ringColor, 0.2, core.now, 0.1, 0.48, 0.34, 1, -0.17);
    }
    s.acc2 += realDt;
    while (s.acc2 >= TRAIL_STEP * 0.5) {
      s.acc2 -= TRAIL_STEP * 0.5;
      this.along(s.acc2, realDt, 0.3);
      core.puffs.puff(_pt.x, _pt.y, _pt.z, rand(-0.25, 0.25), rand(0.5, 1.5), rand(-0.25, 0.25), SMOKE.shell, 0.6, core.birth, 2, 0.1);
    }
  }

  /** Super-charged supersonic artillery trail: rapid tunnel of dual-layer Mach vapor rings, core flashes, and slipstream sparks. */
  private howitzer(s: Slot, realDt: number): void {
    const core = this.core;
    this.travel(realDt);
    s.acc += realDt;
    while (s.acc >= HOWITZER_STEP) {
      s.acc -= HOWITZER_STEP;
      this.along(s.acc, realDt, 0.25);
      // Outer white-gold Mach condensation ring + inner incandescent orange pressure ring.
      core.trailRings.add(_pt.x, _pt.y, _pt.z, _dir.x, _dir.y, _dir.z, core.vaporRingOuter, 0.19, core.now, 0.17, 1.16, 0.33, 1, -0.22);
      core.trailRings.add(_pt.x, _pt.y, _pt.z, _dir.x, _dir.y, _dir.z, core.vaporRingInner, 0.12, core.now, 0.11, 0.72, 0.42, 1, -0.31);
      core.puffs.begin(HOWITZER_FLASH, 0.95, core.now, 0.06, 0.55, 0.12, 1, 0, 0.2, SmokeMode.Glow)
          .add(_pt.x, _pt.y, _pt.z, 0, 0, 0);
    }
    s.acc2 += realDt;
    while (s.acc2 >= HOWITZER_WAKE_STEP) {
      s.acc2 -= HOWITZER_WAKE_STEP;
      this.along(s.acc2, realDt, 0.35);
      const st = core.streaks.begin(SPARK.amber, core.birth, 0.18, -8, -1e6, 0.035, 1.6, 2.5);
      for (let j = 0; j < 2; j++) {
        st.add(
          _pt.x + rand(-0.14, 0.14), _pt.y + rand(-0.14, 0.14), _pt.z + rand(-0.14, 0.14),
          -_dir.x * rand(18, 30) + rand(-4, 4), -_dir.y * rand(18, 30) + rand(-4, 4), -_dir.z * rand(18, 30) + rand(-4, 4),
          0.034,
        );
      }
      // Crisp, fast-dissipating turbulent slipstream puffs rather than sluggish rocket smoke.
      core.puffs.puff(
        _pt.x + rand(-0.1, 0.1), _pt.y + rand(-0.1, 0.1), _pt.z + rand(-0.1, 0.1),
        -_dir.x * 4 + rand(-1.2, 1.2), -_dir.y * 4 + rand(-0.5, 1.5), -_dir.z * 4 + rand(-1.2, 1.2),
        SMOKE.shell, 0.42, core.birth, 0.55, 0.18,
      );
    }
  }

  /** One thin drop at a time off a flying part, retaining a little momentum and spaced by speed. */
  private bloodTrail(s: Slot, dt: number): void {
    if (dt <= 0) return;
    this.travel(dt);
    const speed = _vel.length();
    if (speed <= 1) return;
    const core = this.core;
    s.acc += dt;
    const every = Math.max(0.05, 0.14 - speed * 0.012);
    if (s.acc < every) return;
    s.acc %= every;
    const carry = rand(0.1, 0.2);
    const b = core.blood.begin(core.bloodNow, core.floorAt(_p.x, _p.y, _p.z), null, BLOOD_TONE.venous);
    const half = rand(0.006, 0.011);
    const l = b.add(_p.x, _p.y, _p.z, _vel.x * carry, _vel.y * carry, _vel.z * carry, half, 0.04, 1.2);
    if (Math.random() < 0.4) core.stains.book(core.bloodNow + l.time, l, half * STAIN_SCALE);
  }

  /**
   * High-speed arterial blood trail & leaking jets off Knee Flurry chunks flying at ~150 m/s:
   * interpolates evenly along each frame's path (`FLURRY_TRAIL_SPACING = 0.85 m`, 2–3 beats/frame at 60 Hz,
   * capped at `FLURRY_TRAIL_MAX_BEATS = 4` with even segment spread on slow frames so no gap exceeds 1.5 m),
   * while booking wall-safe floor path streaks every `KNEE_FLURRY_STAIN_SPACING` (1.2 m) and 1-in-4 airborne
   * drop stains (`KNEE_FLURRY_DROP_STAIN_RATE`) through `StainQueue` under the shared `KNEE_FLURRY_STAIN_CAP`.
   */
  private flurryBloodTrail(s: Slot, dt: number): void {
    if (dt <= 0) return;
    this.travel(dt);
    const speed = _vel.length();
    if (speed < 1.2) return;
    const core = this.core;
    s.beat -= dt;
    if (s.beat <= 0) {
      s.beat = 0.25;
      s.floor = core.floorAt(_p.x, _p.y, _p.z);
    }
    const span = s.duration > 0 ? s.duration : 1.0;
    const pressure = Math.max(0.25, 1 - s.age / span);
    const budget = s.flurryBudget;
    const stepDist = speed * dt;
    const hSpeed = Math.hypot(_vel.x, _vel.z);

    // 1) Path streaks: every `KNEE_FLURRY_STAIN_SPACING` (1.2 m) of travel while flying, book one
    //    velocity-stretched floor stain along the flight lane (shed speed clamped <= 18 m/s and wall-checked
    //    so 150 m/s trajectories paint near, mid, and far lanes without projecting past walls).
    if (speed >= 4 && s.floor > -1e5) {
      s.pathDist += stepDist;
      let streakChecks = 0;
      const g = -14;
      const drag = 1.15;
      const hasWallRay = typeof core.ctx.physics?.raycastInto === 'function';
      while (s.pathDist >= KNEE_FLURRY_STAIN_SPACING && streakChecks < 8) {
        s.pathDist -= KNEE_FLURRY_STAIN_SPACING;
        streakChecks++;
        const t = stepDist > 1e-4 ? Math.min(1, Math.max(0, 1 - s.pathDist / stepDist)) : 1;
        _pt.lerpVectors(_prev, _p, t);
        const shedSpeed = Math.min(hSpeed * rand(0.28, 0.42), 18);
        const hScale = hSpeed > 1e-4 ? shedSpeed / hSpeed : 0;
        const vx = _vel.x * hScale + rand(-0.7, 0.7);
        const vz = _vel.z * hScale + rand(-0.7, 0.7);
        const vy = Math.min(_vel.y * 0.2, -0.4) - rand(1.8, 3.2);
        const h = _pt.y - s.floor;
        const tLand = h > 0.04 ? crossing(h, vy, g, drag, 1.4) : 0.02;
        if (tLand >= 1.39) continue;
        const e = Math.exp(-drag * tLand);
        const f = (1 - e) / drag;
        let lx = _pt.x + vx * f;
        let lz = _pt.z + vz * f;
        if (hSpeed >= 25 && hasWallRay) {
          const dx = lx - _pt.x;
          const dz = lz - _pt.z;
          const dist = Math.hypot(dx, dz);
          if (dist > 0.35) {
            _wallDir.set(dx / dist, 0, dz / dist);
            if (core.ctx.physics.raycastInto(_pt, _wallDir, dist, CG.World, _wallHit) && _wallHit.normal.y < 0.5) {
              const safe = Math.max(0, _wallHit.distance - 0.35);
              lx = _pt.x + _wallDir.x * safe;
              lz = _pt.z + _wallDir.z * safe;
            }
          }
        }
        const landFloor = core.floorAt(lx, _pt.y + 0.5, lz);
        if (landFloor <= -1e5) continue;
        if (budget && !budget.tryBookPath(lx, lz, s.emitterId)) continue;
        _pathLanding.time = tLand;
        _pathLanding.x = lx;
        _pathLanding.y = landFloor;
        _pathLanding.z = lz;
        _pathLanding.nx = 0;
        _pathLanding.ny = 1;
        _pathLanding.nz = 0;
        _pathLanding.vx = vx * e;
        _pathLanding.vy = Math.min(-3.2, vy * e + g * f);
        _pathLanding.vz = vz * e;
        const streakSize = rand(0.88, 1.24) * (0.92 + 0.16 * pressure);
        core.stains.book(core.bloodNow + tLand, _pathLanding, streakSize, 'drop');
      }
      if (s.pathDist >= KNEE_FLURRY_STAIN_SPACING) s.pathDist %= KNEE_FLURRY_STAIN_SPACING;
    }

    if (speed >= 8) {
      const spacing = FLURRY_TRAIL_SPACING;
      s.acc += stepDist;
      const rawCount = Math.floor(s.acc / spacing);
      if (rawCount <= 0) return;
      const clamped = rawCount > FLURRY_TRAIL_MAX_BEATS;
      const count = clamped ? FLURRY_TRAIL_MAX_BEATS : rawCount;
      const b = core.blood.begin(core.bloodNow, s.floor, null, BLOOD_TONE.arterial);
      const dropCarryCap = 22 / speed;
      const mistCarry = Math.min(0.05, 6.5 / speed);
      for (let i = 0; i < count; i++) {
        let t: number;
        if (clamped) {
          t = (i + 0.5) / count;
        } else {
          s.acc -= spacing;
          t = stepDist > 1e-4 ? Math.min(1, Math.max(0, 1 - s.acc / stepDist)) : 1;
        }
        _pt.lerpVectors(_prev, _p, t);
        // Arterial jet strand shooting off the tumbling chunk with bounded carry so it hangs along the 150 m/s arc.
        const keep = Math.min(rand(0.08, 0.20), dropCarryCap);
        const jet = 2.6 + 3.0 * pressure;
        const half = rand(0.015, 0.025) * (0.75 + 0.35 * pressure);
        b.setTone(i === 0 ? BLOOD_TONE.arterial : BLOOD_TONE.wound);
        const l = b.add(
          _pt.x, _pt.y, _pt.z,
          _vel.x * keep + rand(-jet, jet),
          _vel.y * keep + rand(-jet * 0.5, jet * 0.85),
          _vel.z * keep + rand(-jet, jet),
          half, rand(0.11, 0.19), rand(1.1, 1.8),
        );
        const book = budget ? budget.tryBookDrop(l.x, l.z) : Math.random() < KNEE_FLURRY_DROP_STAIN_RATE;
        if (book && (l.nx !== 0 || l.ny !== 0 || l.nz !== 0)) {
          core.stains.book(core.bloodNow + l.time, l, half * STAIN_SCALE * KNEE_FLURRY_DROP_STAIN_MULT);
        }
        // Crimson mist wisp hanging in the wake on every other beat so the high-speed arc reads clearly.
        s.acc2 += 1;
        if (s.acc2 >= 2) {
          s.acc2 = 0;
          b.setTone(BLOOD_TONE.arterial);
          b.mist(
            _pt.x, _pt.y, _pt.z,
            _vel.x * mistCarry + rand(-0.9, 0.9),
            _vel.y * mistCarry + rand(-0.4, 0.9),
            _vel.z * mistCarry + rand(-0.9, 0.9),
            rand(0.09, 0.16) * (0.7 + 0.35 * pressure),
            rand(0.95, 1.45),
            4.2,
            rand(0.58, 0.78) * pressure,
          );
        }
      }
      if (clamped) {
        s.acc = Math.min(spacing * 0.99, stepDist / (2 * count));
      }
      return;
    }

    // Slower post-bounce tumbling: short arterial spurts until the 1 s trail window expires.
    s.acc += dt;
    if (s.acc < 0.07) return;
    s.acc = 0;
    const b = core.blood.begin(core.bloodNow, s.floor, null, BLOOD_TONE.arterial);
    const half = rand(0.010, 0.018);
    const l = b.add(
      _p.x, _p.y, _p.z,
      _vel.x * 0.2 + rand(-2.2, 2.2),
      _vel.y * 0.2 + rand(0.2, 2.4),
      _vel.z * 0.2 + rand(-2.2, 2.2),
      half, 0.08, 1.3,
    );
    const book = budget ? budget.tryBookDrop(l.x, l.z) : Math.random() < KNEE_FLURRY_DROP_STAIN_RATE;
    if (book && (l.nx !== 0 || l.ny !== 0 || l.nz !== 0)) {
      core.stains.book(core.bloodNow + l.time, l, half * STAIN_SCALE * KNEE_FLURRY_DROP_STAIN_MULT);
    }
  }

  /**
   * A heart pumping through a severed artery: hard spurts at 5:1 speed to jitter, with a weak dribble
   * between beats. Pressure drops and the beat slows as the body bleeds out, so the arcs shorten and sag
   * until it is only dripping. Sprays along the offset when one is given, otherwise along the target's
   * local +Y.
   */
  private stump(s: Slot, dt: number): void {
    if (dt <= 0 || !s.target) return;
    const core = this.core;
    s.target.matrixWorld.decompose(_pt, _q, _vel);
    if (s.hasDir) _dir.copy(s.dir);
    else if (s.hasOffset && s.offset.lengthSq() > 1e-8) _dir.copy(s.offset).normalize();
    else _dir.set(0, 1, 0);
    _dir.applyQuaternion(_q);

    const span = s.duration > 0 ? s.duration : 4;
    const pressure = Math.max(0.2, 1 - s.age / span);
    const period = 0.62 * (1 + (1 - pressure) * 0.9);
    const now = core.bloodNow;
    s.beat -= dt;
    if (s.beat <= 0) {
      s.beat = Math.max(0, s.beat + period);
      s.floor = core.floorAt(_p.x, _p.y, _p.z);
      const wall = core.wallAlong(_p.x, _p.y, _p.z, _dir.x, _dir.y, _dir.z);
      const b = core.blood.begin(core.bloodNow, s.floor, wall, BLOOD_TONE.arterial * (0.5 + 0.5 * pressure));
      const v = 7.5 * pressure + 2;
      const j = v / 5;
      const n = Math.round(2 + 3 * pressure);
      for (let i = 0; i < n; i++) {
        const k = rand(0.75, 1.15);
        const half = rand(0.007, 0.013);
        const wait = i * 0.03;
        const l = b.add(_p.x, _p.y, _p.z, _dir.x * v * k + rand(-j, j), _dir.y * v * k + rand(-j, j), _dir.z * v * k + rand(-j, j), half, 0.09, 1.5, wait);
        if (i < 2) core.stains.book(now + wait + l.time, l, half * STAIN_SCALE);
      }
    }
    s.acc2 -= dt;
    if (s.acc2 <= 0) {
      s.acc2 = 0.16;
      const b = core.blood.begin(core.bloodNow, s.floor, null, BLOOD_TONE.venous);
      const half = rand(0.005, 0.009);
      const l = b.add(_p.x, _p.y, _p.z, _dir.x * 1.6 + rand(-0.3, 0.3), _dir.y * 1.6 + rand(-0.3, 0.3), _dir.z * 1.6 + rand(-0.3, 0.3), half, 0.05, 0.8);
      if (Math.random() < 0.3) core.stains.book(now + l.time, l, half * STAIN_SCALE);
    }
  }

  /** Flames licking off a body. World time, so a burning corpse in SLOWMO burns slow with everything else. */
  private burning(s: Slot, dt: number): void {
    const core = this.core;
    s.acc += dt;
    while (s.acc >= 0.05) {
      s.acc -= 0.05;
      burnPuff(core, _p.x, _p.y, _p.z, 0.5);
    }
    s.acc2 += dt;
    if (s.acc2 >= 0.11) {
      s.acc2 = 0;
      const st = core.streaks.begin(SPARK.ember, core.birth, rand(0.7, 1.4), 3, -1e6, 0.03, 0.2, 1.4, 0.35);
      st.add(_p.x + rand(-0.2, 0.2), _p.y, _p.z + rand(-0.2, 0.2), rand(-0.8, 0.8), rand(1, 3), rand(-0.8, 0.8), rand(0.012, 0.022));
    }
  }

  /** Velocity and heading from this frame's movement, written to _vel and _dir. */
  private travel(step: number): void {
    _vel.subVectors(_p, _prev);
    const d = _vel.length();
    if (d > 1e-5) _dir.copy(_vel).multiplyScalar(1 / d);
    if (step > 0) _vel.multiplyScalar(1 / step);
  }

  /**
   * The point `behind` meters back from the projectile at the time of a beat. `left` is the time
   * still in the accumulator: fast projectiles cross several beats in one frame, and spacing the
   * puffs along the frame's path keeps the dots even at any frame rate.
   */
  private along(left: number, step: number, behind: number): void {
    const t = step > 0 ? Math.min(left / step, 1) : 0;
    _pt.lerpVectors(_p, _prev, t).addScaledVector(_dir, -behind);
  }

  stopAll(): void {
    for (const s of this.slots) {
      s.live = false;
      s.target = null;
      s.flurryBudget = null;
    }
  }

  get count(): number {
    let n = 0;
    for (const s of this.slots) if (s.live) n++;
    return n;
  }
}

