/**
 * Batch 7712-Ø, "The Misprint": the three lines it hangs by (`docs/notes/sump-models.md` 5.1).
 *
 * The body is a baked character (`misprint`, built by `tools/bake/archetypes/sumpMisprint.ts`) and the three winches
 * are the Tallow kit's (`createMisprintWinch`). This file is what joins them: one line from each winch's `lineSocket`
 * to its socket on the body, drawn every frame.
 *
 *   - **FEED**: a fat ribbed hose, 17 cm thick, into the port in the nape (`cableFeed`). It swallows in bulges.
 *   - **REPAIR**: six thin white filaments into the manifold on the small of the back (`cableRepair`).
 *   - **TETHER**: one 6 cm steel cable to the ring between the shoulder blades (`cableTether`), with the kit's hook block
 *     riding its end.
 *
 * Each line is a rope of points held at both ends, so it sags under its own weight and swings when either end moves.
 * A winch keeps a line at a length a little over the straight distance; how much over is the slack, and the moves set
 * it. A strained line is pulled almost straight, hums, and thin veins in it light amber, then red. When a winch is
 * cut its line lets go of the body, whips, recoils to a short length and hangs dead under the wreck.
 *
 * It is the look only: no health, no hit tests. The controller (`controller.ts`) decides what happens; this shows it.
 * `MisprintCableRig` is a `MisprintAnimAdapter`, and `rig.hooks` carries the winch moves, so wiring is:
 *
 *   const winches = MISPRINT_WINCHES.map(createMisprintWinch);             // placed and moved by the map / winch lane
 *   const anchors = createMisprintAnchors(character.bones, library.sockets('misprint'));
 *   const rig = createMisprintCableRig({ winches, anchors, floorY: LV.floor });
 *   scene.add(rig.group);                                                   // at the scene root: it draws in world space
 *   const boss = new MisprintBossController({ anim: rig, hooks: { ...rig.hooks, ...yours } });
 *   each frame, after the body is posed: rig.update(ctx.time.dt);
 *
 * If your own hooks name `onWinchAnim` or `onWinchMark`, call `rig.hooks`' from inside them, or use `rig.sync(boss)`.
 *
 * Clocks: `update(dt)` is the only one; give it the world's `dt`. Nothing here needs a page or a GPU to build or step,
 * and nothing in `update` allocates.
 */
import * as THREE from 'three';
import type { Socket } from '../../../../characters/format';
import { HumanoidBone, MisprintBone } from '../../../../characters/rig';
import { glowMaterial, tallowMaterials, TALLOW } from '../../../../world/kit/tallowKit/core';
import { MISPRINT_WINCHES, type MisprintWinchKind } from '../../ids';
import {
  MISPRINT_TIMING, WINCH_TIMING,
  type MisprintAnimAdapter, type MisprintHooks, type MisprintMoveName, type WinchMoveName, type WinchState,
} from './controller';

// ---------------------------------------------------------------------------------------------------------------------
// What the lines are
// ---------------------------------------------------------------------------------------------------------------------

/** The baked socket each line ends at. */
export const MISPRINT_CABLE_SOCKETS: Readonly<Record<MisprintWinchKind, string>> = {
  feed: 'cableFeed', repair: 'cableRepair', tether: 'cableTether',
};

/**
 * Where those sockets were when the model was last baked, in metres, bone-local, with the way the line leaves the
 * body. Only a fallback for a body with no socket table (a stand-in); a real one is read from the model.
 */
export const MISPRINT_CABLE_ANCHORS: Readonly<Record<MisprintWinchKind, { bone: number; pos: readonly [number, number, number]; out: readonly [number, number, number] }>> = {
  feed: { bone: HumanoidBone.neck, pos: [0, 0.03, -0.09], out: [0, 0.82, -0.57] },
  repair: { bone: HumanoidBone.spine, pos: [0, 0.135, -0.236], out: [0, 0.8, -0.6] },
  tether: { bone: HumanoidBone.chest, pos: [0, 0.275, -0.382], out: [0, 0.6, -0.8] },
};

export interface CableSpec {
  /** Thickness of one strand, metres. */
  radius: number;
  /** Strands drawn. REPAIR is a bundle. */
  strands: number;
  /** How far the strands of a bundle stand apart: at the winch, along the run, at the body. */
  spread: readonly [number, number, number];
  /** Rope points between the two ends. */
  segments: number;
  /** Sides of one strand's tube. */
  radial: number;
  /** Rings drawn per rope segment. */
  subdiv: number;
  /** How hard it falls, against free fall: a hose full of fluid hangs heavier than a filament. */
  weight: number;
  /** Extra length over the straight distance when nothing is asking anything of it. */
  slack: number;
  /** Air drag, per second. */
  drag: number;
  /** Lit veins round a strand, and what they twist by along its length (radians per ring). */
  veins: number;
  veinTwist: number;
  /** What is left hanging from the winch after a cut, metres. */
  stub: number;
}

/** Sizes are the model sheet's: hose 0.17 m, filaments 2 cm, cable 6 cm. */
export const MISPRINT_CABLES: Readonly<Record<MisprintWinchKind, CableSpec>> = {
  feed: { radius: 0.085, strands: 1, spread: [0, 0, 0], segments: 26, radial: 8, subdiv: 2, weight: 1.25, slack: 0.045, drag: 1.5, veins: 3, veinTwist: 0.16, stub: 2.6 },
  repair: { radius: 0.01, strands: 6, spread: [0.062, 0.022, 0.03], segments: 22, radial: 3, subdiv: 2, weight: 0.55, slack: 0.03, drag: 2.6, veins: 1, veinTwist: 0, stub: 2.0 },
  tether: { radius: 0.03, strands: 1, spread: [0, 0, 0], segments: 26, radial: 6, subdiv: 1, weight: 1, slack: 0.022, drag: 1.1, veins: 2, veinTwist: 0.5, stub: 3.2 },
};

/** Strain colours: the weakspot's amber, going to red as the line nears its limit. */
const AMBER = new THREE.Color(TALLOW.weakspot);
const STRAIN_RED = new THREE.Color('#ff3212');

/** What a boss move asks of each line: how slack it lies and how hard it is pulled (0 to 1). */
interface LineAsk { slack: number; strain: number }
type MoveAsk = Readonly<Record<MisprintWinchKind, LineAsk>>;

const ask = (slack: number, strain: number): LineAsk => ({ slack, strain });
/** Three lines carrying its whole weight. */
const HUNG: MoveAsk = { feed: ask(0.012, 0.18), repair: ask(0.012, 0.12), tether: ask(0.003, 0.34) };
/** Walking under them: the lines trail. */
const TRAIL: MoveAsk = { feed: ask(0.065, 0), repair: ask(0.05, 0), tether: ask(0.05, 0.04) };
const LOOSE: MoveAsk = { feed: ask(0.07, 0), repair: ask(0.06, 0), tether: ask(0.06, 0) };

