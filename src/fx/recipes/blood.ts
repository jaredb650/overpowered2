import { DevFlags } from '../../core/devflags';
import { Gore5 } from '../../core/gore5';
import { Gore6 } from '../../core/gore6';
import * as THREE from 'three';
import type { BloodPuffKind, SliceFxKind } from '../../core/contracts';
import { clamp, lerp, rand } from '../../core/math';
import type { FxCore } from '../core';
import { SmokeMode } from '../layers/smoke';
import { hot } from '../layers/shared';
import { BLOOD_TONE, FIRE, SPARK } from '../palette';
import { KNEE_FLURRY_DROP_STAIN_MULT, KNEE_FLURRY_DROP_STAIN_RATE } from '../flurryStains';
import { STAIN_SCALE } from '../stains';

const _v = new THREE.Vector3();
const _landPos = new THREE.Vector3();
const _landVel = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/** Inside this range a burst lands on the lens. */
const POINT_BLANK = 3;

function spatter(core: FxCore, position: THREE.Vector3, amount: number): void {
  const d = core.ctx.render.camera.position.distanceTo(position);
  if (d < POINT_BLANK) core.lens?.splatter(amount * (1 - d / POINT_BLANK));
}

/** Per-strand tone shift around `base`: bigger drops skew darker toward venous, finer drops a touch brighter. */
function strandTone(base: number, half: number, jitter = rand(-0.05, 0.05)): number {
  const sizeBias = clamp((0.01 - half) * 7, -0.1, 0.1);
  return clamp(base + sizeBias + jitter, 0, 1);
}

/**
 * A fan of strands leaving one point. Speed varies along the axis and little across it, which is what
 * keeps it a jet: base speed against sideways jitter stays near the first game's 5:1. Strands leave a
 * few milliseconds apart, so they trail each other as a stream instead of arriving as a wall.
 */
function stream(
  core: FxCore, x: number, y: number, z: number, dx: number, dy: number, dz: number, count: number,
  speed: number, jitter: number, half: number, trail: number, drag: number, delay: number, stains: number,
  baseTone: number = BLOOD_TONE.arterial,
): void {
  const b = core.blood;
  for (let i = 0; i < count; i++) {
    const v = speed * rand(0.72, 1.12);
    // Every other one breaks off as a stretched drop, which keeps a burst from reading as a fan of needles.
    const drop = (i & 1) === 1;
    const w = half * rand(0.55, 1.35) * (drop ? 1.2 : 1);
    const wait = delay + i * 0.014;
    b.setTone(strandTone(baseTone, w));
    const l = b.add(
      x, y, z, dx * v + rand(-jitter, jitter), dy * v + rand(-jitter, jitter), dz * v + rand(-jitter, jitter),
      w, trail * rand(0.8, 1.2) * (drop ? 0.3 : 1.15), drag * rand(0.8, 1.3), wait,
    );
    if (i < stains) {
      const mark = core.stains.book(core.bloodNow + wait + l.time, l, w * STAIN_SCALE);
      if (!i) core.liquid?.runoff.reserve(mark, w);
    }
  }
}

/** A few fat venous drops that barely leave the wound. They are what falls last and lands closest. */
function drops(
  core: FxCore, x: number, y: number, z: number, dx: number, dy: number, dz: number, count: number,
  speed: number, delay: number,
): void {
  const b = core.blood;
  const jitter = speed * 0.3;
  for (let i = 0; i < count; i++) {
    const v = speed * rand(0.72, 1.12);
    const w = rand(0.018, 0.026);
    const wait = delay + i * 0.016;
    b.setTone(strandTone(BLOOD_TONE.venous, w));
    const l = b.add(
      x, y, z, dx * v + rand(-jitter, jitter), dy * v + rand(-jitter, jitter), dz * v + rand(-jitter, jitter),
      w, rand(0.022, 0.036), rand(0.45, 0.72), wait,
    );
    const mark = core.stains.book(core.bloodNow + wait + l.time, l, w * STAIN_SCALE);
    if (!i) core.liquid?.runoff.reserve(mark, w);
  }
}

/**
 * The tight pressurised stream: one push of the heart. A hard front, then two weaker pulses that do not
 * reach as far, then what is left falling out. `intensity` is pressure, not count, because a gib fires
 * this three times over and its detail has to come from reach and from stains.
 */
export function bloodJet(core: FxCore, position: THREE.Vector3, dir: THREE.Vector3, intensity = 1): void {
  const { x, y, z } = position;
  const pressure = Math.sqrt(clamp(intensity, 0.25, 4));
  const b = core.blood.begin(core.bloodNow, core.floorAt(x, y, z), core.wallAlong(x, y, z, dir.x, dir.y, dir.z), BLOOD_TONE.arterial);
  const beats = intensity < 0.75 ? 2 : 3;
  for (let beat = 0; beat < beats; beat++) {
    const v = 8.5 * pressure * (1 - beat * 0.3);
    stream(core, x, y, z, dir.x, dir.y, dir.z, beat === 0 ? 4 : 3, v, v / 5.5, 0.014, 0.15, 1.5, beat * 0.13, 2, BLOOD_TONE.arterial);
  }
  b.setTone(BLOOD_TONE.venous);
  drops(core, x, y, z, dir.x, dir.y, dir.z, 2, 2.8 * pressure, beats * 0.13);
  b.setTone(BLOOD_TONE.arterial);
  b.mist(x, y, z, dir.x * 6, dir.y * 6, dir.z * 6, 0.15 * pressure, 0.26, 7, 0.6);
}

/**
 * A bullet going in: darker venous bleeding with real size spread across 8 strands + 1 mist (9 records total,
 * same as before): 1-2 fat slow drops that land close, 1-2 medium strands, and 5 fine specks (62.5%) that whip
 * further out and thin out on the cheap fine path. No chips, no flash: a wound does not light up.
 */
export function bloodHit(core: FxCore, position: THREE.Vector3, dir: THREE.Vector3, intensity = 1): void {
  const { x, y, z } = position;
  const p = Math.sqrt(clamp(intensity, 0.25, 3));
  const b = core.blood.begin(core.bloodNow, core.floorAt(x, y, z), core.wallAlong(x, y, z, dir.x, dir.y, dir.z), BLOOD_TONE.venous);

  // 1-2 fat drops (slower, land close, nearly black-red).
  const fatCount = Math.random() < 0.45 ? 2 : 1;
  for (let i = 0; i < fatCount; i++) {
    const back = i === 1 ? -0.55 : 0.65;
    const v = rand(1.9, 3.0) * p;
    const w = rand(0.021, 0.027);
    const wait = 0.012 + i * 0.018;
    b.setTone(strandTone(BLOOD_TONE.venous, w));
    const l = b.add(
      x, y, z,
      dir.x * back * v + rand(-0.85, 0.85),
      (0.35 + dir.y * back) * v + rand(0.15, 0.85),
      dir.z * back * v + rand(-0.85, 0.85),
      w, rand(0.024, 0.042), rand(0.45, 0.72), wait,
    );
    const mark = core.stains.book(core.bloodNow + wait + l.time, l, w * STAIN_SCALE);
    if (!i) core.liquid?.runoff.reserve(mark, w);
  }

  // 1-2 medium strands (one forward, second back-spatter toward shooter).
  const medCount = 3 - fatCount;
  for (let i = 0; i < medCount; i++) {
    const back = i === 0 ? 1 : -0.7;
    const v = rand(4.2, 6.2) * p;
    const w = rand(0.0085, 0.0135);
    const wait = i * 0.012;
    b.setTone(strandTone(0.14, w));
    const l = b.add(
      x, y, z,
      dir.x * back * v + rand(-1.15, 1.15),
      (i === 0 ? dir.y : 0.55 - dir.y * 0.7) * v + rand(-0.8, 1.0),
      dir.z * back * v + rand(-1.15, 1.15),
      w, rand(0.065, 0.115), rand(1.3, 1.95), wait,
    );
    core.stains.book(core.bloodNow + wait + l.time, l, w * STAIN_SCALE);
  }

  // 5 fine specks (62.5% of strands): faster, wider spread, higher drag so they fly further and thin out cheaply.
  for (let i = 0; i < 5; i++) {
    const isBack = i >= 2;
    const v = rand(6.2, 9.6) * p * (isBack ? 0.82 : 1);
    const w = rand(0.0017, 0.0024);
    const wait = i * 0.007;
    const bx = isBack ? -dir.x * 0.72 : dir.x;
    const by = isBack ? 0.65 - dir.y * 0.65 : dir.y + 0.18;
    const bz = isBack ? -dir.z * 0.72 : dir.z;
    b.setTone(strandTone(0.20, w));
    const l = b.add(
      x, y, z,
      bx * v + rand(-2.1, 2.1),
      by * v + rand(-1.2, 1.7),
      bz * v + rand(-2.1, 2.1),
      w, rand(0.007, 0.015), rand(2.3, 3.6), wait,
    );
    if (i < 2) core.stains.book(core.bloodNow + wait + l.time, l, w * STAIN_SCALE);
  }

  b.setTone(BLOOD_TONE.wound);
  b.mist(x, y, z, -dir.x * 2.0, 0.45 - dir.y * 2.0, -dir.z * 2.0, 0.18 * p, 0.32, 6.5, 0.62);
}

/**
 * High-speed razor-thin blood needles flung outward on frames 0-3 (the initial ballistic whip ahead of a
 * real blood mist burst). Pre-led slightly along flight so they whip clearly past the splash silhouette on
 * frame 1 and brake midair under high drag.
 */
