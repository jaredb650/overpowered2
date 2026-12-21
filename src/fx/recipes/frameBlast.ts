import * as THREE from 'three';
import type { MuzzleOptions } from '../../core/contracts';
import { rand } from '../../core/math';
import type { FxCore } from '../core';
import { hot } from '../layers/shared';
import { SmokeMode } from '../layers/smoke';

type Gun = NonNullable<MuzzleOptions['frame']>;

// Length and radius in world metres. Each weapon spends its energy in a different direction.
const GUNS = {
  gatling:     { length: 2.9, radius: 0.54, ports: 0,    life: 0.058, power: 19, sparks:  4 },
  grenade:     { length: 2.6, radius: 0.93, ports: 0,    life: 0.088, power: 32, sparks: 12 },
  shotgun:     { length: 3.4, radius: 1.19, ports: 1.76, life: 0.092, power: 47, sparks: 31 },
  cluster:     { length: 4.1, radius: 1.12, ports: 2.55, life: 0.092, power: 55, sparks: 24 },
  rotary:      { length: 3.7, radius: 0.67, ports: 0,    life: 0.065, power: 26, sparks:  5 },
  vulcan30:    { length: 4.5, radius: 0.79, ports: 0,    life: 0.048, power: 32, sparks:  5 },
  cannon40:    { length: 4.3, radius: 0.98, ports: 2.15, life: 0.083, power: 51, sparks: 23 },
  howitzer105: { length: 5.6, radius: 1.43, ports: 4.1,  life: 0.114, power: 86, sparks: 60 },
} as const satisfies Record<Gun, object>;

const THROAT = hot(0xffd577, 3.4);
const FLAME = hot(0xff930e, 2.8);
const POWDER = hot(0xffae29, 6.2);
const HAZE = hot(0xb5b9c2, 0.84);
const axis = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3();
const tip = new THREE.Vector3(), jet = new THREE.Vector3(), velocity = new THREE.Vector3();