/** Every move's ask. A line whose winch is running a move of its own takes that instead (`WINCH_ASK`). */
const MOVE_ASK: Readonly<Record<MisprintMoveName, MoveAsk>> = {
  hang_idle: HUNG,
  drop_in: { feed: ask(0.008, 0.3), repair: ask(0.008, 0.24), tether: ask(0.002, 0.5) },
  walk: TRAIL,
  run_lope: { feed: ask(0.035, 0.05), repair: ask(0.03, 0.04), tether: ask(0.018, 0.12) },
  fist_drag_swing: TRAIL,
  overhead_double: TRAIL,
  echo_grab: TRAIL,
  throw_held: TRAIL,
  goggle_flare: TRAIL,
  feed_call: { feed: ask(0.02, 0.3), repair: ask(0.04, 0), tether: ask(0.03, 0.04) },
  repair_stitch: { feed: ask(0.05, 0), repair: ask(0.004, 0.7), tether: ask(0.02, 0.1) },
  regrow_arm_l: { feed: ask(0.05, 0), repair: ask(0.006, 0.55), tether: ask(0.03, 0.04) },
  regrow_arm_r: { feed: ask(0.05, 0), repair: ask(0.006, 0.55), tether: ask(0.03, 0.04) },
  regrow_leg_l: { feed: ask(0.05, 0), repair: ask(0.006, 0.55), tether: ask(0.02, 0.2) },
  regrow_leg_r: { feed: ask(0.05, 0), repair: ask(0.006, 0.55), tether: ask(0.02, 0.2) },
  regrow_echo: { feed: ask(0.05, 0), repair: ask(0.006, 0.55), tether: ask(0.03, 0.04) },
  sling_windup: { feed: ask(0.07, 0), repair: ask(0.06, 0), tether: ask(0.0002, 1) },
  sling_fly: { feed: ask(0.09, 0), repair: ask(0.08, 0), tether: ask(0.0002, 1) },
  sling_land: { feed: ask(0.06, 0), repair: ask(0.05, 0), tether: ask(0.02, 0.35) },
  stagger_heavy: { feed: ask(0.012, 0.3), repair: ask(0.012, 0.25), tether: ask(0.003, 0.6) },
  collapse: HUNG,
  haul_up: { feed: ask(0.006, 0.45), repair: ask(0.006, 0.4), tether: ask(0.001, 0.8) },
  winch_cut_feed: TRAIL,
  winch_cut_repair: TRAIL,
  winch_cut_tether: LOOSE,
  unslung_idle: LOOSE,
  unslung_walk: LOOSE,
  death_unregister: LOOSE,
};

/** What a winch's own move asks of its line. `null` leaves it to the boss's move. */
const WINCH_ASK: Readonly<Record<WinchMoveName, LineAsk | null>> = {
  winch_track: null,
  winch_shutter_open: null,
  winch_shutter_close: null,
  winch_reel_in: ask(0.006, 0.45),
  winch_pay_out: ask(0.06, 0.08),
  winch_strain: ask(0.0002, 1),
  winch_destroyed: null,
};

/** Seconds into `winch_destroyed` at which the line lets go, if the controller's mark never comes. */
const LINE_FALLS = WINCH_TIMING.winch_destroyed.marks.line_falls;
/** Seconds a cut line takes to recoil to its stub. */
const RECOIL_TIME = 1.5;
/** The longest a line may be asked to be: beyond this something is misplaced, and it is drawn straight. */
const MAX_LENGTH = 90;
const GRAVITY = 9.81;
const STEP = 1 / 90;
const MAX_STEPS = 4;
const ITERATIONS = 10;
/** The least a line is ever paid out over the straight distance: a pulled line is all but straight. */
const MIN_SLACK = 0.0001;

// ---------------------------------------------------------------------------------------------------------------------
// Wiring
// ---------------------------------------------------------------------------------------------------------------------

/**
 * What the rig needs of a winch. The kit's `MisprintWinch` is one; a bare `{ kind, lineSocket }` will do for a
 * stand-in. The optional parts are driven when they are there: the drum turns as the line reels, the lamp flashes and
 * the core burns on a strain, the shutter rolls, the wreck shows, and TETHER's hook block rides the end of its cable.
 */
export interface MisprintWinchLike {
  readonly kind: MisprintWinchKind;
  /** Where the line leaves the carriage. */
  readonly lineSocket: THREE.Object3D;
  readonly drum?: THREE.Object3D;
  readonly hookBlock?: THREE.Object3D | null;
  setShutterOpen?(open: number): void;
  setCoreGlow?(level: number): void;
  setLamp?(level: number): void;
  setDestroyed?(destroyed: boolean): void;
}

/** What `sync` reads: the controller, or anything shaped like the part of it that matters here. */
export interface MisprintCableSource {
  readonly currentMove: MisprintMoveName;
  getWinch(kind: MisprintWinchKind): { readonly state: WinchState; readonly animMove: WinchMoveName };
}

export interface MisprintCableRigOptions {
  /** One per line. A kind left out gets no line. */
  winches: readonly MisprintWinchLike[];
  /** Where each line meets the body: `createMisprintAnchors`. Their +Y is the way the line leaves. */
  anchors: Readonly<Record<MisprintWinchKind, THREE.Object3D>>;
  /** Parts of the body a line goes round and not through: `createMisprintGuards`. Leave it out for none. */
  guards?: readonly CableGuard[];
  /** A cut line does not fall through this. Leave it out for no floor. */
  floorY?: number;
  /** Turn the drums, flash the lamps, roll the shutters and show the wrecks of the winches given. Default true. */
  driveWinches?: boolean;
}

/** One line, as others may read it. */
export interface MisprintCableView {
  readonly kind: MisprintWinchKind;
  /** False once its winch is cut. */
  readonly attached: boolean;
  /** 0 slack to 1 pulled to its limit. */
  readonly strain: number;
  /** How bright its veins are, 0 to about 1.6. */
  readonly glow: number;
  /** Paid-out length, metres. */
  readonly length: number;
  /** Straight distance between its two ends, metres (to its free end once cut). */
  readonly span: number;
  /** The lowest it hangs below the straight line between its ends, metres. */
  readonly sag: number;
  /** Rope points, winch end first: x, y, z triples in world space. Read only. */
  readonly points: Float32Array;
  readonly mesh: THREE.Mesh;
  readonly veins: THREE.Mesh;
}

export interface MisprintCableRig extends MisprintAnimAdapter {
  /** Add this at the scene root: the lines are drawn in world space. */
  readonly group: THREE.Group;
  readonly cables: Readonly<Record<MisprintWinchKind, MisprintCableView | null>>;
  /** Give these to the controller (`hooks: { ...rig.hooks }`): they carry the winch moves and the cut. */
  readonly hooks: Pick<MisprintHooks, 'onWinchAnim' | 'onWinchMark' | 'onWinchDestroyed'>;
  /** Triangles in the three lines. */
  readonly triangles: number;