function burstStreaks(
  core: FxCore, x: number, y: number, z: number, dx: number, dy: number, dz: number,
  count: number, speed: number, spread: number, half: number, drag: number, lifeMin = 0.12, lifeMax = 0.22, lead = 0.012,
  baseTone: number = BLOOD_TONE.arterial,
): void {
  const b = core.blood;
  for (let i = 0; i < count; i++) {
    const v = speed * rand(0.65, 1.35);
    const vx = dx * v + rand(-spread, spread);
    const vy = dy * v + rand(-spread * 0.55, spread * 0.88);
    const vz = dz * v + rand(-spread, spread);
    const dtLead = lead * rand(0.5, 1.2);
    const w = half * rand(0.70, 1.25);
    b.setTone(strandTone(baseTone, w));
    b.add(
      x + vx * dtLead, y + vy * dtLead, z + vz * dtLead, vx, vy, vz,
      w, rand(0.032, 0.058), drag * rand(0.85, 1.25), i * 0.001, rand(lifeMin, lifeMax),
    );
  }
}

/** A fist fills the view at impact. Open the puff just past the cheek on the exit side
 * and carry the small drops across the silhouette as the knuckles pull away. */
export function bloodPunch(core: FxCore, at: THREE.Vector3, outward: THREE.Vector3, crushed: boolean): void {
  const { x, y, z } = at;
  const side = _v.crossVectors(outward, UP).normalize();
  const scale = bloodPuffMult('headshot') * (crushed ? 1.12 : 0.9);
  const b = core.blood.begin(core.bloodNow, core.floorAt(x, y, z), null, BLOOD_TONE.arterial);
  const px = x + side.x * 0.135 - outward.x * 0.31;
  const pz = z + side.z * 0.135 - outward.z * 0.31;
  b.splash(px, y, pz, side.x * 2.3, 0.7, side.z * 2.3, 0.18 * scale, 0.235, 8, 1);
  b.puff(px, y + 0.018, pz, side.x * 1.6, 0.92, side.z * 1.6, 0.205 * scale, 0.29, 6, 1);
  b.mist(px, y + 0.025, pz, side.x * 3.8, 0.55, side.z * 3.8, 0.103 * scale, 0.21, 7, 1);
  for (let i = 0; i < 18; i++) {
    const speed = i < 14 ? rand(1.6, 6.2) : rand(-3.8, -1);
    const depth = rand(-2, 0.7);
    const vx = side.x * speed + outward.x * depth, vz = side.z * speed + outward.z * depth;
    const vy = rand(-1.2, 2.6);
    b.add(x + vx * 0.015, y + vy * 0.015, z + vz * 0.015, vx, vy, vz, rand(0.002, 0.006), 0.004, 5, 0, 0.32);
  }
}

/** The backhand sweeps across the neck. Put the opening splash just beyond the collar so it clears
 * the glove and the camera's near fade, then let the head break free of the cloud. */
export function bloodChop(core: FxCore, at: THREE.Vector3, across: THREE.Vector3): void {
  const { x, y, z } = at;
  const { x: dx, z: dz } = across;
  const scale = bloodPuffMult('limb');
  const b = core.blood.begin(core.bloodNow, core.floorAt(x, y, z), core.wallAlong(x, y, z, dx, 0, dz), BLOOD_TONE.arterial);
  const cx = x + dz * 0.23 + dx * 0.075, cz = z - dx * 0.23 + dz * 0.075;
  b.splash(cx, y + 0.065, cz, dx * 1.7, 0.9, dz * 1.7, 0.31 * scale, 0.32, 6, 1);
  b.splash(cx, y + 0.035, cz, -dx * 2.6, 0.35, -dz * 2.6, 0.21 * scale, 0.26, 8, 0.94);
  b.setTone(BLOOD_TONE.wound);
  b.puff(cx, y + 0.075, cz, dx * 0.55, 0.9, dz * 0.55, 0.26 * scale, 0.4, 5, 0.95);
  b.mist(cx, y + 0.06, cz, dx * 5.5, 0.55, dz * 5.5, 0.155 * scale, 0.24, 7, 0.95);
  // Flecks off the leading edge and a shorter back-splash. Give the fastest drops a head start
  // so the fan is already open on the contact frame.
  for (let i = 0; i < 46; i++) {
    const speed = i < 32 ? rand(2.2, 9.5) : rand(-5.5, -1.25);
    const depth = rand(-0.5, 2.3);
    const vx = dx * speed + dz * depth, vz = dz * speed - dx * depth;
    const vy = rand(-1.45, 2.8);
    const lead = rand(0.004, 0.028);
    const half = rand(0.003, 0.011);
    b.setTone(i % 3 ? BLOOD_TONE.arterial : BLOOD_TONE.venous);
    const l = b.add(x + vx * lead, y + 0.045 + vy * lead, z + vz * lead, vx, vy, vz,
      half, rand(0.002, 0.007), rand(2.5, 7));
    if (i % 6 === 0) core.stains.book(core.bloodNow + l.time, l, half * STAIN_SCALE);
  }
}

const stabAxis = new THREE.Vector3();
const stabSide = new THREE.Vector3();

/** One pressure spike as the blade enters or leaves the wound. Pick a side of the blade once so the whole jet clears the hilt together. */
export function bloodStab(core: FxCore, position: THREE.Vector3, into: THREE.Vector3, out?: THREE.Vector3): void {
  const { x, y, z } = position;
  if (out && out.lengthSq() > 1e-8) stabAxis.copy(out);
  else {
    if (into.lengthSq() < 1e-8) return;
    stabAxis.copy(into).normalize().negate();
    stabSide.crossVectors(UP, stabAxis);
    if (stabSide.lengthSq() < 1e-6) stabSide.set(1, 0, 0);
    const side = Math.random() < 0.5 ? -1 : 1;
    stabAxis.addScaledVector(stabSide.normalize(), side * rand(0.85, 1.15)).addScaledVector(UP, rand(0.12, 0.32));
  }
  const { x: dx, y: dy, z: dz } = stabAxis.normalize();
  const b = core.blood.begin(core.bloodNow, core.floorAt(x, y, z), core.wallAlong(x, y, z, dx, dy, dz), BLOOD_TONE.arterial);

  // Fast leading spray, then overlapping ribbons that narrow and lose pressure before the next flurry jab.
  burstStreaks(core, x, y, z, dx, dy, dz, 10, 16, 1.85, 0.0026, 10, 0.09, 0.15, 0);
  for (let i = 0; i < 9; i++) {
    const t = i / 8;
    const v = (15 - 9 * t) * rand(0.92, 1.08);
    const w = (0.013 - 0.008 * t) * rand(0.8, 1.15);
    const delay = i * 0.009;
    b.setTone(strandTone(1 - 0.5 * t, w));
    const l = b.add(x, y, z, dx * v + rand(-0.65, 0.65), dy * v + rand(-0.65, 0.65), dz * v + rand(-0.65, 0.65),
      w, rand(0.034, 0.052), rand(7, 10), delay, 0.16);
    if (i % 3 === 0) core.stains.book(core.bloodNow + delay + l.time, l, w * STAIN_SCALE);
  }
  b.setTone(BLOOD_TONE.arterial);
  b.mist(x, y, z, dx * 8, dy * 8, dz * 8, 0.085, 0.14, 12, 0.85);
}

/** User-configurable scale multipliers (0.25..2.0) for blood puffs overall and per trauma event. */
export const BLOOD_PUFF_SCALE: Record<'overall' | BloodPuffKind, number> = {
  overall: 1,
  bullet: 1,
  shotgun: 1,
  headshot: 1,
  headburst: 1,
  limb: 1,
  blowout: 1,
  gib: 1,
};

/** Effective blood puff size multiplier for an event kind (overall × per-event). */
export function bloodPuffMult(kind?: BloodPuffKind): number {
  return BLOOD_PUFF_SCALE.overall * (kind ? BLOOD_PUFF_SCALE[kind] : 1);
}

/**
 * The impact blood burst: sharp liquid tendrils tearing outward and breaking into droplets, fast frame-0 kinetic
 * needles, velocity-stretched directional splatter cones, and sculpted billowing dark-crimson mist clouds scaled to
 * the trauma class (`bullet`, `shotgun`, `headshot`, `headburst`, `limb`, `blowout`, or a gigantic pasted `gib` cloud).
 */