/** The barrels and released gas share the world's depth buffer, including in the pilot's seat. */
export function frameBlast(core: FxCore, at: THREE.Vector3, dir: THREE.Vector3, gun: Gun): void {
  const { length, radius, ports, life, power, sparks } = GUNS[gun];
  const { muzzle, smoke, streaks, now, playerNow: birth } = core;
  const { camera, lights } = core.ctx.render;
  axis.copy(dir).normalize();
  right.set(-axis.z, 0, axis.x);
  if (right.lengthSq() < 1e-8) right.set(1, 0, 0);
  else right.normalize();
  up.crossVectors(right, axis);
  const close = camera.position.distanceToSquared(at) < 64;
  const size = radius * rand(0.91, 1.1) * (close ? 1 : 1.22);
  const reach = length * rand(0.83, 1.14) * (close || ports ? 1 : 1.36);
  const phase = birth * 54 + rand(-0.24, 0.24);

  // White ignition at the lip. The forward jet widens and rolls into amber gas past it.
  tip.copy(at).addScaledVector(axis, size * 0.24);
  muzzle.star(tip.x, tip.y, tip.z, THROAT, size, birth, life * 0.77, 0, 0, 1.32, 0.5, 4.5);
  muzzle.petal(at.x, at.y, at.z, axis.x, axis.y, axis.z, THROAT, reach, size * 0.67, birth, life, 1.23, 0.5, 3.6);
  lights.flash(tip, 0xffad50, power, 12 + radius * 7, life * 1.35);
  for (let i = 0; i < 3; i++) {
    const angle = phase + i * Math.PI * 2 / 3;
    const spread = rand(0.26, 0.57);
    jet.copy(axis).addScaledVector(right, Math.cos(angle) * spread).addScaledVector(up, Math.sin(angle) * spread).normalize();
    muzzle.petal(at.x, at.y, at.z, jet.x, jet.y, jet.z, FLAME, reach * rand(0.48, 0.87),
      size * 0.68, birth + i * 0.004, life * 0.88, 1.42, 0.4, 1.2);
  }
  // Seen over a shoulder, the breech masks the ignition. A second pulse travels
  // beyond the barrel assembly, still depth-tested against the Frame and cover.
  if (!ports && !close) {
    tip.copy(at).addScaledVector(axis, reach * 0.55);
    muzzle.star(tip.x, tip.y, tip.z, FLAME, size * 1.72, birth + 0.009, life, 0, 0, 1.45, 0.45, 2.6);
  }
  tip.copy(at).addScaledVector(axis, reach * (close || ports ? 0.26 : 0.41));
  velocity.copy(axis).multiplyScalar(reach * 3.8);
  smoke.begin(FLAME, 0.84, now + 0.007, life * 1.28, size * 0.44, size * 1.24, 7, 1, 0.3, SmokeMode.Jet)
    .add(tip.x, tip.y, tip.z, velocity.x, velocity.y, velocity.z, 1);
  smoke.begin(HAZE, ports ? 0.21 : 0.12, now + 0.022, ports ? 0.52 : 0.32,
    size * 0.42, size * 1.54, 5.2, 2, 0.3, SmokeMode.Backlit)
    .add(tip.x, tip.y, tip.z, velocity.x, velocity.y, velocity.z, -1.8);

  // Paired brake clouds race away from the barrel, then cool in place. Keep the inboard
  // cloud below the crosshair when viewed from the seat. Spectators see the full wingspan.
  if (ports) {
    const inboard = close ? Math.sign(velocity.subVectors(camera.position, at).dot(right)) : 0;
    for (let side = -1; side <= 1; side += 2) {
      const inner = side === inboard;
      const span = ports * (inner ? 0.48 : 1.12);
      const breadth = size * (inner ? 0.64 : 1);
      tip.copy(at).addScaledVector(axis, -0.16).addScaledVector(right, side * size * 0.17);
      for (let i = 0; i < 3; i++) {
        jet.copy(right).multiplyScalar(side).addScaledVector(axis, 0.31 * i - 0.16)
          .addScaledVector(up, rand(-0.19, 0.19)).normalize();
        muzzle.petal(tip.x, tip.y, tip.z, jet.x, jet.y, jet.z, FLAME, span * rand(0.86, 1.14),
          breadth * 0.57, birth + i * 0.009, life * 0.83, 1.46, 0.4, 1.7);
      }
      for (let i = 0; i < 2; i++) {
        velocity.copy(right).multiplyScalar(side * span * (6.6 + i * 4))
          .addScaledVector(axis, rand(-2, 5)).addScaledVector(up, inner ? rand(-4, 0) : rand(-3, 3));
        smoke.begin(FLAME, 0.83, now + 0.008, life * 1.2, breadth * 0.36, breadth * 1.06, 8, 1, 0.3, SmokeMode.Fire)
          .add(tip.x, tip.y, tip.z, velocity.x, velocity.y, velocity.z, side * 2);
        smoke.begin(HAZE, inner ? 0.23 : 0.32, now + 0.03, life * 5, breadth * 0.33, breadth * 1.48,
          9, 2.5, 0.3, i ? SmokeMode.Soot : SmokeMode.Backlit)
          .add(tip.x, tip.y, tip.z, velocity.x, velocity.y, velocity.z, side * 1.5);
      }
    }
  }

  // Hot powder follows the ports on braked guns and the bore on rotary guns.
  const flecks = streaks.begin(POWDER, now, life * 2.1, -13, -1e6, 0.016, 0.93, 5.2);
  for (let i = 0; i < sparks; i++) {
    const side = i % 2 ? 1 : -1;
    const lateral = ports ? side * rand(0.45, 1) : rand(-0.46, 0.46);
    jet.copy(axis).multiplyScalar(ports ? rand(-0.2, 0.84) : 1).addScaledVector(right, lateral)
      .addScaledVector(up, rand(-0.48, 0.48)).normalize().multiplyScalar(rand(24, 52) * size);
    flecks.add(at.x, at.y, at.z, jet.x, jet.y, jet.z, rand(0.004, 0.011));
  }
}
