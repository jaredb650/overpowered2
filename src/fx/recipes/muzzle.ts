import * as THREE from 'three';
import { rand } from '../../core/math';
import type { MuzzleKind, TracerKind } from '../../core/contracts';
import type { FxCore } from '../core';
import { SmokeMode } from '../layers/smoke';
import type { FlashLayer } from '../layers/flashes';
import { hot, type Rgb } from '../layers/shared';
import { SMOKE, SPARK } from '../palette';
import { wake, wakeMuzzle } from './sabot';

interface MuzzleFx {
  color: Rgb;
  /** Star radius, in meters. */
  size: number;
  points: number;
  inner: number;
  /** Flame petals along the barrel. */
  petals: number;
  petalLength: number;
  /** Seconds. Two frames at 60 fps by default: on, then gone. */
  life: number;
  light: THREE.ColorRepresentation;
  lightPower: number;
  lightRadius: number;
  /** Size of the wisp left at the muzzle, 0 for none. */
  wisp: number;
  sparks: number;
}

const FLASH = 0.03;

const MUZZLES: Record<MuzzleKind, MuzzleFx> = {
  smg: {
    color: hot(0xffff00, 2), size: 0.2, points: 5, inner: 0.22, petals: 1, petalLength: 0.5, life: FLASH,
    light: 0xffd070, lightPower: 4, lightRadius: 7, wisp: 0.05, sparks: 0,
  },
  rifle: {
    color: hot(0xffcc33, 2.2), size: 0.26, points: 6, inner: 0.2, petals: 2, petalLength: 0.7, life: FLASH,
    light: 0xffc060, lightPower: 5, lightRadius: 9, wisp: 0.07, sparks: 0,
  },
  shotgun: {
    color: hot(0xffaa00, 2), size: 0.42, points: 8, inner: 0.24, petals: 3, petalLength: 0.9, life: FLASH * 1.4,
    light: 0xffa850, lightPower: 8, lightRadius: 11, wisp: 0.18, sparks: 9,
  },
  rocket: {
    color: hot(0xff6600, 1.9), size: 0.5, points: 7, inner: 0.3, petals: 2, petalLength: 1.1, life: 0.05,
    light: 0xff8840, lightPower: 8, lightRadius: 12, wisp: 0.34, sparks: 12,
  },
  autocannon: {
    color: hot(0xffaa00, 2.2), size: 0.72, points: 8, inner: 0.2, petals: 3, petalLength: 1.7, life: 0.05,
    light: 0xffb050, lightPower: 13, lightRadius: 15, wisp: 0.3, sparks: 10,
  },
  plasma: {
    color: hot(0x33ddff, 2.2), size: 0.3, points: 6, inner: 0.32, petals: 1, petalLength: 0.6, life: 0.05,
    light: 0x55ccff, lightPower: 5, lightRadius: 9, wisp: 0, sparks: 5,
  },
  railgun: {
    color: hot(0xbfe8ff, 3), size: 0.55, points: 4, inner: 0.1, petals: 1, petalLength: 1.4, life: 0.06,
    light: 0x99ddff, lightPower: 13, lightRadius: 16, wisp: 0.14, sparks: 8,
  },
  minigun: {
    color: hot(0xffee33, 2), size: 0.17, points: 4, inner: 0.2, petals: 1, petalLength: 0.45, life: 0.02,
    light: 0xffd070, lightPower: 3, lightRadius: 6, wisp: 0, sparks: 0,
  },
  revolver: {
    color: hot(0xffcc55, 2.4), size: 0.36, points: 6, inner: 0.16, petals: 2, petalLength: 0.8, life: FLASH * 1.3,
    light: 0xffc070, lightPower: 8, lightRadius: 11, wisp: 0.12, sparks: 5,
  },
  flame: {
    color: hot(0xff8822, 2), size: 0.14, points: 5, inner: 0.4, petals: 0, petalLength: 0, life: 0.05,
    light: 0xff7a30, lightPower: 2, lightRadius: 6, wisp: 0, sparks: 0,
  },
  enemy: {
    color: hot(0xff5522, 1.9), size: 0.3, points: 5, inner: 0.22, petals: 1, petalLength: 0.6, life: FLASH,
    light: 0xff6030, lightPower: 3, lightRadius: 6, wisp: 0, sparks: 0,
  },
  // The SMG through its suppressor: a small dim star at the can's mouth, barely a light, no petals and no wisp.
  suppressed: {
    color: hot(0xffd890, 1.3), size: 0.08, points: 4, inner: 0.35, petals: 0, petalLength: 0, life: FLASH,
    light: 0xffc070, lightPower: 0.8, lightRadius: 3, wisp: 0.02, sparks: 0,
  },
  // Harrow: a four-point cross with long side jets, whiter than the SMG's star, so the two read apart on slot 1.
  carbine: {
    color: hot(0xffe0a0, 2.4), size: 0.3, points: 4, inner: 0.14, petals: 3, petalLength: 0.85, life: FLASH,
    light: 0xffd090, lightPower: 6, lightRadius: 10, wisp: 0.08, sparks: 3,
  },
  // Rivet: a small tight pop, gone in a frame.
  pistol: {
    color: hot(0xfff0b0, 2.2), size: 0.15, points: 6, inner: 0.3, petals: 1, petalLength: 0.32, life: FLASH * 0.8,
    light: 0xffd890, lightPower: 3, lightRadius: 6, wisp: 0.04, sparks: 0,
  },
  // Quiver: one tube's ignition. Smaller than the ROCKET's and over in a blink, so four in 0.3 s read as four, not one smear.
  quiver: {
    color: hot(0xff7a20, 2), size: 0.34, points: 6, inner: 0.3, petals: 2, petalLength: 0.8, life: 0.04,
    light: 0xff8a40, lightPower: 6, lightRadius: 10, wisp: 0.26, sparks: 8,
  },
  // Sabot: a cold blue-white lance of a flash. No fireball, because nothing in the round burns.
  sabot: {
    color: hot(0xbfe0ff, 2.6), size: 0.5, points: 4, inner: 0.1, petals: 2, petalLength: 2.1, life: 0.05,
    light: 0xa8d0ff, lightPower: 12, lightRadius: 15, wisp: 0.22, sparks: 14,
  },
  // The enemy Sniper's: the Sabot's lance in his laser's crimson, so an incoming round reads as his.
  snipe: {
    color: hot(0xff3050, 2.6), size: 0.45, points: 4, inner: 0.1, petals: 2, petalLength: 1.8, life: 0.05,
    light: 0xff4060, lightPower: 10, lightRadius: 14, wisp: 0.18, sparks: 8,
  },
  // The 20 mm rotary gun: a fat orange ball with three tongues, twenty-five times a second, so it burns as one ragged fire
  // at the muzzle. Nearly twice the size of the old minigun's star, and no bigger: at this rate it is on screen most of the
  // time, beside the crosshair. No wisp: the barrels' own smoke would hide the gun.
  rotary: {
    color: hot(0xffa820, 2.2), size: 0.32, points: 7, inner: 0.3, petals: 3, petalLength: 0.9, life: FLASH,
    light: 0xffb050, lightPower: 9, lightRadius: 12, wisp: 0, sparks: 3,
  },
  // The heavy machine gun: a cross thrown sideways by the brake, with long jets, eight times a second.
  hmg: {
    color: hot(0xffc060, 2.4), size: 0.52, points: 4, inner: 0.13, petals: 3, petalLength: 1.5, life: 0.045,
    light: 0xffb860, lightPower: 12, lightRadius: 14, wisp: 0.2, sparks: 9,
  },
  // Hyper Mag Rebarrel: colossal hand-cannon blast paired with twin blazing fire rings expanding from the muzzle.
  hypermag: {
    color: hot(0xff8c1a, 2.9), size: 0.56, points: 8, inner: 0.22, petals: 4, petalLength: 1.35, life: 0.06,
    light: 0xff9230, lightPower: 14, lightRadius: 17, wisp: 0.34, sparks: 18,
  },
};