export function bloodPuff(
  core: FxCore, position: THREE.Vector3, dir: THREE.Vector3, weight = 0.3, scale = 1, kind: BloodPuffKind = 'bullet',
): void {
  if (puffFrame !== core.bloodNow) {
    puffFrame = core.bloodNow;
    puffs = 0;
  }
  const major = kind === 'blowout' || kind === 'gib';
  if (!major && puffs >= PUFF.perFrame) return;
  if (!major) puffs++;

  const mult = bloodPuffMult(kind);
  const spreadMult = clamp(0.45 + 0.55 * mult, 0.45, 1.85);
  const w = clamp(weight, 0, 1);
  const pellet = DevFlags.liquidSheets && kind === 'shotgun' && scale < 0.9;
  const half = (PUFF.half + PUFF.heavy * w) * scale * mult * (pellet ? 0.62 : 1);
  const life = PUFF.life + PUFF.lifeHeavy * w;
  const mistOpacity = clamp((0.44 + 0.14 * w) * clamp(scale, 0.85, 1.15), 0.36, 0.60);
  // Stand slightly off the skin toward the gun so the body mesh never clips half of the entry burst.
  const off = PUFF.off + half * 0.22;
  const x = position.x - dir.x * off;
  const y = position.y - dir.y * off;
  const z = position.z - dir.z * off;
  const v = PUFF.drift * (0.75 + 0.65 * w);
  const arterial = kind === 'headshot' || kind === 'headburst' || kind === 'limb' || major;
  const moving = scale >= 0.9 && core.liquid?.launch(position, dir, w, half, kind);
  const b = core.blood.begin(core.bloodNow, -1e6, null, arterial ? BLOOD_TONE.arterial : BLOOD_TONE.wound);

  if (kind === 'gib') {
    // Big whole-body gib / pasted detonation: sweeping ~3.5-4.5 m asymmetric billowing dark-oxblood mist cloud
    // with torn liquid blood webs ripping outward, discrete teardrop splatter cones, and frame-0 kinetic needles.
    const gScale = clamp(scale, 0.85, 1.45) * mult;
    // 1) Central & radial torn liquid blood webs (sharp dark tendrils shattering into crisp flying droplets).
    b.splash(position.x, position.y, position.z, dir.x * 2.6 * spreadMult, 0.95 * spreadMult, dir.z * 2.6 * spreadMult, 0.90 * gScale, 0.46, 4.0, 0.96, 0);
    for (let i = 0; i < 5; i++) {
      _v.set(rand(-1, 1), rand(-0.18, 0.85), rand(-1, 1)).normalize();
      const spd = rand(2.4, 5.4) * spreadMult;
      b.setTone(i % 2 === 0 ? BLOOD_TONE.arterial : BLOOD_TONE.venous);
      b.splash(
        position.x + _v.x * rand(0.10, 0.40) * spreadMult,
        position.y + _v.y * rand(0.06, 0.34) * spreadMult,
        position.z + _v.z * rand(0.10, 0.40) * spreadMult,
        _v.x * spd + dir.x * 1.8 * spreadMult, _v.y * spd + 0.75 * spreadMult, _v.z * spd + dir.z * 1.8 * spreadMult,
        rand(0.58, 0.96) * gScale, rand(0.36, 0.60), rand(3.8, 5.2), rand(0.86, 0.98), i * 0.007,
      );
    }
    // 2) Inner dark oxblood core billows — low per-puff opacity so overlapping 3D folds stay sculpted and velvety.
    for (let i = 0; i < 3; i++) {
      _v.set(rand(-1, 1), rand(-0.08, 0.70), rand(-1, 1)).normalize();
      const spd = rand(1.0, 2.2) * spreadMult;
      b.setTone(i === 0 ? BLOOD_TONE.venous : BLOOD_TONE.wound);
      b.puff(
        position.x + _v.x * rand(0.12, 0.36) * spreadMult,
        position.y + _v.y * rand(0.08, 0.32) * spreadMult,
        position.z + _v.z * rand(0.12, 0.36) * spreadMult,
        _v.x * spd + dir.x * 1.2 * spreadMult, _v.y * spd + 0.55 * spreadMult, _v.z * spd + dir.z * 1.2 * spreadMult,
        rand(0.72, 1.04) * gScale, rand(1.25, 1.75), rand(2.4, 3.2), rand(0.36, 0.48), i * 0.014,
      );
    }
    // 3) Mid billowing crimson plumes expanding outward into a full ~3.5-4.5 m pasted cloud.
    for (let i = 0; i < 6; i++) {
      _v.set(rand(-1, 1), rand(-0.10, 0.80), rand(-1, 1)).normalize();
      const spd = rand(2.2, 5.0) * spreadMult;
      b.setTone(i % 3 === 0 ? BLOOD_TONE.arterial : BLOOD_TONE.wound);
      b.puff(
        position.x + _v.x * rand(0.22, 0.65) * spreadMult,
        position.y + _v.y * rand(0.12, 0.48) * spreadMult,
        position.z + _v.z * rand(0.22, 0.65) * spreadMult,
        _v.x * spd + dir.x * 2.0 * spreadMult, _v.y * spd + 0.75 * spreadMult, _v.z * spd + dir.z * 2.0 * spreadMult,
        rand(0.76, 1.16) * gScale, rand(1.35, 1.95), rand(2.4, 3.4), rand(0.30, 0.44), 0.01 + i * 0.015,
      );
    }
    // 4) Outer wispy vapor plumes curling upward without towering over corridors.
    for (let i = 0; i < 4; i++) {
      _v.set(rand(-1, 1), rand(0.14, 0.92), rand(-1, 1)).normalize();
      const spd = rand(1.8, 3.8) * spreadMult;
      b.setTone(i % 2 === 0 ? BLOOD_TONE.wound : BLOOD_TONE.venous);
      b.puff(
        position.x + _v.x * rand(0.34, 0.82) * spreadMult,
        position.y + rand(0.18, 0.60) * spreadMult,
        position.z + _v.z * rand(0.34, 0.82) * spreadMult,
        _v.x * spd + dir.x * 1.4 * spreadMult, _v.y * spd + rand(0.75, 1.65) * spreadMult, _v.z * spd + dir.z * 1.4 * spreadMult,
        rand(0.84, 1.24) * gScale, rand(1.50, 2.20), rand(2.2, 3.0), rand(0.24, 0.34), 0.02 + i * 0.018,
      );
    }
    // 5) Discrete directional droplet splatter cones & razor-sharp frame-0 radial kinetic blood needles.
    b.setTone(BLOOD_TONE.arterial);
    for (let i = 0; i < 5; i++) {
      _v.set(rand(-1, 1), rand(-0.15, 0.75), rand(-1, 1)).normalize().addScaledVector(dir, 0.55).normalize();
      const spd = rand(7.5, 12.2) * spreadMult;
      b.mist(
        position.x + _v.x * 0.22 * spreadMult, position.y + 0.10 + _v.y * 0.22 * spreadMult, position.z + _v.z * 0.22 * spreadMult,
        _v.x * spd, _v.y * spd + 0.65, _v.z * spd,
        rand(0.28, 0.46) * gScale, rand(0.34, 0.54), rand(4.2, 5.4), rand(0.82, 0.94), i * 0.006,
      );
    }
    burstStreaks(core, position.x, position.y + 0.12, position.z, dir.x * 0.35, 0.28, dir.z * 0.35, 20, 16.0, 12.0, 0.0068 * clamp(mult, 0.5, 1.5), 6.8, 0.13, 0.24, 0.016);
    return;
  }

  // Fan the wide, non-landing layers out to either side of a fresh
  // contact. The direct needles, tracked liquid and booked drops keep
  // their true paths. Leave all sizes, clocks and random draws alone.
  const fan = DevFlags.liquidSheets ? core.contacts?.fanAt(position, core.bloodNow) ?? 0 : 0;
  const lift = Math.abs(fan);
  if (kind === 'blowout') {
    // Torso blowout: huge directional arterial liquid rupture + billowing exit cloud erupting out the cavity.
    const bScale = clamp(scale, 1.0, 2.1) * mult;
    // The actual sheet owns the dense middle when one was launched.
    // Drive the lower-frequency mist to either side of it, with the
    // same record count and random draws as the fallback.
    const spread = moving ? 1 / Math.max(0.28, Math.hypot(dir.x, dir.z)) : 0;
    b.splash(position.x + dir.x * 0.12, position.y + dir.y * 0.12, position.z + dir.z * 0.12,
      dir.x * 5.6 * spreadMult + dir.z * fan * 6.4, dir.y * 5.6 * spreadMult + 0.65 + lift * 4.6, dir.z * 5.6 * spreadMult - dir.x * fan * 6.4,
      (moving ? 0.55 : 0.82) * bScale, moving ? 0.23 : 0.44, 4.0, moving ? 0.68 : 0.96, 0, false, lift);
    for (let i = 0; i < 3; i++) {
      const spd = rand(4.0, 8.2) * spreadMult;
      const side = (i === 1 ? 1 : -1) * fan * (11 - 1.35 * i);
      b.setTone(i === 0 ? BLOOD_TONE.arterial : BLOOD_TONE.venous);
      b.splash(
        position.x + (dir.x * rand(0.16, 0.54) + rand(-0.22, 0.22)) * spreadMult,
        position.y + (dir.y * rand(0.10, 0.38) + rand(-0.16, 0.22)) * spreadMult,
        position.z + (dir.z * rand(0.16, 0.54) + rand(-0.22, 0.22)) * spreadMult,
        dir.x * spd + rand(-2.4, 2.4) * spreadMult + dir.z * side, dir.y * spd + rand(-0.4, 1.8) * spreadMult + lift * (i - 1) * 3.5,
        dir.z * spd + rand(-2.4, 2.4) * spreadMult - dir.x * side,
        rand(0.56, 0.98) * bScale * (moving ? 0.72 : 1), rand(0.36, 0.58) * (moving ? 0.67 : 1),
        rand(3.8, 5.2), rand(0.86, 0.96) * (moving ? 0.72 : 1), i * 0.010, false, lift,
      );
    }
    for (let i = 0; i < 8; i++) {
      const spd = rand(2.8, 7.2) * spreadMult;
      const side = (spread + 1.35 * lift) * (i % 2 === 0 ? 1 : -1) * (3.6 - i * 0.24);
      b.setTone(i < 2 ? BLOOD_TONE.venous : i < 5 ? BLOOD_TONE.wound : BLOOD_TONE.arterial);
      b.puff(
        position.x + (dir.x * rand(0.18, 0.82) + rand(-0.30, 0.30)) * spreadMult,
        position.y + (dir.y * rand(0.12, 0.60) + rand(-0.22, 0.36)) * spreadMult,
        position.z + (dir.z * rand(0.18, 0.82) + rand(-0.30, 0.30)) * spreadMult,
        dir.x * spd + rand(-2.4, 2.4) * spreadMult + dir.z * side, dir.y * spd + rand(0.15, 2.4) * spreadMult,
        dir.z * spd + rand(-2.4, 2.4) * spreadMult - dir.x * side,
        rand(0.70, 1.32) * bScale * (moving ? 0.52 : 1), rand(1.15, 1.85) * (moving ? 0.62 : 1),
        rand(2.2, 3.4), rand(0.32, 0.48) * (moving ? 0.56 : 1), i * 0.015,
      );
    }
    b.setTone(BLOOD_TONE.arterial);
    for (let i = 0; i < 4; i++) {
      const spd = rand(8.5, 13.5) * spreadMult;
      b.mist(
        position.x + dir.x * 0.32 * spreadMult, position.y + dir.y * 0.32 * spreadMult, position.z + dir.z * 0.32 * spreadMult,
        dir.x * spd + rand(-2.4, 2.4) * spreadMult, dir.y * spd + rand(-0.7, 1.5) * spreadMult, dir.z * spd + rand(-2.4, 2.4) * spreadMult,
        rand(0.32, 0.50) * bScale, rand(0.34, 0.56), rand(3.8, 5.0), rand(0.82, 0.94), i * 0.008,
      );
    }
    burstStreaks(core, position.x, position.y, position.z, dir.x, dir.y + 0.14, dir.z, 16, 17.5, 7.5, 0.0068 * clamp(mult, 0.5, 1.5), 6.2, 0.14, 0.24, 0.016);
    return;
  }

  // Small satellite puffs and scripted effects keep their old web. Open the
  // primary sheet across the silhouette and clear the centre faster.
  const sheet = DevFlags.liquidSheets && (kind === 'bullet' || kind === 'shotgun') && scale >= 0.9;
  const fanScale = sheet && kind === 'shotgun' ? 1.12 : 1.05;
  // The outer burst can cross the whole head in one draw. Open the
  // primary web round the contact and let the far crown follow it.
  // Spend the same instances and random sequence at every distance.
  const crown = Gore6.contact && arterial && scale >= 0.9;
  const camera = (sheet || crown) && Gore5.contact && DevFlags.compression && core.ctx?.render?.camera;
  const peel = camera ? clamp((9 - camera.position.distanceTo(position)) / 5, 0, 1) : 0;
  const load = crown ? peel : 0;
  const side = fan * (kind === 'bullet' ? 2.2 : 5.6);
  b.splash(x, y, z, -dir.x * (v * 1.15) + rand(-0.5, 0.5) + dir.z * side, 0.35 - dir.y * v + lift * 1.85, -dir.z * (v * 1.15) + rand(-0.5, 0.5) - dir.x * side,
    half * fanScale * (moving ? 0.76 : 1), life * (moving ? 0.42 : 0.72), PUFF.drag * 0.9, moving ? 0.55 : 0.94, 0,
    load > 0 ? 'crown' : sheet, lift);
  b.setTone(BLOOD_TONE.wound);
  b.puff(x, y + half * 0.16 * peel, z, -dir.x * (v * 0.85) + rand(-0.35, 0.35) - dir.z * side * 0.67,
    0.38 + peel * 0.95 - dir.y * (v * 0.85) + lift, -dir.z * (v * 0.85) + rand(-0.35, 0.35) + dir.x * side * 0.67,
    half * (sheet ? 1.02 : 1.18), life * (sheet ? 0.82 : 1.25), PUFF.drag * 0.70,
    mistOpacity * (sheet ? 0.68 - 0.23 * peel : 1 - 0.49 * load), 0.006 + 0.01 * peel);

  if (kind === 'headshot' || kind === 'headburst' || kind === 'limb') {
    // Headshots, head bursts, and limb bursts erupt in a sharp arterial tendril crown + billowing oxblood mist + directional exit cone.
    b.setTone(BLOOD_TONE.arterial);
    b.splash(
      position.x + dir.x * 0.14, position.y + 0.08, position.z + dir.z * 0.14,
      dir.x * (v * 2.2) + rand(-0.8, 0.8), 1.35 + rand(0, 0.7), dir.z * (v * 2.2) + rand(-0.8, 0.8),
      half * 1.30, life * 0.88, 4.4, 0.96, 0.008 + 0.014 * load, load > 0 ? 'crown' : false,
    );
    for (let i = 0; i < 2; i++) {
      b.setTone(i === 0 ? BLOOD_TONE.arterial : BLOOD_TONE.venous);
      b.puff(
        position.x + dir.x * rand(0.08, 0.28) + rand(-0.12, 0.12), position.y + 0.08 + rand(0, 0.16), position.z + dir.z * rand(0.08, 0.28) + rand(-0.12, 0.12),
        dir.x * (v * 1.6) + rand(-1.0, 1.0), 1.15 + rand(0.1, 0.85), dir.z * (v * 1.6) + rand(-1.0, 1.0),
        half * rand(1.18, 1.52), life * rand(1.45, 1.85), 3.4, mistOpacity * 0.88, 0.012 + 0.008 * load + i * 0.015,
      );
    }
    b.setTone(BLOOD_TONE.arterial);
    b.mist(position.x + dir.x * 0.24, position.y + 0.06, position.z + dir.z * 0.24, dir.x * 10.5 + rand(-1.2, 1.2), 1.5 + dir.y * 5.5, dir.z * 10.5 + rand(-1.2, 1.2), half * 0.56, 0.36, 4.4, 0.90, 0.005);
    burstStreaks(core, x, y, z, dir.x * 0.65, 0.55 + dir.y * 0.25, dir.z * 0.65, 11, 13.5 + 3.0 * w, 6.2, 0.0055 * clamp(mult, 0.5, 1.5), 7.2, 0.12, 0.20, 0.012);
    return;
  }

  if (kind === 'shotgun') {
    // Shotgun blasts tear out a broad multi-lobe liquid splash crown, wide exit splatter cone, and billowing mist.
    if (scale >= 0.9) {
      for (let i = 0; i < 2; i++) {
        b.setTone(i === 0 ? BLOOD_TONE.wound : BLOOD_TONE.venous);
        // Peel the two lobes apart in world space, leaving a sightline
        // through the middle as the first sheet breaks.
        const side = sheet ? (i === 0 ? -1 : 1) * (3.4 + 4 * lift) : 0;
        b.splash(
          x + rand(-0.16, 0.16), y + rand(-0.12, 0.16), z + rand(-0.16, 0.16),
          -dir.x * (v * 0.95) + rand(-1.6, 1.6) + dir.z * side, 0.45 + rand(-0.4, 0.9), -dir.z * (v * 0.95) + rand(-1.6, 1.6) - dir.x * side,
          half * rand(0.98, 1.32) * (sheet ? 0.78 : 1), life * rand(0.75, 1.0), 4.8, 0.92, 0.008 * (i + 1), sheet, lift,
        );
        b.puff(
          x + rand(-0.18, 0.18), y + rand(-0.14, 0.18), z + rand(-0.18, 0.18),
          -dir.x * (v * 0.85) + rand(-1.5, 1.5), 0.48 + rand(-0.35, 0.85), -dir.z * (v * 0.85) + rand(-1.5, 1.5),
          half * rand(1.05, 1.44) * (sheet ? 0.74 : 1), life * rand(1.35, 1.75) * (sheet ? 0.68 : 1), 3.6, mistOpacity * (sheet ? 0.43 : 0.86), 0.014 * (i + 1),
        );
      }
      b.setTone(BLOOD_TONE.wound);
      b.mist(position.x + dir.x * 0.26, position.y, position.z + dir.z * 0.26, dir.x * 10.2 + rand(-1.6, 1.6), 0.55 + dir.y * 5.0, dir.z * 10.2 + rand(-1.6, 1.6), half * 0.58, 0.36, 4.5, 0.88, 0.005);
      burstStreaks(core, x, y, z, dir.x * 0.55, 0.32 + dir.y * 0.2, dir.z * 0.55, 11, 13.5, 6.8, 0.0056 * clamp(mult, 0.5, 1.5), 7.2, 0.12, 0.20, 0.012, BLOOD_TONE.wound);
    }
    return;
  }

  // Standard / heavy bullet hit: frame-0 kinetic needles + directional teardrop splatter cone + exit bloom on heavier rounds.
  const streakCount = w >= 0.5 ? 8 : 5;
  burstStreaks(core, position.x, position.y, position.z, dir.x * 0.65, 0.32 + dir.y * 0.30, dir.z * 0.65, streakCount, 11.5 + 4.0 * w, 4.8 + 2.8 * w, (0.0046 + 0.0018 * w) * clamp(mult, 0.5, 1.5), 7.6, 0.11, 0.19, 0.012, BLOOD_TONE.wound);
  b.setTone(BLOOD_TONE.wound);
  b.mist(position.x + dir.x * 0.18, position.y + dir.y * 0.18, position.z + dir.z * 0.18, dir.x * (7.2 + 3.2 * w), 0.35 + dir.y * 4.5, dir.z * (7.2 + 3.2 * w), half * 0.54, 0.28 + 0.12 * w, 4.8, 0.86, 0.004);
  if (w >= 0.45) {
    // Heavy / rifle rounds punch a directional liquid splash + billowing mist + wide teardrop spray cone out the far side.
    const ex = position.x + dir.x * 0.20;
    const ey = position.y + dir.y * 0.20;
    const ez = position.z + dir.z * 0.20;
    b.splash(ex, ey, ez, dir.x * (v * 2.3), dir.y * (v * 2.3) + 0.45, dir.z * (v * 2.3),
      half * (moving ? 0.91 : 1.24), life * (moving ? 0.55 : 0.85), 4.4, moving ? 0.69 : 0.94, 0.008);
    b.setTone(BLOOD_TONE.venous);
    b.puff(ex, ey, ez, dir.x * (v * 1.7), dir.y * (v * 1.7) + 0.45, dir.z * (v * 1.7), half * 1.38, life * 1.48, 3.4, mistOpacity * 0.90, 0.014);
    b.setTone(BLOOD_TONE.wound);
    b.mist(ex + dir.x * 0.18, ey + dir.y * 0.18, ez + dir.z * 0.18, dir.x * 11.2, dir.y * 11.2 + 0.45, dir.z * 11.2, half * 0.62, 0.36, 4.2, 0.90, 0.006);
  }
}