  /** `MisprintAnimAdapter`: the boss's move. Returns its length in seconds (0 for a loop). */
  play(move: MisprintMoveName, opts?: { loop?: boolean }): number;
  is(move: MisprintMoveName): boolean;
  /** A winch's move. Returns its length in seconds (0 for a loop). */
  playWinch(kind: MisprintWinchKind, move: WinchMoveName): number;
  /** A winch's state. `'destroyed'` cuts its line, at once if it is not already falling. */
  setWinchState(kind: MisprintWinchKind, state: WinchState): void;
  /** Lets a line go now. Does nothing to one already cut. */
  cut(kind: MisprintWinchKind): void;
  /** Puts every line back on the body, as at the start of the fight. */
  reset(): void;
  /** The other way to drive it: reads the move and the three winches off the controller. Call before `update`. */
  sync(source: MisprintCableSource): void;
  /** Steps the lines and redraws them. Call after the body and the winches have moved. */
  update(dt: number): void;
  dispose(): void;
}

/** A ball on the body that a line is pushed out of: `node`'s world position, `radius` metres. */
export interface CableGuard {
  readonly node: THREE.Object3D;
  readonly radius: number;
}

/** Bone, centre in the bone's space, radius: the two heads, the chest and both shoulders, at the baked size. */
const GUARD_SPHERES: readonly (readonly [number, readonly [number, number, number], number])[] = [
  [HumanoidBone.head, [0, 0.14, 0.02], 0.2],
  [MisprintBone.echoHead, [0.05, 0.13, 0.02], 0.19],
  [HumanoidBone.chest, [0, 0.1, 0.02], 0.33],
  [HumanoidBone.upperArmL, [0, 0, 0], 0.19],
  [HumanoidBone.upperArmR, [-0.02, 0, 0], 0.23],
];

/**
 * The balls a line is kept out of, one object each, parented to the body's bones. A pulled line then lies over a
 * shoulder or round a head, the way a real one would, where it used to run straight through. A ball that a line's own
 * socket sits inside is ignored by that line.
 */
export function createMisprintGuards(bones: readonly THREE.Object3D[]): CableGuard[] {
  const out: CableGuard[] = [];
  for (const [bone, at, radius] of GUARD_SPHERES) {
    const parent = bones[bone];
    if (!parent) continue;
    const node = new THREE.Object3D();
    node.name = 'misprint:guard';
    node.position.set(at[0], at[1], at[2]);
    parent.add(node);
    out.push({ node, radius });
  }
  return out;
}

/**
 * One object per line, parented to the body's bone at the baked socket, +Y along the way the line leaves. `bones` is
 * `character.bones`; `sockets` is the model's table (`CharacterLibrary.sockets('misprint')`). A stand-in body with no
 * table gets the last bake's positions.
 */
export function createMisprintAnchors(
  bones: readonly THREE.Object3D[],
  sockets: Readonly<Record<string, Socket>> = {},
): Record<MisprintWinchKind, THREE.Object3D> {
  const make = (kind: MisprintWinchKind): THREE.Object3D => {
    const o = new THREE.Object3D();
    o.name = `misprint:anchor:${kind}`;
    const s = sockets[MISPRINT_CABLE_SOCKETS[kind]];
    const fb = MISPRINT_CABLE_ANCHORS[kind];
    const bone = bones[s ? s.bone : fb.bone] ?? bones[0];
    if (s) {
      o.position.set(s.pos[0], s.pos[1], s.pos[2]);
      o.quaternion.set(s.rot[0], s.rot[1], s.rot[2], s.rot[3]);
    } else {
      o.position.set(fb.pos[0], fb.pos[1], fb.pos[2]);
      o.quaternion.setFromUnitVectors(_Y, _a.set(fb.out[0], fb.out[1], fb.out[2]).normalize());
    }
    bone?.add(o);
    return o;
  };
  return { feed: make('feed'), repair: make('repair'), tether: make('tether') };
}

// ---------------------------------------------------------------------------------------------------------------------
// One line
// ---------------------------------------------------------------------------------------------------------------------

const _Y = new THREE.Vector3(0, 1, 0);
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _t = new THREE.Vector3();
const _u = new THREE.Vector3();
const _v = new THREE.Vector3();
const _n = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _col = new THREE.Color();

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (v: number): number => { const t = clamp01(v); return t * t * (3 - 2 * t); };
/** Moves `from` toward `to` at `rate` per second, however long the frame was. */
const approach = (from: number, to: number, rate: number, dt: number): number => to + (from - to) * Math.exp(-rate * dt);
/** A steady wobble with no dice in it: the same every run. */
const hum = (t: number, seed: number): number => Math.sin(t * 1.31 + seed) * 0.6 + Math.sin(t * 2.87 + seed * 2.3) * 0.4;

/** Catmull-Rom on one axis. */
const cr = (p0: number, p1: number, p2: number, p3: number, t: number): number =>
  0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t * t * t);

class Cable implements MisprintCableView {
  readonly kind: MisprintWinchKind;
  readonly spec: CableSpec;
  readonly points: Float32Array;
  readonly mesh: THREE.Mesh;
  readonly veins: THREE.Mesh;
  readonly triangles: number;

  attached = true;
  strain = 0;
  glow = 0;
  length = 0;
  span = 0;
  sag = 0;

  /** What is asked of it now. */
  wantSlack: number;
  wantStrain = 0;
  /** Length paid out or reeled in since the last frame, metres: what turns the drum. */
  reeled = 0;
  /** Seconds until a falling line lets go; negative when none is pending. */
  cutIn = -1;
  /** A swallow in progress: seconds since it began, or negative. */
  gulp = -1;
  /** A pulse of light down the line (the repair filaments at work): 0 to 1. */
  pulse = 0;

  private readonly prev: Float32Array;
  private readonly n: number;
  private readonly rings: number;
  private readonly pos: Float32Array;
  private readonly nor: Float32Array;
  private readonly veinPos: Float32Array;
  private readonly geo: THREE.BufferGeometry;
  private readonly veinGeo: THREE.BufferGeometry;
  private readonly glowMat: THREE.MeshBasicMaterial;
  private readonly seed: number;
  private clock = 0;
  private cutAge = -1;
  private flash = 0;
  private started = false;
  /** The frame carried along the line, kept between frames so it does not spin. */
  private readonly frameU = new THREE.Vector3(1, 0, 0);

  /** The guards this line minds (those its own socket is not inside), and where they are this step. */
  private readonly minded: CableGuard[] = [];
  private readonly guardAt: Float32Array;
  private guardsPicked = false;