const _side = new THREE.Vector3();
const AUTOCANNON_SECOND = hot(0xffff00, 2.4);
const HYPER_RING_OUTER = hot(0xff5208, 3.6);
const HYPER_RING_INNER = hot(0xffd25a, 4.6);
const HYPER_RING_CORE = hot(0xfff4d0, 4.0);

function stack(
  layer: FlashLayer, f: MuzzleFx, x: number, y: number, z: number, dx: number, dy: number, dz: number, birth: number, scale: number,
): void {
  // Crisp star facing the eye. Spikes are re-rolled per shot, so automatic fire strobes rather than repeats.
  layer.star(x, y, z, f.color, f.size * scale * rand(0.85, 1.15), birth, f.life, f.points, f.inner, 0.85, 0.5, 5);
  for (let i = 0; i < f.petals; i++) {
    // Slight fan so a side view gets a flower and not a single spike.
    const a = (i - (f.petals - 1) / 2) * 0.28;
    _side.set(dx + a * dz, dy + (i % 2 ? a : -a) * 0.4, dz - a * dx).normalize();
    layer.petal(x, y, z, _side.x, _side.y, _side.z, f.color, f.petalLength * scale * rand(0.8, 1.2), f.size * scale * 0.42, birth, f.life, 0.85, 0.5, 4);
  }
}