/**
 * The puff's numbers. `half`: metres from its middle to its edge for the lightest round, `heavy` what a full-weight round
 * adds. `life`, `lifeHeavy`: seconds. `off`: metres it stands off the skin. `drift`, `drag`: how fast it leaves the wound
 * back toward the gun, and how soon the air stops it. `perFrame`: the hard cap.
 */
export const PUFF = { half: 0.22, heavy: 0.30, life: 0.42, lifeHeavy: 0.28, off: 0.08, drift: 1.75, drag: 5.4, perFrame: 12 };
let puffFrame = -1;
let puffs = 0;

/** A soft breath of fine suspended drops. Gone inside a second so it never hangs like fog. */
export function bloodMist(core: FxCore, position: THREE.Vector3, size = 1, kind?: BloodPuffKind): void {
  const { x, y, z } = position;
  const mult = bloodPuffMult(kind);
  const b = core.blood.begin(core.bloodNow, -1e6, null, BLOOD_TONE.wound);
  for (let i = 0; i < 3; i++) {
    _v.set(rand(-1, 1), rand(-0.2, 0.65), rand(-1, 1)).normalize().multiplyScalar(rand(0.9, 2.4));
    b.puff(x, y, z, _v.x, _v.y, _v.z, 0.28 * size * mult, rand(0.55, 0.88), 3.6, 0.40, i * 0.012);
  }
}

