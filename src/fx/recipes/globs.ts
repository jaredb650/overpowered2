import * as THREE from 'three';
import type { GlobBurst } from '../../core/contracts';
import { clamp, lerp, randomInCone } from '../../core/math';
import { BloodFlow } from '../../core/gore14';
import type { FxCore } from '../core';
import type { Landing } from '../layers/blood';
import { Gout, LOBES, lobe, type GlobLanding, type GlobPlane } from '../layers/globs';
import { FALL_GRAVITY, type FallTip } from '../layers/falls';
import { STAIN_SCALE } from '../stains';

/** Rays for walls a frame. Past it a gout only knows the floor. */
const WALL_RAYS = 40;
/** Past `near` metres from the eye a burst is fewer, bigger gouts; past `far` there are none (the puffs still show). */
const near = 16, far = 55;
/** Gouts a frame, whatever asks for them. */
const PER_FRAME = 90;

/** What 100% on the slider is, of what a burst asks for. The owner found all of it too much; 200% is all of it. */
const GLOBS_AT_FULL = 0.5;

const gout = new Gout();
const down: GlobLanding = { time: 0, radius: 0, wall: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
const mark: Landing = { time: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, nx: 0, ny: 0, nz: 0 };
const planes: GlobPlane = { x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0 };
const way = new THREE.Vector3();
let frame = -1, rays = 0, sent = 0;

function turn(core: FxCore): void {
  if (frame === core.bloodNow) return;
  frame = core.bloodNow;
  rays = sent = 0;
}

/** Puts the filled-in gout in the air, books the stain of each lobe that is worth one, and a small crown where a big one lands. */
function launch(core: FxCore, delay: number, stains: number, stain: number): void {
  const now = core.bloodNow, next = core.globRandom.next;
  sent++;
  core.globs.add(gout, now, delay);
  for (let j = 0; j < Math.min(stains, gout.lobes); j++) {
    lobe(gout, j, down);
    if (down.time > 2.1) continue;
    const w = down.wall ? gout.plane : null;
    mark.time = down.time;
    mark.floor = gout.floor;
    mark.x = down.x; mark.z = down.z;
    mark.y = w ? down.y : gout.floor;
    mark.vx = down.vx; mark.vy = down.vy; mark.vz = down.vz;
    mark.nx = w?.nx ?? 0; mark.ny = w ? w.ny : 1; mark.nz = w?.nz ?? 0;
    if (!w && gout.floor < -1e5) continue;
    core.stains.book(now + delay + down.time, mark, down.radius * STAIN_SCALE * stain);
    if (j || down.radius < 0.02) continue;
    // The slap throws a few fine drops up and out.
    const b = core.blood.begin(now, gout.floor, null, gout.tone);
    for (let i = 0; i < 4; i++) {
      const a = (i + next()) * 1.5708, out = lerp(0.6, 1.7, next()), up = lerp(0.7, 1.9, next());
      const c = Math.cos(a) * out, s = Math.sin(a) * out;
      const x = down.x + mark.nx * 0.02, y = mark.y + mark.ny * 0.02, z = down.z + mark.nz * 0.02;
      if (w) b.add(x, y, z, w.nx * up * 0.6 - w.nz * c, s * 0.8, w.nz * up * 0.6 + w.nx * c, lerp(0.002, 0.0052, next()), 0.03, 1.2, delay + down.time, 0.7, next());
      else b.add(x, y, z, c, up, s, lerp(0.002, 0.0055, next()), 0.03, 1.2, delay + down.time, 0.7, next());
    }
  }
}

/** The floor where the front of it will come down, which over a step or a ledge is not the floor it left. */
function ground(core: FxCore): void {
  const { at } = gout;
  gout.floor = core.floorAt(at.x, at.y, at.z);
  lobe(gout, 0, down);
  if (!down.wall && down.time < 2.1) gout.floor = Math.min(gout.floor, core.floorAt(down.x, at.y, down.z));
}

/**
 * Heavy blood thrown out of a wound: `count` gouts from `at` in a cone about `dir`, each a rope of globs that breaks up in
 * the air and stains where it lands. See `GlobBurst` for the numbers.
 */
export function globBurst(core: FxCore, at: THREE.Vector3, dir: THREE.Vector3, o: GlobBurst): void {
  turn(core);
  const { render } = core.ctx, next = core.globRandom.next;
  const away = render.camera.position.distanceTo(at);
  if (away > far) return;
  const thin = away > near ? 0.55 : 1, cheap = render.qualityLevel === 0 ? 0.6 : 1;
  const flow = BloodFlow.globs;
  if (!(flow > 0)) return;
  // A share of one is a chance of one.
  const n = Math.floor(o.count * thin * cheap * flow * GLOBS_AT_FULL + next());
  const spread = o.spread ?? 0.5, speed = o.speed, up = o.up ?? 0.6, seconds = o.seconds ?? 0.05, wide = o.width ?? 0.03;
  for (let i = 0; i < n && sent < PER_FRAME; i++) {
    const q = next();
    randomInCone(dir, spread, way, next);
    // The biggest go slowest and land nearest; what flies far is small.
    const big = 1 - q * q;
    const v = speed * lerp(1.2, o.slow ?? 0.4, big) * lerp(0.75, 1.15, next());
    gout.radius = o.size * lerp(0.55, 1.35, big) * lerp(0.85, 1.15, next()) * (thin < 1 ? 1.3 : 1) * lerp(0.78, 1, Math.min(1, flow));
    gout.at.copy(at).addScaledVector(way, 0.02);
    gout.at.x += (next() - 0.5) * 2 * wide; gout.at.y += (next() - 0.5) * 2 * wide; gout.at.z += (next() - 0.5) * 2 * wide;
    gout.front.copy(way).multiplyScalar(v);
    gout.front.y += up * lerp(0.4, 1.3, next());
    // The back leaves slower: that is what pulls it into a rope, and then into drops.
    gout.back.copy(gout.front).multiplyScalar(o.stretch ? 1 - o.stretch * lerp(0.7, 1.2, next()) : lerp(0.42, 0.74, next()));
    if (o.carry) { gout.front.add(o.carry); gout.back.add(o.carry); }
    gout.leave = o.leave ?? lerp(0.02, 0.07, next());
    gout.lobes = clamp(o.lobes ?? 3 + Math.floor(next() * 3), 1, LOBES);
    gout.tone = clamp((o.tone ?? 0.34) + (next() - 0.5) * 0.3, 0, 1);
    gout.seed = next();
    gout.gravity = 13;
    gout.torn = o.torn ?? 1;
    gout.plane = null;
    if (rays < WALL_RAYS && v > 1.6) {
      rays++;
      const w = core.wallAlong(gout.at.x, gout.at.y, gout.at.z, way.x, way.y, way.z);
      if (w) gout.plane = Object.assign(planes, w);
    }
    ground(core);
    launch(core, seconds * next(), away > near ? 1 : n > 14 ? 2 : 3, o.stain ?? 1);
  }
}

/**
 * The glob that makes a stain already known: it leaves `from` and comes down on `point` when the stain is laid, so no mark
 * appears that nothing was seen to make. False when it would not be seen; the caller lays the stain itself.
 */
export function globTo(core: FxCore, from: THREE.Vector3, point: THREE.Vector3, normal: THREE.Vector3, size: number): boolean {
  turn(core);
  const next = core.globRandom.next, { render } = core.ctx;
  const flow = BloodFlow.globs;
  if (!(flow > 0) || sent >= PER_FRAME || core.globs.ring.highCount > core.globs.ring.cap * 0.8) return false;
  if (render.camera.position.distanceTo(from) > far) return false;
  way.subVectors(point, from);
  const d = way.length();
  if (d < 0.25) return false;
  const t = d / lerp(6.5, 11, next()) + 0.03;
  gout.gravity = 13;
  gout.at.copy(from);
  gout.radius = clamp(size / STAIN_SCALE * 0.8, 0.011, 0.042) * lerp(0.6, 1, Math.min(1, flow * 0.5));
  gout.front.copy(way).divideScalar(t);
  gout.front.y += 0.5 * gout.gravity * t;
  gout.back.copy(gout.front).multiplyScalar(lerp(0.72, 0.9, next()));
  gout.leave = 0.02;
  gout.lobes = 2 + Math.floor(next() * 3);
  gout.tone = 0.3 + 0.4 * next();
  gout.seed = next();
  gout.torn = 0.8;
  if (normal.y > 0.7) { gout.plane = null; gout.floor = point.y; }
  else {
    gout.plane = Object.assign(planes, { x: point.x, y: point.y, z: point.z, nx: normal.x, ny: normal.y, nz: normal.z });
    gout.floor = core.floorAt(from.x, from.y, from.z);
  }
  sent++;
  core.globs.add(gout, core.bloodNow);
  lobe(gout, 0, down);
  mark.time = down.time;
  mark.floor = gout.floor;
  mark.x = point.x; mark.y = point.y; mark.z = point.z;
  mark.vx = down.vx; mark.vy = down.vy; mark.vz = down.vz;
  mark.nx = normal.x; mark.ny = normal.y; mark.nz = normal.z;
  core.stains.book(core.bloodNow + down.time, mark, size);
  return true;
}

/** One of gore's own flying drops (`BloodField.droplet`), which stains by its own rays, drawn. */
export function globDrop(core: FxCore, p: THREE.Vector3, v: THREE.Vector3, size: number, gravity: number): void {
  const next = core.globRandom.next;
  const b = core.blood.begin(core.bloodNow, core.floorAt(p.x, p.y, p.z), null, 0.25 + 0.3 * next(), gravity);
  b.add(p.x, p.y, p.z, v.x, v.y, v.z, clamp(size * 0.09, 0.004, 0.017), 0.045, 0.2, 0, 1.6, next());
}

const mid = new THREE.Vector3(), point = new THREE.Vector3(), rim = new THREE.Vector3();
const SEAM: GlobBurst = { count: 1, speed: 2.4, slow: 0.35, size: 0.02, spread: 0.5, up: 0.35, width: 0.012, seconds: 0.16, stretch: 0.4, leave: 0.07, tone: 0.4 };

/** What falls out all along a blade's cut as it opens. `segments` as `sliceSeamSpray` has them. */
export function globSeam(core: FxCore, segments: readonly number[], normal: THREE.Vector3, scale: number): void {
  const n = Math.floor(segments.length / 9);
  if (!n) return;
  mid.set(0, 0, 0);
  for (let i = 0; i < n; i++) mid.add(point.fromArray(segments, i * 9)).add(rim.fromArray(segments, i * 9 + 3));
  mid.divideScalar(n * 2);
  const count = Math.min(n, Math.round(12 * scale)), next = core.globRandom.next;
  for (let i = 0; i < count; i++) {
    const o = Math.floor((i + next()) * n / count) * 9, u = next();
    point.fromArray(segments, o).lerp(rim.fromArray(segments, o + 3), u);
    rim.subVectors(point, mid);
    if (rim.lengthSq() < 1e-6) continue;
    // Out of the edge, off either half.
    rim.normalize().addScaledVector(normal, (next() - 0.5) * 0.9).normalize();
    globBurst(core, point, rim, SEAM);
  }
}

/**
 * Moves the wound end of a stream and lets fall what left it since the last call. Fills in where that lands, and throws the
 * small drops it knocks up there. `width` 0 stops it: what has left goes on falling.
 */
export function bloodFall(core: FxCore, tip: FallTip, at: THREE.Vector3, v: THREE.Vector3, across: THREE.Vector3, width: number, thick: number, tone: number): void {
  const now = core.bloodNow, next = core.globRandom.next;
  let floor = core.floorAt(at.x, at.y, at.z);
  for (let i = 0; i < 2; i++) {
    const h = Math.max(at.y - floor, 0);
    tip.time = (v.y + Math.sqrt(v.y * v.y + 2 * FALL_GRAVITY * h)) / FALL_GRAVITY;
    tip.land.set(at.x + v.x * tip.time, floor, at.z + v.z * tip.time);
    if (i || tip.time > 1.6) break;
    // Over a step it lands on the lower floor.
    const there = core.floorAt(tip.land.x, at.y, tip.land.z);
    if (there >= floor - 0.02) break;
    floor = there;
  }
  tip.lands = tip.time < 1.6;
  core.falls.add(tip, at, v, across, width, thick, floor, tone, now);
  if (!tip.lands || width < 0.004 || now < tip.splashAt) return;
  tip.splashAt = now + lerp(0.03, 0.075, next()) * (width > 0.02 ? 0.7 : 1);
  const b = core.blood.begin(now, floor, null, 0.12), hard = Math.min(1, tip.time / 0.45);
  for (let i = 0; i < (width > 0.02 ? 3 : 2); i++) {
    const a = next() * Math.PI * 2, out = lerp(0.25, 1.25, next()) * hard, up = lerp(0.6, 1.9, next()) * hard;
    b.add(tip.land.x + across.x * width * (next() - 0.5), floor + 0.012, tip.land.z + across.z * width * (next() - 0.5), Math.cos(a) * out, up, Math.sin(a) * out,
      lerp(0.0018, 0.0048, next() ** 2), 0.03, 1, tip.time, 0.6, next());
  }
}
