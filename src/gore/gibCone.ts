/**
 * A burst thrown one way. `Gore.gib` throws a body's pieces up and out all round (`GibThrow`: a blast's fireball). A kill
 * whose source is in `GIB_CONES` throws them in a cone along the blow instead: every piece heads away from the killer, low
 * and fast, a piece that starts high on him going over and one that starts low staying low. The source crosses the co-op
 * wire with the kill, so every screen throws the same way.
 */
import * as THREE from 'three';

export type ConeClass = 'trunk' | 'half' | 'limb' | 'ribs' | 'organ' | 'slab' | 'meat' | 'gut';
type Range = readonly [number, number];

export interface GibCone {
  /** Share of a piece's heading that is the blow's own way along the floor; the rest is straight out from the trunk's middle. */
  along: number;
  /** Radians a heading is then turned by, at most, either way. */
  fan: number;
  /** How much the burst's own direction (blood, jets, the loose guts) climbs: the Y of its heading before it is made unit length. */
  rise: number;
  /** m/s more upward for each metre a piece starts above the trunk's middle, and fewer for each metre below it. */
  lift: number;
  /** A limb's spin, rad/s. */
  spin: Range;
  /** False: no standing cloud of blood where the trunk was (`fx.gibBurst`), so the pieces are seen leaving. */
  cloud?: boolean;
  /** Each class: m/s along the floor, and m/s upward, each a range a piece is drawn from. */
  speed: Readonly<Record<ConeClass, readonly [out: Range, up: Range]>>;
}

export const GIB_CONES: Readonly<Record<string, GibCone>> = {
  execute_spearHand: {
    along: 0.85,
    fan: 0.42,
    rise: 0.35,
    lift: 3,
    spin: [6, 14],
    speed: {
      trunk: [[6, 9], [2, 4]],
      half: [[6, 9], [2, 4]],
      limb: [[6, 9.5], [2.5, 4.5]],
      ribs: [[7, 11], [2.5, 5]],
      organ: [[7, 11], [3, 5.5]],
      slab: [[7, 12], [2.5, 5.5]],
      meat: [[6, 13], [1.5, 6]],
      gut: [[6, 10], [3, 5]],
    },
  },
  // The whip snap: everything leaves him sideways with the crack, flat and fast. Almost no climb: it is thrown by the snap, not
  // blown up.
  execute_whipSnap: {
    along: 0.94,
    fan: 0.26,
    rise: 0.03,
    lift: 0.5,
    spin: [8, 18],
    cloud: false,
    speed: {
      trunk: [[10, 13], [0.4, 1.6]],
      half: [[10, 13], [0.4, 1.6]],
      limb: [[10.5, 14], [0.8, 2]],
      ribs: [[11, 17], [0.2, 1.8]],
      organ: [[10, 16], [0.4, 2]],
      slab: [[11, 18], [0, 1.8]],
      meat: [[10, 19], [-0.2, 1.8]],
      gut: [[9, 14], [0.6, 2]],
    },
  },
};

export const gibConeOf = (source: string | undefined): GibCone | null => (source ? GIB_CONES[source] ?? null : null);

/**
 * What the last one-way burst threw, for a scene's checks: how many pieces, how many of them limbs and pieces of the trunk,
 * the least speed away along the blow (m/s), the widest heading off it (radians) and the blow's heading along the floor
 * (x, z). `Gore.gib` resets it when it starts such a burst.
 */
export const coneLog = { pieces: 0, limbs: 0, trunk: 0, slowest: Infinity, widest: 0, flat: [0, 0] as [number, number] };
export function resetConeLog(): void {
  coneLog.pieces = 0;
  coneLog.limbs = 0;
  coneLog.trunk = 0;
  coneLog.slowest = Infinity;
  coneLog.widest = 0;
  coneLog.flat[0] = coneLog.flat[1] = 0;
}

/**
 * The velocity one piece leaves at, into `out`: `flat` is the blow's heading along the floor (unit), `mid` the trunk's
 * middle, `at` where the piece is.
 */
export function coneThrow(cone: GibCone, kind: ConeClass, at: THREE.Vector3, mid: THREE.Vector3, flat: THREE.Vector3, rnd: () => number, out: THREE.Vector3): THREE.Vector3 {
  const [across, up] = cone.speed[kind];
  let rx = at.x - mid.x;
  let rz = at.z - mid.z;
  const reach = Math.hypot(rx, rz);
  if (reach > 0.02) {
    rx /= reach;
    rz /= reach;
  } else {
    rx = flat.x;
    rz = flat.z;
  }
  const x = flat.x * cone.along + rx * (1 - cone.along);
  const z = flat.z * cone.along + rz * (1 - cone.along);
  const l = Math.hypot(x, z) || 1;
  const turn = (rnd() * 2 - 1) * cone.fan;
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  const speed = across[0] + (across[1] - across[0]) * rnd();
  const high = Math.max(-0.7, Math.min(0.8, at.y - mid.y));
  out.set(((x * c - z * s) / l) * speed, Math.max(0.5, up[0] + (up[1] - up[0]) * rnd() + cone.lift * high), ((x * s + z * c) / l) * speed);
  const away = out.x * flat.x + out.z * flat.z;
  coneLog.pieces++;
  if (kind === 'limb') coneLog.limbs++;
  if (kind === 'trunk') coneLog.trunk++;
  coneLog.flat[0] = flat.x;
  coneLog.flat[1] = flat.z;
  coneLog.slowest = Math.min(coneLog.slowest, away);
  coneLog.widest = Math.max(coneLog.widest, Math.atan2(Math.abs(out.x * flat.z - out.z * flat.x), away));
  return out;
}