/**
 * Whole-body burst / pasted detonation. The meat, bone and viscera are real bodies in gore, and gore fires three jets
 * on top of this, so here we detonate a gigantic billowing dark-crimson mist cloud with torn liquid webs and radial
 * blood sheets thrown off by the blast.
 */
export function gibBurst(core: FxCore, position: THREE.Vector3, dir: THREE.Vector3, force: number): void {
  const { x, y, z } = position;
  const f = Math.sqrt(clamp(force / 10, 0.45, 1.8));
  // Multi-layered dark-crimson blood cloud + liquid webs that chunks burst out of.
  bloodPuff(core, position, dir, 1, clamp(0.95 + f * 0.22, 1.0, 1.35), 'gib');
  const b = core.blood.begin(core.bloodNow, core.floorAt(x, y, z), core.wallAlong(x, y, z, dir.x, dir.y, dir.z), BLOOD_TONE.arterial);
  for (let i = 0; i < 4; i++) {
    _v.set(dir.x + rand(-0.45, 0.45), dir.y + rand(0, 0.45), dir.z + rand(-0.45, 0.45)).normalize();
    stream(core, x, y, z, _v.x, _v.y, _v.z, 5, 12 * f, 2.5, 0.013, 0.11, 1.5, i * 0.018, 3);
  }
  b.setTone(BLOOD_TONE.venous);
  for (let i = 0; i < 8; i++) {
    _v.set(dir.x + rand(-0.9, 0.9), dir.y + rand(0, 0.95), dir.z + rand(-0.9, 0.9)).normalize();
    drops(core, x, y, z, _v.x, _v.y, _v.z, 1, rand(4.5, 9.0) * f, i * 0.018);
  }
  spatter(core, position, 1);
}

/**
 * A head going: sharp explosive arterial liquid crown, billowing crimson mist, a geyser and a crown of thin strands;
 * the skull itself is gore's.
 */
export function headBurst(core: FxCore, position: THREE.Vector3, dir: THREE.Vector3): void {
  const { x, y, z } = position;
  const mult = bloodPuffMult('headburst');
  bloodPuff(core, position, dir, 1, 1.5, 'headburst');
  const mist = core.blood.begin(core.bloodNow, -1e6, null, BLOOD_TONE.arterial);
  mist.splash(x, y + 0.08, z, dir.x * 2.2, 2.4, dir.z * 2.2, 0.58 * mult, 0.42, 4.4, 0.94, 0.008);
  mist.puff(x, y + 0.1, z, dir.x * 1.4, 1.8, dir.z * 1.4, 0.62 * mult, 0.78, 3.4, 0.42, 0.014);
  bloodJet(core, position, UP, 1.3);
  core.blood.setTone(BLOOD_TONE.arterial);
  for (let i = 0; i < 6; i++) {
    _v.set(dir.x * 0.7 + rand(-0.7, 0.7), rand(0.35, 1), dir.z * 0.7 + rand(-0.7, 0.7)).normalize();
    stream(core, x, y, z, _v.x, _v.y, _v.z, 1, rand(5, 9), 0.8, 0.008, 0.08, 1.8, 0, 1);
  }
  spatter(core, position, 0.7);
}

/**
 * What comes out of the far side of a body with the round, and paints the wall or floor behind it. `weight` (0..1, the
 * same scale as the body-hit sounds' `hitWeight`) sets the class: a light round is a fine mist and a small mark, a
 * shotgun or a heavy round a fan of strands and a splash up to a metre across, stretched along the shot. `radial` is a
 * blast: a burst in every direction, leaning along `dir`, the way the blast went. Every mark lands where and when its
 * strand does (`StainQueue`), so the spray is seen to travel to the wall.
 */
export function bloodSpray(core: FxCore, position: THREE.Vector3, dir: THREE.Vector3, weight: number, radial = false, next = Math.random): void {
  const w = clamp(weight, 0, 1);
  const { x, y, z } = position;
  const floor = core.floorAt(x, y, z);
  if (radial) {
    for (let i = 0; i < SPRAY_RADIAL; i++) {
      _v.set(lerp(-1, 1, next()), lerp(-0.35, 0.8, next()), lerp(-1, 1, next())).normalize().addScaledVector(dir, 0.8).normalize();
      const b = core.blood.begin(core.bloodNow, floor, core.wallAlong(x, y, z, _v.x, _v.y, _v.z), BLOOD_TONE.arterial);
      sprayFan(core, x, y, z, _v.x, _v.y, _v.z, 0.7 + w * 0.3, 3, 0.35 + 0.35 * w, i * 0.01, BLOOD_TONE.arterial, next);
      b.setTone(BLOOD_TONE.arterial);
      if (i < 2) b.mist(x, y, z, _v.x * 5, _v.y * 5, _v.z * 5, 0.2, 0.35, 7, 0.5, 0, next());
    }
    return;
  }
  const b = core.blood.begin(core.bloodNow, floor, core.wallAlong(x, y, z, dir.x, dir.y, dir.z), BLOOD_TONE.wound);
  // A light round leaves mostly mist. It still reads at range: the layer grows a far puff.
  const mists = w < SPRAY_HEAVY ? 2 : 1;
  for (let i = 0; i < mists; i++) {
    b.mist(x, y, z,
      dir.x * lerp(3, 5, next()) + lerp(-0.5, 0.5, next()), dir.y * 4 + lerp(-0.3, 0.6, next()),
      dir.z * lerp(3, 5, next()) + lerp(-0.5, 0.5, next()),
      0.09 + 0.1 * w, lerp(0.25, 0.4, next()), 6, 0.55, i * 0.02, next());
  }
  sprayFan(core, x, y, z, dir.x, dir.y, dir.z, w, 2 + Math.round(w * 8), sprayMark(w), 0, BLOOD_TONE.wound, next);
}

/** Where the bulk of a spray lands, as the quad edge of its biggest mark (the blot fills about a third): a hand's width for a light round, half a metre of blot for the heaviest. */
export function sprayMark(weight: number): number {
  const w = clamp(weight, 0, 1);
  return 0.25 + 1.1 * w ** 1.3;
}

/** A light round is a mist under this weight; at or over it, a splash. */
export const SPRAY_HEAVY = 0.45;
/** Directions a blast's spray goes in. Each costs a ray for its wall. */
export const SPRAY_RADIAL = 6;

/** One fat strand straight down the line that leaves the big mark, and a fan round it that widens with weight. */
function sprayFan(
  core: FxCore, x: number, y: number, z: number, dx: number, dy: number, dz: number, w: number, count: number, mark: number, delay: number,
  baseTone: number = BLOOD_TONE.wound, next = Math.random,
): void {
  const b = core.blood;
  const speed = 9 + 8 * w;
  const leadHalf = 0.01 + 0.012 * w;
  b.setTone(strandTone(baseTone, leadHalf, lerp(-0.05, 0.05, next())));
  const l = b.add(x, y, z, dx * speed, dy * speed + 0.4, dz * speed, leadHalf, 0.06, 0.5, delay, undefined, next());
  const lead = core.stains.book(core.bloodNow + delay + l.time, l, mark);
  core.liquid?.runoff.reserve(lead, leadHalf);
  const jitter = 1 + 2.6 * w;
  for (let i = 0; i < count; i++) {
    const fine = i >= Math.ceil(count * 0.4);
    const v = speed * lerp(fine ? 0.7 : 0.5, fine ? 1.15 : 0.95, next());
    const half = fine ? lerp(0.0018, 0.0032, next()) : (0.006 + 0.009 * w) * lerp(0.75, 1.3, next());
    const wait = delay + i * 0.008;
    b.setTone(strandTone(baseTone, half, lerp(-0.05, 0.05, next())));
    const s = b.add(
      x, y, z, dx * v + lerp(-jitter, jitter, next()), dy * v + lerp(-jitter * 0.6, jitter, next()), dz * v + lerp(-jitter, jitter, next()),
      half, (fine ? 0.038 : 0.075) * lerp(0.6, 1.2, next()), lerp(fine ? 1.6 : 0.75, fine ? 2.6 : 1.35, next()), wait, undefined, next(),
    );
    core.stains.book(core.bloodNow + wait + s.time, s, half * STAIN_SCALE);
  }
}

/**
 * One drop falling from a wound, a gib or a body: a short bead that lands and leaves a spot a few centimetres across.
 * `velocity` is what it leaves with, which off a still body is next to nothing. One floor ray.
 */
export function bloodDrip(core: FxCore, position: THREE.Vector3, velocity: THREE.Vector3 | undefined, size = 1, released = false, next = Math.random): void {
  const { x, y, z } = position;
  if (released && velocity) {
    // Keep cast-off droplets independent of the game's random sequence.
    // One ray or nav sample beneath the estimated endpoint of the short arc.
    const { x: vx, y: vy, z: vz } = velocity;
    const floor = core.floorAt(x + 0.34 * vx, y, z + 0.34 * vz);
    const seed = Math.abs(x * 5.1 - z * 9.7 + y * 7.3) % 1;
    const half = DRIP_HALF * clamp(size, 0.8, 2.2);
    const b = core.blood.begin(core.bloodNow, floor, null, BLOOD_TONE.venous, -9.81);
    const l = b.add(x, y, z, vx, vy, vz, half, 0.046, 0.38, 0, 1.3, 0.50 + seed * 0.23);
    core.stains.book(core.bloodNow + l.time, l, half * STAIN_SCALE * DRIP_STAIN, 'drop', seed);
    if (size > 1.35) b.add(x, y, z, vx * 0.69, vy * 0.77, vz * 0.69, half * 0.56, 0.023, 1, 0.016, 1.3, seed);
    return;
  }
  const half = DRIP_HALF * clamp(size, 0.3, 3) * lerp(0.75, 1.25, next());
  const b = core.blood.begin(core.bloodNow, core.floorAt(x, y, z), null, strandTone(BLOOD_TONE.venous, half, lerp(-0.05, 0.05, next())));
  const l = b.add(x, y, z, velocity?.x ?? 0, (velocity?.y ?? 0) - 0.2, velocity?.z ?? 0, half, 0.035, 0.3, 0, undefined, next());
  core.stains.book(core.bloodNow + l.time, l, half * STAIN_SCALE * DRIP_STAIN);
}

