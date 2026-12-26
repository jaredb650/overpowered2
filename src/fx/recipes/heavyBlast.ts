/**
 * The Guided Heavy Missile's blast, everything of it that is looked at (docs/notes/fx.md, "The heavy missile"). The body of
 * it is the ray-marched fireball (layers/fireVolume.ts); this is what flies out of it: the flash, the pressure wall and the
 * dust that wall lifts, the fan of earth, burning wreckage on smoke trails, ground fires, embers and haze. All of it is
 * booked here on the frame of the blast and runs on the world clock. megaBlast.ts keeps the damage, the shake and the sound.
 */
import * as THREE from 'three';
import { clamp, rand, TAU } from '../../core/math';
import { FlashSetting } from '../../render/post/PostState';
import type { FxCore } from '../core';
import { hot } from '../layers/shared';
import { SmokeMode } from '../layers/smoke';
import { FIRE, SPARK } from '../palette';
import { EARTH, RUBBLE } from './explosions';

export const HEAVY = {
  /** The pressure wall: the speed and reach of the push itself (megaBlast.ts). */
  waveSpeed: 85,
  waveReach: 70,
  dustRings: 8,
  surge: 44,
  jets: 24,
  /** Burning pieces, and the puffs booked along each one's arc. */
  brands: 9,
  puffs: 24,
  chunks: 110,
  sparks: 170,
  embers: 170,
  fires: 26,
  haze: 12,
  /** Most smoke records one blast books, of its ring's 2000: three at once must leave the first one standing. */
  smokeCap: 800,
} as const;

const GRAVITY = -20;
const WHITE = hot(0xfff0d8, 30);
const RAYS = hot(0xffc680, 14);
const BRAND = hot(0xff6a18, 5.5);
const CHAR = hot(0x2b2724, 0.8);
const TRAIL = hot(0x8f8b86, 0.8);
const HAZE = hot(0x59554f, 0.8);
const _p = new THREE.Vector3();

