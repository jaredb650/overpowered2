/**
 * A Corpse-Rope Arm: one of the crane's hoist cables, wound with the dead.
 *
 * Twelve bundles of 1.5 m, 1.4 m thick at the root and 0.72 m at the tip, each ending in a steel knot, then the
 * crane's clamshell grab. The rig is the sheet's `ropeArmRig`: `seg00` to `seg11` and `grab` with two jaw hinges.
 * The bundles are rigid; the knots are what bend.
 *
 * How it is posed: every move gives four control points (root, two between, tip). The curve through them is let out
 * or taken in until it is as long as the rope, and the twelve joints are stepped along it 1.5 m at a time. A move is
 * a track of those points, so nothing here turns a bone by hand and no bundle ever rolls or stretches.
 *
 * The root is the fairlead of a davit hinged on the shaft 14 m up. Folded, the davit lies flat on the shaft and the
 * rope is still inside the column; `arm_emerge` swings it out and pays the rope out through it, tip first.
 */
import * as THREE from 'three';
import {
  Parts, type Built, chamferBox, prism, lathe, rod, tube, capsule, mesh, tallowMaterials, seeded,
} from '../../../../../world/kit/tallowKit/core';
import {
  C, Clip, DIM, TAU, type ClipSpec, Trash, axialUv, barYZ, bearingOf, ease, easeIn, loft, massThickness, mix, polar, ramp, sat, steelR, yawOut,
} from './shared';

export type ArmSide = 'L' | 'R';
export type ArmLook = 'folded' | 'whole' | 'dead' | `cut_${number}`;
export type ArmMoveName =
  | 'arm_emerge' | 'arm_idle' | 'arm_sweep_low' | 'arm_slam' | 'arm_rake' | 'arm_grab_corpse' | 'arm_feed' | 'arm_fling'
  | 'arm_flinch' | 'arm_sever' | 'arm_die' | 'arm_brace_lid' | 'arm_brace_hold' | 'lid_lost';

export interface ArmPlayOpts {
  /** Where the move is aimed, in the model's frame. */
  target?: THREE.Vector3;
  /** Where the player is: what a sweep centres on when it is given no target. */
  focus?: THREE.Vector3;
  /** Which bundle a flinch kinks at. */
  segment?: number;
  /** For `arm_feed`: the bearing of the intake, radians. */
  intakeBearing?: number;
}

const N: number = DIM.segments, SEG: number = DIM.segLen, ROPE = N * SEG;
/** Points on the guide curve the joints are stepped along. */
const G = 44;
export const GRAB_LEN = 1.55;

/** Radius of the rope at joint `j` (0 the root, 12 the tip). */
export const ropeRadius = (j: number): number => mix(DIM.armR0, DIM.armR1, j / N);

// ---------------------------------------------------------------------------------------------------------------------
// Shapes
// ---------------------------------------------------------------------------------------------------------------------

const SKINS = [C.flesh, C.fleshPale, '#7f8b88', C.flesh, C.fleshPale, C.coat, C.fleshDark] as const;

/**
 * One bundle, from its knot at the origin along +Z. Piles: `mass` (the dead and what binds them: it takes the
 * column's relief of bodies, wrapped round the rope) and `steel` (the knot and the hoist cable).
 */