/**
 * Tiny crown of fine dark-red droplets thrown up when a hanging drop or continuous pour stream strikes its floor pool.
 * Deliberately books NO extra floor decals so the cohesive pool stays clean without coin-stacking around its rim.
 */
export function bloodPourSplash(core: FxCore, position: THREE.Vector3, isStream = false): void {
  const { x, y, z } = position;
  const b = core.blood.begin(core.bloodNow, y - 0.004, null, BLOOD_TONE.venous);
  // Include the tone and per-strand shader seed. This crown can arrive
  // on a different frame as the pose moves, or be missing altogether.
  const next = Gore6.streams ? core.crowns.next : Math.random;
  const count = isStream ? 2 : 4 + (next() < 0.45 ? 1 : 0);
  const baseAngle = next() * Math.PI * 2;
  for (let i = 0; i < count; i++) {
    const ang = baseAngle + (i / count) * Math.PI * 2 + lerp(-0.35, 0.35, next());
    const outSpd = isStream ? lerp(0.22, 0.48, next()) : lerp(0.38, 0.88, next());
    const upSpd = isStream ? lerp(0.42, 0.78, next()) : lerp(0.68, 1.25, next());
    const half = isStream ? lerp(0.0012, 0.0019, next()) : lerp(0.0015, 0.0025, next());
    b.setTone(strandTone(BLOOD_TONE.venous, half, lerp(-0.05, 0.05, next())));
    b.add(
      x + Math.cos(ang) * 0.004,
      y + 0.003,
      z + Math.sin(ang) * 0.004,
      Math.cos(ang) * outSpd,
      upSpd,
      Math.sin(ang) * outSpd,
      half,
      isStream ? 0.010 : 0.014,
      lerp(2.2, 3.6, next()),
      0,
      isStream ? 0.14 : 0.22,
      next(),
    );
  }
}

/**
 * What a piece of a burst body trails as it flies: a fat strand left in its path that keeps a third of the piece's speed,
 * so the piece draws away from it and the strand falls behind, stretched along the arc. Gore calls it for each piece in
 * flight every few hundredths of a second (`gore/trail.ts`, a few a frame over all of them). One in three stains where
 * it lands.
 */
export function gibTrail(core: FxCore, position: THREE.Vector3, velocity: THREE.Vector3, size = 1): void {
  const { x, y, z } = position;
  const b = core.blood.begin(core.bloodNow, core.floorAt(x, y, z), null, BLOOD_TONE.arterial);
  const half = TRAIL_HALF * clamp(size, 0.4, 1.6) * rand(0.75, 1.3);
  const l = b.add(
    x, y, z, velocity.x * TRAIL_KEEP + rand(-0.5, 0.5), velocity.y * TRAIL_KEEP + rand(-0.3, 0.5), velocity.z * TRAIL_KEEP + rand(-0.5, 0.5),
    half, 0.22, 1.4,
  );
  if (Math.random() < 0.34) core.stains.book(core.bloodNow + l.time, l, half * STAIN_SCALE);
}

/** Half width of a trunk piece's trail strand, m, and the share of the piece's speed it keeps. */
const TRAIL_HALF = 0.034;
const TRAIL_KEEP = 0.32;

/** Half width of a drip, m. */
const DRIP_HALF = 0.0055;
/** A drip's spot against what a strand of its width leaves: a falling drop hits square and does not spread far. */
const DRIP_STAIN = 0.75;

const SLICE_ASH_DARK = hot(0x34302e, 0.9);
const SLICE_ASH_LIGHT = hot(0x5a5450, 0.9);
const SLICE_EMBER = hot(0xff6a1c, 1.8);
const SLICE_PLASMA = hot(0xff7a18, 2.2);
const _sliceCenter = new THREE.Vector3();
const _sliceTan = new THREE.Vector3();
const _sliceOut = new THREE.Vector3();

/**
 * Beat 1 — Immediate line-shaped cut puff & splatter right along the exact blade-body intersection chord
 * (`segments` are 9-tuples `ax,ay,az, bx,by,bz, nx,ny,nz` from `planeSegments`). Short, razor-crisp read
 * (`~0.14–0.24 s`) extending slightly past entry/exit along the blade travel tangent without muddying the silhouette.
 */
export function sliceLinePuff(
  core: FxCore, segments: readonly number[], tangent: THREE.Vector3, normal: THREE.Vector3, kind: SliceFxKind = 'blood',
): void {
  const segCount = Math.floor(segments.length / 9);
  if (segCount <= 0) return;

  _sliceTan.copy(tangent);
  // Project tangent onto the cut plane so the blade sweep line runs flush with the cut.
  _sliceTan.addScaledVector(normal, -_sliceTan.dot(normal));
  if (_sliceTan.lengthSq() < 1e-6) {
    _sliceTan.set(Math.abs(normal.x) < 0.9 ? 1 : 0, Math.abs(normal.x) < 0.9 ? 0 : 1, 0).cross(normal);
  }
  _sliceTan.normalize();
  const tx = _sliceTan.x, ty = _sliceTan.y, tz = _sliceTan.z;

  // Compute centroid and entry/exit chord endpoints along the blade travel tangent.
  let cx = 0, cy = 0, cz = 0;
  let minT = Infinity, maxT = -Infinity;
  let enX = 0, enY = 0, enZ = 0, exX = 0, exY = 0, exZ = 0;
  for (let i = 0; i < segCount; i++) {
    const o = i * 9;
    const mx = (segments[o]! + segments[o + 3]!) * 0.5;
    const my = (segments[o + 1]! + segments[o + 4]!) * 0.5;
    const mz = (segments[o + 2]! + segments[o + 5]!) * 0.5;
    cx += mx; cy += my; cz += mz;
    const proj = mx * tx + my * ty + mz * tz;
    if (proj < minT) { minT = proj; enX = mx; enY = my; enZ = mz; }
    if (proj > maxT) { maxT = proj; exX = mx; exY = my; exZ = mz; }
  }
  cx /= segCount; cy /= segCount; cz /= segCount;
  const floor = core.floorAt(cx, cy, cz);

  const maxSamples = 11;
  const stride = Math.max(1, Math.floor(segCount / maxSamples));

  if (kind === 'blood') {
    const b = core.blood.begin(core.bloodNow, floor, null, BLOOD_TONE.arterial);
    for (let i = 0; i < segCount; i += stride) {
      const o = i * 9;
      const fx = segments[o + 6]!, fy = segments[o + 7]!, fz = segments[o + 8]!;
      const px = (segments[o]! + segments[o + 3]!) * 0.5 + fx * 0.012;
      const py = (segments[o + 1]! + segments[o + 4]!) * 0.5 + fy * 0.012;
      const pz = (segments[o + 2]! + segments[o + 5]!) * 0.5 + fz * 0.012;
      // Tight fine mist clinging to the exact razor cut line.
      const outSpd = rand(0.55, 1.35);
      const tanSpd = rand(0.75, 1.9);
      b.mist(
        px, py, pz,
        fx * outSpd + tx * tanSpd + rand(-0.22, 0.22),
        fy * outSpd + ty * tanSpd + rand(-0.14, 0.28),
        fz * outSpd + tz * tanSpd + rand(-0.22, 0.22),
        rand(0.024, 0.044), rand(0.15, 0.23), rand(9.0, 12.0), rand(0.64, 0.80),
      );
      // Razor micro-droplet streak whipping along the cut tangent.
      const nSpd = rand(3.6, 7.2);
      b.add(
        px, py, pz,
        tx * nSpd + fx * rand(0.8, 2.2) + rand(-0.45, 0.45),
        ty * nSpd + fy * rand(0.8, 2.2) + rand(-0.2, 0.65),
        tz * nSpd + fz * rand(0.8, 2.2) + rand(-0.45, 0.45),
        rand(0.0042, 0.0078), rand(0.030, 0.054), rand(3.4, 5.4), 0, rand(0.14, 0.22),
      );
    }
    // Slight overhang past entry and exit edges along the blade travel line so the cut chord pops immediately.
    const enPx = enX - tx * 0.042, enPy = enY - ty * 0.042, enPz = enZ - tz * 0.042;
    const exPx = exX + tx * 0.075, exPy = exY + ty * 0.075, exPz = exZ + tz * 0.075;
    b.mist(enPx, enPy, enPz, -tx * 1.4, -ty * 1.4 + 0.15, -tz * 1.4, 0.032, 0.18, 10, 0.68);
    b.mist(exPx, exPy, exPz, tx * 2.4, ty * 2.4 + 0.2, tz * 2.4, 0.042, 0.21, 9.5, 0.74);
    b.splash(exPx, exPy, exPz, tx * 3.8, ty * 3.8 + 0.35, tz * 3.8, 0.078, 0.20, 6.8, 0.90, 0);
    b.splash(enPx, enPy, enPz, -tx * 2.0, -ty * 2.0 + 0.25, -tz * 2.0, 0.058, 0.17, 7.2, 0.84, 0);
    // Crisp exit streak needles leaving the far edge of the body.
    for (let k = 0; k < 4; k++) {
      const sp = rand(5.0, 8.8);
      b.add(
        exPx, exPy, exPz,
        tx * sp + rand(-0.55, 0.55), ty * sp + rand(-0.25, 0.65), tz * sp + rand(-0.55, 0.55),
        rand(0.0045, 0.008), rand(0.042, 0.068), rand(2.6, 4.2), k * 0.004, rand(0.16, 0.24),
      );
    }
    return;
  }

  if (kind === 'vaporize') {
    // Energy blade: crisp glowing orange-white spark & ember line along the exact cut chord (no wet blood).
    const stHot = core.streaks.begin(SPARK.white, core.birth, 0.19, -12, floor, 0.034, 2.2);
    const stOrg = core.streaks.begin(SPARK.amber, core.birth, 0.26, -15, floor, 0.036, 1.8);
    const sm = core.smoke;
    for (let i = 0; i < segCount; i += stride) {
      const o = i * 9;
      const fx = segments[o + 6]!, fy = segments[o + 7]!, fz = segments[o + 8]!;
      const px = (segments[o]! + segments[o + 3]!) * 0.5 + fx * 0.01;
      const py = (segments[o + 1]! + segments[o + 4]!) * 0.5 + fy * 0.01;
      const pz = (segments[o + 2]! + segments[o + 5]!) * 0.5 + fz * 0.01;
      const sp = rand(3.5, 7.5);
      stHot.add(px, py, pz, tx * sp + fx * rand(1.0, 2.5), ty * sp + fy * rand(1.0, 2.5) + 0.4, tz * sp + fz * rand(1.0, 2.5), rand(0.009, 0.015));
      stOrg.add(px, py, pz, tx * sp * 0.8 + fx * rand(1.5, 3.2), ty * sp * 0.8 + fy * rand(1.2, 2.8), tz * sp * 0.8 + fz * rand(1.5, 3.2), rand(0.011, 0.018));
      sm.begin(SLICE_PLASMA, 0.85, core.birth, rand(0.14, 0.24), 0.018, 0.042, 6.5, 0.6, 0.3, SmokeMode.Glow);
      sm.add(px, py, pz, fx * 0.8 + tx * 1.1, fy * 0.8 + ty * 1.1 + 0.2, fz * 0.8 + tz * 1.1, rand(-2, 2));
    }
    return;
  }

  if (kind === 'machine') {
    // Machine hull: crisp golden metallic spark line along the cut chord.
    const stGold = core.streaks.begin(SPARK.yellow, core.birth, 0.24, -18, floor, 0.032, 1.5);
    const stAmb = core.streaks.begin(SPARK.amber, core.birth, 0.30, -18, floor, 0.034, 1.4);
    for (let i = 0; i < segCount; i += stride) {
      const o = i * 9;
      const fx = segments[o + 6]!, fy = segments[o + 7]!, fz = segments[o + 8]!;
      const px = (segments[o]! + segments[o + 3]!) * 0.5 + fx * 0.01;
      const py = (segments[o + 1]! + segments[o + 4]!) * 0.5 + fy * 0.01;
      const pz = (segments[o + 2]! + segments[o + 5]!) * 0.5 + fz * 0.01;
      const sp = rand(4.0, 8.2);
      stGold.add(px, py, pz, tx * sp + fx * rand(1.2, 3.0), ty * sp + fy * rand(1.2, 3.0) + 0.5, tz * sp + fz * rand(1.2, 3.0), rand(0.010, 0.016));
      stAmb.add(px, py, pz, -tx * sp * 0.3 + fx * rand(1.6, 3.4), fy * rand(1.0, 2.8) + 0.6, -tz * sp * 0.3 + fz * rand(1.6, 3.4), rand(0.009, 0.015));
    }
    return;
  }

  // Sooted / burnt-through corpse: thin dry ash + charcoal ember puff along the cut line (zero wet blood).
  const sm = core.smoke;
  for (let i = 0; i < segCount; i += stride) {
    const o = i * 9;
    const fx = segments[o + 6]!, fy = segments[o + 7]!, fz = segments[o + 8]!;
    const px = (segments[o]! + segments[o + 3]!) * 0.5 + fx * 0.01;
    const py = (segments[o + 1]! + segments[o + 4]!) * 0.5 + fy * 0.01;
    const pz = (segments[o + 2]! + segments[o + 5]!) * 0.5 + fz * 0.01;
    sm.begin(i % 2 === 0 ? SLICE_ASH_DARK : SLICE_ASH_LIGHT, 0.62, core.birth, rand(0.24, 0.42), 0.020, 0.055, 4.2, 0.75, 0.25, SmokeMode.Lit);
    sm.add(px, py, pz, fx * rand(0.5, 1.2) + tx * rand(0.4, 1.0), fy * 0.6 + 0.35, fz * rand(0.5, 1.2) + tz * rand(0.4, 1.0), rand(-3, 3));
    if (i % 3 === 0) {
      sm.begin(SLICE_EMBER, 0.9, core.birth, rand(0.18, 0.34), 0.008, 0.004, 3.2, 1.1, 0.3, SmokeMode.Glow);
      sm.add(px, py, pz, fx * rand(0.9, 1.8) + tx * 0.9, 0.65, fz * rand(0.9, 1.8) + tz * 0.9, 0);
    }
  }
}

