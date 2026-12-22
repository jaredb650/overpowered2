/**
 * Guts: short verlet chains drawn together as one wet tube mesh, updated in place. A strand is thrown loose from a gib
 * and drapes, swings and slides on the floor, or hangs from a bone (a man opened at the belly, a top half cut at the
 * waist) and drags behind him as he crawls. No new rigid bodies. Nearby strands borrow moving surfaces and drape over one another.
 *
 * Fixed pool: `RopeTuning.max` strands, the oldest given back first. A loose one lies `linger` seconds and shrinks away;
 * a hanging one lasts as long as the body it hangs from is in the scene.
 */
import * as THREE from 'three';
import { Gore4 } from '../core/gore4';
import { Recovery } from '../core/recovery';
import { RopeBend } from './ropeBend';
import { BOWEL_SCALE, bowelProfile, colonProfile } from './bowel';
import { membrane } from './membrane';
import { OrganMotion } from './organMotion';
import { RopeContact } from './ropeContact';
import { nearDetail, softDetail } from './organSurfaces';
import type { OrganPiece } from './organPressure';
import { CG, type CharacterInstance, type Ctx, type RayHit } from '../core/contracts';
import { clamp, mulberry32, smoothstep } from '../core/math';
import type { BloodField } from './blood';

export const RopeTuning = {
  max: 14,
  points: 11,
  /** Metres between points on a 1.85 m body: a 1.15 m guide for a loose strand. */
  segment: 0.115,
  /** Collision envelope covers the sideways turns of the whole fold. */
  radius: 0.04,
  /** Small bowel, about 2.7 cm across the average section. */
  wallRadius: 0.013 * BOWEL_SCALE,
  /** Relative to the fully paid-out strand. Check local tears as well as distributed stretch. */
  maxLinkStretch: 2.8,
  maxStretch: 1.55,
  gravity: 14,
  iterations: 6,
  /** Velocity kept a step in the air, and the share of its sideways motion a point on the floor keeps. */
  damping: 0.99,
  floorKeep: 0.35,
  /** Seconds a loose strand lies, then shrinks away over `shrink`. One mesh for all of them, so they can lie a while. */
  linger: 30,
  shrink: 1,
  /** Points a strand looks under for the floor each frame, in turn, and metres its end drags between drops of blood. */
  groundPerFrame: 3,
  trailEvery: 0.3,
  /** Seconds it bleeds as it moves. */
  trailFor: 8,
  /** A hanging loop's length against a strand's, and how far it sways, in metres a second squared at its bottom. */
  loopSlack: 1.25,
  woundSegment: 0.09 * BOWEL_SCALE * 0.61,
  sway: 0.6,
  /**
   * Draping (the gore update, free guts). A loose strand that comes down across something that stands `snagStep` metres
   * or more over the floor beside it (a ledge, a railing, a crate, a parapet) catches there: that point is held, at most
   * `snags` of them a strand, and the rest of it hangs off the edge. In flight, `wallRays` of its points a frame are
   * tested along their own step, so a strand thrown at a wall slaps it, leaves blood, and slides down it.
   */
  snagStep: 0.3,
  snags: 2,
  wallRays: 2,
  wallSpeed: 2.5,
};

const folds = Gore4.viscera;
const RADIAL = folds ? 9 : 7;
// Each control gives a fractional point on the simulated strand and two offsets in cm.
// Doubling back along the guide makes hairpins. Depth separates the passes at a crossing.
const HANG_FOLDS = [
  [0, 0, 0], [0.5, -2, 5], [1.2, 2, 8], [1.8, 9, 9], [1.8, 14, 6],
  [0.9, 12, 4], [0.8, 5, 3], [1.8, -4, 4], [2.4, -3, 9], [2.3, 3, 11],
  [1.8, 6, 13], [2.1, 10, 12], [2.6, 7, 8], [3.1, 3, 6], [4.2, -4, 5],
  [4.9, -4, 7], [5, 5, 9], [5.9, 6, 11], [6.9, -1, 11], [7.5, -9, 7],
  [7.3, -12, 3], [6.9, -6, 2], [7.5, 4, 4],
  // The much broader colon loops outside the fine coils and returns to the other seat.
  [7.4, 5, 4], [7.1, 6, 6], [7, 9, 9], [7.3, 11, 10],
  [7.8, 10, 8], [8.3, 7, 8], [8.7, 7, 10], [9.2, 7, 8], [9.6, 3, 5], [10, 0, 0],
] as const;
const FREE_FOLDS = [
  [0, 0, 0], [0.7, -1, 0], [1.4, 3, 0], [2, 7, 0], [2.5, 5, 0],
  [2.6, 0, 0], [2.1, -3, 0], [1.8, -7, 0], [2.2, -10, 1], [3, -6, 3],
  [3.4, 1, 1], [4, 3, 0], [5, -2, 0], [5.7, -6, 0], [6.2, -3, 0],
  [6.4, 4, 0], [6.9, 7, 0], [7.2, 3, 0], [6.8, -2, 2], [6.5, -7, 3],
  [7, -10, 1], [7.5, -7, 0], [7.9, -5, 0], [8.1, -1, 0], [8.3, 3, 0],
  [8.6, 6, 0], [8.9, 7, 0], [9.1, 5, 0], [9.2, 1, 0], [9.4, -3, 0],
  [9.6, -4, 0], [9.8, -3, 0], [10, 0, 0],
] as const;
const STEPS = 4;
const COLON_START = 22 * STEPS;
const COLON_WIDTH = 1.75;
const FOLDED_RINGS = (HANG_FOLDS.length - 1) * STEPS + 1;
const controls = HANG_FOLDS.map(() => new THREE.Vector3());
const centres = Array.from({ length: FOLDED_RINGS }, () => new THREE.Vector3());
const RING_COS = new Float32Array(RADIAL);
const RING_SIN = new Float32Array(RADIAL);
for (let q = 0; q < RADIAL; q++) {
  const ang = (q / RADIAL) * Math.PI * 2;
  RING_COS[q] = Math.cos(ang);
  RING_SIN[q] = Math.sin(ang);
}

export interface HangOptions {
  colon?: boolean;
  /** When true, initialize all points coiled tightly inside the cavity behind the anchor and pay out smoothly. */
  coiled?: boolean;
  /** A loop on a moving body before the switch to full physics. */
  character?: CharacterInstance;
  /** One opposing cavity in a free separation. The original end stays
   * anchored when the opposing one lets go. */
  opposite?: { mesh: THREE.Object3D; side: { capCenter: THREE.Vector3; capNormal: THREE.Vector3 } };
  /** World direction the coiled gut emerges toward as it unspools out of the gap. */
  spillDir?: THREE.Vector3;
  /** Initial distal payout speed in m/s (default 0.42). */
  spillSpeed?: number;
  /** Seconds over which segment length ramps from 0.16x to 1.0x (default 0.26). */
  payOut?: number;
  /** World direction pointing INTO the cavity behind the anchor (defaults to negated `spillDir`). */
  inwardDir?: THREE.Vector3;
}

export interface SpillOptions {
  colon?: boolean;
  /** Tighter initial coil radius in metres (defaults to `segment * 0.9`). */
  coilRadius?: number;
  /** Seconds over which segment length ramps from 0.18x to 1.0x as it unspools (default 0 = immediate). */
  payOut?: number;
}

export class Rope {
  alive = false;
  born = 0;
  /** World time it stopped moving for good, or -1. */
  restAt = -1;
  checkAt = 0;
  serial = 0;
  readonly orientation = new THREE.Vector3();
  readonly motion = folds ? new OrganMotion(RopeTuning.points) : null;
  readonly x = new Float32Array(RopeTuning.points * 3);
  readonly px = new Float32Array(RopeTuning.points * 3);
  target: THREE.Object3D | null = null;
  readonly offset = new THREE.Vector3();
  /** Both ends held: a loop of gut hanging out of a wound, not a strand with a free end. */
  looped = false;
  woundLoop = false;
  colon = false;
  readonly outward = new THREE.Vector3();
  readonly endOffset = new THREE.Vector3();
  other: THREE.Object3D | null = null;
  otherOwner: THREE.Object3D | null = null;
  readonly exit = new THREE.Vector3();
  readonly otherExit = new THREE.Vector3();
  contact?: RopeContact;
  bend?: RopeBend;
  character?: CharacterInstance;
  pull = 0;
  releasedAt = -1;
  interrupted = false;
  /** The body's root. A hanging strand goes when that leaves the scene. */
  owner: THREE.Object3D | null = null;
  /** The floor under each point, found a few points a frame: a strand over a step or a stair lies on each tread. */
  readonly floors = new Float32Array(RopeTuning.points).fill(-1e4);
  groundAt = 0;
  segment = RopeTuning.segment;
  targetSegment = RopeTuning.segment;
  startSegment = RopeTuning.segment;
  payOutDuration = 0;
  payOutAge = 0;
  thick = 1;
  trail = 0;
  still = 0;
  /** Previous simulation step, for time-corrected Verlet integration across variable frame rates. */
  prevDt = 1 / 60;
  dirty = false;
  /** 1 for each point caught on an edge: it holds where it is, and the strand hangs from it. */
  readonly held = new Uint8Array(RopeTuning.points);
  snags = 0;
  wallAt = 0;
  anchorX = NaN;
  anchorY = NaN;
  anchorZ = NaN;
  floorsSeeded = 0;
  readonly last = new THREE.Vector3();
}