function bundle(i: number): Parts {
  const b = new Parts();
  const rng = seeded(300 + i * 7);
  const r0 = ropeRadius(i), r1 = ropeRadius(i + 1);
  const rAt = (z: number): number => mix(r0, r1, z / SEG);
  const twist = 0.6, a0 = rng.range(0, TAU);
  const LOBES = 5;
  /** How far out the rope stands at an angle and a station: five bodies round it, twisted, necked in at the knots. */
  const lobe = (a: number, z: number): number => Math.pow(Math.abs(Math.cos((LOBES / 2) * (a - a0 - z * twist))), 0.7);
  const neck = (z: number): number => 0.7 + 0.3 * Math.pow(Math.sin(Math.PI * sat((z - 0.02) / (SEG - 0.04))), 0.45);
  const skin = (z: number, a: number): number => rAt(z) * neck(z) * (0.74 + 0.26 * lobe(a, z)) * (1 + 0.07 * Math.sin(a * 3 + z * 9 + i));

  // The rope itself: a lobed trunk of bodies.
  {
    const RAD_N = 14, zs = [0.04, 0.2, 0.42, 0.65, 0.88, 1.1, 1.3, 1.46];
    const pos: number[] = [], idx: number[] = [];
    for (const z of zs) for (let k = 0; k < RAD_N; k++) {
      const a = (k / RAD_N) * TAU, r = skin(z, a);
      pos.push(Math.cos(a) * r, Math.sin(a) * r, z);
    }
    for (let j = 0; j + 1 < zs.length; j++) for (let k = 0; k < RAD_N; k++) {
      const p = j * RAD_N + k, q = j * RAD_N + ((k + 1) % RAD_N);
      idx.push(p, q, q + RAD_N, p, q + RAD_N, p + RAD_N);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const tones = Array.from({ length: LOBES }, () => new THREE.Color(SKINS[Math.floor(rng.next() * SKINS.length)]!));
    const raw = new THREE.Color(C.muscle);
    b.add('mass', g, C.flesh, {
      smooth: true,
      grade: (p, c) => {
        const a = Math.atan2(p.y, p.x), z = p.z;
        const which = ((Math.floor(((a - a0 - z * twist) / TAU) * LOBES + 0.5) % LOBES) + LOBES) % LOBES;
        // Raw in the creases between two bodies, and where the rope necks into a knot.
        c.copy(tones[which]!).lerp(raw, sat(1.15 - lobe(a, z) * 1.5) * 0.9 + (1 - neck(z)) * 1.6);
      },
    });
  }
  // Heads lolling off it.
  for (let k = 0; k < 2; k++) {
    const z = rng.range(0.25, 1.25), a = a0 + z * twist + (Math.floor(rng.next() * LOBES) / LOBES) * TAU;
    const rho = skin(z, a) * 0.96, hr = rAt(z) * 0.2;
    b.add('mass', new THREE.SphereGeometry(hr, 6, 4).scale(1, 1, 1.2).translate(Math.cos(a) * rho, Math.sin(a) * rho, z), C.fleshPale, { smooth: true });
  }
  // Limbs hanging out of it: an arm or a leg, bent, the hand or the boot at the end.
  for (let k = 0; k < 2; k++) {
    const a = rng.range(0, TAU), z = rng.range(0.3, 1.2), s = (r0 / 0.42) * rng.range(0.8, 1.1);
    const lean = rng.range(-0.9, 0.9), rho = skin(z, a) * 0.8;
    const o = [Math.cos(a), Math.sin(a)] as const;
    const p0: [number, number, number] = [o[0] * rho, o[1] * rho, z];
    const p1: [number, number, number] = [p0[0] + o[0] * 0.34 * s, p0[1] + o[1] * 0.34 * s, z + lean * 0.14 * s];
    const p2: [number, number, number] = [p1[0] + o[0] * 0.2 * s - o[1] * 0.13 * s, p1[1] + o[1] * 0.2 * s + o[0] * 0.13 * s, p1[2] + lean * 0.3 * s];
    const p3: [number, number, number] = [p2[0] + (p2[0] - p1[0]) * 0.36, p2[1] + (p2[1] - p1[1]) * 0.36, p2[2] + (p2[2] - p1[2]) * 0.36];
    const leg = rng.next() < 0.3, clothed = rng.next() < 0.4;
    const part = (g: THREE.BufferGeometry, color: string): void => { b.add('mass', g, color, { smooth: true }); };
    part(rod(p0, p1, (leg ? 0.085 : 0.062) * s, 4, (leg ? 0.064 : 0.046) * s), clothed ? C.sleeve : C.flesh);
    part(rod(p1, p2, (leg ? 0.064 : 0.046) * s, 4, (leg ? 0.05 : 0.034) * s), clothed && !leg ? C.sleeve : C.fleshPale);
    part(new THREE.SphereGeometry((leg ? 0.066 : 0.048) * s, 4, 3).translate(p1[0], p1[1], p1[2]), clothed ? C.sleeve : C.flesh);
    part(capsule(p2, p3, (leg ? 0.058 : 0.04) * s, 4, 1), leg ? C.rubber : C.fleshPale);
  }
  // The binding: two turns of hoist cable, one each way.
  for (const hand of [1, -1]) {
    const pts: number[] = [], c0 = rng.range(0, TAU);
    for (let s = 0; s <= 8; s++) {
      const z = 0.12 + (s / 8) * 1.26, a = c0 + hand * (s / 8) * TAU * 1.05, rho = rAt(z) * neck(z) * 1.03;
      pts.push(Math.cos(a) * rho, Math.sin(a) * rho, z);
    }
    b.add('mass', tube(pts, 0.03, 3, 1), '#101216', { smooth: true });
  }

  return b;
}

/**
 * A knot, for the thickest rope: a split ferrule clamped on the hoist cable, the brightest steel on the arm, and the
 * cable itself on to the next knot. One shape for all twelve, drawn in one call and narrowed toward the tip.
 */
function knot(): Parts {
  const b = new Parts();
  const R = ropeRadius(0) * 0.8;
  b.round(lathe([R * 0.5, -0.21, R * 0.88, -0.15, R, -0.05, R, 0.05, R * 0.88, 0.15, R * 0.5, 0.21], 10).rotateX(Math.PI / 2), C.steelEdge);
  for (const s of [-1, 1]) {
    b.steel(new THREE.BoxGeometry(0.18, 0.28, 0.3), C.steelMid, { at: [s * (R + 0.03), 0, 0] });
    b.round(new THREE.CylinderGeometry(0.05, 0.05, 0.4, 5), C.tooth, { at: [s * (R + 0.05), 0, 0] });
  }
  b.round(new THREE.TorusGeometry(R * 1.03, 0.03, 3, 9).rotateX(0.5), C.steelDeep);
  // What is left when the dead have fallen off it.
  b.round(rod([0, 0, 0], [0, 0, SEG], 0.11, 5), C.steelDeep);
  return b;
}

/** The grab's head, from the last knot along +Z. */
function grabHead(): Parts {
  const b = new Parts();
  b.round(lathe([0.2, 0, 0.3, 0.03, 0.3, 0.17, 0.22, 0.22], 10).rotateX(Math.PI / 2), C.steelEdge);
  b.steel(chamferBox(0.56, 0.52, 0.42, 0.07), C.steel, { at: [0, 0, 0.36] });
  for (const s of [-1, 1]) {
    b.round(new THREE.CylinderGeometry(0.31, 0.31, 0.07, 12).rotateZ(Math.PI / 2), C.steelMid, { at: [s * 0.31, 0, 0.44] });
    b.round(new THREE.CylinderGeometry(0.1, 0.1, 0.1, 8).rotateZ(Math.PI / 2), C.steelEdge, { at: [s * 0.35, 0, 0.44] });
    b.round(new THREE.CylinderGeometry(0.055, 0.055, 1.0, 6).rotateZ(Math.PI / 2), C.steelEdge, { at: [0, s * 0.22, 0.46] });
  }
  b.matte(capsule([-0.24, 0.22, -0.12], [0.26, -0.06, 0.3], 0.13, 5, 2), C.flesh);
  b.matte(capsule([0.2, 0.24, -0.1], [-0.22, -0.14, 0.26], 0.11, 5, 2), C.muscle);
  return b;
}

/** One jaw of the clamshell, from its hinge along +Z, the shell bulging toward `s` in Y. */
function grabJaw(s: number): Parts {
  const b = new Parts();
  const o = { scale: [1, s, 1] as const };
  const cheek = [0, -0.07, 0.06, 0.2, 0.3, 0.5, 0.62, 0.6, 0.9, 0.42, 1.02, 0.06, 0.98, -0.05, 0.84, 0.2, 0.6, 0.36, 0.34, 0.3, 0.14, 0.05];
  for (const x of [-0.4, 0.4]) b.steel(prism(cheek, 0.05, 0.012).rotateY(-Math.PI / 2).translate(x, 0, 0), C.steelMid, o);
  const back: [number, number][] = [[0.2, 0.06], [0.5, 0.3], [0.6, 0.62], [0.42, 0.9], [0.06, 1.02]];
  for (let i = 0; i + 1 < back.length; i++) {
    b.steel(barYZ(back[i]!, back[i + 1]!, 0.84, 0.045), C.steel, o);
    b.steel(barYZ([back[i]![0] + 0.03, back[i]![1]], [back[i + 1]![0] + 0.03, back[i + 1]![1]], 0.12, 0.06), C.steelEdge, o);
  }
  for (const x of [-0.3, -0.1, 0.1, 0.3]) {
    b.steel(loft(
      [[x - 0.07, 0.1, 0.96], [x + 0.07, 0.1, 0.96], [x + 0.07, 0.02, 1.04], [x - 0.07, 0.02, 1.04]],
      [[x - 0.015, -0.17, 1.1], [x + 0.015, -0.17, 1.1], [x + 0.015, -0.19, 1.13], [x - 0.015, -0.19, 1.13]],
    ), C.tooth, o);
  }
  b.round(new THREE.CylinderGeometry(0.11, 0.11, 0.92, 8).rotateZ(Math.PI / 2), C.steelEdge, o);
  return b;
}

/** The raw end of a cut rope, facing +Z. Built for a rope 1 m across; scaled to the cut. */
function stump(): Parts {
  const b = new Parts();
  b.matte(lathe([0.5, -0.16, 0.45, 0.02, 0.2, 0.1, 0, 0.12], 10, { soft: true }).rotateX(Math.PI / 2), C.blood, {
    grade: (p, c) => { if (Math.hypot(p.x, p.y) > 0.4) c.set(C.muscle); },
  });
  b.matte(capsule([0.12, 0.1, 0.02], [0.2, 0.2, 0.34], 0.05, 5, 1), C.bone);
  b.matte(capsule([-0.2, 0.02, 0.04], [-0.3, -0.12, 0.3], 0.07, 5, 1), C.muscle);
  for (const [x, y] of [[0.05, -0.02], [-0.04, 0.05], [0.0, 0.02]] as const) {
    b.round(tube([0, 0, -0.1, x, y, 0.2, x * 5, y * 5 - 0.08, 0.42, x * 7, y * 7 - 0.3, 0.5], 0.028, 4, 2), C.steelDeep);
  }
  return b;
}

/** The davit's swinging half, hung from its hinge at the origin: two legs, a sheave, and the fairlead the rope runs through. */
function davit(): Parts {
  const b = new Parts();
  for (const x of [-0.72, 0.72]) {
    b.steel(prism([-0.12, 0.12, 0.16, 0.12, 0.3, -0.4, 0.5, -1.22, 0.3, -1.3, 0.02, -0.5], 0.12, 0.03).rotateY(-Math.PI / 2).translate(x, 0, 0), C.steelMid);
  }
  b.steel(chamferBox(1.5, 0.12, 0.1, 0.03), C.steel, { at: [0, -0.5, 0.14] });
  b.round(new THREE.TorusGeometry(0.84, 0.1, 6, 18), C.steelEdge, { at: [0, -1.35, 0.4] });
  for (const x of [-0.84, 0.84]) b.steel(chamferBox(0.2, 0.3, 0.2, 0.04), C.steel, { at: [x, -1.3, 0.4] });
  b.round(new THREE.CylinderGeometry(0.3, 0.3, 0.12, 12).rotateZ(Math.PI / 2), C.steelMid, { at: [0, -0.06, 0.36] });
  b.round(new THREE.CylinderGeometry(0.06, 0.06, 0.5, 6).rotateZ(Math.PI / 2), C.steelEdge, { at: [0, -0.06, 0.36] });
  for (const x of [-0.14, 0.14]) b.steel(prism([0, 0.14, 0.62, 0.02, 0.62, -0.2, 0, -0.2], 0.04, 0.01).rotateY(-Math.PI / 2).translate(x, 0, 0), C.steel);
  b.round(rod([0.5, -0.3, 0.06], [0.5, -1.0, 0.3], 0.055, 6), C.tooth);
  return b;
}

export interface ArmShapes {
  bundles: Built[];
  knot: Built;
  head: Built;
  jaws: [Built, Built];
  stump: Built;
  davit: Built;
}

export function buildArmShapes(trash: Trash): ArmShapes {
  const built = (p: Parts): Built => {
    const b = p.build();
    for (const g of b.geo.values()) trash.add(g);
    return b;
  };
  const bundles: Built[] = [];
  for (let i = 0; i < N; i++) {
    const bd = built(bundle(i));
    // One repeat round the rope, and the pattern runs on from bundle to bundle.
    axialUv(bd.geo.get('mass')!, 1, (i * SEG) / 4.2, 4.2);
    bundles.push(bd);
  }
  return { bundles, knot: built(knot()), head: built(grabHead()), jaws: [built(grabJaw(1)), built(grabJaw(-1))], stump: built(stump()), davit: built(davit()) };
}

// ---------------------------------------------------------------------------------------------------------------------
// The arm
// ---------------------------------------------------------------------------------------------------------------------

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _d = new THREE.Vector3();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _basis = new THREE.Matrix4();
const wrapPi = (a: number): number => {
  let r = (a + Math.PI) % TAU;
  if (r < 0) r += TAU;
  return r - Math.PI;
};

/** Seconds a move takes to pull the rope off the pose it was in. */
const BLEND: Readonly<Record<ArmMoveName, number>> = {
  arm_emerge: 0, arm_idle: 0.5, arm_sweep_low: 0.6, arm_slam: 0.4, arm_rake: 0.45, arm_grab_corpse: 0.45, arm_feed: 0.5,
  arm_fling: 0.3, arm_flinch: 0.1, arm_sever: 0.15, arm_die: 0.3, arm_brace_lid: 1.2, arm_brace_hold: 0.3, lid_lost: 0.1,
};

export class RopeArm {
  readonly group = new THREE.Group();
  /** `seg00` to `seg11`: each one's origin is its knot, its +Z runs along the bundle. */
  readonly segs: THREE.Object3D[] = [];
  /** A socket at the middle of each bundle (`armL_00` ...). */
  readonly segSockets: THREE.Object3D[] = [];
  readonly grab = new THREE.Group();
  readonly jaws: [THREE.Object3D, THREE.Object3D];
  /** What a grab holds. */
  readonly grabSocket = new THREE.Object3D();
  /** The fairlead: where the rope leaves the column. */
  readonly rootSocket = new THREE.Object3D();
  readonly davit = new THREE.Group();
  readonly clip = new Clip<ArmMoveName>();
  /** Radians, the davit's bearing. */
  readonly bearing: number;

  private look: ArmLook = 'folded';
  /** Bundles still on the rope. */
  private count = N;
  private bare = false;
  private flesh: THREE.Object3D[] = [];
  private readonly stumpCap = new THREE.Group();
  /** All twelve knots and the cable between them, in one call. */
  private readonly knots: THREE.InstancedMesh;
  private readonly dir: number;

  // Pose.
  private readonly p0 = new THREE.Vector3();
  private readonly p1 = new THREE.Vector3();
  private readonly p2 = new THREE.Vector3();
  private readonly p3 = new THREE.Vector3();
  private readonly s1 = new THREE.Vector3();
  private readonly s2 = new THREE.Vector3();
  private readonly guide = new Float32Array(G * 3);
  private readonly from = new Float32Array(G * 3);
  private readonly cur = new Float32Array(G * 3);
  private readonly limp = new Float32Array(G * 3);
  private readonly limpBare = new Float32Array(G * 3);
  private readonly joints = new Float32Array((N + 1) * 3);
  private blend = 1;
  private blendDur = 0.3;
  private paid = ROPE;
  private davitOut = 0;
  private open = 0.2;
  private readonly aimAt = new THREE.Vector3();
  private aimBearing = 0;
  private kinkAt = 0;
  /** Which way a sweep runs: it starts on the arm's own side of its aim and is dragged away from the davit. */
  private sweepSign = 1;
  private dying = false;

  constructor(readonly side: ArmSide, bearing: number, shapes: ArmShapes, biomass: THREE.Material) {
    const mats = tallowMaterials();
    this.bearing = bearing;
    this.dir = side === 'L' ? 1 : -1;
    this.group.name = `remainder:arm${side}`;

    const hinge = new THREE.Group();
    polar(hinge.position, bearing, DIM.armPivotR, DIM.armPivotY);
    hinge.rotation.y = yawOut(bearing);
    this.davit.name = 'davit';
    mesh(this.davit, shapes.davit, 'steel', mats.steel);
    this.rootSocket.name = `armRoot${side}`;
    this.rootSocket.position.set(0, -1.35, 0.4);
    this.davit.add(this.rootSocket);
    hinge.add(this.davit);
    this.group.add(hinge);

    for (let i = 0; i < N; i++) {
      const seg = new THREE.Object3D();
      seg.name = `seg${String(i).padStart(2, '0')}`;
      const f = mesh(seg, shapes.bundles[i]!, 'mass', biomass, 'flesh')!;
      this.flesh.push(f);
      const socket = new THREE.Object3D();
      socket.name = `arm${side}_${String(i).padStart(2, '0')}`;
      socket.position.set(0, 0, SEG / 2);
      seg.add(socket);
      this.segs.push(seg);
      this.segSockets.push(socket);
      this.group.add(seg);
    }
    this.knots = new THREE.InstancedMesh(shapes.knot.geo.get('steel')!, mats.steel, N);
    this.knots.name = 'knots';
    this.knots.frustumCulled = false;
    this.group.add(this.knots);
    this.grab.name = 'grab';
    mesh(this.grab, shapes.head, 'steel', mats.steel);
    const headFlesh = mesh(this.grab, shapes.head, 'matte', mats.matte);
    if (headFlesh) this.flesh.push(headFlesh);
    const jaws = [0, 1].map(k => {
      const j = new THREE.Group();
      j.name = k === 0 ? 'jawA' : 'jawB';
      j.position.set(0, k === 0 ? 0.22 : -0.22, 0.46);
      mesh(j, shapes.jaws[k]!, 'steel', mats.steel);
      this.grab.add(j);
      return j;
    });
    this.jaws = [jaws[0]!, jaws[1]!];
    this.grabSocket.name = `grab${side}`;
    this.grabSocket.position.set(0, 0, 1.0);
    this.grab.add(this.grabSocket);
    this.group.add(this.grab);
    mesh(this.stumpCap, shapes.stump, 'matte', mats.matte);
    mesh(this.stumpCap, shapes.stump, 'steel', mats.steel);
    this.group.add(this.stumpCap);

    this.setDavit(1);
    this.buildLimp(this.limp, false);
    this.buildLimp(this.limpBare, true);
    this.setDavit(0);
    this.poseIdle(0, 1);
    this.cur.set(this.guide);
    this.from.set(this.guide);
    this.show();
  }

  get playing(): ArmMoveName | null { return this.clip.move; }
  /** How far the jaws stand open, 0 shut to 1 wide. */
  get grabOpen(): number { return this.open; }

  setLook(look: ArmLook): void {
    if (look === this.look) return;
    const was = this.look;
    this.look = look;
    if (look === 'whole') this.count = N;
    else if (look.startsWith('cut_')) this.count = Math.max(1, Math.min(N - 1, Number(look.slice(4)) || 1));
    if (look === 'folded') {
      this.count = N;
      this.clip.stop();
      this.paid = ROPE;
      this.setDavit(0);
    } else if (was === 'folded' && this.clip.move !== 'arm_emerge') {
      // Put out without the move (a restored fight): it is simply there.
      this.setDavit(1);
      this.paid = ROPE;
      this.snap();
    }
    if (look === 'dead' && this.clip.move === null) this.restart(0.8);
    this.show();
  }

  /** The dead have fallen off it: what hangs is the cable, its knots and the grab. */
  setBare(bare: boolean): void {
    if (bare === this.bare) return;
    this.bare = bare;
    for (const f of this.flesh) f.visible = !bare;
    if (this.look !== 'folded') this.restart(0.7);
    this.show();
  }

  play(move: ArmMoveName, spec: ClipSpec, opts: ArmPlayOpts = {}): void {
    if (this.look === 'folded' && move !== 'arm_emerge') {
      this.setDavit(1);
      this.paid = ROPE;
    }
    this.clip.start(move, spec);
    this.dying = move === 'arm_die' || move === 'lid_lost';
    const aim = opts.target ?? opts.focus;
    if (aim) this.aimAt.copy(aim);
    else polar(this.aimAt, this.bearing + this.dir * -1.05, 13, 0);
    // An arm works its own side of the column. Aimed past that, it goes as far round as a rope can without passing
    // through the shaft, and no further.
    const wanted = move === 'arm_feed' && opts.intakeBearing !== undefined ? opts.intakeBearing : bearingOf(this.aimAt.x, this.aimAt.z);
    const limit = move === 'arm_sweep_low' ? 0.96 : 1.75;
    const off = Math.max(-limit, Math.min(limit, wrapPi(wanted - this.bearing)));
    this.aimBearing = this.bearing + off;
    this.sweepSign = off >= 0 ? -1 : 1;
    polar(this.aimAt, this.aimBearing, Math.hypot(this.aimAt.x, this.aimAt.z), this.aimAt.y);
    this.kinkAt = ((opts.segment ?? 6) + 0.5) / N;
    if (move === 'arm_emerge') {
      this.paid = 0;
      this.blend = 1;
    } else this.restart(BLEND[move]);
  }

  /** Model-space position of joint `j` (0 the root knot, 12 the grab's collar). */
  joint(j: number, out: THREE.Vector3): THREE.Vector3 {
    return out.fromArray(this.joints, Math.max(0, Math.min(N, j)) * 3);
  }

  update(dt: number, time: number, onMark?: (move: ArmMoveName, mark: string, at: number) => void): void {
    if (this.look === 'folded' && this.clip.move === null) return;
    const move = this.clip.move, t = this.clip.t;
    let open = 0.25 + 0.2 * Math.sin(time * 0.9 + (this.side === 'L' ? 0 : 2));
    let pulse = 0, thrash = 0, kink = 0, shake = 0;

    if (move === 'arm_emerge') {
      this.setDavit(ease(t / 0.75));
      this.paid = ROPE * ease((t - 0.35) / 2.05);
      const f = Math.max(0.06, this.paid / ROPE);
      this.poseIdle(time, f, this.dir * 0.55 * (1 - f) * Math.sin(t * 3.4));
      thrash = 0.5 * (1 - ramp(2.2, 3.0, t)) * f;
      open = 0.9 * (1 - ramp(1.6, 2.6, t)) + 0.2;
    } else if (move === 'arm_sweep_low') open = this.poseSweep(t);
    else if (move === 'arm_slam') open = this.poseSlam(t);
    else if (move === 'arm_rake') open = this.poseRake(t);
    else if (move === 'arm_grab_corpse') open = this.poseGrab(t);
    else if (move === 'arm_feed') open = this.poseFeed(t);
    else if (move === 'arm_fling') open = this.poseFling(t);
    else if (move === 'arm_brace_lid') open = this.poseBrace(time, ease(t / 2.5), 0);
    else if (move === 'arm_brace_hold') {
      open = this.poseBrace(time, 1, 1);
      pulse = 1;
      shake = 0.05;
    } else if (move === 'lid_lost') {
      // The leaf it was set against swings down through it: dragged down for a moment, then nothing holds it up.
      this.poseBrace(time, 1 - 0.22 * easeIn(t / 0.6), 0);
      this.mixInto(this.guide, this.bare ? this.limpBare : this.limp, easeIn((t - 0.6) / 1.25));
      thrash = 0.5 * Math.max(0, 1 - t / 0.6);
      open = 1 - ramp(0.4, 1.4, t) * 0.7;
    } else if (move === 'arm_die') {
      this.poseIdle(time, 1, 0);
      this.mixInto(this.guide, this.bare ? this.limpBare : this.limp, ease(t / 1.5));
      thrash = 1.1 * Math.max(0, 1 - t / 0.9);
      open = mix(open, 0.55, ease(t / 1.5));
    } else if (this.look === 'dead' || this.dying) {
      this.guide.set(this.bare ? this.limpBare : this.limp);
      open = 0.55;
    } else {
      this.poseIdle(time, 1, 0);
      if (move === 'arm_flinch') kink = Math.sin(Math.PI * sat(t / 0.5));
      if (move === 'arm_sever') thrash = 1.5 * Math.exp(-t * 2.6);
    }
    this.clip.step(dt, onMark);

    // Off the pose it was in, onto this one.
    if (this.blend < 1) this.blend = Math.min(1, this.blend + dt / Math.max(0.01, this.blendDur));
    const w = ease(this.blend);
    const cur = this.cur, guide = this.guide, from = this.from;
    for (let i = 0; i < G * 3; i++) cur[i] = from[i]! + (guide[i]! - from[i]!) * w;

    // What rides on top: a kink where it was hit, a whip when it is cut, a tremor under load.
    if (kink !== 0 || thrash !== 0 || shake !== 0) {
      const lx = Math.cos(this.bearing), lz = Math.sin(this.bearing);
      for (let g = 1; g < G; g++) {
        const u = g / (G - 1);
        let side = 0, up = 0;
        if (kink !== 0) {
          const d = (u - this.kinkAt) / 0.085;
          side += kink * 0.95 * Math.exp(-d * d) * this.dir;
          up += kink * 0.4 * Math.exp(-d * d);
        }
        if (thrash !== 0) {
          const reach = Math.pow(u, 1.4) * thrash;
          side += reach * 1.5 * Math.sin(time * 13 - u * 9);
          up += reach * 0.9 * Math.cos(time * 10.5 - u * 7);
        }
        if (shake !== 0) {
          const mid = Math.sin(Math.PI * u) * shake;
          side += mid * Math.sin(time * 61 + u * 23);
          up += mid * Math.sin(time * 47 + u * 31) * 0.5;
        }
        cur[g * 3] = cur[g * 3]! + lx * side;
        cur[g * 3 + 1] = cur[g * 3 + 1]! + up;
        cur[g * 3 + 2] = cur[g * 3 + 2]! + lz * side;
      }
    }
    // It lies on the floor, never in it (and on the plinth round the foot).
    for (let g = 1; g < G; g++) {
      const r = Math.hypot(cur[g * 3]!, cur[g * 3 + 2]!);
      const floor = (r < 5.7 ? 0.35 : 0) + (this.bare ? 0.12 : mix(DIM.armR0, DIM.armR1, g / (G - 1)) * 0.92);
      if (cur[g * 3 + 1]! < floor) cur[g * 3 + 1] = floor;
    }

    this.open += (sat(open) - this.open) * (1 - Math.exp(-14 * dt));
    this.lay(pulse, time);
  }

  // ---- Poses: each writes the four control points, the slack directions, and lays the guide -----------------------

  private pol(out: THREE.Vector3, bearing: number, r: number, y: number): THREE.Vector3 {
    return polar(out, bearing, r, y);
  }

  /** Bearings for the two middle points so a rope aimed round the column goes round it, not through it. */
  private round(aim: number): readonly [number, number] {
    const d = wrapPi(aim - this.bearing);
    return [this.bearing + d * 0.45, this.bearing + d * 0.86];
  }

  /** The rest: reaching out and down from the davit in a slow S, the grab near the floor 15 m out, swaying. */
  private poseIdle(time: number, f: number, swirl = 0): void {
    const b = this.bearing, ph = this.side === 'L' ? 0 : 1.9;
    const sway = 0.1 * Math.sin(time * 0.55 + ph) + swirl;
    const bob = Math.sin(time * 0.8 + ph * 2);
    this.pol(this.p1, b - sway * 0.5, 7.2, 13.4 + 0.3 * bob);
    this.pol(this.p2, b + sway * 1.4, 10.6, 4.0 - 0.3 * bob);
    this.pol(this.p3, b + sway, 15.0, 1.85 + 0.25 * bob);
    this.s1.set(0, 2.4, 0);
    this.s2.set(0, -2.2, 0);
    if (f < 1) {
      // Still being paid out: the same shape, small, hung off the fairlead.
      for (const p of [this.p1, this.p2, this.p3]) p.sub(this.p0).multiplyScalar(f).add(this.p0);
      this.s1.multiplyScalar(f);
      this.s2.multiplyScalar(f);
    }
    this.bezier(ROPE * f);
  }

  /** `arm_sweep_low`: laid down on one side, dragged through 120 degrees across the aim, lifted off the other. */
  private poseSweep(t: number): number {
    const half = 1.047;
    const a = t < 1 ? -half - 0.12 * Math.sin(Math.PI * ramp(0.45, 1, t)) : t < 1.9 ? mix(-half, half, ease((t - 1) / 0.9)) : half + 0.1 * ease((t - 1.9) / 0.5);
    const down = ramp(0.2, 0.9, t) * (1 - 0.75 * ramp(1.9, 2.4, t));
    const lag = this.sweepSign * 0.3 * Math.sin(Math.PI * sat((t - 1) / 0.9));
    const ang = this.aimBearing + this.sweepSign * a;
    const [b1, b2] = this.round(ang);
    this.pol(this.p1, b1 - lag * 0.4, 5.6, 10.5);
    this.pol(this.p2, b2 - lag, 8.4, mix(5.5, 0.3, down));
    this.pol(this.p3, ang, 13.4, mix(3.2, 0.5, down));
    polar(this.s1, ang, 1.5, 2);
    polar(this.s2, ang, 2.5, 0);
    this.bezier(ROPE);
    return 0.1;
  }

  /** `arm_slam`: raised its whole height over the column, then down along the line to the aim. Stays down after. */
  private poseSlam(t: number): number {
    const ang = this.aimBearing;
    const rt = Math.max(6.2, Math.min(14.4, Math.hypot(this.aimAt.x, this.aimAt.z)));
    const [b1, b2] = this.round(ang);
    const v = t < 0.95 ? 0 : easeIn(sat((t - 0.95) / 0.35)) * sat((t - 0.95) / 0.35);
    const arc = Math.sin(Math.PI * v);
    const tau = Math.max(0, t - 1.3);
    const bounce = t > 1.3 ? 0.5 * Math.exp(-7 * tau) * Math.abs(Math.sin(tau * 15)) : 0;
    const rise = ease(t / 0.85);
    this.pol(this.p1, b1, mix(mix(6.4, 7.5, rise), 5.8, v), mix(mix(14.5, 17, rise), 9.5, v));
    this.pol(this.p2, mix(b2, ang, v), mix(mix(9.5, 9.5, rise), Math.max(5.8, rt - 5.5), v) + arc * 3, mix(mix(9, 22.5, rise), 0.6, v) + bounce);
    this.pol(this.p3, ang, mix(mix(12, 6, rise), rt, v) + arc * 6, mix(mix(6, 27, rise), 0.5, v) + bounce * 1.6);
    polar(this.s1, ang, 3, 3 - v * 1.5);
    this.s2.set(0, 2 * (1 - v), 0);
    this.bezier(ROPE);
    return 0.02;
  }

  /** `arm_rake`: stretched out level at the climber's height and dragged across them, jaws wide. */
  private poseRake(t: number): number {
    const y = Math.max(2.5, Math.min(16, this.aimAt.y + 1));
    const a = t < 0.6 ? -0.62 * ease(t / 0.6) : t < 1.2 ? mix(-0.62, 0.62, ease((t - 0.6) / 0.6)) : mix(0.62, 0.3, ease((t - 1.2) / 0.6));
    const reach = t < 0.6 ? mix(16.5, 20.6, ease(t / 0.6)) : t < 1.2 ? 20.6 : mix(20.6, 16.5, ease((t - 1.2) / 0.6));
    const lag = this.dir * 0.22 * Math.sin(Math.PI * sat((t - 0.6) / 0.6));
    const ang = this.aimBearing + this.dir * a;
    const [b1, b2] = this.round(ang);
    this.pol(this.p1, b1 - lag * 0.5, 8, mix(14.8, y + 1.5, 0.4));
    this.pol(this.p2, b2 - lag, reach * 0.68, y + 1.2);
    this.pol(this.p3, ang, reach, y);
    this.s1.set(0, 1.5, 0);
    this.s2.set(0, 1.5, 0);
    this.bezier(ROPE);
    return ramp(0.2, 0.6, t) * (1 - ramp(1.3, 1.7, t));
  }

  /** `arm_grab_corpse`: over the body, straight down onto it with the jaws wide, shut, and up. */
  private poseGrab(t: number): number {
    const ang = this.aimBearing;
    const rt = Math.max(5.8, Math.min(14.6, Math.hypot(this.aimAt.x, this.aimAt.z)));
    const [b1, b2] = this.round(ang);
    const tipY = t < 0.7 ? 3.6 : t < 1 ? mix(3.6, GRAB_LEN + 0.25, easeIn((t - 0.7) / 0.3)) : mix(GRAB_LEN + 0.25, 4.8, ease((t - 1) / 0.6));
    this.pol(this.p1, b1, 6.6, 14.6);
    this.pol(this.p2, b2, rt - 0.4, tipY + 5.2);
    this.pol(this.p3, ang, rt, tipY);
    polar(this.s1, ang, 3, 2);
    this.s2.set(0, 3, 0);
    this.bezier(ROPE);
    return t < 1 ? 1 : 0.12;
  }

  /** `arm_feed`: carried over an intake's mouth and let go. */
  private poseFeed(t: number): number {
    const ang = this.aimBearing;
    const [b1, b2] = this.round(ang);
    const u = ease(t / 0.8);
    this.pol(this.p1, b1, 6.8, 15.2);
    this.pol(this.p2, b2, 9.4, mix(9, 11.5, u));
    this.pol(this.p3, ang, mix(11, 9.7, u), mix(5, 6.4, u));
    polar(this.s1, ang, 2, 2);
    this.s2.set(0, 3, 0);
    this.bezier(ROPE);
    return t < 0.86 ? 0.1 : 1;
  }

  /** `arm_fling`: coiled back and up, then whipped out at the aim and let go at the top of the throw. */
  private poseFling(t: number): number {
    const ang = this.aimBearing;
    const back = t < 0.45 ? ease(t / 0.45) : 1 - ease((t - 0.45) / 0.3);
    const through = ramp(0.75, 1.2, t);
    const a = ang + this.dir * (1.1 * back - 0.25 * through);
    const [b1, b2] = this.round(a);
    this.pol(this.p1, b1, 6.5, 15 + back * 2);
    this.pol(this.p2, b2, mix(10.5, 7, back), mix(12, 19, back) - through * 5);
    this.pol(this.p3, a, mix(15.5, 8, back), mix(9.5, 17, back) - through * 5.5);
    polar(this.s1, a, 2, 2);
    this.s2.set(0, 2, 0);
    this.bezier(ROPE);
    return t < 0.56 ? 0.1 : 1;
  }

  /** `arm_brace_lid`: sagged out to an elbow, then straight up between two flaps, the open grab flat against the Lid. */
  private poseBrace(time: number, up: number, strain: number): number {
    const b = this.bearing, d = this.dir;
    const top = DIM.lidY - GRAB_LEN - 0.05;
    const bow = strain * 0.22 * Math.sin(time * 1.3);
    this.pol(this.p1, b - d * 0.05, 8 + bow, mix(13.5, 12.2, up));
    this.pol(this.p2, b + d * 0.05, mix(10.5, 8.6, up) - bow, mix(11, 23.6, up));
    this.pol(this.p3, b, mix(11, 5.6, up), mix(13, top, up));
    polar(this.s1, b, 2.4, -1);
    polar(this.s2, b, 1.6, 0);
    this.bezier(ROPE);
    return ramp(0.55, 0.9, up);
  }

  // ---- The curve ----------------------------------------------------------------------------------------------------

  private curveLength(k: number): number {
    const { p0, p1, p2, p3, s1, s2 } = this;
    let len = 0, px = p0.x, py = p0.y, pz = p0.z;
    for (let i = 1; i <= 14; i++) {
      const t = i / 14, m = 1 - t;
      const w0 = m * m * m, w1 = 3 * m * m * t, w2 = 3 * m * t * t, w3 = t * t * t;
      const x = w0 * p0.x + w1 * (p1.x + k * s1.x) + w2 * (p2.x + k * s2.x) + w3 * p3.x;
      const y = w0 * p0.y + w1 * (p1.y + k * s1.y) + w2 * (p2.y + k * s2.y) + w3 * p3.y;
      const z = w0 * p0.z + w1 * (p1.z + k * s1.z) + w2 * (p2.z + k * s2.z) + w3 * p3.z;
      len += Math.hypot(x - px, y - py, z - pz);
      px = x; py = y; pz = z;
    }
    return len;
  }

  /** Lets the curve out along its slack directions until it is `length` long, and lays it into the guide. */
  private bezier(length: number): void {
    let k = 0;
    if (this.curveLength(0) < length) {
      if (this.curveLength(1) <= length) k = 1;
      else {
        let lo = 0, hi = 1;
        for (let i = 0; i < 11; i++) {
          k = (lo + hi) / 2;
          if (this.curveLength(k) < length) lo = k;
          else hi = k;
        }
      }
    }
    const { p0, p1, p2, p3, s1, s2, guide } = this;
    for (let g = 0; g < G; g++) {
      const t = g / (G - 1), m = 1 - t;
      const w0 = m * m * m, w1 = 3 * m * m * t, w2 = 3 * m * t * t, w3 = t * t * t;
      guide[g * 3] = w0 * p0.x + w1 * (p1.x + k * s1.x) + w2 * (p2.x + k * s2.x) + w3 * p3.x;
      guide[g * 3 + 1] = w0 * p0.y + w1 * (p1.y + k * s1.y) + w2 * (p2.y + k * s2.y) + w3 * p3.y;
      guide[g * 3 + 2] = w0 * p0.z + w1 * (p1.z + k * s1.z) + w2 * (p2.z + k * s2.z) + w3 * p3.z;
    }
  }

  private mixInto(dst: Float32Array, other: Float32Array, w: number): void {
    const k = sat(w);
    if (k <= 0) return;
    for (let i = 0; i < G * 3; i++) dst[i] = dst[i]! + (other[i]! - dst[i]!) * k;
  }

  /** Dead: over the fairlead's lip, down the face of the column, and out across the floor. */
  private buildLimp(out: Float32Array, bare: boolean): void {
    const b = this.bearing;
    const rs: number[] = [], ys: number[] = [], bs: number[] = [];
    const r0 = Math.hypot(this.p0.x, this.p0.z), y0 = this.p0.y;
    for (let i = 0; i <= 5; i++) {
      const a = (i / 5) * (Math.PI / 2);
      rs.push(r0 + 0.8 * Math.sin(a)); ys.push(y0 - 0.8 * (1 - Math.cos(a))); bs.push(b);
    }
    let r = rs[rs.length - 1]!;
    const floor = bare ? 0.14 : 0.42;
    for (let y = ys[ys.length - 1]! - 0.3; y > floor + 0.2; y -= 0.3) {
      const clear = steelR(y) + (bare ? 0.5 : Math.max(0, massThickness(b, y)) + 0.62);
      // It hangs plumb until the column's own swell pushes it out.
      r = Math.max(r - 0.05, clear);
      rs.push(r); ys.push(y); bs.push(b + this.dir * 0.004 * (y0 - y));
    }
    const turn = bs[bs.length - 1]!;
    for (let i = 1; i <= 60; i++) {
      rs.push(r + i * 0.35); ys.push(floor); bs.push(turn + this.dir * 0.02 * i * 0.35 * Math.sin(i * 0.2));
    }
    // Even steps along it, so a blend from a curve to this keeps the rope's length near enough.
    const pts: number[] = [];
    for (let i = 0; i < rs.length; i++) {
      polar(_a, bs[i]!, rs[i]!, ys[i]!);
      pts.push(_a.x, _a.y, _a.z);
    }
    const step = (ROPE + 1.2) / (G - 1);
    let seg = 0, along = 0;
    for (let g = 0; g < G; g++) {
      const want = g * step;
      for (;;) {
        _a.fromArray(pts, seg * 3);
        _b.fromArray(pts, seg * 3 + 3);
        const len = _a.distanceTo(_b);
        if (along + len >= want || seg >= rs.length - 2) {
          _a.lerp(_b, len > 0 ? Math.min(1.5, (want - along) / len) : 0).toArray(out, g * 3);
          break;
        }
        along += len;
        seg++;
      }
    }
  }

  // ---- Laying the rope on the guide ---------------------------------------------------------------------------------

  private restart(seconds: number): void {
    this.from.set(this.cur);
    this.blend = seconds > 0 ? 0 : 1;
    this.blendDur = seconds;
  }

  private snap(): void {
    if (this.look === 'dead') this.guide.set(this.bare ? this.limpBare : this.limp);
    else this.poseIdle(0, 1);
    this.cur.set(this.guide);
    this.from.set(this.guide);
    this.blend = 1;
    this.lay(0, 0);
  }

  private setDavit(out: number): void {
    this.davitOut = sat(out);
    const a = -0.35 * this.davitOut;
    this.davit.rotation.x = a;
    polar(this.p0, this.bearing, DIM.armPivotR + (-1.35 * Math.sin(a) + 0.4 * Math.cos(a)), DIM.armPivotY + (-1.35 * Math.cos(a) - 0.4 * Math.sin(a)));
  }

  private show(): void {
    const out = this.look !== 'folded';
    for (let i = 0; i < N; i++) this.segs[i]!.visible = out && i < this.count;
    this.grab.visible = out && this.count === N;
    this.stumpCap.visible = out && this.count < N;
    if (!out) this.knots.visible = false;
  }

  /** Steps the twelve joints along the guide, a bundle's length at a time, and sets every bundle on its two joints. */
  private lay(pulse: number, time: number): void {
    const cur = this.cur, J = this.joints;
    // The root is the fairlead, wherever the davit has it.
    cur[0] = this.p0.x; cur[1] = this.p0.y; cur[2] = this.p0.z;
    _d.set(cur[3]! - cur[0]!, cur[4]! - cur[1]!, cur[5]! - cur[2]!).normalize();
    const d0x = _d.x, d0y = _d.y, d0z = _d.z;
    const hidden = ROPE - this.paid;
    let gi = 0;
    for (let j = 0; j <= N; j++) {
      const a = j * SEG - hidden;
      if (a <= 0) {
        // Not paid out yet: still in the column, behind the fairlead.
        J[j * 3] = cur[0]! + d0x * a; J[j * 3 + 1] = cur[1]! + d0y * a; J[j * 3 + 2] = cur[2]! + d0z * a;
        continue;
      }
      const px = J[j * 3 - 3]!, py = J[j * 3 - 2]!, pz = J[j * 3 - 1]!;
      let found = false;
      for (; gi < G - 1; gi++) {
        const bx = cur[gi * 3 + 3]!, by = cur[gi * 3 + 4]!, bz = cur[gi * 3 + 5]!;
        if (Math.hypot(bx - px, by - py, bz - pz) < SEG) continue;
        // Where this stretch of the guide leaves the sphere one bundle wide round the last joint.
        const ax = cur[gi * 3]!, ay = cur[gi * 3 + 1]!, az = cur[gi * 3 + 2]!;
        const dx = bx - ax, dy = by - ay, dz = bz - az;
        const fx = ax - px, fy = ay - py, fz = az - pz;
        const qa = dx * dx + dy * dy + dz * dz, qb = 2 * (fx * dx + fy * dy + fz * dz), qc = fx * fx + fy * fy + fz * fz - SEG * SEG;
        const disc = Math.max(0, qb * qb - 4 * qa * qc);
        const s = qa > 1e-9 ? sat((-qb + Math.sqrt(disc)) / (2 * qa)) : 1;
        J[j * 3] = ax + dx * s; J[j * 3 + 1] = ay + dy * s; J[j * 3 + 2] = az + dz * s;
        found = true;
        break;
      }
      if (!found) {
        // Off the end of the guide: carry straight on.
        _d.set(cur[G * 3 - 3]! - cur[G * 3 - 6]!, cur[G * 3 - 2]! - cur[G * 3 - 5]!, cur[G * 3 - 1]! - cur[G * 3 - 4]!);
        if (j >= 2) _d.set(px - J[j * 3 - 6]!, py - J[j * 3 - 5]!, pz - J[j * 3 - 4]!);
        _d.normalize();
        J[j * 3] = px + _d.x * SEG; J[j * 3 + 1] = py + _d.y * SEG; J[j * 3 + 2] = pz + _d.z * SEG;
      }
    }

    // Each bundle looks from its joint at the next. The first takes its roll from the column; each one after takes the
    // least turn from the one before, so nothing ever twists.
    const out = this.look !== 'folded';
    let last = -1;
    for (let i = 0; i < N; i++) {
      const seg = this.segs[i]!;
      _a.fromArray(J, i * 3);
      _b.fromArray(J, i * 3 + 3);
      _d.subVectors(_b, _a).normalize();
      if (i === 0) {
        _x.set(Math.cos(this.bearing), 0, Math.sin(this.bearing)).cross(_d);
        if (_x.lengthSq() < 1e-6) _x.set(0, 1, 0);
        _x.normalize();
        _y.crossVectors(_d, _x);
        seg.quaternion.setFromRotationMatrix(_basis.makeBasis(_x, _y, _d));
      } else {
        const prev = this.segs[i - 1]!;
        _x.set(0, 0, 1).applyQuaternion(prev.quaternion);
        seg.quaternion.copy(_q.setFromUnitVectors(_x, _d)).multiply(prev.quaternion);
      }
      seg.position.copy(_a);
      const swell = pulse > 0 ? 1 + 0.13 * pulse * Math.max(0, Math.sin(time * 5 - i * 0.9)) : 1;
      seg.scale.set(swell, swell, 1);
      const paidOut = (i + 1) * SEG - hidden > 0.25;
      seg.visible = out && i < this.count && paidOut;
      if (seg.visible) last = i;
      const k = seg.visible ? ropeRadius(i) / ropeRadius(0) : 0;
      this.knots.setMatrixAt(i, _basis.compose(_a, seg.quaternion, _x.set(k * swell, k * swell, k === 0 ? 0 : 1)));
    }
    this.knots.instanceMatrix.needsUpdate = true;
    this.knots.visible = last >= 0;
    const tip = this.segs[N - 1]!;
    this.grab.visible = out && this.count === N && this.paid > 0.3;
    this.grab.position.fromArray(J, N * 3);
    this.grab.quaternion.copy(tip.quaternion);
    const o = this.open * 0.95;
    this.jaws[0].rotation.x = -o;
    this.jaws[1].rotation.x = o;
    this.stumpCap.visible = out && this.count < N && last >= 0 && !this.bare;
    if (this.stumpCap.visible) {
      this.stumpCap.position.fromArray(J, this.count * 3);
      this.stumpCap.quaternion.copy(this.segs[this.count - 1]!.quaternion);
      const s = ropeRadius(this.count) * 2;
      this.stumpCap.scale.set(s, s, s);
    }
  }
}