/**
 * Beat 2 — Pre-separation pressurized arterial blood spray erupting outward around a sealed cut seam right before
 * held pieces slide apart. Non-blood variants emit a crisp outward spark/ember pop instead of wet blood.
 */
export function sliceSeamSpray(
  core: FxCore, segments: readonly number[], normal: THREE.Vector3, kind: SliceFxKind = 'blood', scale = 1,
): void {
  const segCount = Math.floor(segments.length / 9);
  if (segCount <= 0) return;

  const s = clamp(scale, 0.45, 1.35);
  let cx = 0, cy = 0, cz = 0;
  for (let i = 0; i < segCount; i++) {
    const o = i * 9;
    cx += (segments[o]! + segments[o + 3]!) * 0.5;
    cy += (segments[o + 1]! + segments[o + 4]!) * 0.5;
    cz += (segments[o + 2]! + segments[o + 5]!) * 0.5;
  }
  cx /= segCount; cy /= segCount; cz /= segCount;
  _sliceCenter.set(cx, cy, cz);
  const floor = core.floorAt(cx, cy, cz);

  const jetCount = Math.max(4, Math.min(10, Math.round(8 * s)));
  const stride = Math.max(1, Math.floor(segCount / jetCount));

  if (kind === 'blood') {
    let emitted = 0;
    for (let i = 0; i < segCount && emitted < jetCount; i += stride, emitted++) {
      const o = i * 9;
      const mx = (segments[o]! + segments[o + 3]!) * 0.5;
      const my = (segments[o + 1]! + segments[o + 4]!) * 0.5;
      const mz = (segments[o + 2]! + segments[o + 5]!) * 0.5;
      // Pure outward jet direction lying in the cut plane perpendicular to the sealed seam.
      const fx = segments[o + 6]!, fy = segments[o + 7]!, fz = segments[o + 8]!;
      const fn = fx * normal.x + fy * normal.y + fz * normal.z;
      _sliceOut.set(fx - normal.x * fn, fy - normal.y * fn, fz - normal.z * fn);
      if (_sliceOut.lengthSq() < 0.04) {
        const rx = mx - cx, ry = my - cy, rz = mz - cz;
        const rn = rx * normal.x + ry * normal.y + rz * normal.z;
        _sliceOut.set(rx - normal.x * rn, ry - normal.y * rn, rz - normal.z * rn);
      }
      if (_sliceOut.lengthSq() < 1e-6) continue;
      _sliceOut.normalize();
      const ox = _sliceOut.x, oy = _sliceOut.y, oz = _sliceOut.z;
      const px = mx + ox * 0.012, py = my + oy * 0.012, pz = mz + oz * 0.012;

      const b = core.blood.begin(core.bloodNow, floor, core.wallAlong(px, py, pz, ox, oy, oz), BLOOD_TONE.arterial);
      // Two staggered high-pressure thin arterial spray jets per perimeter nozzle.
      for (let j = 0; j < 2; j++) {
        const spd = rand(6.4, 10.6) * (j === 0 ? 1 : 0.78);
        const wait = j * 0.028 + (emitted & 1) * 0.010;
        const half = rand(0.0068, 0.0118);
        const l = b.add(
          px, py, pz,
          ox * spd + rand(-0.6, 0.6),
          oy * spd + rand(0.35, 1.35),
          oz * spd + rand(-0.6, 0.6),
          half, rand(0.085, 0.145), rand(1.5, 2.2), wait,
        );
        if (j === 0) {
          const fb = core.flurryStains;
          if (!fb || fb.tryBookDrop(l.x, l.z)) {
            core.stains.book(core.bloodNow + wait + l.time, l, half * STAIN_SCALE);
          }
        }
      }
      // Pressurized crimson mist cloud around the spray nozzle.
      const mSpd = rand(2.6, 4.8);
      b.mist(
        px, py, pz,
        ox * mSpd + rand(-0.35, 0.35),
        oy * mSpd + rand(0.15, 0.65),
        oz * mSpd + rand(-0.35, 0.35),
        rand(0.042, 0.076), rand(0.24, 0.38), rand(6.4, 8.6), rand(0.56, 0.72), (emitted & 1) * 0.012,
      );
      if ((emitted & 1) === 0) {
        const sSpd = rand(2.2, 3.8);
        b.splash(px, py, pz, ox * sSpd, oy * sSpd + 0.3, oz * sSpd, rand(0.095, 0.145), rand(0.20, 0.30), 5.2, 0.90, 0.006);
      }
    }
    spatter(core, _sliceCenter, 0.20 * s);
    return;
  }

  // Non-blood variants: sharp outward spark / ember pop (no wet blood).
  const isVapor = kind === 'vaporize';
  const isMachine = kind === 'machine';
  const st = isVapor || isMachine
    ? core.streaks.begin(isVapor ? SPARK.amber : SPARK.yellow, core.birth, 0.28, -16, floor, 0.036, 1.5)
    : null;
  const sm = core.smoke;
  let emitted = 0;
  for (let i = 0; i < segCount && emitted < jetCount; i += stride, emitted++) {
    const o = i * 9;
    const mx = (segments[o]! + segments[o + 3]!) * 0.5;
    const my = (segments[o + 1]! + segments[o + 4]!) * 0.5;
    const mz = (segments[o + 2]! + segments[o + 5]!) * 0.5;
    const rx = mx - cx, ry = my - cy, rz = mz - cz;
    const rn = rx * normal.x + ry * normal.y + rz * normal.z;
    _sliceOut.set(rx - normal.x * rn, ry - normal.y * rn, rz - normal.z * rn);
    if (_sliceOut.lengthSq() < 1e-6) _sliceOut.set(segments[o + 6]!, segments[o + 7]!, segments[o + 8]!);
    if (_sliceOut.lengthSq() < 1e-6) continue;
    _sliceOut.normalize();
    const ox = _sliceOut.x, oy = _sliceOut.y, oz = _sliceOut.z;
    if (st) {
      for (let j = 0; j < 2; j++) {
        const spd = rand(4.5, 9.0);
        st.add(mx, my, mz, ox * spd + rand(-0.8, 0.8), oy * spd + rand(0.4, 1.6), oz * spd + rand(-0.8, 0.8), rand(0.011, 0.018));
      }
      if (isVapor) {
        sm.begin(FIRE.orange, 0.75, core.birth, 0.22, 0.025, 0.06, 5.5, 0.9, 0.3, SmokeMode.Glow);
        sm.add(mx, my, mz, ox * 1.8, oy * 1.8 + 0.4, oz * 1.8, rand(-2, 2));
      }
    } else {
      // Sooted: dry charcoal dust + ember pop.
      sm.begin(SLICE_ASH_DARK, 0.55, core.birth, rand(0.28, 0.48), 0.028, 0.075, 4.0, 0.8, 0.28, SmokeMode.Lit);
      sm.add(mx, my, mz, ox * rand(1.2, 2.4), oy * 1.2 + 0.4, oz * rand(1.2, 2.4), rand(-3, 3));
      sm.begin(SLICE_EMBER, 0.85, core.birth, rand(0.22, 0.38), 0.010, 0.005, 3.0, 1.2, 0.3, SmokeMode.Glow);
      sm.add(mx, my, mz, ox * rand(1.8, 3.4), 0.7, oz * rand(1.8, 3.4), 0);
    }
  }
}