export function heavyBlast(core: FxCore, at: THREE.Vector3, scale: number): void {
  const { x, z } = at;
  const probed = core.floorAt(x, at.y, z);
  // Off in the air (a drone, the 18 s fuse): the ball hangs where it went off and digs nothing.
  const grounded = at.y - probed < 14 * scale;
  const floor = grounded ? probed : at.y - 8 * scale;
  const { render } = core.ctx;
  const quality = render.qualityLevel ?? 2;
  // The second of two at once is thinner: the ring holds what is already burning.
  const k = (quality === 0 ? 0.5 : quality === 1 ? 0.75 : 1) / (1 + 0.5 * core.fire.count);
  const n = (count: number) => Math.max(1, Math.round(count * k));
  const now = core.now;
  const b = core.birth;
  const s = core.heavySmoke;
  const pal = grounded && core.surfaceAt(x, at.y, z) === 'dirt' ? EARTH : RUBBLE;

  core.fire.add(x, floor, z, b, scale);
  flash(core, x, floor + 9 * scale, z, scale);

  core.walls.add(x, floor + 1, z, now, HEAVY.waveSpeed, HEAVY.waveReach * scale, floor, 0.62, 0.9, 2 * scale, 0.7, true);

  if (grounded) {
    // Dust stands up off the floor where the wall has just been, and is dragged after it.
    for (let j = 0; j < HEAVY.dustRings; j++) {
      const r = (12 + (HEAVY.waveReach - 14) * (j / (HEAVY.dustRings - 1))) * scale;
      const birth = now + r / HEAVY.waveSpeed;
      const far = j / (HEAVY.dustRings - 1);
      const count = n(20 + 14 * far);
      const turn = rand(0, TAU);
      for (let i = 0; i < count; i++) {
        const a = turn + ((i + rand(-0.4, 0.4)) / count) * TAU;
        const c = Math.cos(a), d = Math.sin(a);
        const size = rand(2.2, 4.6) * (1 + 0.5 * far) * scale;
        const out = rand(14, 26) * (1 - 0.45 * far) * scale;
        s.begin(i % 3 ? pal.dark : pal.puff, 0.5 * (1 - 0.45 * far), birth + rand(0, 0.05), rand(1.7, 3.2), size * 0.5, size * 1.4, 1.7, 0.35, 0.6, SmokeMode.Soot);
        s.add(x + c * r, floor + size * 0.3, z + d * r, c * out, rand(1.5, 5), d * out, rand(-0.7, 0.7));
      }
    }
    // The surge: thick, low, rolling out from under the fire long after the wall has gone.
    const surge = n(HEAVY.surge);
    for (let i = 0; i < surge; i++) {
      const a = (i / surge) * TAU + rand(-0.12, 0.12);
      const c = Math.cos(a), d = Math.sin(a);
      const size = rand(5, 9) * scale;
      const out = rand(26, 58) * scale;
      s.begin(i % 3 === 0 ? pal.dark : i % 3 === 1 ? pal.puff : CHAR, rand(0.5, 0.75), b + rand(0.02, 0.14), rand(3.2, 5.6),
        size * 0.4, size, 1.5, 0.25, 0.4, SmokeMode.Backlit);
      s.add(x + c * 13 * scale, floor + size * 0.32, z + d * 13 * scale, c * out, rand(0.5, 3), d * out, rand(-0.6, 0.6));
    }
    // The fan: jets of earth thrown clear of the ball, each a string of knots that lags and swells behind its tip.
    const jets = n(HEAVY.jets);
    for (let i = 0; i < jets; i++) {
      const a = (i / jets) * TAU + rand(-0.13, 0.13);
      const lean = rand(0.5, 1.15);
      const drive = rand(62, 112) * scale;
      const vx = Math.cos(a) * Math.sin(lean) * drive, vz = Math.sin(a) * Math.sin(lean) * drive, vy = Math.cos(lean) * drive;
      for (let j = 0; j < 7; j++) {
        const q = 1 - j * 0.075;
        const size = (2 + j * 0.75) * rand(0.85, 1.2) * scale;
        s.begin(j < 4 || i % 3 ? CHAR : pal.dark, 0.8 - j * 0.07, b + j * 0.012, rand(1.6, 2.3) + j * 0.12, size * 0.55, size * 1.7, 1.35, -13, 0.36, SmokeMode.Soot);
        // Clear of the fire from the first frame: what starts inside it is never seen.
        s.add(x + Math.cos(a) * 9 * scale, floor + 3 * scale, z + Math.sin(a) * 9 * scale, vx * q, vy * q, vz * q, rand(-1.2, 1.2));
      }
    }
  }

  const stones = core.chips.begin('shard', pal.chunk, b, 4.6, GRAVITY, floor, 0.24, 0.5, 3.4);
  for (let i = n(HEAVY.chunks); i > 0; i--) {
    const a = rand(0, TAU), out = rand(6, 34) * scale;
    stones.add(x, floor + 1.5, z, Math.cos(a) * out, rand(12, 40) * scale, Math.sin(a) * out, rand(0.12, 0.42) * scale, rand(-9, 9), rand(-9, 9), rand(-9, 9));
  }

  // Burning wreckage. The pieces fly on nothing but gravity, so their smoke can be laid along the arc now.
  const brands = n(HEAVY.brands);
  const lump = core.chips.begin('shard', BRAND, b, 4, GRAVITY, floor, 0.2, 0.4, 2.4);
  for (let i = 0; i < brands; i++) {
    const a = (i / brands) * TAU + rand(-0.25, 0.25);
    const out = rand(13, 27) * scale, vy = rand(24, 41) * scale;
    const vx = Math.cos(a) * out, vz = Math.sin(a) * out;
    const fall = (2 * vy) / -GRAVITY;
    lump.setLife(fall + 1);
    lump.add(x, floor + 1.5, z, vx, vy, vz, rand(0.4, 0.75) * scale, rand(-7, 7), rand(-7, 7), rand(-7, 7));
    // The flame on it falls as it falls.
    for (let j = 0; j < 2; j++) {
      s.begin(FIRE.amber, 1, b, fall * rand(0.8, 1), 1.5 * scale, 1.1 * scale, 0.01, GRAVITY, 0.2, SmokeMode.Fire);
      s.add(x, floor + 1.5, z, vx, vy, vz, rand(-3, 3));
    }
    for (let j = 0; j < HEAVY.puffs; j++) {
      const t = 0.3 + ((fall - 0.35) * j) / (HEAVY.puffs - 1);
      const size = rand(1.6, 2.3) * scale;
      s.begin(CHAR, 0.66, b + t, rand(1.5, 2.8), size * 0.7, size * 1.9, 2, 0.7, 0.4, SmokeMode.Soot);
      s.add(x + vx * t, Math.max(floor + 0.4, floor + 1.5 + vy * t + 0.5 * GRAVITY * t * t), z + vz * t, vx * 0.08, 0.3, vz * 0.08, rand(-1, 1));
    }
  }

  const sparks = core.streaks.begin(SPARK.orange, b, 1, -13, floor, 0.045, 4.5, 0.55);
  for (let i = n(HEAVY.sparks); i > 0; i--) {
    const a = rand(0, TAU), up = rand(0.02, 1), v = rand(34, 92) * scale, h = Math.sqrt(1 - up * up);
    sparks.setLife(rand(0.7, 2.3));
    sparks.add(x, floor + 5 * scale, z, Math.cos(a) * h * v, up * v, Math.sin(a) * h * v, rand(0.05, 0.13));
  }
  // Embers rain through the smoke for as long as it stands.
  for (let i = n(HEAVY.embers); i > 0; i--) {
    const a = rand(0, TAU), r = 32 * Math.sqrt(Math.random()) * scale;
    const e = core.streaks.begin(SPARK.ember, b + rand(0.3, 3.8), rand(1.8, 3.8), rand(-1.6, 0.9), floor, 0.05, 0.3, 0.8, 1.6);
    e.add(x + Math.cos(a) * r, floor + rand(2, 38) * scale, z + Math.sin(a) * r, rand(-3, 3), rand(-1, 4), rand(-3, 3), rand(0.035, 0.075));
  }

  if (grounded) {
    const fires = n(HEAVY.fires);
    for (let i = 0; i < fires; i++) {
      const a = i * 2.39996, r = (5 + 21 * Math.sqrt((i + 0.5) / fires)) * scale;
      const size = rand(1.4, 3) * scale;
      // The same tongue lit again as it dies, each time smaller.
      for (let j = 0; j < 3; j++) {
        const q = 1 - j * 0.24;
        s.begin(i % 2 ? FIRE.orange : FIRE.amber, 1, b + 0.5 + i * 0.03 + j * 1.45, rand(1.5, 2), size * 0.7 * q, size * q, 4, 1.7, 0.05, SmokeMode.Flame);
        s.add(x + Math.cos(a) * r, floor + 0.05, z + Math.sin(a) * r, 0, 0, 0, rand(-1.3, 1.3));
      }
    }
    const haze = n(HEAVY.haze);
    for (let i = 0; i < haze; i++) {
      const a = (i / haze) * TAU + rand(-0.3, 0.3), r = rand(8, 34) * scale;
      const size = rand(9, 15) * scale;
      s.begin(HAZE, 0.3, b + rand(1.2, 3), rand(6, 8.5), size * 0.6, size, 0.5, 0.25, 0.7, SmokeMode.Soot);
      s.add(x + Math.cos(a) * r, floor + size * 0.35, z + Math.sin(a) * r, rand(0, 1.4), rand(0.1, 0.6), rand(-0.6, 0.6), rand(-0.15, 0.15));
    }
  }
}