  constructor(
    readonly winch: MisprintWinchLike,
    readonly anchor: THREE.Object3D,
    private readonly floorY: number,
    private readonly guards: readonly CableGuard[],
  ) {
    this.guardAt = new Float32Array(guards.length * 3);
    this.kind = winch.kind;
    const spec = (this.spec = MISPRINT_CABLES[this.kind]);
    this.wantSlack = spec.slack;
    this.seed = this.kind === 'feed' ? 0.7 : this.kind === 'repair' ? 2.9 : 5.3;
    const n = (this.n = spec.segments);
    this.points = new Float32Array((n + 1) * 3);
    this.prev = new Float32Array((n + 1) * 3);
    const rings = (this.rings = n * spec.subdiv + 1);

    // The strands: `strands` tubes of `radial` sides. One extra vertex closes each ring so a colour can change there.
    const ringVerts = spec.radial;
    const verts = spec.strands * rings * ringVerts;
    this.pos = new Float32Array(verts * 3);
    this.nor = new Float32Array(verts * 3);
    const colors = new Float32Array(verts * 3);
    const index: number[] = [];
    for (let s = 0; s < spec.strands; s++) {
      const base = s * rings * ringVerts;
      for (let i = 0; i < rings; i++) {
        for (let j = 0; j < ringVerts; j++) {
          this.paint(_col, s, i, j);
          const o = (base + i * ringVerts + j) * 3;
          colors[o] = _col.r; colors[o + 1] = _col.g; colors[o + 2] = _col.b;
          if (i === rings - 1) continue;
          const a = base + i * ringVerts + j, b = base + i * ringVerts + ((j + 1) % ringVerts);
          const c = a + ringVerts, d = b + ringVerts;
          index.push(a, b, c, b, d, c);
        }
      }
    }
    const geo = (this.geo = new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(this.nor, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setIndex(index);
    geo.boundingSphere = new THREE.Sphere();
    const m = tallowMaterials();
    this.mesh = new THREE.Mesh(geo, this.kind === 'tether' ? m.steel : m.matte);
    this.mesh.name = `misprint:line:${this.kind}`;
    this.mesh.castShadow = true;

    // The veins: thin lit strips lying just proud of the strand, twisting along it. Two vertices a ring each.
    const veinStrips = spec.veins;
    this.veinPos = new Float32Array(veinStrips * rings * 2 * 3);
    const veinColors = new Float32Array(veinStrips * rings * 2 * 3).fill(1);
    const veinIndex: number[] = [];
    for (let s = 0; s < veinStrips; s++) {
      for (let i = 0; i < rings - 1; i++) {
        const a = (s * rings + i) * 2;
        veinIndex.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const vg = (this.veinGeo = new THREE.BufferGeometry());
    vg.setAttribute('position', new THREE.BufferAttribute(this.veinPos, 3));
    vg.setAttribute('color', new THREE.BufferAttribute(veinColors, 3));
    vg.setIndex(veinIndex);
    vg.boundingSphere = geo.boundingSphere;
    this.glowMat = glowMaterial();
    this.glowMat.side = THREE.DoubleSide;
    this.glowMat.color.setScalar(0);
    this.veins = new THREE.Mesh(vg, this.glowMat);
    this.veins.name = `misprint:veins:${this.kind}`;
    this.veins.visible = false;
    this.triangles = (index.length + veinIndex.length) / 3;
  }

  /** The colour of one vertex: ribs on the hose, the lay of the wire on the cable, pale thread on the filaments. */
  private paint(out: THREE.Color, strand: number, ring: number, side: number): void {
    if (this.kind === 'feed') {
      // Dark slick rubber, every other ring a rib; a paler belly line where the tallow runs.
      out.set(ring % 2 ? '#2e3438' : '#0f1113');
      if (side === 0) out.lerp(_col2.set(TALLOW.tallowDeep), 0.22);
    } else if (this.kind === 'tether') {
      // Strands laid in a helix: one side in three darker, stepping round by one each ring.
      out.set((side + ring) % 3 === 0 ? TALLOW.steelDeep : (side + ring) % 3 === 1 ? TALLOW.steelMid : TALLOW.steelEdge);
    } else {
      out.set(strand % 2 ? '#a9b0ac' : '#8e9692');
    }
  }

  /** Lays the rope on the straight line between its ends and lets it settle. */
  private start(): void {
    this.winch.lineSocket.getWorldPosition(_a);
    this.anchor.getWorldPosition(_b);
    const n = this.n;
    const dist = _a.distanceTo(_b);
    this.length = Math.min(MAX_LENGTH, Math.max(0.05, dist * (1 + this.wantSlack)));
    for (let i = 0; i <= n; i++) {
      const t = i / n, o = i * 3;
      // A shallow curve already, so the first frames are not a snap from straight.
      const dip = Math.sin(Math.PI * t) * dist * Math.sqrt(Math.max(0, this.wantSlack) * 0.375);
      this.points[o] = this.prev[o] = _a.x + (_b.x - _a.x) * t;
      this.points[o + 1] = this.prev[o + 1] = _a.y + (_b.y - _a.y) * t - dip;
      this.points[o + 2] = this.prev[o + 2] = _a.z + (_b.z - _a.z) * t;
    }
    if (!this.guardsPicked) {
      this.guardsPicked = true;
      for (const g of this.guards) {
        g.node.getWorldPosition(_c);
        if (_c.distanceTo(_b) > g.radius) this.minded.push(g);
      }
    }
    this.started = true;
    for (let i = 0; i < 40; i++) this.simulate(STEP);
  }

  /** Back on the body, whole. */
  reset(): void {
    this.attached = true;
    this.cutIn = -1;
    this.cutAge = -1;
    this.flash = 0;
    this.gulp = -1;
    this.pulse = 0;
    this.wantSlack = this.spec.slack;
    this.wantStrain = 0;
    this.strain = 0;
    this.glow = 0;
    this.started = false;
  }

  /** Lets go of the body: the stored pull throws the free end back up the line. */
  cut(): void {
    if (!this.attached) return;
    if (!this.started) this.start();
    this.attached = false;
    this.cutIn = -1;
    this.cutAge = 0;
    this.flash = 1;
    const n = this.n, p = this.points, pv = this.prev;
    // Up the line toward the winch, with a kick to one side: more of both the harder it was pulled.
    _d.set(p[0]! - p[n * 3]!, p[1]! - p[n * 3 + 1]!, p[2]! - p[n * 3 + 2]!);
    const len = _d.length() || 1;
    _d.multiplyScalar(1 / len);
    _n.set(-_d.z, 0.35, _d.x).normalize();
    const snap = 5 + 9 * this.strain;
    for (let i = Math.floor(n * 0.45); i <= n; i++) {
      const w = (i - n * 0.45) / (n * 0.55);
      const o = i * 3;
      const k = w * w * snap * STEP;
      const side = Math.sin(w * 5.2 + this.seed) * snap * 0.55 * w * STEP;
      pv[o] = p[o]! - _d.x * k - _n.x * side;
      pv[o + 1] = p[o + 1]! - _d.y * k - _n.y * side;
      pv[o + 2] = p[o + 2]! - _d.z * k - _n.z * side;
    }
  }

  /** One fixed step of the rope. */
  private simulate(h: number): void {
    const n = this.n, p = this.points, pv = this.prev, spec = this.spec;
    this.winch.lineSocket.getWorldPosition(_a);
    if (this.attached) this.anchor.getWorldPosition(_b);

    // How long the winch wants the line: a little over the straight distance while it holds the body, a stub once cut.
    let want: number;
    if (this.attached) {
      const dist = _a.distanceTo(_b);
      want = dist * (1 + Math.max(MIN_SLACK, this.wantSlack));
      // A winch reels at its own speed, so a body that moves faster than that pulls its line tight or leaves it loose.
      const rate = this.wantStrain > 0.5 ? 12 : 5;
      const before = this.length;
      this.length = approach(this.length, want, rate, h);
      // It cannot be shorter than the gap it spans: the drum gives.
      if (this.length < dist * (1 + MIN_SLACK)) this.length = dist * (1 + MIN_SLACK);
      if (this.length > MAX_LENGTH) this.length = MAX_LENGTH;
      this.reeled += this.length - before;
    } else {
      const before = this.length;
      const t = smooth(this.cutAge / RECOIL_TIME);
      want = Math.min(this.length, spec.stub);
      this.length = this.length + (want - this.length) * Math.min(1, t * h * 6);
      this.reeled += this.length - before;
    }
    const seg = this.length / n;

    // Verlet: carry each point on, less drag, plus its weight.
    const keep = Math.exp(-spec.drag * h);
    const fall = GRAVITY * spec.weight * h * h;
    const last = this.attached ? n - 1 : n;
    for (let i = 1; i <= last; i++) {
      const o = i * 3;
      const x = p[o]!, y = p[o + 1]!, z = p[o + 2]!;
      p[o] = x + (x - pv[o]!) * keep;
      p[o + 1] = y + (y - pv[o + 1]!) * keep - fall;
      p[o + 2] = z + (z - pv[o + 2]!) * keep;
      pv[o] = x; pv[o + 1] = y; pv[o + 2] = z;
    }

    // Hold the ends, then pull every length back to size. The winch end leaves downward; the body end leaves along
    // its socket, so the line does not pass through the back it is bolted to.
    p[0] = _a.x; p[1] = _a.y; p[2] = _a.z;
    if (this.attached) { p[n * 3] = _b.x; p[n * 3 + 1] = _b.y; p[n * 3 + 2] = _b.z; }
    const minded = this.minded, ga = this.guardAt;
    for (let g = 0; g < minded.length; g++) {
      minded[g]!.node.getWorldPosition(_c);
      ga[g * 3] = _c.x; ga[g * 3 + 1] = _c.y; ga[g * 3 + 2] = _c.z;
    }
    // Only the body's end of the line can reach the body.
    const nearFrom = Math.max(1, n - Math.max(4, Math.ceil(2.6 / Math.max(seg, 0.05))));
    for (let it = 0; it < ITERATIONS; it++) {
      for (let i = 0; i < n; i++) {
        const a = i * 3, b = a + 3;
        const dx = p[b]! - p[a]!, dy = p[b + 1]! - p[a + 1]!, dz = p[b + 2]! - p[a + 2]!;
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
        const k = (d - seg) / d;
        const pinA = i === 0, pinB = this.attached && i === n - 1;
        const wa = pinA ? 0 : pinB ? 1 : 0.5, wb = pinB ? 0 : pinA ? 1 : 0.5;
        p[a] = p[a]! + dx * k * wa; p[a + 1] = p[a + 1]! + dy * k * wa; p[a + 2] = p[a + 2]! + dz * k * wa;
        p[b] = p[b]! - dx * k * wb; p[b + 1] = p[b + 1]! - dy * k * wb; p[b + 2] = p[b + 2]! - dz * k * wb;
      }
    }
    // The solver above leaves a long rope a little elastic, so a pulled one would still droop. Tension is put in by
    // hand: the harder the pull, the closer every point is drawn to the straight line between the ends.
    if (this.attached && this.strain > 0.02) {
      const k = 0.32 * this.strain * this.strain;
      for (let i = 1; i < n; i++) {
        const t = i / n, o = i * 3;
        p[o] = p[o]! + (_a.x + (_b.x - _a.x) * t - p[o]!) * k;
        p[o + 1] = p[o + 1]! + (_a.y + (_b.y - _a.y) * t - p[o + 1]!) * k;
        p[o + 2] = p[o + 2]! + (_a.z + (_b.z - _a.z) * t - p[o + 2]!) * k;
      }
    }
    if (this.attached && n > 4) {
      // The last two points are led out along the socket: the line stands off the back for a stride before it turns
      // toward its winch. A pulled line gives most of that up and runs straight from the drum to the ring.
      this.anchor.getWorldQuaternion(_q);
      _u.set(0, 1, 0).applyQuaternion(_q);
      const lead = Math.min(seg, 0.6);
      const ease = 1 - 0.8 * this.strain;
      for (let k = 1; k <= 2; k++) {
        const o = (n - k) * 3;
        const hold = (k === 1 ? 0.55 : 0.22) * ease;
        p[o] = p[o]! + (_b.x + _u.x * lead * k - p[o]!) * hold;
        p[o + 1] = p[o + 1]! + (_b.y + _u.y * lead * k - p[o + 1]!) * hold;
        p[o + 2] = p[o + 2]! + (_b.z + _u.z * lead * k - p[o + 2]!) * hold;
      }
    }
    if (n > 3) {
      const lead = Math.min(seg, 0.5);
      const hold = 0.35 * (1 - 0.85 * this.strain);
      p[3] = p[3]! + (_a.x - p[3]!) * hold;
      p[4] = p[4]! + (_a.y - lead - p[4]!) * hold;
      p[5] = p[5]! + (_a.z - p[5]!) * hold;
    }
    // The body has the last word: whatever the pull and the lead did, no length is left inside it.
    if (minded.length) this.keepOut(nearFrom);
    if (Number.isFinite(this.floorY)) {
      const lowest = this.floorY + spec.radius;
      for (let i = 1; i <= n; i++) {
        const o = i * 3 + 1;
        if (p[o]! < lowest) {
          p[o] = lowest;
          // It drags: lose most of the slide.
          pv[o - 1] = p[o - 1]! - (p[o - 1]! - pv[o - 1]!) * 0.4;
          pv[o + 1] = p[o + 1]! - (p[o + 1]! - pv[o + 1]!) * 0.4;
        }
      }
    }
    // A point that has gone wrong would poison every one after it: put the line back on the straight and go on.
    for (let i = 0; i <= n; i++) {
      const o = i * 3;
      if (!Number.isFinite(p[o]! + p[o + 1]! + p[o + 2]!)) {
        const t = i / n;
        if (!this.attached) _b.copy(_a).y -= this.length;
        p[o] = pv[o] = _a.x + (_b.x - _a.x) * t;
        p[o + 1] = pv[o + 1] = _a.y + (_b.y - _a.y) * t;
        p[o + 2] = pv[o + 2] = _a.z + (_b.z - _a.z) * t;
      }
    }
  }

  /**
   * Pushes the body's end of the rope out of every guard. Each length is tested as a whole (its nearest point to the
   * ball's centre), because a length is longer than a head is wide and its two ends can both be outside.
   */
  private keepOut(from: number): void {
    const n = this.n, p = this.points, ga = this.guardAt, minded = this.minded;
    const lastFree = this.attached ? n - 1 : n;
    for (let g = 0; g < minded.length; g++) {
      const gx = ga[g * 3]!, gy = ga[g * 3 + 1]!, gz = ga[g * 3 + 2]!;
      const r = minded[g]!.radius + this.spec.radius;
      for (let i = from; i < n; i++) {
        const a = i * 3, b = a + 3;
        const ex = p[b]! - p[a]!, ey = p[b + 1]! - p[a + 1]!, ez = p[b + 2]! - p[a + 2]!;
        const l2 = ex * ex + ey * ey + ez * ez || 1e-9;
        let t = ((gx - p[a]!) * ex + (gy - p[a + 1]!) * ey + (gz - p[a + 2]!) * ez) / l2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const dx = p[a]! + ex * t - gx, dy = p[a + 1]! + ey * t - gy, dz = p[a + 2]! + ez * t - gz;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= r * r) continue;
        const d = Math.sqrt(d2);
        // Dead centre has no way out of its own: go up.
        const k = d > 1e-5 ? (r - d) / d : 0;
        const px = d > 1e-5 ? dx * k : 0, py = d > 1e-5 ? dy * k : r, pz = d > 1e-5 ? dz * k : 0;
        // Share the push between the two ends by how near each is to the touch; a held end takes none.
        const wa = i === 0 ? 0 : 1 - t, wb = i + 1 > lastFree ? 0 : t;
        const sum = wa * wa + wb * wb;
        if (sum < 1e-6) continue;
        p[a] = p[a]! + (px * wa) / sum; p[a + 1] = p[a + 1]! + (py * wa) / sum; p[a + 2] = p[a + 2]! + (pz * wa) / sum;
        p[b] = p[b]! + (px * wb) / sum; p[b + 1] = p[b + 1]! + (py * wb) / sum; p[b + 2] = p[b + 2]! + (pz * wb) / sum;
      }
    }
  }

  step(dt: number): void {
    if (!this.started) this.start();
    this.clock += dt;
    if (this.cutIn >= 0) {
      this.cutIn -= dt;
      if (this.cutIn < 0) this.cut();
    }
    if (this.cutAge >= 0) this.cutAge += dt;
    if (this.gulp >= 0) { this.gulp += dt; if (this.gulp > 1.6) this.gulp = -1; }
    this.flash = approach(this.flash, 0, 2.6, dt);
    this.pulse = approach(this.pulse, 0, 1.8, dt);

    const steps = Math.min(MAX_STEPS, Math.max(1, Math.ceil(dt / STEP)));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) this.simulate(h);

    // What it looks like it is under: what was asked, or more if the body has outrun the winch and pulled it straight.
    const n = this.n, p = this.points;
    _a.set(p[0]!, p[1]!, p[2]!);
    _b.set(p[n * 3]!, p[n * 3 + 1]!, p[n * 3 + 2]!);
    this.span = _a.distanceTo(_b);
    let sag = 0;
    _d.subVectors(_b, _a);
    for (let i = 1; i < n; i++) {
      const t = i / n, o = i * 3;
      const below = _a.y + _d.y * t - p[o + 1]!;
      if (below > sag) sag = below;
    }
    this.sag = sag;
    if (this.attached) {
      const taut = smooth((this.span / this.length - 0.985) / 0.0145) * 0.5;
      const target = Math.max(this.wantStrain, taut * (this.wantSlack < 0.02 ? 1 : 0.4));
      this.strain = approach(this.strain, target, target > this.strain ? 16 : 3.5, dt);
      this.glow = Math.max(this.strain * this.strain * 1.25 + this.pulse * 0.5, this.flash * 1.6);
    } else {
      this.strain = approach(this.strain, 0, 6, dt);
      this.glow = this.flash * 1.6;
    }
    this.draw();
  }

  /** Writes the tubes and the veins from the rope. */
  private draw(): void {
    const spec = this.spec, n = this.n, p = this.points, rings = this.rings;
    const pos = this.pos, nor = this.nor, vp = this.veinPos;
    const sides = spec.radial, sub = spec.subdiv;
    const step = (Math.PI * 2) / sides;
    // The hum of a strained line: a standing wave across it, biggest in the middle.
    const shake = this.attached ? this.strain * this.strain * (this.kind === 'feed' ? 0.012 : 0.02) : 0;
    const shakeNow = Math.sin(this.clock * 61 + this.seed) * shake;
    // Carry a frame down the line. Start it from last frame's, squared up to the first length.
    _t.set(p[3]! - p[0]!, p[4]! - p[1]!, p[5]! - p[2]!).normalize();
    _u.copy(this.frameU).addScaledVector(_t, -this.frameU.dot(_t));
    if (_u.lengthSq() < 1e-6) _u.set(1, 0, 0).addScaledVector(_t, -_t.x);
    _u.normalize();
    this.frameU.copy(_u);

    let cx = 0, cy = 0, cz = 0;
    for (let r = 0; r < rings; r++) {
      const fi = r / sub;
      const i = Math.min(n - 1, Math.floor(fi));
      const f = fi - i;
      const i0 = Math.max(0, i - 1) * 3, i1 = i * 3, i2 = (i + 1) * 3, i3 = Math.min(n, i + 2) * 3;
      // Centre of this ring, and the way the line runs through it.
      const x = sub === 1 ? p[r * 3]! : cr(p[i0]!, p[i1]!, p[i2]!, p[i3]!, f);
      const y = sub === 1 ? p[r * 3 + 1]! : cr(p[i0 + 1]!, p[i1 + 1]!, p[i2 + 1]!, p[i3 + 1]!, f);
      const z = sub === 1 ? p[r * 3 + 2]! : cr(p[i0 + 2]!, p[i1 + 2]!, p[i2 + 2]!, p[i3 + 2]!, f);
      const ra = Math.max(0, r - 1), rb = Math.min(rings - 1, r + 1);
      const ia = Math.min(n, Math.floor(ra / sub)) * 3, ib = Math.min(n, Math.ceil(rb / sub)) * 3;
      _d.set(p[ib]! - p[ia]!, p[ib + 1]! - p[ia + 1]!, p[ib + 2]! - p[ia + 2]!);
      if (_d.lengthSq() < 1e-10) _d.copy(_t); else _d.normalize();
      // Turn the frame by however much the line turned.
      _q2.setFromUnitVectors(_t, _d);
      _u.applyQuaternion(_q2);
      _t.copy(_d);
      _u.addScaledVector(_t, -_u.dot(_t)).normalize();
      _v.crossVectors(_t, _u);

      const along = r / (rings - 1);
      const belly = Math.sin(Math.PI * along);
      const sx = x + _u.x * shakeNow * belly, sy = y + _u.y * shakeNow * belly, sz = z + _u.z * shakeNow * belly;
      cx += sx; cy += sy; cz += sz;

      let radius = spec.radius;
      if (this.kind === 'feed') {
        // Ribs, a slow swallow that never quite stops, and three hard ones on a feed call, each running down to the body.
        radius *= r % 2 ? 1.1 : 0.9;
        const idle = Math.max(0, Math.sin((along * 5 - this.clock * 0.55) * Math.PI * 2)) ** 8 * 0.07;
        let gulp = 0;
        if (this.gulp >= 0) {
          for (let g = 0; g < 3; g++) {
            const head = (this.gulp - g * 0.4) / 0.42;
            if (head < 0 || head > 1.25) continue;
            const dgh = (along - head) / 0.055;
            gulp += Math.exp(-dgh * dgh) * 0.85;
          }
        }
        radius *= 1 + idle + gulp;
        // The last of it necks down into the port.
        radius *= 1 - 0.22 * smooth((along - 0.94) / 0.06) * (this.attached ? 1 : 0);
      }
      // A bundle fans out of the comb at the winch and into its ferrules at the body.
      const spread = spec.strands > 1
        ? (along < 0.12 ? spec.spread[0] + (spec.spread[1] - spec.spread[0]) * smooth(along / 0.12)
          : along > 0.94 ? spec.spread[1] + (spec.spread[2] - spec.spread[1]) * smooth((along - 0.94) / 0.06)
            : spec.spread[1])
        : 0;

      for (let s = 0; s < spec.strands; s++) {
        let ox = sx, oy = sy, oz = sz;
        if (spec.strands > 1) {
          const a = (s / spec.strands) * Math.PI * 2 + along * 2.2;
          // Each filament has a drift of its own, so the bundle is never one solid rod.
          const drift = spread * (1 + 0.5 * Math.sin(along * 17 + s * 2.1 + this.clock * (0.7 + s * 0.13)) * belly);
          ox += (_u.x * Math.cos(a) + _v.x * Math.sin(a)) * drift;
          oy += (_u.y * Math.cos(a) + _v.y * Math.sin(a)) * drift;
          oz += (_u.z * Math.cos(a) + _v.z * Math.sin(a)) * drift;
        }
        const base = (s * rings + r) * sides * 3;
        for (let j = 0; j < sides; j++) {
          const a = j * step;
          const ca = Math.cos(a), sa = Math.sin(a);
          const nx = _u.x * ca + _v.x * sa, ny = _u.y * ca + _v.y * sa, nz = _u.z * ca + _v.z * sa;
          const o = base + j * 3;
          pos[o] = ox + nx * radius; pos[o + 1] = oy + ny * radius; pos[o + 2] = oz + nz * radius;
          nor[o] = nx; nor[o + 1] = ny; nor[o + 2] = nz;
        }
      }

      // Veins: for a bundle, one lit thread down its middle; else strips on the skin, twisting.
      const vr = spec.strands > 1 ? 0.006 : radius * 1.035;
      const half = spec.strands > 1 ? Math.PI / 2 : this.kind === 'feed' ? 0.085 : 0.2;
      for (let s = 0; s < spec.veins; s++) {
        const a = (s / spec.veins) * Math.PI * 2 + r * spec.veinTwist;
        const o = (s * rings + r) * 6;
        for (let e = 0; e < 2; e++) {
          const ang = a + (e ? half : -half);
          const ca = Math.cos(ang), sa = Math.sin(ang);
          vp[o + e * 3] = sx + (_u.x * ca + _v.x * sa) * vr;
          vp[o + e * 3 + 1] = sy + (_u.y * ca + _v.y * sa) * vr;
          vp[o + e * 3 + 2] = sz + (_u.z * ca + _v.z * sa) * vr;
        }
      }
    }
    this.geo.getAttribute('position').needsUpdate = true;
    this.geo.getAttribute('normal').needsUpdate = true;
    this.veinGeo.getAttribute('position').needsUpdate = true;

    // One sphere for both meshes: the middle of the rings, out to the farther end and a little more.
    const bs = this.geo.boundingSphere!;
    bs.center.set(cx / rings, cy / rings, cz / rings);
    let far = 0;
    for (let i = 0; i <= n; i += Math.max(1, n >> 3)) {
      const o = i * 3;
      const dx = p[o]! - bs.center.x, dy = p[o + 1]! - bs.center.y, dz = p[o + 2]! - bs.center.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > far) far = d2;
    }
    {
      const o = n * 3;
      const dx = p[o]! - bs.center.x, dy = p[o + 1]! - bs.center.y, dz = p[o + 2]! - bs.center.z;
      far = Math.max(far, dx * dx + dy * dy + dz * dz);
    }
    bs.radius = Math.sqrt(far) + spec.radius * 2 + spec.spread[0] + 0.3;

    // Amber while it is only working, red as it nears its limit; a cut flashes white-hot and dies.
    const g = this.glow;
    this.veins.visible = g > 0.015;
    if (this.veins.visible) {
      _col.copy(AMBER).lerp(STRAIN_RED, smooth((this.strain - 0.45) / 0.5));
      if (!this.attached) _col.lerp(_white, this.flash * 0.6);
      // A strained line flickers a little: it is a living thing being pulled.
      const flicker = 1 + Math.sin(this.clock * 23 + this.seed) * 0.08 * this.strain;
      this.glowMat.color.copy(_col).multiplyScalar(g * 1.7 * flicker);
    }
  }

  /** The end of the line: where it is, and the way it runs back up toward the winch. */
  end(outPos: THREE.Vector3, outUp: THREE.Vector3): void {
    const n = this.n, p = this.points;
    outPos.set(p[n * 3]!, p[n * 3 + 1]!, p[n * 3 + 2]!);
    const o = Math.max(0, n - 2) * 3;
    outUp.set(p[o]! - outPos.x, p[o + 1]! - outPos.y, p[o + 2]! - outPos.z);
    if (outUp.lengthSq() < 1e-8) outUp.set(0, 1, 0); else outUp.normalize();
  }

  dispose(): void {
    this.geo.dispose();
    this.veinGeo.dispose();
    this.glowMat.dispose();
    this.mesh.removeFromParent();
    this.veins.removeFromParent();
  }
}

const _col2 = new THREE.Color();
const _white = new THREE.Color(1, 0.86, 0.7);

// ---------------------------------------------------------------------------------------------------------------------
// The rig
// ---------------------------------------------------------------------------------------------------------------------

/** How far the hook block's sheave pin sits up the cable from the ring it is hooked through, metres. */
const HOOK_REACH = 0.5;
/** Radius the line winds on, for turning the drum by the length reeled. */
const DRUM_RADIUS = 0.146;

interface WinchDrive {
  move: WinchMoveName;
  time: number;
  state: WinchState;
  shutter: number;
}

export function createMisprintCableRig(options: MisprintCableRigOptions): MisprintCableRig {
  const group = new THREE.Group();
  group.name = 'misprint:lines';
  const drive = options.driveWinches ?? true;
  const floorY = options.floorY ?? -Infinity;

  const lines: Record<MisprintWinchKind, Cable | null> = { feed: null, repair: null, tether: null };
  const drives: Record<MisprintWinchKind, WinchDrive> = {
    feed: { move: 'winch_track', time: 0, state: 'closed', shutter: 0 },
    repair: { move: 'winch_track', time: 0, state: 'closed', shutter: 0 },
    tether: { move: 'winch_track', time: 0, state: 'closed', shutter: 0 },
  };
  let triangles = 0;
  for (const w of options.winches) {
    if (lines[w.kind]) continue;
    const c = new Cable(w, options.anchors[w.kind], floorY, options.guards ?? []);
    lines[w.kind] = c;
    group.add(c.mesh, c.veins);
    triangles += c.triangles;
  }

  let move: MisprintMoveName = 'hang_idle';
  let moveTime = 0;
  let clock = 0;

  /** Starts a line falling: it lets go `LINE_FALLS` seconds from now, unless it is already on its way. */
  const fall = (kind: MisprintWinchKind): void => {
    const c = lines[kind];
    if (c?.attached && c.cutIn < 0) c.cutIn = LINE_FALLS;
  };

  /** Works out what each line is asked for, from the boss's move and its winch's. */
  const brief = (): void => {
    for (const kind of MISPRINT_WINCHES) {
      const c = lines[kind];
      if (!c) continue;
      const own = WINCH_ASK[drives[kind].move];
      const base = MOVE_ASK[move][kind];
      let slack = own ? Math.min(own.slack, base.slack) : base.slack;
      let strain = own ? Math.max(own.strain, base.strain) : base.strain;
      // Paying out is the one winch move that loosens a line the boss's move would hold tight.
      if (drives[kind].move === 'winch_pay_out' && own && base.strain < 0.5) { slack = own.slack; strain = Math.max(own.strain, base.strain * 0.5); }
      // The wind-up takes the whole of its length to pull the tether tight: the mark is `taut`.
      if (kind === 'tether' && move === 'sling_windup') {
        const t = clamp01(moveTime / MISPRINT_TIMING.sling_windup.duration);
        strain = Math.max(0.2, Math.min(1, t * 1.25));
        slack = 0.02 * (1 - Math.min(1, t * 1.25)) + 0.0002;
      }
      // A stagger is one hard jerk on every line, then it settles.
      if (move === 'stagger_heavy') strain *= Math.max(0.25, 1 - moveTime / 0.5);
      c.wantSlack = slack;
      c.wantStrain = strain;
    }
  };

  const rig: MisprintCableRig = {
    group,
    cables: lines,
    hooks: {
      onWinchAnim: (kind, m) => { rig.playWinch(kind, m); },
      onWinchMark: (kind, m, mark) => { if (m === 'winch_destroyed' && mark === 'line_falls') rig.cut(kind); },
      onWinchDestroyed: kind => { rig.setWinchState(kind, 'destroyed'); },
    },
    triangles,

    play(next) {
      move = next;
      moveTime = 0;
      if (next === 'feed_call' && lines.feed?.attached) lines.feed.gulp = 0;
      // The body's reaction to a cut means the line is going, whether or not the winch's own move has been heard:
      // it lets go on the same beat either way. By the death there is nothing left to hold it.
      if (next === 'winch_cut_feed') fall('feed');
      else if (next === 'winch_cut_repair') fall('repair');
      else if (next === 'winch_cut_tether') fall('tether');
      else if (next === 'death_unregister') for (const k of MISPRINT_WINCHES) lines[k]?.cut();
      brief();
      return MISPRINT_TIMING[next].duration;
    },

    is: m => m === move,

    playWinch(kind, m) {
      const d = drives[kind];
      d.move = m;
      d.time = 0;
      const c = lines[kind];
      if (m === 'winch_destroyed') {
        d.state = 'destroyed';
        fall(kind);
        if (drive) c?.winch.setDestroyed?.(true);
      } else if (m === 'winch_shutter_open') d.state = 'open';
      else if (m === 'winch_shutter_close') d.state = 'closed';
      brief();
      return WINCH_TIMING[m].duration;
    },

    setWinchState(kind, state) {
      const d = drives[kind];
      const c = lines[kind];
      if (state === 'destroyed') {
        // Already falling on its own clock: leave it to land on the mark.
        if (c?.attached && c.cutIn < 0 && d.move !== 'winch_destroyed') c.cut();
        if (d.state !== 'destroyed' && drive) c?.winch.setDestroyed?.(true);
      } else if (d.state === 'destroyed') {
        if (drive) c?.winch.setDestroyed?.(false);
        c?.reset();
      }
      d.state = state;
      brief();
    },

    cut(kind) {
      lines[kind]?.cut();
    },

    reset() {
      move = 'hang_idle';
      moveTime = 0;
      for (const kind of MISPRINT_WINCHES) {
        const d = drives[kind];
        d.move = 'winch_track'; d.time = 0; d.state = 'closed'; d.shutter = 0;
        const c = lines[kind];
        if (!c) continue;
        c.reset();
        if (drive) {
          c.winch.setDestroyed?.(false);
          c.winch.setShutterOpen?.(0);
          c.winch.setLamp?.(0);
          c.winch.setCoreGlow?.(1);
        }
      }
      brief();
    },

    sync(source) {
      if (source.currentMove !== move) rig.play(source.currentMove);
      for (const kind of MISPRINT_WINCHES) {
        const w = source.getWinch(kind);
        if (w.animMove !== drives[kind].move) rig.playWinch(kind, w.animMove);
        if (w.state !== drives[kind].state) rig.setWinchState(kind, w.state);
      }
    },

    update(dt) {
      if (!(dt > 0)) return;
      const step = Math.min(dt, 0.1);
      clock += step;
      moveTime += step;
      if (move === 'sling_windup' || move === 'stagger_heavy') brief();
      // The repair filaments carry a pulse of light for every stitch.
      if ((move === 'repair_stitch' || move.startsWith('regrow_')) && lines.repair?.attached) {
        lines.repair.pulse = Math.max(lines.repair.pulse, 0.5 + 0.5 * Math.sin(moveTime * 9));
      }
      for (const kind of MISPRINT_WINCHES) {
        const c = lines[kind];
        if (!c) continue;
        c.reeled = 0;
        c.step(step);
        const d = drives[kind];
        d.time += step;
        if (!drive) continue;
        const w = c.winch;
        // The drum turns by the length that went on or off it; a strained one creeps and shudders.
        if (w.drum && d.state !== 'destroyed') {
          w.drum.rotation.x += c.reeled / DRUM_RADIUS + (d.move === 'winch_strain' ? Math.sin(clock * 31) * 0.01 : 0);
        }
        if (d.state === 'destroyed') {
          w.setLamp?.(0);
        } else {
          const straining = d.move === 'winch_strain' || c.strain > 0.7;
          // A square flash, four a second: the lamp is a warning, not a glow.
          w.setLamp?.(straining ? (Math.sin(clock * Math.PI * 8) > 0 ? 1 : 0.05) : 0);
          w.setCoreGlow?.(1 + (straining ? 0.5 + 0.3 * hum(clock * 7, kind.length) : 0));
          const open = d.state === 'open' ? 1 : 0;
          if (d.shutter !== open) {
            const rate = dt / WINCH_TIMING.winch_shutter_open.duration;
            d.shutter = open > d.shutter ? Math.min(1, d.shutter + rate) : Math.max(0, d.shutter - rate);
            w.setShutterOpen?.(d.shutter);
          }
        }
      }
      // TETHER's hook block rides the end of its cable: through the ring while it holds, swinging free after.
      const tether = lines.tether;
      const hook = tether?.winch.hookBlock;
      if (drive && tether && hook && hook.parent) {
        tether.end(_a, _b);
        _c.copy(_a).addScaledVector(_b, HOOK_REACH);
        hook.parent.updateWorldMatrix(true, false);
        hook.position.copy(hook.parent.worldToLocal(_c));
        _q.setFromUnitVectors(_Y, _b);
        hook.parent.getWorldQuaternion(_q2).invert();
        hook.quaternion.copy(_q2.multiply(_q));
      }
    },

    dispose() {
      for (const kind of MISPRINT_WINCHES) lines[kind]?.dispose();
      group.removeFromParent();
    },
  };
  brief();
  return rig;
}