/**
 * Dense crimson blood cloud hanging at the Knee Flurry release point (~1.5 m across at 1x, scaling up to ~3 m
 * at 2x) for ~0.4 s before fading, plus airborne droplets where 1 in 4 (`KNEE_FLURRY_DROP_STAIN_RATE`) books
 * a floor stain through `StainQueue` under the shared `KNEE_FLURRY_STAIN_CAP`.
 */
export function flurryReleasePuff(core: FxCore, position: THREE.Vector3, dir: THREE.Vector3, scale = 1): void {
  const s = clamp(scale, 0.5, 2.2);
  const dx = dir.x, dy = dir.y, dz = dir.z;
  const dLen = Math.hypot(dx, dy, dz);
  const nx = dLen > 1e-6 ? dx / dLen : 0;
  const ny = dLen > 1e-6 ? dy / dLen : 0;
  const nz = dLen > 1e-6 ? dz / dLen : -1;

  // Offset modestly downrange (+1.35 m) so the player's residual flying-knee forward coast does not fly
  // straight past the cloud in 0.13 s or push it inside the blood shader's 0.35..1.10 m near-clip fade.
  const floor = core.floorAt(position.x + nx * 1.35, position.y, position.z + nz * 1.35);
  const cx = position.x + nx * 1.35;
  const cy = floor > -1e5 ? Math.max(position.y, floor + 0.85) : position.y;
  const cz = position.z + nz * 1.35;

  const b = core.blood.begin(core.bloodNow, floor, null, BLOOD_TONE.arterial);

  // 1) Dense billowing crimson cloud core: gentle forward drift braked hard by drag so it hangs in front
  //    of the player for ~0.4 s+ before curling away and fading cleanly (~0.9-1.2 s total life).
  const lobes = 9;
  for (let i = 0; i < lobes; i++) {
    const along = rand(-0.45, 0.85) * s;
    const ox = rand(-0.48, 0.48) * s + nx * along;
    const oy = rand(-0.18, 0.42) * s;
    const oz = rand(-0.48, 0.48) * s + nz * along;
    const drift = rand(1.1, 2.4);
    const vx = ox * rand(0.3, 0.8) + nx * drift;
    const vy = oy * rand(0.2, 0.6) + rand(0.12, 0.55);
    const vz = oz * rand(0.3, 0.8) + nz * drift;
    b.setTone(i % 3 === 0 ? BLOOD_TONE.venous : i % 2 === 0 ? BLOOD_TONE.wound : BLOOD_TONE.arterial);
    b.puff(
      cx + ox, cy + oy, cz + oz,
      vx, vy, vz,
      rand(0.60, 0.84) * s,
      rand(0.95, 1.25),
      rand(3.4, 4.4),
      rand(0.84, 0.98),
      i * 0.008,
    );
  }

  // 2) Sharp liquid arterial splash crown bursting inside the hanging cloud.
  for (let i = 0; i < 4; i++) {
    _v.set(rand(-1, 1), rand(-0.15, 0.85), rand(-1, 1)).normalize();
    const spd = rand(1.1, 2.4) * s;
    b.setTone(i % 2 === 0 ? BLOOD_TONE.arterial : BLOOD_TONE.wound);
    b.splash(
      cx + _v.x * rand(0.10, 0.30) * s,
      cy + _v.y * rand(0.06, 0.26) * s,
      cz + _v.z * rand(0.10, 0.30) * s,
      _v.x * spd + nx * 1.8,
      _v.y * spd + 0.4,
      _v.z * spd + nz * 1.8,
      rand(0.62, 0.88) * s,
      rand(0.48, 0.66),
      rand(3.8, 4.8),
      rand(0.92, 1.0),
      i * 0.008,
    );
  }

  // 3) Airborne puff droplets raining onto the floor around/ahead of the release point; 1 in 4 books a stain.
  const budget = core.flurryStains;
  const dropCount = Math.round(24 + 8 * clamp(s - 1, 0, 1));
  for (let i = 0; i < dropCount; i++) {
    _v.set(rand(-1, 1), rand(-0.1, 0.9), rand(-1, 1)).normalize();
    const spd = rand(3.5, 9.5) * (0.85 + 0.25 * s);
    const half = rand(0.015, 0.025);
    b.setTone(strandTone(i % 2 === 0 ? BLOOD_TONE.arterial : BLOOD_TONE.wound, half));
    const l = b.add(
      cx + rand(-0.28, 0.28) * s,
      cy + rand(-0.15, 0.28) * s,
      cz + rand(-0.28, 0.28) * s,
      _v.x * spd + nx * rand(1.5, 4.5),
      _v.y * spd + rand(0.4, 2.2),
      _v.z * spd + nz * rand(1.5, 4.5),
      half, rand(0.08, 0.14), rand(1.2, 2.0),
      i * 0.003,
    );
    const book = budget ? budget.tryBookDrop(l.x, l.z) : Math.random() < KNEE_FLURRY_DROP_STAIN_RATE;
    if (book && (l.nx !== 0 || l.ny !== 0 || l.nz !== 0)) {
      core.stains.book(core.bloodNow + l.time, l, half * STAIN_SCALE * KNEE_FLURRY_DROP_STAIN_MULT);
    }
  }

  spatter(core, position, 0.35 * clamp(s, 0.8, 1.4));
}

/**
 * First ground impact of a Knee Flurry piece: lays one velocity-stretched floor splash plus a visual-only
 * blood pop inside the shared flurry stain cap. Returns true when budgeted so the caller starts a growing pool.
 */
export function flurryPieceLand(
  core: FxCore, position: THREE.Vector3, velocity: THREE.Vector3, floorY?: number,
): boolean {
  const budget = core.flurryStains;
  if (budget && !budget.tryBookLanding(2)) return false;
  const y = floorY !== undefined && Number.isFinite(floorY) ? floorY : core.floorAt(position.x, position.y + 0.25, position.z);
  const py = y > -1e5 ? y : position.y;
  _landPos.set(position.x, py, position.z);
  _landVel.set(velocity.x * 0.35, -Math.max(4.5, Math.abs(velocity.y)), velocity.z * 0.35);
  core.ctx.render.decals.splat(_landPos, UP, rand(0.75, 1.08), _landVel, 'drop');
  // Visual-only impact splash burst (no extra unbudgeted floor stains beyond the landing splash + pool).
  const b = core.blood.begin(core.bloodNow, py, null, BLOOD_TONE.arterial);
  b.splash(position.x, py + 0.08, position.z, velocity.x * 0.12, 1.6, velocity.z * 0.12, rand(0.32, 0.48), 0.32, 4.2, 0.88, 0);
  for (let i = 0; i < 6; i++) {
    b.add(
      position.x + rand(-0.1, 0.1), py + 0.06, position.z + rand(-0.1, 0.1),
      velocity.x * 0.15 + rand(-2.8, 2.8), rand(1.6, 4.2), velocity.z * 0.15 + rand(-2.8, 2.8),
      rand(0.010, 0.018), 0.08, 1.6,
    );
  }
  return true;
}

/**
 * Stamps a velocity-stretched floor blood decal when a falling Knee Flurry blood ribbon glob reaches the floor,
 * budgeted through the shared `FlurryStainBudget` (`KNEE_FLURRY_STAIN_CAP`).
 */
export function flurryRibbonStain(
  core: FxCore, position: THREE.Vector3, velocity: THREE.Vector3, ribbonId = 0,
): boolean {
  const budget = core.flurryStains;
  if (budget && !budget.tryBookRibbon(position.x, position.z, ribbonId)) return false;
  _landPos.set(position.x, position.y, position.z);
  const into = Math.max(1.5, Math.min(2.6, Math.abs(velocity.y)));
  _landVel.set(velocity.x * 4, -into, velocity.z * 4);
  core.ctx.render.decals.splat(_landPos, UP, rand(1.35, 1.85), _landVel, 'drop');
  return true;
}