/** Inside this range the shooter is the camera, and the flash must draw over the viewmodel. */
const OWN_GUN = 3;

const _v = new THREE.Vector3();
const _d = new THREE.Vector3();

export function muzzleFlash(core: FxCore, position: THREE.Vector3, dir: THREE.Vector3, kind: MuzzleKind, view: boolean): void {
  const f = MUZZLES[kind];
  const { x, y, z } = position;
  const birth = core.playerNow;
  const r = core.ctx.render;
  let layer = core.muzzle;
  let px = x, py = y, pz = z, dx = dir.x, dy = dir.y, dz = dir.z, scale = 1;
  let inView = false;

  if (core.muzzleView) {
    if (view) {
      layer = core.muzzleView;
      inView = true;
    } else if (r.camera.position.distanceToSquared(position) < OWN_GUN * OWN_GUN) {
      // The viewmodel is drawn in its own depth slice, so a world-space flash at the muzzle would be
      // hidden by the gun that fired it. The two cameras share an eye and a depth axis, so only x and
      // y differ, by the ratio of their FOV tangents.
      const k = Math.tan((r.camera.fov * Math.PI) / 360) / Math.tan((r.viewCamera.fov * Math.PI) / 360);
      _v.copy(position).applyMatrix4(r.camera.matrixWorldInverse);
      _v.x /= k;
      _v.y /= k;
      _v.applyMatrix4(r.viewCamera.matrixWorld);
      _d.copy(dir).transformDirection(r.camera.matrixWorldInverse);
      _d.x /= k;
      _d.y /= k;
      _d.transformDirection(r.viewCamera.matrixWorld);
      layer = core.muzzleView;
      px = _v.x; py = _v.y; pz = _v.z;
      dx = _d.x; dy = _d.y; dz = _d.z;
      scale = 1 / k;
      inView = true;
    }
  }
  stack(layer, f, px, py, pz, dx, dy, dz, birth, scale);

  // The autocannon's two-stage flash, the best one in the first game: big orange, then small yellow.
  if (kind === 'autocannon') {
    layer.star(px, py, pz, AUTOCANNON_SECOND, f.size * 0.5 * scale, birth + 0.05, 0.05, 8, 0.2, 1, 0.4, 4);
  }
  // Hyper Mag Rebarrel: big blazing expanding fire ring right off the muzzle crown (view + world).
  if (kind === 'hypermag') {
    const rings = inView && core.muzzleRingsView ? core.muzzleRingsView : core.muzzleRings;
    const dl = Math.hypot(dx, dy, dz) || 1;
    const nx = dx / dl, ny = dy / dl, nz = dz / dl;
    // Slight push forward past the muzzle lip so the ring frames the bore cleanly.
    const rx = px + nx * 0.07 * scale;
    const ry = py + ny * 0.07 * scale;
    const rz = pz + nz * 0.07 * scale;
    // Outer thick blazing orange-red fire ring.
    rings.add(rx, ry, rz, nx, ny, nz, HYPER_RING_OUTER, 0.95, birth, 0.145, 0.54 * scale, 0.28, 1, 0.25);
    // Inner white-gold flame ring expanding just behind the outer halo.
    rings.add(rx + nx * 0.03 * scale, ry + ny * 0.03 * scale, rz + nz * 0.03 * scale, nx, ny, nz, HYPER_RING_INNER, 1.0, birth, 0.105, 0.36 * scale, 0.34, 1, 0.55);
    // Punchy hot core ring right at detonation.
    rings.add(px, py, pz, nx, ny, nz, HYPER_RING_CORE, 0.9, birth, 0.075, 0.22 * scale, 0.42, 1, 0.85);
    // Secondary fiery bloom star a moment later so the muzzle flash lingers with hand-cannon weight.
    layer.star(rx, ry, rz, HYPER_RING_OUTER, f.size * 0.72 * scale, birth + 0.035, 0.065, 7, 0.32, 0.9, 0.45, 4);
  }

  r.lights.flash(position, f.light, f.lightPower, f.lightRadius, kind === 'hypermag' ? 0.1 : 0.06);
  if (kind === 'sabot' || kind === 'snipe') wakeMuzzle(core, position, dir, kind);

  if (f.wisp > 0) {
    const s = core.smoke;
    s.begin(SMOKE.light, 0.26, core.birth, rand(0.4, 0.7), f.wisp, f.wisp * 3.2, 3.5, 0.9, 0.2, SmokeMode.Lit);
    s.add(x + dir.x * 0.1, y + dir.y * 0.1, z + dir.z * 0.1, dir.x * 2.2, dir.y * 2.2 + 0.2, dir.z * 2.2, rand(-1, 1));
  }
  if (f.sparks > 0) {
    const s = core.streaks.begin(SPARK.amber, core.birth, 0.28, -14, -1e6, 0.018, 0.5);
    for (let i = 0; i < f.sparks; i++) {
      const v = rand(12, 28);
      s.add(x, y, z, dir.x * v + rand(-3.5, 3.5), dir.y * v + rand(-3.5, 3.5), dir.z * v + rand(-3.5, 3.5), rand(0.008, 0.016));
    }
  }
}

