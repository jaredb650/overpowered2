/**
 * A fire extinguisher's jet (the Elite carriers, enemies/outpost/elite): a tight stream of white foam and powder out of the
 * nozzle that slows, swells and billows where it lands. Called every frame of the spray; it spaces its own particles.
 */
import * as THREE from 'three';
import { rand } from '../../core/math';
import type { FxCore } from '../core';
import { SmokeMode } from '../layers/smoke';
import { hot } from '../layers/shared';
import { tangents } from './bursts';

const WHITE = hot(0xeef4f8, 0.95);
const PALE = hot(0xc9d6de, 0.85);

const _d = new THREE.Vector3();
const _t = new THREE.Vector3();
const _b = new THREE.Vector3();

/** Particles a call: at 60 calls a second a spray holds under 100 of the smoke layer's slots. */
const JET = 2;
const DRAG = 4.2;

export function foam(core: FxCore, from: THREE.Vector3, to: THREE.Vector3): void {
  _d.subVectors(to, from);
  const reach = Math.max(0.5, _d.length());
  _d.divideScalar(reach);
  tangents(_d, _t, _b);
  const s = core.smoke;
  const speed = reach * DRAG * 1.3;
  s.begin(WHITE, 0.82, core.birth, 0.36, 0.05, 0.24, DRAG, -0.5, 0.14, SmokeMode.Lit);
  for (let i = 0; i < JET; i++) {
    const u = rand(-0.5, 0.5), v = rand(-0.5, 0.5);
    const k = speed * rand(0.8, 1.05);
    const lead = rand(0, 0.12);
    s.add(
      from.x + _d.x * lead, from.y + _d.y * lead, from.z + _d.z * lead,
      _d.x * k + (_t.x * u + _b.x * v) * 2.4, _d.y * k + (_t.y * u + _b.y * v) * 2.4, _d.z * k + (_t.z * u + _b.z * v) * 2.4,
      rand(-1.5, 1.5),
    );
  }
  // What has landed hangs about him a moment.
  if (Math.random() < 0.4) {
    s.begin(PALE, 0.42, core.birth, 0.9, 0.2, 0.5, 1.5, -0.25, 0.3, SmokeMode.Lit);
    s.add(to.x + rand(-0.2, 0.2), to.y + rand(-0.3, 0.3), to.z + rand(-0.2, 0.2), rand(-0.3, 0.3), rand(-0.3, 0.2), rand(-0.3, 0.3), rand(-0.6, 0.6));
  }
}