const _a = new THREE.Vector3();
const _force = new THREE.Vector3();
const _normal = new THREE.Vector3();
const _goal = new THREE.Vector3();
const _otherGoal = new THREE.Vector3();
const _bump = new THREE.Vector3();
const _t = new THREE.Vector3();
const _n = new THREE.Vector3();
const _b = new THREE.Vector3();
const _p = new THREE.Vector3();
const _in = new THREE.Vector3();
const _sd = new THREE.Vector3();
const _invMat = new THREE.Matrix4();
const _down = new THREE.Vector3(0, -1, 0);
const _hit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };
const _onFloor = new Uint8Array(RopeTuning.points);

function transport(t: THREE.Vector3, n: THREE.Vector3): void {
  if (t.lengthSq() < 1e-8) t.set(0, -1, 0);
  else t.normalize();
  if (n.lengthSq() >= 0.5) n.addScaledVector(t, -n.dot(t));
  if (n.lengthSq() < 1e-6) {
    if (Math.abs(t.x) < 0.9) n.set(1, 0, 0).addScaledVector(t, -t.x);
    else n.set(0, 1, 0).addScaledVector(t, -t.y);
  }
  n.normalize();
}

/**
 * What a loose strand of gut lies on: the world, and the dead at rest (their fixed capsules, mess.ts; `under` leaves
 * out whatever of this group is still moving). The owner asked for guts "draped over the environment... props, corpses".
 */
const DRAPE_ON = CG.World | CG.Ragdoll;

// Bend a single continuous tube around the existing guide. No extra bodies, probes or per-frame allocations.
function foldedPath(r: Rope): void {
  const loop = r.looped && !r.other;
  const folds = loop ? HANG_FOLDS : FREE_FOLDS;
  // Scale the authored offsets with the tube and the amount paid out.
  const cm = 0.01 * 0.72 * BOWEL_SCALE * r.thick * r.segment / r.targetSegment;
  const flip = r.serial % 2 ? 1 : -1;
  const x = r.x;
  if (loop) {
    _b.subVectors(r.endOffset, r.offset).transformDirection(r.target!.matrixWorld);
    _sd.copy(r.outward).transformDirection(r.target!.matrixWorld);
  }
  for (let i = 0; i < folds.length; i++) {
    const [u, side, depth] = folds[i]!;
    const j = Math.min(Math.floor(u), RopeTuning.points - 2);
    const p = controls[i]!.fromArray(x, j * 3).lerp(_a.fromArray(x, (j + 1) * 3), u - j);
    if (!loop) {
      // Across the local run on the floor, lifting only the strand that crosses over.
      // Blend toward a vertical drape's horizontal fold as the run steepens.
      _t.fromArray(x, Math.min(j + 2, RopeTuning.points - 1) * 3)
        .sub(_a.fromArray(x, Math.max(0, j - 1) * 3)).normalize();
      _b.set(-_t.z + Math.abs(_t.y), 0, _t.x).multiplyScalar(flip);
      _sd.set(0, 1 - Math.abs(_t.y), _t.y);
    }
    if (loop && i > 0 && i < folds.length - 1) {
      // Resist swinging back through the thighs. Use only the horizontal component
      // of the exit direction so this cannot lift a loop away from a prone body.
      _t.set(_sd.x, 0, _sd.z);
      const behind = _a.fromArray(x, 0).sub(p).dot(_t);
      if (behind > 0) p.addScaledVector(_t, behind);
    }
    p.addScaledVector(_b, side * cm).addScaledVector(_sd, depth * cm);
    if (loop && i > 0 && i < folds.length - 1) {
      const floor = Math.min(r.floors[j]!, r.floors[j + 1]!);
      const width = r.colon && i * STEPS >= COLON_START ? COLON_WIDTH : 1;
      p.y = Math.max(p.y, floor + RopeTuning.wallRadius * r.thick * 1.2 * width);
    }
  }
  // Quadratic arcs meet halfway between controls. This rounds sharp reversals
  // without overshooting the floor, and leaves both pinned ends exactly in place.
  centres[0]!.copy(controls[0]!);
  centres[FOLDED_RINGS - 1]!.copy(controls[controls.length - 1]!);
  for (let i = 1; i < FOLDED_RINGS - 1; i++) {
    const j = Math.round(i / STEPS);
    const t = i / STEPS - j + 0.5;
    const a = 0.5 * (1 - t) ** 2, b = 0.5 * t * t;
    centres[i]!.copy(controls[j]!).multiplyScalar(1 - a - b)
      .addScaledVector(controls[Math.max(0, j - 1)]!, a)
      .addScaledVector(controls[Math.min(controls.length - 1, j + 1)]!, b);
  }
}

export class RopeField {
  private readonly ropes: Rope[] = Array.from({ length: RopeTuning.max }, () => new Rope());
  private serial = 0;
  private mesh: THREE.Mesh | null = null;
  private pos: Float32Array | null = null;
  private nor: Float32Array | null = null;
  private profile: Float32Array | null = null;
  private readonly rings: number;
  private readonly vertices: number;
  private dirty = false;
  /** Frames to keep the empty mesh visible at load so WebGL compiles both main and shadow programs before hiding. */
  private warmFrames = 0;

  private readonly detail: boolean;
  readonly coils: boolean;
  private remainder = 0;

  constructor(private readonly ctx: Ctx, private readonly blood: BloodField, private readonly organs: readonly OrganPiece[] = []) {
    this.detail = softDetail(ctx);
    this.coils = this.detail && Recovery.coils;
    // The comparison mode keeps the lightweight two-ring mesh.
    this.rings = this.coils ? FOLDED_RINGS : RopeTuning.points * 2 - 1;
    this.vertices = this.rings * RADIAL;
    if (this.coils) for (const r of this.ropes) r.bend = new RopeBend(RopeTuning.points);
  }

  /** The gut material, for a strand that somebody else draws (the pull start's cord). */
  get material(): THREE.Material | null { return (this.mesh?.material as THREE.Material | undefined) ?? null; }