interface TracerFx {
  color: Rgb;
  width: number;
  speed: number;
  length: number;
  core: number;
  minPx: number;
}

const TRACERS: Record<TracerKind, TracerFx> = {
  bullet: { color: hot(0xffc040, 3), width: 0.013, speed: 520, length: 11, core: 6, minPx: 1.1 },
  heavy: { color: hot(0xffa030, 3), width: 0.032, speed: 340, length: 18, core: 6, minPx: 1.5 },
  hellfire: { color: hot(0xff5a10, 3), width: 0.036, speed: 340, length: 12, core: 4.5, minPx: 1.6 },
  bloodthirst: { color: hot(0xff1020, 3), width: 0.022, speed: 520, length: 14, core: 3.5, minPx: 1.3 },
  berserk: { color: hot(0xff22aa, 3), width: 0.026, speed: 520, length: 15, core: 4, minPx: 1.4 },
  plasma: { color: hot(0x33ddff, 3), width: 0.05, speed: 180, length: 5, core: 6, minPx: 1.6 },
  rail: { color: hot(0x88ccff, 3), width: 0.05, speed: 1600, length: 90, core: 8, minPx: 2 },
  enemy: { color: hot(0xff3020, 3), width: 0.022, speed: 170, length: 6, core: 3.5, minPx: 1.4 },
  carbine: { color: hot(0xffe0a0, 3), width: 0.02, speed: 700, length: 20, core: 6, minPx: 1.3 },
  pistol: { color: hot(0xffd070, 3), width: 0.011, speed: 480, length: 6, core: 6, minPx: 1 },
  // 12 km/s: a 240 m shot crosses in 20 ms, a frame or so, so the dart reads as instant and every segment past each wall lands together.
  sabot: { color: hot(0x9fd0ff, 3.4), width: 0.05, speed: 12000, length: 120, core: 9, minPx: 2 },
  scout: { color: hot(0xd6e1eb, 1.5), width: 0.006, speed: 900, length: 24, core: 3, minPx: 0.6 },
  // The Awl's extended barrel: near three times as fast and long, a hotter core, a held line in its wake (sabot.ts).
  scoutLong: { color: hot(0xe6f1ff, 2.4), width: 0.008, speed: 2600, length: 70, core: 5, minPx: 0.9 },
  snipe: { color: hot(0xff1040, 3.4), width: 0.035, speed: 12000, length: 120, core: 6, minPx: 2 },
  // The ammo mods' (mods.ts): AP a cold blue-white streak, quick and thin; HP a short dull red.
  ap: { color: hot(0xb8dcff, 3), width: 0.016, speed: 760, length: 18, core: 6, minPx: 1.2 },
  hp: { color: hot(0xff5030, 3), width: 0.02, speed: 460, length: 8, core: 4.5, minPx: 1.2 },
  plusP: { color: hot(0xffeed6, 2), width: 0.013, speed: 600, length: 11, core: 5, minPx: 1.1 },
  // Flechettes: a swarm of needles, cold steel, thin and quicker than buckshot. API: AP's streak, red. Raufoss: fatter and
  // whiter-hot than the Piledriver's ball.
  flechette: { color: hot(0xe6f2ff, 3.4), width: 0.008, speed: 640, length: 12, core: 7, minPx: 1.1 },
  api: { color: hot(0xff0c0c, 2), width: 0.024, speed: 760, length: 22, core: 3, minPx: 1.5 },
  dragon: { color: hot(0xff7818, 4.4), width: 0.036, speed: 220, length: 10, core: 6.5, minPx: 1.8 },
  raufoss: { color: hot(0xffc860, 4.2), width: 0.05, speed: 400, length: 26, core: 9, minPx: 2 },
};

export function tracer(core: FxCore, from: THREE.Vector3, to: THREE.Vector3, kind: TracerKind): void {
  const f = TRACERS[kind];
  core.lines.tracer(from, to, f.color, f.width, core.birth, f.speed, f.length, f.core, f.minPx);
  if (kind === 'sabot' || kind === 'snipe' || kind === 'scout' || kind === 'scoutLong') wake(core, from, to, kind);
}