/** The missile's exhaust: a hot jet at the nozzle and a fat rope of smoke that stands in the air for seconds, lit from the front. */
export function heavyTrail(core: FxCore, at: THREE.Vector3, dir: THREE.Vector3): void {
  const { x, y, z } = at;
  const b = core.birth;
  const s = core.heavySmoke;
  const size = rand(1.7, 2.5);
  s.begin(TRAIL, 0.62, b, rand(2.8, 3.8), 0.5, size, 1.6, 0.3, 0.3, SmokeMode.Backlit);
  s.add(x - dir.x, y - dir.y, z - dir.z, rand(-0.7, 0.7) - dir.x * 5, rand(-0.5, 0.7) - dir.y * 5, rand(-0.7, 0.7) - dir.z * 5, rand(-0.8, 0.8));
  s.begin(FIRE.amber, 1, b, rand(0.13, 0.2), 0.75, 0.55, 2, 0, 0.1, SmokeMode.Fire);
  s.add(x, y, z, dir.x * 7, dir.y * 7, dir.z * 7, rand(-3, 3));
  const st = core.streaks.begin(SPARK.orange, b, rand(0.3, 0.7), -9, -1e6, 0.04, 0.9, 1);
  for (let i = 0; i < 2; i++) st.add(x, y, z, rand(-4, 4) - dir.x * 12, rand(-4, 4) - dir.y * 12, rand(-4, 4) - dir.z * 12, rand(0.015, 0.035));
}

/** One blink of white and then a street lit orange. The eye gets less of it with "Reduce screen flashes" on, the street does not. */
function flash(core: FxCore, x: number, y: number, z: number, scale: number): void {
  const { render } = core.ctx;
  const now = core.now;
  const calm = FlashSetting.reduced ? 0.45 : 1;
  core.flashes.star(x, y, z, WHITE, 27 * scale * calm, now, 0.11, 0, 0, 1.15, 0.7, 40 * calm);
  if (calm === 1) core.flashes.star(x, y, z, RAYS, 74 * scale, now, 0.13, 15, 0.09, 0.7, 0.3, 16);
  core.heavySmoke.begin(FIRE.glow, 1, now, 0.7, 46 * scale, 58 * scale, 6, 0, 0.75, SmokeMode.Glow);
  core.heavySmoke.add(x, y, z, 0, 0, 0, 0);

  const lights = render.lights;
  _p.set(x, y + 7 * scale, z);
  lights?.flash?.(_p, 0xffe9c8, 26000 * scale, 230 * scale, 0.42);
  lights?.flash?.(_p, 0xff7a26, 19000 * scale, 220 * scale, 2.7);
  _p.y = y - 3 * scale;
  lights?.flash?.(_p, 0xff5a14, 2400 * scale, 110 * scale, 6);

  const near = clamp(1 - render.camera.position.distanceTo(_p) / (190 * scale));
  render.post?.exposurePulse?.(1.5 * near, 0, 0.035, 0.2, 0xfff0dc, 0.22 * near);
}