  /** Builds the one mesh. At load, so the first gib does not compile a program. */
  ensure(): void {
    if (this.mesh) return;
    const n = RopeTuning.max * this.vertices;
    const pos = (this.pos = new Float32Array(n * 3));
    const nor = (this.nor = new Float32Array(n * 3));
    const col = new Float32Array(n * 3);
    const surface = folds ? new Float32Array(n * 4) : null;
    const index: number[] = [];
    const profile = (this.profile = this.coils ? new Float32Array(n) : null);
    // Pale and pink, so it reads on dark concrete and metal; the blood is in stripes, not all over.
    const pale = new THREE.Color(0xf0b0a6);
    const dark = new THREE.Color(0xa0485a);
    const blood = new THREE.Color(0x5a080c);
    const c = new THREE.Color();
    for (let r = 0; r < RopeTuning.max; r++) {
      const rnd = mulberry32(17 + r * 31);
      const base = r * this.vertices;
      for (let i = 0; i < this.rings; i++) {
        for (let j = 0; j < RADIAL; j++) {
          const v = base + i * RADIAL + j;
          if (profile && surface) {
            profile[v] = bowelProfile(i, j * Math.PI * 2 / RADIAL, r * 1.7, c);
            surface[v * 4] = RING_COS[j]!;
            surface[v * 4 + 1] = i * 0.64 + 3.71 * r;
            surface[v * 4 + 2] = RING_SIN[j]!;
          } else {
            // Pinched rings darker, and a stripe of blood down one side that wanders round it.
            c.copy(pale).lerp(dark, i % 2 === 1 ? 0.55 : rnd() * 0.25);
            if (Math.abs(((j + i * 0.3) % RADIAL) - 2) < 1.1 && rnd() < 0.8) c.lerp(blood, 0.45 + rnd() * 0.3);
            if (surface) {
              // Offset the seam per pooled strand, and coil it gently.
              const phase = Math.PI * 2 * j / RADIAL + 0.12 * i + 1.73 * r;
              surface[v * 4] = Math.cos(phase);
              surface[v * 4 + 1] = 1.04 * i + 3.71 * r;
              surface[v * 4 + 2] = Math.sin(phase);
              c.copy(pale).lerp(dark, 0.37 + 0.3 * Math.abs(Math.cos(phase * 0.5)) + 0.21 * rnd());
              if (Math.sin(phase) < -0.45) c.lerp(blood, 0.36 + rnd() * 0.24);
            }
          }
          col[v * 3] = c.r;
          col[v * 3 + 1] = c.g;
          col[v * 3 + 2] = c.b;
          if (i === this.rings - 1) continue;
          const k = (j + 1) % RADIAL;
          const a = base + i * RADIAL + j, b = base + i * RADIAL + k, d = base + (i + 1) * RADIAL + k, e = base + (i + 1) * RADIAL + j;
          index.push(a, b, e, b, d, e);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    if (surface) g.setAttribute('aFold', new THREE.BufferAttribute(surface, 4).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(index);
    g.setDrawRange(0, 6);
    const { render } = this.ctx;
    const m = new THREE.MeshPhysicalMaterial({
      vertexColors: true, roughness: 0.33, metalness: 0, clearcoat: 0.74, clearcoatRoughness: 0.21, side: THREE.DoubleSide,
      // A little of its own pink, so it reads on dark floors from across a room.
      emissive: new THREE.Color(0x2d090b),
    });
    if (folds) membrane(m, true);
    const mat = render.materials?.patch ? render.materials.patch(m) ?? m : m;
    const mesh = (this.mesh = new THREE.Mesh(g, mat));
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = 'gore.guts';
    this.warmFrames = 2;
    render.scene.add(mesh);
  }

  // The colour and profile only change when a slot switches between a strand
  // of small bowel and one that continues into the colon.
  private setColon(r: Rope, colon: boolean): void {
    if (!this.profile || r.colon === colon) return;
    r.colon = colon;
    const slot = this.ropes.indexOf(r);
    const col = this.mesh!.geometry.getAttribute('color') as THREE.BufferAttribute;
    const color = new THREE.Color();
    const profile = colon ? colonProfile : bowelProfile;
    const start = slot * this.vertices + COLON_START * RADIAL;
    for (let i = COLON_START; i < this.rings; i++) {
      for (let j = 0; j < RADIAL; j++) {
        const v = slot * this.vertices + i * RADIAL + j;
        this.profile![v] = profile(i, j * Math.PI * 2 / RADIAL, slot * 1.7, color);
        col.setXYZ(v, color.r, color.g, color.b);
      }
    }
    col.addUpdateRange(start * 3, (this.rings - COLON_START) * RADIAL * 3);
    col.needsUpdate = true;
  }

  private take(scale: number, colon: boolean): Rope {
    let r = this.ropes.find(o => !o.alive);
    if (!r) {
      r = this.ropes[0]!;
      for (const o of this.ropes) if (o.serial < r.serial) r = o;
    }
    this.setColon(r, colon);
    r.alive = true;
    r.serial = ++this.serial;
    r.orientation.setScalar(0);
    r.contact?.reset();
    r.other = r.otherOwner = null;
    r.exit.setScalar(0);
    r.otherExit.setScalar(0);
    r.pull = 0;
    r.releasedAt = -1;
    r.interrupted = false;
    r.motion?.reset();
    r.born = this.ctx.time.elapsed;
    if (folds) {
      // The age travels through reanchoring and release. Only a fresh
      // strand changes this attribute, including when a slot is reused.
      const birth = this.mesh!.geometry.getAttribute('aFold') as THREE.BufferAttribute;
      const start = this.ropes.indexOf(r) * this.vertices;
      for (let i = start; i < start + this.vertices; i++) birth.setW(i, r.born);
      birth.addUpdateRange(start * 4, this.vertices * 4);
      birth.needsUpdate = true;
    }
    r.checkAt = r.born + 0.5;
    r.restAt = -1;
    r.target = null;
    r.owner = null;
    r.character = undefined;
    r.looped = false;
    r.woundLoop = false;
    r.groundAt = 0;
    r.floors.fill(-1e4);
    r.segment = RopeTuning.segment * scale;
    r.targetSegment = r.segment;
    r.startSegment = r.segment;
    r.payOutDuration = 0;
    r.payOutAge = 0;
    r.thick = scale;
    r.trail = 0;
    r.still = 0;
    r.prevDt = 1 / 60;
    r.dirty = true;
    this.dirty = true;
    r.held.fill(0);
    r.snags = 0;
    r.wallAt = 0;
    r.anchorX = NaN;
    r.anchorY = NaN;
    r.anchorZ = NaN;
    r.floorsSeeded = 0;
    return r;
  }

  /** A loose strand, coiled at `at` and thrown at `v` m/s. */
  spill(at: THREE.Vector3, v: THREE.Vector3, scale = 1, seed = 1, opts?: SpillOptions): void {
    this.ensure();
    const r = this.take(scale, opts?.colon ?? false);
    const rnd = mulberry32(seed);
    r.bend?.reset(seed);
    const dt = 1 / 60;
    const tight = opts?.coilRadius !== undefined;
    const radBase = opts?.coilRadius ?? r.segment * 0.9;
    const ySpan = tight ? radBase * 0.65 : r.segment;
    if (opts?.payOut && opts.payOut > 0) {
      r.startSegment = r.targetSegment * 0.18;
      r.segment = r.startSegment;
      r.payOutDuration = opts.payOut;
      r.payOutAge = 0;
    }
    const bend = r.bend?.shape;
    const pitch = tight ? Math.min(r.segment, radBase * 0.59) : r.segment;
    let a = rnd() * 6.28;
    for (let i = 0; i < RopeTuning.points; i++) {
      // A loose coil, so it unrolls as it flies (or tight inside a belly cavity when `coilRadius` is given).
      a += 1.1 + rnd() * 0.5;
      const frac = i / (RopeTuning.points - 1);
      const rad = tight ? radBase * (0.35 + 0.65 * frac) : radBase;
      const x = at.x + (bend ? bend[i * 3]! * pitch : Math.cos(a) * rad);
      const y = at.y + (bend ? bend[i * 3 + 1]! * pitch : (rnd() - 0.5) * ySpan);
      const z = at.z + (bend ? bend[i * 3 + 2]! * pitch : Math.sin(a) * rad);
      // The leading end still runs ahead so a fast strand can drape across a ledge.
      const s = bend
        ? 0.71 + 0.57 * frac + (rnd() - 0.5) * 0.13
        : tight
          ? 0.65 + 0.55 * frac + (rnd() - 0.5) * 0.1
          : 0.55 + 0.9 * frac + (rnd() - 0.5) * 0.16;
      r.x[i * 3] = x;
      r.x[i * 3 + 1] = y;
      r.x[i * 3 + 2] = z;
      r.px[i * 3] = x - v.x * s * dt;
      r.px[i * 3 + 1] = y - v.y * s * dt;
      r.px[i * 3 + 2] = z - v.z * s * dt;
    }
    r.last.copy(at);
  }

  /**
   * A strand hanging from `target`, at `offset` in its frame, for as long as `owner` is in the scene. With `endOffset` its
   * other end is held there too, and it hangs as a loop. With `opts.coiled`, all vertices start coiled tightly inside the
   * cavity behind the anchor and smoothly pay out over `opts.payOut` seconds.
   */
  hang(
    target: THREE.Object3D,
    offset: THREE.Vector3,
    owner: THREE.Object3D,
    scale = 1,
    endOffset?: THREE.Vector3,
    opts?: HangOptions,
  ): void {
    this.ensure();
    const r = this.take(scale, opts?.colon ?? !!endOffset);
    target.updateWorldMatrix(true, false);
    r.target = target;
    r.owner = owner;
    r.character = r.bend ? opts?.character : undefined;
    r.offset.copy(offset);
    r.looped = endOffset !== undefined;
    r.woundLoop = r.looped && !!opts?.coiled;
    r.bend?.reset(r.serial, r.looped || !!opts?.opposite, !opts?.coiled);
    if (endOffset) {
      r.endOffset.copy(endOffset);
      r.outward.set(0, 0, 1);
      if (opts?.spillDir && opts.spillDir.lengthSq() > 1e-6) {
        r.outward.copy(opts.spillDir).transformDirection(_invMat.copy(target.matrixWorld).invert());
      }
      // The guide spans the sag. The folded surface carries the remaining length.
      r.segment = r.woundLoop ? RopeTuning.woundSegment * scale : r.segment * RopeTuning.loopSlack;
      r.targetSegment = r.segment;
      r.startSegment = r.segment;
    }
    _a.copy(offset).applyMatrix4(target.matrixWorld);
    const P = RopeTuning.points;
    _p.set(_a.x, _a.y + 0.4, _a.z);
    const spawnFloor = this.under(_p, 8, false) ? _hit.point.y : _a.y - 2;
    r.floors.fill(spawnFloor);
    const floorMin = spawnFloor + RopeTuning.radius * r.thick * 1.25;
    if (opts?.coiled) {
      // Keep a fold on the opposite surface. Recess both seats, and
      // retain the original length budget, pool slot and owning half.
      if (this.detail && opts.opposite?.mesh.parent && nearDetail(this.ctx, _a)) {
        const { mesh, side } = opts.opposite;
        mesh.updateWorldMatrix(true, false);
        r.other = r.otherOwner = mesh;
        r.looped = true;
        r.otherExit.copy(side.capNormal).normalize();
        r.endOffset.copy(side.capCenter).addScaledVector(side.capNormal, -0.02 * scale);
        r.thick *= 1.2;
        r.segment = r.targetSegment *= 0.94;
      }
      if (opts.inwardDir && opts.inwardDir.lengthSq() > 1e-6) _in.copy(opts.inwardDir).normalize();
      else if (opts.spillDir && opts.spillDir.lengthSq() > 1e-6) _in.copy(opts.spillDir).negate().normalize();
      else _in.set(0, 0, -1);
      if (opts.spillDir && opts.spillDir.lengthSq() > 1e-6) _sd.copy(opts.spillDir).normalize();
      else _sd.copy(_in).negate();
      if (this.detail) {
        // A short, flexible root cuff. In the lower half gravity points
        // back into the opening, so lead the bend over the front lip.
        r.exit.copy(_sd).addScaledVector(_in, -_sd.dot(_in)).normalize().addScaledVector(_in, -0.52)
          .normalize().transformDirection(_invMat.copy(target.matrixWorld).invert());
      }
      // Orthonormal tangent basis perpendicular to `_in` for the tight cavity coil.
      if (Math.abs(_in.y) < 0.9) _t.set(0, 1, 0).cross(_in).normalize();
      else _t.set(1, 0, 0).cross(_in).normalize();
      _b.crossVectors(_in, _t);
      if (r.looped) _p.copy(r.endOffset).applyMatrix4((r.other ?? target).matrixWorld);
      const coilR = Math.min(0.022 * scale, r.targetSegment * 0.25);
      const speed = opts.spillSpeed ?? 0.42;
      const dt = 1 / 60;
      for (let i = 0; i < P; i++) {
        let px0: number, py0: number, pz0: number;
        const frac = r.looped ? Math.sin((i / (P - 1)) * Math.PI) : i / (P - 1);
        if (i === 0) {
          px0 = _a.x; py0 = _a.y; pz0 = _a.z;
        } else if (r.looped && i === P - 1) {
          px0 = _p.x; py0 = _p.y; pz0 = _p.z;
        } else {
          const ang = i * 1.45 + r.serial * 0.7;
          const rad = coilR * (0.35 + 0.65 * frac);
          const recess = 0.012 * scale * frac;
          const bx = r.looped ? _a.x + (_p.x - _a.x) * (i / (P - 1)) : _a.x;
          const by = r.looped ? _a.y + (_p.y - _a.y) * (i / (P - 1)) : _a.y;
          const bz = r.looped ? _a.z + (_p.z - _a.z) * (i / (P - 1)) : _a.z;
          const c = Math.cos(ang), s = Math.sin(ang);
          px0 = bx + _in.x * recess + (_t.x * c + _b.x * s) * rad;
          py0 = Math.max(floorMin, by + _in.y * recess + (_t.y * c + _b.y * s) * rad);
          pz0 = bz + _in.z * recess + (_t.z * c + _b.z * s) * rad;
        }
        const vx = _sd.x * speed * frac;
        const vy = Math.min(0.05, _sd.y * speed * frac - 0.12 * frac);
        const vz = _sd.z * speed * frac;
        r.x[i * 3] = px0;
        r.x[i * 3 + 1] = py0;
        r.x[i * 3 + 2] = pz0;
        r.px[i * 3] = px0 - vx * dt;
        r.px[i * 3 + 1] = py0 - vy * dt;
        r.px[i * 3 + 2] = pz0 - vz * dt;
      }
      r.startSegment = r.targetSegment * 0.16;
      r.segment = r.startSegment;
      r.payOutDuration = opts.payOut ?? 0.26;
      r.payOutAge = 0;
    } else if (r.bend && endOffset) {
      _p.copy(endOffset).applyMatrix4(target.matrixWorld);
      if (r.character) {
        // Start with room for both seats. The remaining length feeds out
        // over the next few frames without moving either end in the wound.
        const span = _p.distanceTo(_a) / (r.segment * (P - 1));
        r.startSegment = r.segment *= clamp(span * 1.65, 0.34, 1);
        r.payOutDuration = 0.23;
      }
      _t.subVectors(_p, _a).setY(0);
      if (_t.lengthSq() < 1e-6) _t.set(1, 0, 0);
      _t.normalize();
      _b.set(-_t.z, 0, _t.x);
      const path = r.bend.shape;
      for (let i = 0; i < P; i++) {
        const u = i / (P - 1);
        const side = path[i * 3]! - path[0]! * (1 - u) - path[(P - 1) * 3]! * u;
        _goal
          .copy(_a)
          .lerp(_p, u)
          .addScaledVector(_t, side * r.segment)
          .addScaledVector(_b, path[i * 3 + 2]! * r.segment);
        _goal.y = Math.max(floorMin, _goal.y + path[i * 3 + 1]! * r.segment);
        _goal.toArray(r.x, i * 3);
      }
      r.px.set(r.x);
    } else if (r.bend) {
      // The upper links hang straight. Leave a loose bend in the last links
      // until gravity or the movement of the anchor draws them out.
      for (let j = 0; j < P; j++) {
        _p.fromArray(r.bend.shape, j * 3)
          .multiplyScalar(r.segment)
          .add(_a);
        if (j) _p.y = Math.max(floorMin, _p.y);
        _p.toArray(r.x, j * 3);
      }
      r.px.set(r.x);
    } else {
      for (let i = 0; i < P; i++) {
        // Out of the wound and down, the way it falls; a loop comes back up to where it went in.
        const k = (r.looped ? Math.min(i, P - 1 - i) : i) * r.segment;
        const y = _a.y - k * 0.8;
        const clampedY = y < floorMin ? floorMin : y;
        const extraZ = y < floorMin ? (floorMin - y) * 0.85 : 0;
        r.x[i * 3] = r.px[i * 3] = _a.x + Math.sin(i * 0.9) * 0.03;
        r.x[i * 3 + 1] = r.px[i * 3 + 1] = clampedY;
        r.x[i * 3 + 2] = r.px[i * 3 + 2] = _a.z + k * 0.3 + extraZ;
      }
    }
    r.last.copy(_a);
  }

  /**
   * Re-anchors every strand currently owned by `oldOwner` onto `newTarget` (owned by `newOwner`), preserving each
   * strand's exact live world anchor position when `newOffset` is omitted. Used when a sliced half hands off to `Rag`.
   */
  reanchor(
    oldOwner: THREE.Object3D,
    newTarget: THREE.Object3D,
    newOwner: THREE.Object3D,
    newOffset?: THREE.Vector3,
  ): number {
    let n = 0;
    newTarget.updateWorldMatrix(true, false);
    _invMat.copy(newTarget.matrixWorld).invert();
    const P = RopeTuning.points;
    for (const r of this.ropes) {
      if (!r.alive) continue;
      if (r.otherOwner === oldOwner && r.other) {
        r.other.updateWorldMatrix(true, false);
        r.endOffset.applyMatrix4(r.other.matrixWorld).applyMatrix4(_invMat);
        r.otherExit.transformDirection(r.other.matrixWorld).transformDirection(_invMat);
        r.other = newTarget;
        r.otherOwner = newOwner;
        // This slot still belongs to the first half.
        continue;
      }
      if (r.owner !== oldOwner) continue;
      if (r.target) r.target.updateWorldMatrix(true, false);
      if (newOffset) {
        r.offset.copy(newOffset);
      } else {
        if (r.target) {
          _a.copy(r.offset).applyMatrix4(r.target.matrixWorld);
        } else {
          _a.set(r.x[0]!, r.x[1]!, r.x[2]!);
        }
        r.offset.copy(_a).applyMatrix4(_invMat);
      }
      if (r.target && r.exit.lengthSq() > 0) r.exit.transformDirection(r.target.matrixWorld).transformDirection(_invMat);
      if (r.looped && !r.other) {
        if (r.target) {
          r.outward.transformDirection(r.target.matrixWorld).transformDirection(_invMat);
          _b.copy(r.endOffset).applyMatrix4(r.target.matrixWorld);
        } else {
          const e = (P - 1) * 3;
          _b.set(r.x[e]!, r.x[e + 1]!, r.x[e + 2]!);
        }
        r.endOffset.copy(_b).applyMatrix4(_invMat);
      }
      r.target = newTarget;
      r.owner = newOwner;
      r.character = undefined;
      r.anchorX = NaN;
      r.anchorY = NaN;
      r.anchorZ = NaN;
      r.floorsSeeded = 0;
      r.dirty = true;
      this.dirty = true;
      n++;
    }
    return n;
  }

  /** Current segment length of the first strand hanging from `owner`, or 0. For checks. */
  segmentOf(owner: THREE.Object3D): number {
    const r = this.ropes.find(o => o.alive && o.owner === owner);
    return r ? r.segment : 0;
  }

  /** Strands hanging from this body. */
  hangingFrom(owner: THREE.Object3D): number {
    let n = 0;
    for (const r of this.ropes) if (r.alive && r.owner === owner) n++;
    return n;
  }

  /**
   * Lets go of every strand hanging from this body: they fall where they are, or leave at `v` m/s (a body burst with its
   * guts out throws them, it does not take them with it). Returns how many.
   */
  drop(owner: THREE.Object3D, v?: THREE.Vector3): number {
    let n = 0;
    for (const r of this.ropes) {
      if (!r.alive) continue;
      if (r.otherOwner === owner) this.release(r, this.ctx.time.elapsed);
      if (r.owner !== owner) continue;
      r.other = r.otherOwner = null;
      r.exit.setScalar(0);
      r.otherExit.setScalar(0);
      r.pull = 0;
      r.releasedAt = -1;
      r.owner = null;
      r.character = undefined;
      r.target = null;
      if (r.motion) r.motion.released = r.looped ? 'both' : 'first';
      r.looped = false;
      r.restAt = -1;
      r.born = this.ctx.time.elapsed;
      r.anchorX = NaN;
      r.anchorY = NaN;
      r.anchorZ = NaN;
      r.floorsSeeded = 0;
      r.dirty = true;
      this.dirty = true;
      n++;
      if (!v) continue;
      r.prevDt = 1 / 60;
      for (let i = 0; i < RopeTuning.points; i++) {
        // Each point a little differently, so it whips and unrolls as it goes.
        const k = (0.7 + 0.6 * ((i * 7 + r.serial * 3) % 10) / 10) / 60;
        r.px[i * 3] = r.x[i * 3]! - v.x * k;
        r.px[i * 3 + 1] = r.x[i * 3 + 1]! - v.y * k;
        r.px[i * 3 + 2] = r.x[i * 3 + 2]! - v.z * k;
      }
    }
    return n;
  }

  /** Loose strands in the world, and how many points of them are caught on an edge. For checks. */
  get loose(): number {
    let n = 0;
    for (const r of this.ropes) if (r.alive && r.target === null) n++;
    return n;
  }

  get snagged(): number {
    let n = 0;
    for (const r of this.ropes) if (r.alive) n += r.snags;
    return n;
  }

  /** Every point of every loose strand, for checks: x y z, eleven a strand. */
  loosePoints(): Float32Array[] {
    return this.ropes.filter(r => r.alive && r.target === null).map(r => r.x);
  }

  get live(): number {
    let n = 0;
    for (const r of this.ropes) if (r.alive) n++;
    return n;
  }

  /** World position of point `i` of the strand hanging from `owner`, for checks. */
  pointOf(owner: THREE.Object3D, i: number, out: THREE.Vector3): THREE.Vector3 | null {
    const r = this.ropes.find(o => o.alive && o.owner === owner);
    return r ? out.set(r.x[i * 3]!, r.x[i * 3 + 1]!, r.x[i * 3 + 2]!) : null;
  }

  /** A boot on the same tread, including a strand whose centre line is asleep. */
  press(x: number, y: number, z: number, strength = 1): number {
    return this.touch(x, y, z, strength, true);
  }

  /** A world-space contact on an existing strand, hanging or loose. */
  disturb(x: number, y: number, z: number, strength = 1): number {
    return this.touch(x, y, z, strength, false);
  }

  private touch(x: number, y: number, z: number, strength: number, foot: boolean): number {
    if (!folds || !(strength > 0) || !Number.isFinite(x + y + z)) return 0;
    let count = 0;
    for (const r of this.ropes) {
      if (!r.alive || !r.motion) continue;
      const radius = RopeTuning.radius * r.thick;
      const reach = radius * 1.25 + (foot ? 0.1 : 0.025);
      const p = r.x;
      // Reject a distant strand before testing its ten links.
      const span = reach + r.targetSegment * (RopeTuning.points - 1) * RopeTuning.maxStretch;
      if (Math.abs(x - p[0]!) > span || Math.abs(z - p[2]!) > span) continue;
      let closest = -1, part = 0, best = reach * reach;
      for (let i = 0; i < RopeTuning.points; i++) {
        const j = 3 * i;
        const dx = x - p[j]!, dy = y - p[j + 1]!, dz = z - p[j + 2]!;
        let u = 0, d2: number;
        if (foot) {
          if (Math.abs(y - r.floors[i]!) > 0.055 || Math.abs(p[j + 1]! - r.floors[i]! - radius * 1.2) > 0.012) continue;
          d2 = dx * dx + dz * dz;
        } else {
          if (i === RopeTuning.points - 1) break;
          const a = p[j + 3]! - p[j]!, b = p[j + 4]! - p[j + 1]!, c = p[j + 5]! - p[j + 2]!;
          u = clamp((a * dx + b * dy + c * dz) / Math.max(1e-8, a * a + b * b + c * c));
          d2 = (dx - u * a) ** 2 + (dy - u * b) ** 2 + (dz - u * c) ** 2;
        }
        if (d2 < best) {
          closest = i;
          part = u;
          best = d2;
        }
      }
      if (closest < 0) continue;
      const amount = clamp(strength) * (1 - best / (reach * reach));
      if (r.contact?.active && foot) r.contact.stepOn(r, closest, x, z, amount);
      if (r.other && amount > 0.32) r.interrupted = true;
      r.motion.impulse(closest, amount * (1 - part));
      if (part) r.motion.impulse(closest + 1, amount * part);
      count++;
    }
    return count;
  }

  private release(r: Rope, now: number): void {
    const end = RopeTuning.points - 1;
    r.other = r.otherOwner = null;
    r.looped = false;
    r.otherExit.setScalar(0);
    r.releasedAt = now;
    const load = r.pull;
    r.pull = 0;
    // Pull back down the stretched chord. A short transverse kick starts
    // the curl, the rest of the strand is still travelling the other way.
    _p.fromArray(r.x, end * 3);
    _force.fromArray(r.x, (end - 3) * 3).sub(_p).normalize().multiplyScalar(1.7 + 2.1 * load);
    _force.y += 0.86;
    for (let i = 0; i < 4; i++) {
      const at = (end - i) * 3, weight = (1 - i / 4) ** 2;
      _a.fromArray(r.x, at).addScaledVector(_force, -r.prevDt * weight).toArray(r.px, at);
      r.motion?.impulse(end - i, weight);
    }
    if (load > 0.15) this.blood.shed?.(_p, _force, 1.6);
  }

  private burst(r: Rope): void {
    // Last good position, never a corrupt point or a newly teleported anchor.
    if (Number.isFinite(r.last.lengthSq())) {
      this.blood.spray(r.last, _down, 12, 3.5, 2.2, 0.075 * r.thick);
      this.blood.burst(r.last, _down, 0.45 * r.thick);
    }
    r.owner = r.target = r.other = r.otherOwner = null;
    r.character = undefined;
    r.contact?.reset();
    r.alive = false;
    this.dirty = r.dirty = true;
  }

  private stretched(r: Rope): boolean {
    const x = r.x;
    const limit = r.targetSegment * RopeTuning.maxLinkStretch;
    let length = 0;
    for (let i = 3; i < x.length; i += 3) {
      const dx = x[i]! - x[i - 3]!, dy = x[i + 1]! - x[i - 2]!, dz = x[i + 2]! - x[i - 1]!;
      const link = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (!(link <= limit)) return true; // Includes NaN.
      length += link;
    }
    return length > (RopeTuning.points - 1) * r.targetSegment * RopeTuning.maxStretch;
  }

  /** Sleeping strands and fixed snags can outlive the prop or corpse they landed on. */
  private checkSupport(r: Rope): void {
    let supported = false;
    let released = false;
    for (let i = 0; i < RopeTuning.points; i++) {
      if (!r.held[i] && (r.restAt < 0 || supported)) continue;
      _p.fromArray(r.x, i * 3);
      _p.y += 0.03;
      if (this.under(_p, 0.08 + RopeTuning.radius * r.thick * 1.2, true)
        || this.ctx.physics.overlapCapsule?.(_p, 0.1 * r.thick, 0, DRAPE_ON)) {
        supported = true;
      } else if (r.held[i]) {
        r.held[i] = 0;
        r.snags--;
        released = true;
        r.restAt = -1;
      }
    }
    if (!released && supported) return;
    r.restAt = -1;
    r.still = 0;
    r.floors.fill(-1e4);
  }

  update(dt: number): void {
    if (!this.mesh || !(dt > 0)) return;
    const now = this.ctx.time.elapsed;
    // Fixed contact clock. Interpolate both pins and moving scenery
    // between the previous simulated pose and the current render sample.
    let anyAlive = false;
    if (this.detail && this.live) {
      const h = 1 / 120;
      this.remainder += Math.min(dt, 1 / 30);
      let first = true;
      while (this.remainder >= h - 1e-10) {
        const fraction = Math.min(1, h / this.remainder);
        this.remainder -= h;
        anyAlive = this.advance(h, now - this.remainder, fraction, first);
        first = false;
      }
      if (first) return;
    } else {
      this.remainder = 0;
      anyAlive = this.advance(dt, now, 1, true);
    }
    if (this.dirty) {
      this.draw(now);
    } else if (!anyAlive && this.warmFrames > 0) {
      this.warmFrames--;
      if (this.warmFrames === 0) {
        this.mesh.visible = false;
        this.mesh.castShadow = false;
        this.mesh.geometry.setDrawRange(0, 0);
      }
    }
  }

  private advance(dt: number, now: number, fraction: number, scan: boolean): boolean {
    const t = RopeTuning;
    const h = Math.min(dt, 1 / 30);
    const P = t.points;
    let anyAlive = false;
    for (const r of this.ropes) {
      if (!r.alive) continue;
      if (r.owner && r.owner.parent === null) {
        // The body has gone (sunk, released, pooled): its strand goes with it.
        r.owner = r.target = r.other = r.otherOwner = null;
        r.character = undefined;
        r.contact?.reset();
        r.alive = false;
        r.dirty = true;
        this.dirty = true;
        continue;
      }
      const loose = r.target === null;
      const age = now - r.born;
      if (loose && age > t.linger + t.shrink) {
        r.contact?.reset();
        r.alive = false;
        r.dirty = true;
        this.dirty = true;
        continue;
      }
      if (this.stretched(r)) {
        this.burst(r);
        continue;
      }
      if (scan && this.detail) {
        if (nearDetail(this.ctx, _p.fromArray(r.x))) {
          (r.contact ??= new RopeContact(this.ctx, P)).scan(r, this.ropes, this.organs, t.radius * r.thick);
        } else if (r.contact?.active) {
          r.contact.reset(false);
          r.held.fill(0);
          r.snags = 0;
          r.floorsSeeded = 0;
        }
      }
      const contact = r.contact?.active ? r.contact : null;
      contact?.advance(r, fraction);
      if (loose && now >= r.checkAt && (r.restAt >= 0 || r.snags > 0)) {
        r.checkAt = now + 0.5;
        this.checkSupport(r);
      }
      anyAlive = true;
      if (r.restAt >= 0) {
        if (r.motion?.moving || (loose && age > t.linger)) {
          r.motion?.advance(h);
          r.dirty = true;
          this.dirty = true;
        }
        continue;
      }
      r.dirty = true;
      this.dirty = true;
      const x = r.x, px = r.px;
      const e0 = (P - 1) * 3;
      let pinX = 0, pinY = 0, pinZ = 0;
      let endX = 0, endY = 0, endZ = 0;
      let skipGround = false;
      if (r.target) {
        r.target.updateWorldMatrix(true, false);
        _a.copy(r.offset).applyMatrix4(r.target.matrixWorld);
        pinX = _a.x;
        pinY = _a.y;
        pinZ = _a.z;
        if (r.otherOwner && !r.otherOwner.parent) this.release(r, now);
        if (r.looped) {
          if (r.other) r.other.updateWorldMatrix(true, false);
          _a.copy(r.endOffset).applyMatrix4((r.other ?? r.target).matrixWorld);
          endX = _a.x;
          endY = _a.y;
          endZ = _a.z;
        }
        const dx = pinX - r.anchorX;
        const dy = pinY - r.anchorY;
        const dz = pinZ - r.anchorZ;
        const dSq = dx * dx + dy * dy + dz * dz;
        if (!Number.isFinite(pinX + pinY + pinZ + endX + endY + endZ) || dSq > 0.75 * 0.75) {
          this.burst(r);
          continue;
        } else {
          const stillAnchor = dSq < 1e-4;
          if (stillAnchor && r.floorsSeeded >= P) {
            skipGround = true;
          } else if (!stillAnchor) {
            r.anchorX = pinX;
            r.anchorY = pinY;
            r.anchorZ = pinZ;
            r.floorsSeeded = 0;
          }
        }
      }
      if (r.target && this.detail) {
        pinX = x[0]! + (pinX - x[0]!) * fraction;
        pinY = x[1]! + (pinY - x[1]!) * fraction;
        pinZ = x[2]! + (pinZ - x[2]!) * fraction;
        endX = x[e0]! + (endX - x[e0]!) * fraction;
        endY = x[e0 + 1]! + (endY - x[e0 + 1]!) * fraction;
        endZ = x[e0 + 2]! + (endZ - x[e0 + 2]!) * fraction;
        if (r.other) {
          const chord = Math.hypot(pinX - endX, pinY - endY, pinZ - endZ) / ((P - 1) * r.targetSegment);
          const force = clamp((chord - 0.65) / 0.4);
          r.pull = clamp(r.pull + h * (force > 0 ? force * 4.2 : -2.5));
          if (r.pull >= 1 || chord >= 1.24 || (r.interrupted && force > 0.2)) this.release(r, now);
          r.interrupted = false;
        }
      }
      const terrain = !contact || contact.fallback;
      const camPos = (this.ctx.render?.camera as { position?: THREE.Vector3 } | undefined)?.position;
      const farRope = camPos !== undefined
        && ((x[0]! - camPos.x) ** 2 + (x[1]! - camPos.y) ** 2 + (x[2]! - camPos.z) ** 2 > 75 * 75);
      if (terrain && scan && !skipGround) {
        // Look from above the coil so a fast falling point can find a ledge it just passed.
        // Reject hits inside solids and overhead surfaces, or each probe lifts the next one.
        let top = -Infinity;
        for (let i = 1; i < x.length; i += 3) top = Math.max(top, x[i]!);
        const probes = farRope ? 1 : t.groundPerFrame;
        for (let k = 0; k < probes; k++) {
          const i = r.groundAt;
          r.groundAt = (i + 1) % P;
          _p.fromArray(x, i * 3);
          _p.y = top + 0.4;
          r.floors[i] = this.under(_p, top + 4 - x[i * 3 + 1]!, loose && !contact) && _hit.distance > 0
            && _hit.normal.y > 0.2 && _hit.point.y <= x[i * 3 + 1]! + 0.08 ? _hit.point.y : -1e4;
        }
        if (r.target) r.floorsSeeded += probes;
      }
      // In flight, a point or two a frame are tested along their own step: what a thrown strand hits, it slaps and stops at.
      if (terrain && scan && loose && !farRope) {
        for (let k = 0; k < t.wallRays; k++) {
          const i = r.wallAt;
          r.wallAt = (r.wallAt + 1) % P;
          const o = i * 3;
          _t.set(x[o]! - px[o]!, x[o + 1]! - px[o + 1]!, x[o + 2]! - px[o + 2]!);
          const step = _t.length();
          if (step < t.wallSpeed * r.prevDt) continue;
          _p.set(px[o]!, px[o + 1]!, px[o + 2]!);
          if (!this.ctx.physics.raycastInto(_p, _t.multiplyScalar(1 / step), step + t.radius, CG.World, _hit) || Math.abs(_hit.normal.y) > 0.6) continue;
          // Off the wall by its own thickness, with no speed into it left; and the wall is wet where it landed.
          r.motion?.impulse(i, step / (r.prevDt * 7));
          x[o] = px[o] = _hit.point.x + _hit.normal.x * t.radius * r.thick;
          x[o + 2] = px[o + 2] = _hit.point.z + _hit.normal.z * t.radius * r.thick;
          x[o + 1] = _hit.point.y;
          px[o + 1] = x[o + 1]! + 0.6 * r.prevDt;
          if (age < t.trailFor) this.blood.bleedAt(_hit.point, _hit.normal, 0.35 * r.thick);
        }
      }
      if (r.payOutDuration > 0 && r.payOutAge < r.payOutDuration) {
        r.payOutAge = Math.min(r.payOutDuration, r.payOutAge + h);
        const u = r.payOutAge / r.payOutDuration;
        const smooth = u * u * (3 - 2 * u);
        r.segment = r.startSegment + (r.targetSegment - r.startSegment) * smooth;
      }
      const g = t.gravity * h * h;
      const velScale = clamp(h / Math.max(r.prevDt, 1 / 240), 0.25, 2.5) * Math.pow(t.damping, h * 60);
      // Something hanging off a body never hangs dead still: a slow sway, strongest at the bottom of the loop.
      const swayX = r.target ? Math.sin(now * 1.3 + r.serial * 1.7) * t.sway * h * h : 0;
      const swayZ = r.target ? Math.cos(now * 0.9 + r.serial) * t.sway * 0.6 * h * h : 0;
      // The tube is drawn up to 1.18 radius out: the centre line rides that far up, so none of it is in the floor.
      const lift = t.radius * r.thick * 1.2;
      let motion = 0;
      for (let i = 0; i < P; i++) {
        const o = i * 3;
        const vx = (x[o]! - px[o]!) * velScale, vy = (x[o + 1]! - px[o + 1]!) * velScale, vz = (x[o + 2]! - px[o + 2]!) * velScale;
        px[o] = x[o]!;
        px[o + 1] = x[o + 1]!;
        px[o + 2] = x[o + 2]!;
        if (r.held[i] === 1) continue;
        const reach = r.looped ? Math.sin((i / (P - 1)) * Math.PI) : i / (P - 1);
        x[o] = x[o]! + vx + swayX * reach;
        x[o + 1] = x[o + 1]! + vy - g;
        x[o + 2] = x[o + 2]! + vz + swayZ * reach;
        motion += Math.abs(vx) + Math.abs(vy) + Math.abs(vz);
      }
      if (r.target) {
        x[0] = pinX;
        x[1] = pinY;
        x[2] = pinZ;
        if (r.looped) {
          x[e0] = endX;
          x[e0 + 1] = endY;
          x[e0 + 2] = endZ;
        }
      }
      r.motion?.pull(h, x, r.segment);
      contact?.prepare(r);
      // The compact wound loop already doubles back in foldedPath. Let gravity set its sag.
      const woundLoop = r.looped && r.woundLoop;
      if (contact && !woundLoop) r.bend?.relax(r, h);
      if (!woundLoop && r.target && this.detail && r.exit.lengthSq()) {
        _goal.copy(r.exit).transformDirection(r.target.matrixWorld);
      } else _goal.setScalar(0);
      if (r.other) {
        // The opposite seat also emerges along its own moving face,
        // turning towards the root on the first free fold above the lip.
        _otherGoal.copy(r.otherExit).transformDirection(r.other.matrixWorld);
        _t.set(pinX - endX, pinY - endY, pinZ - endZ).normalize();
        _otherGoal.addScaledVector(_t, 0.8).normalize();
      }
      _onFloor.fill(0);
      for (let it = 0; it < t.iterations; it++) {
        for (let i = 0; i < P - 1; i++) {
          const a = i * 3, b = a + 3;
          const dx = x[b]! - x[a]!, dy = x[b + 1]! - x[a + 1]!, dz = x[b + 2]! - x[a + 2]!;
          const d = Math.hypot(dx, dy, dz) || 1e-6;
          const diff = (d - r.segment) / d;
          // The anchored end does not move: all of the correction goes on the next point.
          const held = r.target !== null;
          let wa = i === 0 && held ? 0 : i === P - 2 && held && r.looped ? 1 : 0.5;
          let wb = i === 0 && held ? 1 : i === P - 2 && held && r.looped ? 0 : 0.5;
          // A point caught on an edge does not give: its neighbour takes all of the correction.
          if (r.held[i] === 1 && r.held[i + 1] === 1) continue;
          if (r.held[i] === 1) {
            wa = 0;
            wb = 1;
          } else if (r.held[i + 1] === 1) {
            wa = 1;
            wb = 0;
          }
          x[a] = x[a]! + dx * diff * wa;
          x[a + 1] = x[a + 1]! + dy * diff * wa;
          x[a + 2] = x[a + 2]! + dz * diff * wa;
          x[b] = x[b]! - dx * diff * wb;
          x[b + 1] = x[b + 1]! - dy * diff * wb;
          x[b + 2] = x[b + 2]! - dz * diff * wb;
        }
        if (_goal.lengthSq()) {
          const lead = Math.min(r.segment, r.targetSegment);
          // Keep the material on the opening side as it unfolds.
          for (let j = 1; j <= 2; j++) {
            const follow = (j === 1 ? 0.46 : 0.11) * (1 - 0.8 * r.pull);
            x[j * 3] += (pinX + _goal.x * lead * j - x[j * 3]!) * follow;
            x[j * 3 + 1] += (pinY + _goal.y * lead * j - x[j * 3 + 1]!) * follow;
            x[j * 3 + 2] += (pinZ + _goal.z * lead * j - x[j * 3 + 2]!) * follow;
            if (r.other) {
              const k = e0 - 3 * j;
              x[k] += (endX + _otherGoal.x * lead * j - x[k]!) * follow;
              x[k + 1] += (endY + _otherGoal.y * lead * j - x[k + 1]!) * follow;
              x[k + 2] += (endZ + _otherGoal.z * lead * j - x[k + 2]!) * follow;
            }
          }
        }
        if (contact) {
          if (!woundLoop && (it === 1 || it === 4)) contact.fold(r, it === 4);
          if (r.character && r.bend && (it === 1 || it === t.iterations - 1)) r.bend.deflect(r, r.character, t.radius * r.thick);
          if (it === 0 || it === 3 || it === t.iterations - 1) contact.constrain(r, h, it === 0, it === t.iterations - 1, this.blood.contacts);
        }
        if (terrain) for (let i = 0; i < P; i++) {
          const o = i * 3;
          const floor = r.floors[i]! + lift;
          if (x[o + 1]! >= floor || r.held[i] === 1) continue;
          if (it === 0 && r.motion) r.motion.impulse(i, ((px[o + 1]! - x[o + 1]!) / h - 0.6) / 6);
          // Come down on something that stands over the floor beside it: caught there, and the rest hangs off it.
          if (loose && it === 0 && r.snags < t.snags && i > 0 && i < P - 1 && r.floors[i]! > -1e3) {
            const low = Math.min(r.floors[i - 1]! > -1e3 ? r.floors[i - 1]! : Infinity, r.floors[i + 1]! > -1e3 ? r.floors[i + 1]! : Infinity);
            if (r.floors[i]! - low >= t.snagStep && r.held[i - 1] !== 1 && r.held[i + 1] !== 1) {
              r.held[i] = 1;
              r.snags++;
              x[o + 1] = px[o + 1] = floor;
              px[o] = x[o]!;
              px[o + 2] = x[o + 2]!;
              continue;
            }
          }
          x[o + 1] = floor;
          px[o + 1] = Math.min(px[o + 1]!, floor);
          _onFloor[i] = 1;
        }
        // Keep anchored ends pinned to their bone after the floor clamp too.
        if (r.target) {
          x[0] = pinX; x[1] = pinY; x[2] = pinZ;
          if (r.looped) {
            x[e0] = endX; x[e0 + 1] = endY; x[e0 + 2] = endZ;
          }
        }
      }
      // On the floor it slides and drags, it does not skate (applied once per substep, framerate-corrected to match the tuned 6-iteration drag).
      const floorDrag = Math.pow(t.floorKeep, t.iterations * h * 60);
      for (let i = 0; i < P; i++) {
        if (_onFloor[i] !== 1 || r.held[i] === 1) continue;
        const o = i * 3;
        px[o] = x[o]! + (px[o]! - x[o]!) * floorDrag;
        px[o + 2] = x[o + 2]! + (px[o + 2]! - x[o + 2]!) * floorDrag;
      }
      r.prevDt = h;
      // Never upload even one frame of a long spike to the shared tube mesh.
      if (this.stretched(r)) {
        this.burst(r);
        continue;
      }
      if (r.motion) {
        if (terrain) r.motion.settle(h, x, r.floors, lift);
        contact?.settle(r, h);
        r.motion.advance(h);
      }
      // Advance the material seam on the simulation clock too. Transporting
      // only on draw made a rolling, striped fold turn differently at 30 Hz.
      if (this.detail) transport(_t.fromArray(x, 3).sub(_a.fromArray(x)), r.orientation);
      // The free end (a loop's bottom) paints the floor it is dragged over.
      const e = (r.looped ? P >> 1 : P - 1) * 3;
      _p.set(x[e]!, x[e + 1]!, x[e + 2]!);
      r.trail += _p.distanceTo(r.last);
      r.last.copy(_p);
      if (r.trail > t.trailEvery && age < t.trailFor) {
        r.trail = 0;
        if (contact) this.blood.shed?.(_p, _down, 1.24 * r.thick);
        else this.blood.droplet(_p.x, _p.y + 0.03, _p.z, 0, -1, 0, 0.07 * r.thick);
      }
      // A loose strand that has stopped is left where it lies.
      if (loose) {
        r.still = motion < 0.12 * h * P ? r.still + h : 0;
        if (r.still > 0.6 || contact?.settled(r, h)) r.restAt = now;
      }
    }
    return anyAlive;
  }

  /**
   * What is under `from`, within `max` metres, into `_hit`: the world, and for a loose strand (`drape`) the dead at rest
   * too. Not anything still moving: a ragdoll in the air or a piece of a trunk flying over a strand is not its floor (it
   * was, for one build, and a strand was caught a metre up on a piece that then flew on, and hung there from nothing).
   */
  private under(from: THREE.Vector3, max: number, drape: boolean): boolean {
    const physics = this.ctx.physics;
    if (!drape) return physics.raycastInto(from, _down, max, CG.World, _hit);
    const excludeDynamic = physics.R?.QueryFilterFlags?.EXCLUDE_DYNAMIC;
    if (excludeDynamic !== undefined) return physics.raycastInto(from, _down, max, DRAPE_ON, _hit, excludeDynamic);
    if (!physics.raycastInto(from, _down, max, DRAPE_ON, _hit)) return false;
    const body = (_hit.collider as { parent?(): { isFixed(): boolean } | null } | null)?.parent?.();
    if (!body || body.isFixed()) return true;
    return physics.raycastInto(from, _down, max, CG.World, _hit);
  }

  /**
   * A body at rest whose capsules filled the box `lo`..`hi` has gone from under whatever lay on it: a loose strand lying
   * there is let go (a point caught on the body is no longer caught) and falls to what is under it now. Returns how many.
   */
  unsettle(lo: THREE.Vector3, hi: THREE.Vector3): number {
    let n = 0;
    const P = RopeTuning.points;
    for (const r of this.ropes) {
      if (!r.alive || r.target !== null) continue;
      let on = false;
      for (let i = 0; i < P && !on; i++) {
        const x = r.x[i * 3]!, y = r.x[i * 3 + 1]!, z = r.x[i * 3 + 2]!;
        on = x > lo.x - 0.1 && x < hi.x + 0.1 && z > lo.z - 0.1 && z < hi.z + 0.1 && y > lo.y - 0.05 && y < hi.y + 0.5;
      }
      if (!on) continue;
      n++;
      r.restAt = -1;
      r.still = 0;
      r.snags = 0;
      r.prevDt = 1 / 60;
      r.px.set(r.x);
      r.dirty = true;
      this.dirty = true;
      r.held.fill(0);
      // Every point looks again for its floor, at once: the old ones were the body's.
      r.floors.fill(-1e4);
      for (let i = 0; i < P; i++) {
        _p.set(r.x[i * 3]!, r.x[i * 3 + 1]! + 0.3, r.x[i * 3 + 2]!);
        if (this.under(_p, 6, true)) r.floors[i] = _hit.point.y;
      }
    }
    return n;
  }

  private draw(now: number): void {
    this.dirty = false;
    this.warmFrames = 0;
    const pos = this.pos!, nor = this.nor!, profile = this.profile;
    const t = RopeTuning;
    const P = t.points;
    let liveCount = 0;
    let maxAlive = -1;
    let minDirty = this.ropes.length;
    let maxDirty = -1;
    for (let k = 0; k < this.ropes.length; k++) {
      const r = this.ropes[k]!;
      if (r.alive) {
        liveCount++;
        maxAlive = k;
      }
      if (!r.dirty) continue;
      r.dirty = false;
      if (k < minDirty) minDirty = k;
      if (k > maxDirty) maxDirty = k;
      const base = k * this.vertices * 3;
      if (!r.alive) {
        pos.fill(0, base, base + this.vertices * 3);
        continue;
      }
      const loose = r.target === null;
      const fade = loose ? 1 - clamp((now - r.born - t.linger) / t.shrink) : 1;
      const close = r.motion?.released ? smoothstep(0, 0.14, now - r.born) : 1;
      const x = r.x;
      const emergence = r.character ? 0.56 + 0.44 * r.segment / r.targetSegment : 1;
      if (profile) foldedPath(r);
      const path = r.looped && !r.other ? HANG_FOLDS : FREE_FOLDS;
      // Parallel transport keeps each ring turned like the one before it, so the tube does not twist.
      if (folds) _n.copy(r.orientation);
      else _n.set(0, 0, 0);
      for (let i = 0; i < this.rings; i++) {
        // Sample strain, contact and pressure at the underlying guide, even on a returning fold.
        const k0 = Math.floor(i / STEPS);
        const u = profile ? path[k0]![0] + (path[Math.min(k0 + 1, path.length - 1)]![0] - path[k0]![0]) * (i % STEPS) / STEPS : i / 2;
        const j = Math.floor(u);
        const mid = u !== j;
        const o = j * 3;
        if (profile) {
          _p.copy(centres[i]!);
          _t.subVectors(centres[Math.min(this.rings - 1, i + 1)]!, centres[Math.max(0, i - 1)]!);
        } else if (mid) {
          _p.set((x[o]! + x[o + 3]!) * 0.5, (x[o + 1]! + x[o + 4]!) * 0.5, (x[o + 2]! + x[o + 5]!) * 0.5);
          _t.set(x[o + 3]! - x[o]!, x[o + 4]! - x[o + 1]!, x[o + 5]! - x[o + 2]!);
        } else {
          _p.set(x[o]!, x[o + 1]!, x[o + 2]!);
          const a = Math.max(0, j - 1) * 3, b = Math.min(P - 1, j + 1) * 3;
          _t.set(x[b]! - x[a]!, x[b + 1]! - x[a + 1]!, x[b + 2]! - x[a + 2]!);
        }
        transport(_t, _n);
        if (folds && i === 0 && !this.detail) r.orientation.copy(_n);
        _b.crossVectors(_t, _n);
        // Pinched between points; a loose strand's ends taper shut.
        let end = loose ? Math.min(1, Math.min(i, this.rings - 1 - i) / 2 + 0.35) : Math.min(1, (this.rings - 1 - i) / 2 + 0.35);
        if (r.bend) end = 0.52 + 0.48 * end;
        if (close < 1 && (i < 2 || r.motion?.released === 'both')) end = 1 + (end - 1) * close;
        // Round sharp bends between the fixed end and the next fold.
        // Restore the support plane below, after changing the section.
        const seats = r.contact?.active && r.contact.seats[j]!.supported ? r.contact.seats : null;
        const resting = seats && (!mid || seats[j + 1]!.supported);
        _normal.set(0, 1, 0);
        if (resting) {
          _normal.copy(seats[j]!.normal);
          if (mid && seats[j + 1]!.normal.dot(_normal) > 0) _normal.add(seats[j + 1]!.normal).normalize();
        }
        const centre = profile
          ? _a.fromArray(x, o).lerp(_bump.fromArray(x, Math.min(j + 1, P - 1) * 3), u - j).dot(_normal)
          : _p.dot(_normal);
        if (!profile && r.contact?.active && !mid && j > 0 && j < P - 1) {
          _a.fromArray(x, o - 3).add(_bump.fromArray(x, o + 3)).multiplyScalar(0.5);
          _p.lerp(_a, r.bend ? 0.26 : 0.39);
        } else if (!profile && folds && mid && !r.contact?.active) {
          const a = 3 * Math.max(0, j - 1), b = 3 * Math.min(P - 1, j + 2);
          _p.x += (2 * _p.x - x[a]! - x[b]!) * 0.045;
          _p.y += (2 * _p.y - x[a + 1]! - x[b + 1]!) * 0.045;
          _p.z += (2 * _p.z - x[a + 2]! - x[b + 2]!) * 0.045;
        }
        const swell = profile ? 1 : folds
          ? 0.94 + 0.087 * Math.sin(i * 0.72 + k * 1.9) + 0.052 * Math.cos(i * 1.36 + k) - (mid ? 0.067 : 0)
          : mid ? 0.62 : 0.88 + 0.3 * Math.abs(Math.sin(j * 2.3 + k));
        let radius = t.wallRadius * r.thick * fade * (r.looped ? 1 : end) * swell * emergence;
        // The distal cuff draws thin before the seat slips. Follow its
        // recoil with a brief swollen fold that runs back up the strand.
        if (r.other || r.releasedAt >= 0) {
          const tip = 2 * (P - 1 - u);
          const age = now - r.releasedAt;
          if (r.other) radius *= 1 - 0.68 * r.pull * Math.exp(-0.16 * (tip - 2) ** 2);
          else if (age < 0.32) {
            const crest = Math.exp(-0.18 * (tip - 48 * age) ** 2);
            radius *= 1 + 0.4 * crest * (1 - age / 0.32);
          }
        }
        let d = 0, e = 0;
        if (r.motion) {
          const { stretch, wave, support } = r.motion;
          const strain = mid ? stretch[j]! : 0.5 * (stretch[Math.max(0, j - 1)]! + stretch[Math.min(P - 2, j)]!);
          const rest = mid ? support[j]! + (support[j + 1]! - support[j]!) * (u - j) : support[j]!;
          const pulse = mid ? wave[j]! + (wave[j + 1]! - wave[j]!) * (u - j) : wave[j]!;
          // Project the current support into the ring as the strand rolls.
          const ny = _normal.dot(_n), by = _normal.dot(_b), ty = _normal.dot(_t);
          const pressure = rest * 0.2 + pulse;
          d = (by * by - ny * ny) * pressure + ty * ty * pulse;
          e = -2 * ny * by * pressure;
          // The 2x2 map [1+d, e; e, 1-d] has determinant 1-d²-e².
          // Cancel its area change, then thin the section under tension.
          radius /= Math.sqrt((1 - d * d - e * e) * (1 + strain));
          if (rest > 0) {
            const a = ny * (1 + d) + by * e, b = by * (1 - d) + ny * e;
            const height = radius * Math.sqrt(a * a + b * b) * (profile ? (r.colon && i >= COLON_START ? 2.05 : 1.14) : 1);
            // Land on the contact frame, then keep the underside planted
            // while the section spreads. Ease off a receding support.
            const floor = mid ? 0.5 * (r.floors[j]! + r.floors[j + 1]!) : r.floors[j]!;
            const bottom = centre - t.radius * r.thick * 1.2;
            const seat = resting || Math.abs(bottom - floor) < 0.001 ? 1 : rest;
            // Lower the narrower tube onto its support, retaining the raised crossings.
            if (profile) _p.addScaledVector(_normal, seat * (height - t.radius * r.thick * 1.2));
            _p.addScaledVector(_normal, seat * (profile ? Math.max(0, bottom + height - _p.dot(_normal)) : bottom + height - _p.dot(_normal)));
          }
        }
        for (let q = 0; q < RADIAL; q++) {
          const c = RING_COS[q]!, s = RING_SIN[q]!;
          const vertex = k * this.vertices + i * RADIAL + q;
          const v = vertex * 3;
          const width = radius * (profile ? profile[vertex]! : 1);
          const dc = d * c + e * s, ds = e * c - d * s;
          pos[v] = _p.x + (_n.x * (c + dc) + _b.x * (s + ds)) * width;
          pos[v + 1] = _p.y + (_n.y * (c + dc) + _b.y * (s + ds)) * width;
          pos[v + 2] = _p.z + (_n.z * (c + dc) + _b.z * (s + ds)) * width;
          // Inverse transpose of the squash, plus the slope into each crease.
          const slope = profile && i > 0 && i < this.rings - 1 ? (profile[vertex - RADIAL]! - profile[vertex + RADIAL]!) * 0.85 : 0;
          const a = c - dc, b = s - ds, inv = 1 / Math.sqrt(a * a + b * b + slope * slope);
          nor[v] = (_n.x * a + _b.x * b + _t.x * slope) * inv;
          nor[v + 1] = (_n.y * a + _b.y * b + _t.y * slope) * inv;
          nor[v + 2] = (_n.z * a + _b.z * b + _t.z * slope) * inv;
        }
      }
    }
    const mesh = this.mesh!;
    const g = mesh.geometry;
    mesh.visible = liveCount > 0;
    mesh.castShadow = liveCount > 0;
    g.setDrawRange(0, liveCount > 0 ? (maxAlive + 1) * (this.rings - 1) * RADIAL * 6 : 0);
    if (minDirty <= maxDirty) {
      const offset = minDirty * this.vertices * 3;
      const count = (maxDirty - minDirty + 1) * this.vertices * 3;
      const posAttr = g.getAttribute('position') as THREE.BufferAttribute;
      const norAttr = g.getAttribute('normal') as THREE.BufferAttribute;
      posAttr.addUpdateRange(offset, count);
      posAttr.needsUpdate = true;
      norAttr.addUpdateRange(offset, count);
      norAttr.needsUpdate = true;
    }
  }

  clear(): void {
    this.remainder = 0;
    for (const r of this.ropes) {
      r.owner = r.target = r.other = r.otherOwner = null;
      r.character = undefined;
      r.contact?.reset();
      r.alive = false;
      r.dirty = true;
      r.anchorX = NaN;
      r.anchorY = NaN;
      r.anchorZ = NaN;
      r.floorsSeeded = 0;
    }
    this.dirty = true;
    if (this.mesh) this.draw(0);
  }
}
