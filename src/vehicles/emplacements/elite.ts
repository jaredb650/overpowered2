/**
 * The Elite Heavy Emplacement Team's gun (docs/notes/elite-specialists.md): a belt-fed heavy of the Flail's pattern on a
 * black angular tripod behind a wide chined shield. Handed to `Emplacement` as `EmplacementSpec.mount`; the enemy fires it
 * with no spread, and a player who takes it gets a better gun than the Garrison's.
 */
import * as THREE from 'three';
import type { ModelBuilder } from '../../progression/modelkit';
import { SPECIAL } from '../../enemies/outpost/elite/specialistPlan';
import type { GunSpec } from '../guns';
import type { MountLevel } from '../emplacement';

const BLACK = '#191c22';
const SLAB = '#262b33';
const EDGE = '#4a525e';
const STEEL = '#6d757f';
const RED = '#ff1c10';
const BRASS = '#7a5a24';

/** The gun's pivot height, as the mount's. */
const PIVOT = 1.2;
const SHIELD_AHEAD = 0.45;
const SHIELD_THICK = 0.05;
const ALONG_Z: readonly [number, number, number] = [Math.PI / 2, 0, 0];

/** A flat bevelled slab from a 2D outline in x and y, `depth` thick. */
function slab(points: readonly (readonly [number, number])[], depth: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(points[0]![0], points[0]![1]);
  for (let i = 1; i < points.length; i++) shape.lineTo(points[i]![0], points[i]![1]);
  shape.closePath();
  const bevel = Math.min(0.012, depth * 0.3);
  const d = depth - bevel * 2;
  const g = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 1, curveSegments: 1 });
  g.translate(0, 0, -d / 2);
  return g;
}

/** Pivot at the trunnion, barrel along -Z, grips toward the gunner. */
export const ELITE_HEAVY: GunSpec = {
  name: 'eliteHeavy',
  build: b => {
    b.solid(slab([[-0.3, -0.11], [0.27, -0.11], [0.36, -0.02], [0.3, 0.12], [-0.22, 0.13], [-0.34, 0.04]], 0.2), BLACK, { rot: [0, Math.PI / 2, 0] });
    b.box(0.14, 0.05, 0.42, SLAB, { at: [0, 0.14, -0.02] });
    b.cyl(0.05, 0.06, 0.28, 8, SLAB, { at: [0, -0.25, 0.04] });
    // The belt box on the left and the belt up into the feed.
    b.solid(slab([[-0.13, -0.13], [0.13, -0.13], [0.16, 0.06], [0.1, 0.12], [-0.13, 0.12]], 0.17), SLAB, { at: [-0.22, -0.07, 0.04], rot: [0, Math.PI / 2, 0] });
    for (let i = 0; i < 5; i++) b.box(0.03, 0.02, 0.08, BRASS, { at: [-0.19 + i * 0.022, 0.07 + i * 0.014, 0.0], rot: [0, 0, -0.5] });
    for (const s of [1, -1]) {
      b.cyl(0.022, 0.022, 0.16, 8, BLACK, { at: [s * 0.11, 0.02, 0.43] });
      b.glow(new THREE.BoxGeometry(0.006, 0.02, 0.24), RED, 3, { at: [s * 0.103, 0.045, 0.02] });
    }
    b.box(0.26, 0.032, 0.045, SLAB, { at: [0, -0.04, 0.42] });
  },
  moving: b => {
    b.cyl(0.062, 0.062, 0.34, 8, SLAB, { at: [0, 0.02, -0.46], rot: ALONG_Z });
    b.cyl(0.032, 0.032, 1.02, 10, BLACK, { at: [0, 0.02, -1.08], rot: ALONG_Z });
    for (let i = 0; i < 6; i++) b.cyl(0.056, 0.056, 0.02, 8, EDGE, { at: [0, 0.02, -0.68 - i * 0.09], rot: ALONG_Z });
    b.box(0.1, 0.085, 0.13, SLAB, { at: [0, 0.02, -1.62] });
    b.glow(new THREE.BoxGeometry(0.008, 0.008, 0.46), RED, 3.2, { at: [0, 0.082, -0.9] });
  },
  muzzle: [0, 0.02, -1.7],
  follow: 18,
  return: 26,
};

export const ELITE_MOUNT: MountLevel = {
  name: 'FLAIL HEAVY // ELITE MOUNT', gun: ELITE_HEAVY, maxHp: 360,
  // 800 a minute, no spread. A player on it does about the Mount I's work, so a gunship's tail still comes off in about 7 s.
  roundsPerSecond: 13.3, damage: 44, spread: 0, severMult: 3, force: 28, penetrate: 0.6, bodyCost: 0.3, impactScale: 1.3,
  heatPerShot: 1 / 110, cool: 0.3, vent: 0.4,
  spinUp: 0, spinDown: 0, shot: 'elite_flail_shot', pitch: 0.8, flash: 'hmg', flashEvery: 2, tracerEvery: 2,
  kick: 0.0045, trauma: 0.032,
  shield: { width: 1.9, bottom: 0.3, top: 1.52 },
  hostileDamage: SPECIAL.emplacement.hostileDamage,
  traverse: SPECIAL.emplacement.traverse,
  elite: true,
};

/** Three chined legs with spade feet, and a faceted pintle. */
export function eliteTripod(b: ModelBuilder): void {
  b.cyl(0.07, 0.09, PIVOT - 0.62, 6, SLAB, { at: [0, (PIVOT + 0.52) / 2 - 0.2, 0] });
  b.cyl(0.13, 0.13, 0.1, 6, BLACK, { at: [0, 0.5, 0] });
  b.glow(new THREE.CylinderGeometry(0.133, 0.133, 0.012, 6), RED, 2.4, { at: [0, 0.5, 0] });
  const up = new THREE.Vector3(0, 1, 0);
  const q = new THREE.Quaternion();
  for (const [x, z] of [[-0.62, -0.55], [0.62, -0.55], [0, 0.98]] as const) {
    const to = new THREE.Vector3(x, -0.48, z);
    const length = to.length();
    q.setFromUnitVectors(up, to.normalize());
    const e = new THREE.Euler().setFromQuaternion(q);
    b.box(0.075, length, 0.06, BLACK, { at: [x / 2, 0.26, z / 2], rot: [e.x, e.y, e.z] });
    b.solid(slab([[-0.09, 0], [0.09, 0], [0.06, 0.05], [-0.06, 0.05]], 0.18), SLAB, { at: [x, 0, z] });
  }
}

/**
 * Two raked leaves either side of the barrel's slot, a chin under it, a brow rail with a red slit, and cheek wings swept
 * back at the ends.
 */
export function eliteShield(b: ModelBuilder, s: MountLevel['shield']): void {
  const notch = 0.11;
  const half = s.width / 2;
  const top = s.top - PIVOT;
  const bottom = s.bottom - PIVOT;
  const wing = 0.34;
  const flat = half - wing * Math.cos(0.6);
  for (const k of [1, -1]) {
    const leaf: [number, number][] = [[k * notch, bottom], [k * flat, bottom], [k * flat, top - 0.03], [k * (flat - 0.12), top + 0.06], [k * (notch + 0.06), top + 0.06], [k * notch, top - 0.04]];
    b.solid(slab(k > 0 ? leaf : leaf.slice().reverse(), SHIELD_THICK), BLACK, { at: [0, 0, -SHIELD_AHEAD] });
    // The cheek wing, swept back toward the gunner.
    const cheek: [number, number][] = [[-wing / 2, bottom + 0.1], [wing / 2, bottom + 0.1], [wing / 2, top - 0.2], [-wing / 2, top - 0.03]];
    b.solid(slab(k > 0 ? cheek : cheek.map(([x, y]) => [-x, y] as [number, number]).reverse(), SHIELD_THICK), SLAB, {
      at: [k * (flat + (wing / 2) * Math.cos(0.6)), 0, -SHIELD_AHEAD + (wing / 2) * Math.sin(0.6)], rot: [0, -k * 0.6, 0],
    });
    b.glow(new THREE.BoxGeometry(0.018, (top - bottom) * 0.55, 0.006), RED, 3.2, { at: [k * (flat - 0.07), (top + bottom) / 2, -SHIELD_AHEAD - SHIELD_THICK / 2 - 0.004] });
    b.glow(new THREE.BoxGeometry(0.2, 0.018, 0.006), RED, 3.2, { at: [k * (notch + 0.18), top - 0.035, -SHIELD_AHEAD - SHIELD_THICK / 2 - 0.004] });
    for (const y of [bottom + 0.08, top - 0.12]) b.cyl(0.022, 0.026, 0.02, 6, STEEL, { at: [k * (flat - 0.18), y, -SHIELD_AHEAD - SHIELD_THICK / 2], rot: ALONG_Z });
    b.box(0.03, 0.03, SHIELD_AHEAD, SLAB, { at: [k * 0.16, -0.16, -SHIELD_AHEAD / 2] });
    b.box(0.05, (top - bottom) * 0.9, 0.035, EDGE, { at: [k * (notch + 0.025), (top + bottom) / 2, -SHIELD_AHEAD - 0.03] });
  }
  const under = PIVOT - 0.1 - s.bottom;
  b.box(notch * 2, under, SHIELD_THICK, SLAB, { at: [0, bottom + under / 2, -SHIELD_AHEAD] });
}
