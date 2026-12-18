/**
 * Gore for the katana executions (docs/proposals/katana-executions.md, piece E3). Single player only: nothing here is
 * sent, and nothing in co-op calls it.
 *
 * - `cutLine`: a thin line on the visible body and plates, with surface trickles and three slow free drips.
 *   He is not hurt. The energy blade's (`glow`) is an orange seam and drips nothing.
 * - `throatSpray`: a cut throat. A wide, flat fan of blood out of the front of his neck in beats, an arterial rope that
 *   goes on from the ragdoll, a sheet on a wall and drops on the floor. Hands at his throat squeeze it between the fingers.
 * - `flickLine`: the blood shake. A line of drops on the floor and six in the air; the energy blade's is a scorch.
 * - `tearPlan`: where the craters of a torn-open belly go (`Gore.tearOpen` lays them).
 *
 * The many-plane slice, the precut and the hold are `SliceField`'s (sliced.ts).
 */
import * as THREE from 'three';
import { CG, type CharacterInstance, type Ctx } from '../core/contracts';
import { HumanoidBone as B } from '../characters/rig';
import { rand } from '../core/math';
import { BloodTuning, type BloodField } from './blood';
import { rigInfo } from './rigInfo';
import type { SpurtField } from './spurt';
import type { SurfaceBloodField } from './surfaceBlood';
import { epochOf } from './sliced';

export const KatanaGoreTuning = {
  line: {
    /** Across, metres. */
    width: 0.008,
    /** Off the skin, metres, so it never sinks into it. */
    lift: 0.004,
    /** Lines kept on one man; the oldest goes. */
    perMan: 6,
    /** Lines kept over every man. */
    max: 24,
    /**
     * A triangle counts as facing the camera when its normal is at least this far towards it (cosine). A little past side
     * on, so the line runs on over a strap's or a plate's slanted edge; what is behind him is hidden by him anyway.
     */
    facing: -0.25,
    /** Points that drip, seconds each drips for, seconds between drops, seconds between the points starting. */
    drips: 3,
    dripSeconds: 2.6,
    dripEvery: 0.85,
    dripStagger: 0.3,
  },
  throat: {
    beats: 3,
    /** Seconds between beats: three in 0.6 s. */
    period: 0.2,
    /** Metres the first beat's fan reaches out over the floor. */
    reach: 1.2,
    /** Each beat's strength, the first 1. Past these each is 0.7 of the one before. */
    strength: [1, 0.7, 0.48] as readonly number[],
    /** Drops in a full beat's fan. */
    drops: 16,
    /** Half the fan's width either side of its line, and how far drops stray up or down from flat, radians. */
    fanHalf: 0.62,
    flat: 0.06,
    /** The arterial rope: seconds and push (SpurtField.start's `power`). */
    rope: 2.5,
    ropePower: 1.25,
    /** A hand within this of the wound is at his throat; the spray squeezes out between the fingers at `clutch`. */
    clutchReach: 0.14,
    clutch: 0.6,
    /** The jets between the fingers, radians either side of the fan's line. */
    fingers: [-0.42, -0.14, 0.14, 0.42] as readonly number[],
    /** A wall within this along the spray takes a sheet. */
    wall: 2.5,
    /** Sprays running at once. */
    max: 4,
  },
  /**
   * A cut throat that keeps pumping (`throatSpray`'s `pulse`, the katana disarm since 2026-12-06): no fan. One or two jets
   * and a few drops along them on each heartbeat, and the arterial rope pushed on the same beat, each beat weaker than the
   * one before as he bleeds out (owner: "squirts of blood with the heart rate, not a fan of spray").
   */
  pulse: {
    /** Each heartbeat's strength, the first on the call. */
    strength: [1, 0.7, 0.45, 0.28] as readonly number[],
    /** Seconds from the first beat to the second, and the share each next gap is longer by (the heart slowing). */
    period: 0.56,
    slow: 0.1,
    /** The jets: radians either way off the wound's line (about the world's up). The second only on the first `twoJets` beats. */
    jets: [0, 0.22] as readonly number[],
    twoJets: 2,
    /** The second jet's share of the first's drops (and a little less speed). */
    second: 0.55,
    /** Drops in the first jet's stream on a full beat, radians they stray off its line, and metres the first beat reaches. */
    drops: 14,
    stray: 0.03,
    reach: 0.9,
    /** The rope: seconds it runs (to about his death), and its push on a full beat. */
    rope: 2.4,
    ropePower: 1.15,
  },
  /**
   * With the pulse, the blood pours down his front (gore/index.ts `throatSpray`): two more tier 3 streams on his chest, this
   * far either side of the throat and under it (metres), a little out from his chest's line; their soak's share and limit
   * (streaks running from them more than a stain round them).
   */
  pour: { apart: 0.05, below: 0.07, out: 0.02, soak: 0.6, soakMost: 0.09 },
  flick: {
    /** Drops thrown off the point into the air. */
    airDrops: 6,
    /**
     * Drops laid down the line on the floor, first to last `length` apart, biggest at the start (metres across). The
     * cast-off pattern under them fills only part of its decal, so on its own the line looked short.
     */
    lineDrops: 14,
    dropSize: [0.06, 0.035] as const,
    /** The energy blade's scorch: seconds it lasts, metres across. */
    scorchSeconds: 2,
    scorchWidth: 0.01,
    /** Scorches kept at once. */
    max: 4,
  },
  tear: {
    /** Each crater's radius as a share of the opening's length, and its bounds, metres on a 1.85 m body. */
    radiusShare: 0.15,
    radiusMin: 0.03,
    radiusMax: 0.06,
    /** Deep enough that the inside shows: the guts, to the spine's front. */
    depth: 0.16,
    /** The gash that joins the craters into one opening: its radius as a share of a crater's. */
    gash: 0.7,
  },
};

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _drop = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _n3 = new THREE.Matrix3();
const _up = new THREE.Vector3(0, 1, 0);
const _down = new THREE.Vector3(0, -1, 0);
const _ray = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };

// -------------------------------------------------------------------------------------------
// Pure geometry (tested in katana.test.ts)
// -------------------------------------------------------------------------------------------

/**
 * Where a plane crosses a mesh's triangles that face `eye`: one segment a triangle, as `ax ay az bx by bz nx ny nz` (the
 * two ends and the triangle's unit normal). Which way a triangle faces is its vertex normals' if it has them (`nor`; a
 * baked body's winding is not to be trusted), else its winding. Returns how many.
 */
export function planeSegments(
  pos: ArrayLike<number>, index: ArrayLike<number> | null, triangles: number,
  point: THREE.Vector3, normal: THREE.Vector3, eye: THREE.Vector3, facing: number, out: number[], nor: ArrayLike<number> | null = null,
): number {
  out.length = 0;
  const nx = normal.x, ny = normal.y, nz = normal.z;
  const off = nx * point.x + ny * point.y + nz * point.z;
  const end = [0, 0, 0, 0, 0, 0];
  for (let t = 0; t < triangles; t++) {
    const a = index ? index[t * 3]! : t * 3;
    const b = index ? index[t * 3 + 1]! : t * 3 + 1;
    const c = index ? index[t * 3 + 2]! : t * 3 + 2;
    const ax = pos[a * 3]!, ay = pos[a * 3 + 1]!, az = pos[a * 3 + 2]!;
    const bx = pos[b * 3]!, by = pos[b * 3 + 1]!, bz = pos[b * 3 + 2]!;
    const cx = pos[c * 3]!, cy = pos[c * 3 + 1]!, cz = pos[c * 3 + 2]!;
    const da = ax * nx + ay * ny + az * nz - off;
    const db = bx * nx + by * ny + bz * nz - off;
    const dc = cx * nx + cy * ny + cz * nz - off;
    if ((da > 0 && db > 0 && dc > 0) || (da <= 0 && db <= 0 && dc <= 0)) continue;
    // The triangle's own normal, and whether it faces the eye.
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    let fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
    if (nor) {
      fx = nor[a * 3]! + nor[b * 3]! + nor[c * 3]!;
      fy = nor[a * 3 + 1]! + nor[b * 3 + 1]! + nor[c * 3 + 1]!;
      fz = nor[a * 3 + 2]! + nor[b * 3 + 2]! + nor[c * 3 + 2]!;
    }
    const fl = Math.hypot(fx, fy, fz);
    if (fl < 1e-12) continue;
    fx /= fl; fy /= fl; fz /= fl;
    const ex = eye.x - (ax + bx + cx) / 3, ey = eye.y - (ay + by + cy) / 3, ez = eye.z - (az + bz + cz) / 3;
    const el = Math.hypot(ex, ey, ez) || 1;
    if ((fx * ex + fy * ey + fz * ez) / el < facing) continue;
    let k = 0;
    const edge = (px: number, py: number, pz: number, dp: number, qx: number, qy: number, qz: number, dq: number): void => {
      if (dp > 0 === dq > 0 || k >= 6) return;
      const s = dp / (dp - dq);
      end[k++] = px + (qx - px) * s;
      end[k++] = py + (qy - py) * s;
      end[k++] = pz + (qz - pz) * s;
    };
    edge(ax, ay, az, da, bx, by, bz, db);
    edge(bx, by, bz, db, cx, cy, cz, dc);
    edge(cx, cy, cz, dc, ax, ay, az, da);
    if (k < 6) continue;
    out.push(end[0]!, end[1]!, end[2]!, end[3]!, end[4]!, end[5]!, fx, fy, fz);
  }
  return out.length / 9;
}

/**
 * A ribbon `width` across over each segment, lying on its triangle `lift` off it, crossing the plane square: two
 * triangles a segment. Writes positions and normals (world), returns the vertex count.
 */
export function ribbon(segs: readonly number[], from: number, to: number, normal: THREE.Vector3, width: number, lift: number, pos: number[], nor: number[]): number {
  const h = width / 2;
  for (let i = from; i < to; i++) {
    const o = i * 9;
    const fx = segs[o + 6]!, fy = segs[o + 7]!, fz = segs[o + 8]!;
    // Across the line, in the skin: the plane's normal with the triangle's own taken out.
    const d = normal.x * fx + normal.y * fy + normal.z * fz;
    let wx = normal.x - fx * d, wy = normal.y - fy * d, wz = normal.z - fz * d;
    const wl = Math.hypot(wx, wy, wz);
    if (wl < 1e-4) { wx = normal.x; wy = normal.y; wz = normal.z; } else { wx /= wl; wy /= wl; wz /= wl; }
    const lx = fx * lift, ly = fy * lift, lz = fz * lift;
    const ax = segs[o]! + lx, ay = segs[o + 1]! + ly, az = segs[o + 2]! + lz;
    const bx = segs[o + 3]! + lx, by = segs[o + 4]! + ly, bz = segs[o + 5]! + lz;
    const quad = [
      ax - wx * h, ay - wy * h, az - wz * h, ax + wx * h, ay + wy * h, az + wz * h, bx + wx * h, by + wy * h, bz + wz * h,
      ax - wx * h, ay - wy * h, az - wz * h, bx + wx * h, by + wy * h, bz + wz * h, bx - wx * h, by - wy * h, bz - wz * h,
    ];
    for (const q of quad) pos.push(q);
    for (let k = 0; k < 6; k++) nor.push(fx, fy, fz);
  }
  return pos.length / 3;
}

/**
 * The speed a drop leaving `height` metres over the floor at `elevation` radians above level needs to land `reach`
 * metres out, under the blood drops' own gravity (`BloodTuning.dropletGravity`).
 */
export function launchSpeed(reach: number, height: number, elevation: number, g = -BloodTuning.dropletGravity): number {
  let lo = 0, hi = 30;
  for (let i = 0; i < 40; i++) {
    const v = (lo + hi) / 2;
    if (landing(v, height, elevation, g) < reach) lo = v;
    else hi = v;
  }
  return (lo + hi) / 2;
}

/** How far out a drop thrown at `speed` from `height` at `elevation` lands, metres. */
export function landing(speed: number, height: number, elevation: number, g = -BloodTuning.dropletGravity): number {
  const vy = speed * Math.sin(elevation);
  const vh = speed * Math.cos(elevation);
  const t = (vy + Math.sqrt(vy * vy + 2 * g * Math.max(height, 0))) / g;
  return vh * t;
}

/** The pulse's heartbeat `beat`: its strength (0 past the table: the heart has stopped). */
export function pulseStrength(beat: number): number {
  return KatanaGoreTuning.pulse.strength[beat] ?? 0;
}

/** Seconds after the call that the pulse's heartbeat `beat` comes: `period`, each next gap `slow` longer. */
export function pulseAt(beat: number): number {
  const p = KatanaGoreTuning.pulse;
  let t = 0;
  for (let i = 0; i < beat; i++) t += p.period * (1 + p.slow * i);
  return t;
}

/** A beat's strength: the table's, then 0.7 of the one before. */
export function beatStrength(beat: number): number {
  const s = KatanaGoreTuning.throat.strength;
  if (beat < s.length) return s[beat]!;
  return s[s.length - 1]! * 0.7 ** (beat - s.length + 1);
}

/**
 * One drop of a beat's fan: a direction along `dir` turned `angle` radians about the world's up and tipped `tilt` from
 * its own elevation, at `speed`. Writes the velocity.
 */
export function fanDrop(dir: THREE.Vector3, angle: number, tilt: number, speed: number, out: THREE.Vector3): THREE.Vector3 {
  const level = Math.hypot(dir.x, dir.z);
  const elevation = Math.atan2(dir.y, level) + tilt;
  const yaw = Math.atan2(dir.x, dir.z) + angle;
  return out.set(Math.sin(yaw) * Math.cos(elevation), Math.sin(elevation), Math.cos(yaw) * Math.cos(elevation)).multiplyScalar(speed);
}

export interface TearPlan {
  /** The craters' centres, along the opening. */
  readonly centres: [THREE.Vector3, THREE.Vector3, THREE.Vector3];
  radius: number;
  depth: number;
  /** The gash joining them: its middle, which way it runs, half its length, its radius. */
  readonly mid: THREE.Vector3;
  readonly along: THREE.Vector3;
  half: number;
  gashRadius: number;
  /** Into the body, square to the opening. */
  readonly inward: THREE.Vector3;
}

export const newTearPlan = (): TearPlan => ({
  centres: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], radius: 0, depth: 0,
  mid: new THREE.Vector3(), along: new THREE.Vector3(), half: 0, gashRadius: 0, inward: new THREE.Vector3(),
});

/**
 * Where a torn-open belly's wounds go: three craters along `from` to `to`, a third of its length apart, each of a radius
 * that keeps them apart enough that the wound list does not merge them into one round hole (`WoundBook`'s 0.92 of the
 * radii and 8 mm), joined by a gash down the whole line. `middle` is a point on his spine: the wounds go in towards it.
 */
export function tearPlan(from: THREE.Vector3, to: THREE.Vector3, middle: THREE.Vector3, scale: number, out: TearPlan): TearPlan {
  const t = KatanaGoreTuning.tear;
  const along = out.along.copy(to).sub(from);
  const length = along.length();
  if (length < 1e-4) along.set(1, 0, 0);
  else along.divideScalar(length);
  out.mid.copy(from).add(to).multiplyScalar(0.5);
  out.half = length / 2;
  out.radius = Math.min(t.radiusMax * scale, Math.max(t.radiusMin * scale, length * t.radiusShare));
  out.depth = t.depth * scale;
  out.gashRadius = out.radius * t.gash;
  for (let i = 0; i < 3; i++) out.centres[i]!.copy(out.mid).addScaledVector(along, ((i - 1) * length) / 3);
  const inward = out.inward.copy(middle).sub(out.mid);
  inward.addScaledVector(along, -inward.dot(along));
  if (inward.lengthSq() < 1e-8) inward.set(0, 0, -1);
  inward.normalize();
  return out;
}

// -------------------------------------------------------------------------------------------
// The effects
// -------------------------------------------------------------------------------------------

interface LinePart {
  mesh: THREE.Mesh;
  bone: THREE.Object3D;
}

interface Line {
  char: CharacterInstance;
  /** Which life of a pooled body: a body given back and spawned again is another man, and has none of these. */
  epoch: number;
  parts: LinePart[];
  glow: boolean;
}

interface Spray {
  char: CharacterInstance;
  epoch: number;
  readonly dir: THREE.Vector3;
  started: number;
  beats: number;
  reach: number;
  next: number;
  vaporize: boolean;
  /** The arterial rope's SpurtField id, 0 if none. */
  spurt: number;
  held: boolean;
  /** The heartbeat kind (`KatanaGoreTuning.pulse`): jets and the rope on each beat, no fan. */
  pulse: boolean;
  /** The pulse's line in the neck bone's frame, so each beat's jets go where his throat now faces. */
  readonly local: THREE.Vector3;
}

interface Scorch {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  born: number;
}

const HOT = new THREE.Color(2.4, 0.75, 0.14);
const COOL = new THREE.Color(0.05, 0.035, 0.03);

export class KatanaGore {
  private readonly lines: Line[] = [];
  private readonly sprays: Spray[] = [];
  private readonly scorches: Scorch[] = [];
  private bloodMaterial: THREE.Material | null = null;
  private glowMaterial: THREE.Material | null = null;
  private readonly segs: number[] = [];
  /** Drops thrown by the last throat beat, for checks: their velocities and where they left from. */
  readonly lastBeat = { origin: new THREE.Vector3(), velocities: [] as THREE.Vector3[], held: false, strength: 0, jets: 0 };
  /** Each later heartbeat of a pulsing throat, for the blood down his front (gore/index.ts `pour`). */
  onPulse: ((char: CharacterInstance) => void) | null = null;

  constructor(
    private readonly ctx: Ctx, private readonly blood: BloodField, private readonly spurts: SpurtField,
    private readonly surface: SurfaceBloodField,
  ) {}

  /** Cut lines drawn now, over every man. For checks. */
  get lineCount(): number {
    return this.lines.length;
  }

  /** Lines on one man. For checks. */
  linesOn(char: CharacterInstance): number {
    let n = 0;
    for (const l of this.lines) if (l.char === char) n++;
    return n;
  }

  /** The meshes of the last line drawn. For checks. */
  get lastLine(): readonly THREE.Mesh[] {
    return this.lines[this.lines.length - 1]?.parts.map(p => p.mesh) ?? [];
  }

  /** Throat sprays still beating or pumping. For checks. */
  get sprayCount(): number {
    return this.sprays.length;
  }

  /** Scorch marks on the floor now. For checks. */
  get scorchMeshes(): readonly THREE.Mesh[] {
    return this.scorches.map(s => s.mesh);
  }

  private material(glow: boolean): THREE.Material {
    if (glow) {
      // Hot steel's colour over 1, so the bloom takes it; drawn over the skin, never into it.
      this.glowMaterial ??= new THREE.MeshBasicMaterial({ color: HOT, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -16, side: THREE.DoubleSide });
      return this.glowMaterial;
    }
    // Dark arterial red, unlit: a lit, wet line broke into dashes on a vest, where each strip of it caught the light its own
    // way. Pulled well towards the camera in depth, so the skin's own small bumps never cover it.
    this.bloodMaterial ??= new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.3, 0.008, 0.012), polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -16, side: THREE.DoubleSide,
    });
    return this.bloodMaterial;
  }

  /**
   * A thin line where the plane through `point` along `normal` meets his drawn surface, on the part of him facing the
   * camera, riding the bones it lies on. `noBlood` (the energy blade, a body burnt through) drips nothing.
   */
  cutLine(char: CharacterInstance, point: THREE.Vector3, normal: THREE.Vector3, glow: boolean, noBlood: boolean, plates: readonly THREE.Mesh[] = []): void {
    const t = KatanaGoreTuning.line;
    const n = _v3.copy(normal).normalize();
    const eye = (this.ctx.render.camera as THREE.Camera | undefined)?.position ?? this.ctx.player.eye;
    const geometry = char.bakePose();
    const position = geometry.getAttribute('position');
    const normals = geometry.getAttribute('normal');
    const index = geometry.getIndex();
    const triangles = (index ? index.count : position.count) / 3;
    const count = planeSegments(
      position.array as ArrayLike<number>, index ? (index.array as ArrayLike<number>) : null, triangles, point, n, eye, t.facing, this.segs,
      normals ? (normals.array as ArrayLike<number>) : null,
    );
    geometry.dispose();

    // Each segment rides the bone it lies nearest, so a line across an arm moves with the arm.
    const owner = nearestBones(char, this.segs, count);
    const byBone = new Map<number, number[]>();
    for (let i = 0; i < count; i++) {
      const list = byBone.get(owner[i]!) ?? [];
      list.push(i);
      byBone.set(owner[i]!, list);
    }
    const line: Line = { char, epoch: epochOf(char), parts: [], glow };
    const material = this.material(glow);
    const attach = (object: THREE.Object3D, segments: number[], indices: number[], plate = false) => {
      const pos: number[] = [];
      const nor: number[] = [];
      for (const i of indices) ribbon(segments, i, i + 1, n, t.width, t.lift, pos, nor);
      object.updateWorldMatrix(true, false);
      // Into the bone's frame, where it is kept.
      _m.copy(object.matrixWorld).invert();
      _n3.getNormalMatrix(_m);
      for (let i = 0; i < pos.length; i += 3) {
        _v.set(pos[i]!, pos[i + 1]!, pos[i + 2]!).applyMatrix4(_m);
        pos[i] = _v.x; pos[i + 1] = _v.y; pos[i + 2] = _v.z;
        _v.set(nor[i]!, nor[i + 1]!, nor[i + 2]!).applyMatrix3(_n3).normalize();
        nor[i] = _v.x; nor[i + 1] = _v.y; nor[i + 2] = _v.z;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, material);
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.renderOrder = 1;
      // Plate children inherit visibility and detach with the prop when it shatters.
      if (plate) {
        object.add(mesh);
        line.parts.push({ mesh, bone: object });
        return;
      }
      mesh.matrixAutoUpdate = false;
      mesh.matrixWorldAutoUpdate = false;
      mesh.onBeforeRender = () => follow(mesh, object);
      follow(mesh, object);
      this.ctx.render.scene.add(mesh);
      line.parts.push({ mesh, bone: object });
    };
    for (const [bone, list] of byBone) attach(char.bones[bone]!, this.segs, list);
    // Intersect the rendered plate surface with the same world plane. Lifting the
    // skin mark by a fixed distance would float at the bevels and miss pauldrons.
    for (const plate of plates) {
      if (!plate.visible || !plate.parent) continue;
      plate.updateWorldMatrix(true, false);
      const g = plate.geometry.clone().applyMatrix4(plate.matrixWorld);
      const pos = g.getAttribute('position');
      const idx = g.getIndex();
      const segments: number[] = [];
      const hits = planeSegments(pos.array, idx?.array ?? null, (idx?.count ?? pos.count) / 3,
        point, n, eye, t.facing, segments, g.getAttribute('normal')?.array ?? null);
      g.dispose();
      if (!hits) continue;
      attach(plate, segments, Array.from({ length: hits }, (_, i) => i), true);
      if (!glow && !noBlood) this.surface.bleedPlateCut(char, plate, segments, n);
    }
    if (!line.parts.length) return;
    this.lines.push(line);
    // At most `perMan` on a man and `max` over all, the oldest first.
    if (this.linesOn(char) > t.perMan) this.removeLine(this.lines.findIndex(l => l.char === char));
    if (this.lines.length > t.max) this.removeLine(0);

    if (glow || noBlood) {
      this.ctx.fx.sparks(point, _v.copy(n), 6, 0xffb060);
      return;
    }
    if (!count) return;
    this.surface.bleedCutLine(char, this.segs, owner, eye);
    // Three slow drips off the line's lower edge, spread along it.
    const order = Array.from({ length: count }, (_, i) => i).sort((a, b) => this.segs[a * 9 + 1]! + this.segs[a * 9 + 4]! - this.segs[b * 9 + 1]! - this.segs[b * 9 + 4]!);
    // The lower half of the segments, ordered round the line, give the three points.
    const low = order.slice(0, Math.max(1, Math.ceil(count / 2))).sort((a, b) => sideOf(this.segs, a, n) - sideOf(this.segs, b, n));
    for (let k = 0; k < t.drips; k++) {
      const i = low[Math.min(low.length - 1, Math.floor(((k + 0.5) / t.drips) * low.length))]!;
      const o = i * 9;
      _v.set((this.segs[o]! + this.segs[o + 3]!) / 2, (this.segs[o + 1]! + this.segs[o + 4]!) / 2, (this.segs[o + 2]! + this.segs[o + 5]!) / 2);
      _v.x += this.segs[o + 6]! * 0.01; _v.y += this.segs[o + 7]! * 0.01 - 0.004; _v.z += this.segs[o + 8]! * 0.01;
      this.blood.dripFrom(_v, t.dripSeconds, t.dripEvery, 0.25 + k * t.dripStagger);
    }
  }

  private removeLine(i: number): void {
    if (i < 0) return;
    const line = this.lines[i]!;
    for (const p of line.parts) {
      p.mesh.removeFromParent();
      p.mesh.geometry.dispose();
    }
    this.lines.splice(i, 1);
  }

  /**
   * A cut throat's spray along `dir`: `beats` beats `period` apart, each weaker, the first reaching `reach` metres out;
   * the arterial rope with it. `vaporize`: sparks and embers on the same beats, and no blood at all.
   */
  throatSpray(char: CharacterInstance, dir: THREE.Vector3, beats: number, reach: number, vaporize: boolean, pulse = false): void {
    const t = KatanaGoreTuning.throat;
    this.forgetSprays(char);
    while (this.sprays.length >= t.max) this.stopSpray(0);
    const spray: Spray = {
      char, epoch: epochOf(char), dir: dir.clone().normalize(), started: this.ctx.time.elapsed, beats: Math.max(1, Math.round(beats)), reach,
      next: 0, vaporize, spurt: 0, held: false, pulse: pulse && !vaporize, local: new THREE.Vector3(),
    };
    if (spray.pulse) {
      spray.beats = KatanaGoreTuning.pulse.strength.length;
      // The line in the neck's own frame: each beat turns it with his neck (he staggers back and goes to his knees).
      const neck = char.bones[B.neck]!;
      neck.updateWorldMatrix(true, false);
      spray.local.copy(spray.dir).applyQuaternion(neck.getWorldQuaternion(_q).invert()).normalize();
    }
    this.sprays.push(spray);
    this.beat(spray);
  }

  /** The front of his neck, a little below the jaw, where the cut opens: written to `out`. */
  throatOf(char: CharacterInstance, out: THREE.Vector3): THREE.Vector3 {
    const neck = char.bones[B.neck]!;
    const head = char.bones[B.head]!;
    neck.updateWorldMatrix(true, false);
    head.updateWorldMatrix(true, false);
    out.setFromMatrixPosition(neck.matrixWorld).lerp(_v2.setFromMatrixPosition(head.matrixWorld), 0.35);
    const r = (char.rig.bones[B.neck]?.hit?.radius ?? 0.06) * 0.95;
    return out.addScaledVector(frontOf(char, _v2), r);
  }

  /** Whether either of his hands is at the wound. */
  private handsAt(char: CharacterInstance, at: THREE.Vector3): boolean {
    const reach = KatanaGoreTuning.throat.clutchReach;
    for (const bone of [B.handL, B.handR]) {
      const hand = char.bones[bone];
      if (!hand) continue;
      if (_v2.setFromMatrixPosition(hand.matrixWorld).distanceTo(at) <= reach) return true;
    }
    return false;
  }

  private beat(s: Spray): void {
    if (s.pulse) {
      this.pulseBeat(s);
      return;
    }
    const t = KatanaGoreTuning.throat;
    const { fx } = this.ctx;
    const i = s.next++;
    const char = s.char;
    char.root.updateMatrixWorld(true);
    const at = this.throatOf(char, _v);
    const held = this.handsAt(char, at);
    s.held = held;
    const strength = beatStrength(i) * (held ? t.clutch : 1);
    const beat = this.lastBeat;
    beat.origin.copy(at);
    beat.held = held;
    beat.strength = strength;
    beat.velocities.length = 0;

    if (s.vaporize) {
      // Cauterized: a jet of sparks and embers on the beat, and nothing that bleeds. (No smoke puff: at this size it drew
      // as a grey box round his head.)
      for (let k = -1; k <= 1; k++) fx.sparks(at, fanDrop(s.dir, k * t.fanHalf * 0.6, 0, 1, _v3), Math.round(10 * strength), 0xffb060);
      fx.embers(at, Math.max(2, Math.round(6 * strength)), 0.15);
      if (i === 0) this.ctx.render.lights?.flash(at, 0xffa860, 3, 3, 0.2);
      return;
    }

    // The fan: wide and flat, its first beat reaching `reach` out over the floor; each next one weaker and shorter.
    const floor = this.floorUnder(at);
    const elevation = Math.atan2(s.dir.y, Math.hypot(s.dir.x, s.dir.z));
    const full = launchSpeed(s.reach, at.y - floor, elevation);
    const speed = full * Math.sqrt(strength);
    const drops = Math.max(4, Math.round(t.drops * Math.sqrt(strength)));
    for (let k = 0; k < drops; k++) {
      // Held, it comes out between the fingers: a few narrow jets, not a sheet.
      const angle = held ? t.fingers[k % t.fingers.length]! + rand(-0.03, 0.03) : -t.fanHalf + ((k + rand(0.2, 0.8)) / drops) * 2 * t.fanHalf;
      const v = fanDrop(s.dir, angle, rand(-t.flat, t.flat), speed * rand(0.8, 1), new THREE.Vector3());
      beat.velocities.push(v);
      this.blood.droplet(at.x, at.y, at.z, v.x, v.y, v.z, rand(0.035, 0.07) * (0.6 + 0.4 * strength));
    }
    const jets = held ? t.fingers : [-0.8, -0.4, 0, 0.4, 0.8];
    for (const j of jets) fx.bloodJet(at, fanDrop(s.dir, held ? j : j * t.fanHalf, 0, 1, _v3), 0.55 * strength);
    beat.jets = jets.length;
    fx.bloodSpray?.(at, s.dir, 0.7 * strength);
    if (i === 0) {
      fx.bloodMist(at, 0.3, 'headburst');
      // A sheet on a wall within reach along the spray, and the drops' line on the floor out along it.
      this.blood.bigRay('sheet', at, s.dir, t.wall, 0.9, s.dir, 0.12);
      _v3.set(s.dir.x, 0, s.dir.z);
      if (_v3.lengthSq() < 1e-6) _v3.copy(frontOf(char, _v2));
      _v3.normalize();
      this.blood.castOff(_v2.copy(at).addScaledVector(_v3, s.reach * 0.55), _v3, s.reach * 0.7, _down, 3);
      // The rope: the artery, on the neck's own bone, so it goes on from the ragdoll when he falls.
      const neck = char.bones[B.neck]!;
      neck.getWorldQuaternion(_q).invert();
      const offset = neck.worldToLocal(_v2.copy(at));
      s.spurt = this.spurts.start(neck, offset, _v3.copy(s.dir).applyQuaternion(_q), char.root, t.rope, t.ropePower * (held ? t.clutch : 1), 0.3);
    } else if (s.spurt > 0) {
      this.spurts.setPower(s.spurt, t.ropePower * (held ? t.clutch : 1));
    }
  }

  /**
   * One heartbeat of a pulsing cut throat: one jet (two on the first beats) out of the front of his neck the way it faces
   * now, a few drops along them, and the rope pushed on the same beat. No fan, no mist, no sheet.
   */
  private pulseBeat(s: Spray): void {
    const p = KatanaGoreTuning.pulse;
    const i = s.next++;
    const char = s.char;
    char.root.updateMatrixWorld(true);
    const at = this.throatOf(char, _v);
    const neck = char.bones[B.neck]!;
    s.dir.copy(s.local).applyQuaternion(neck.getWorldQuaternion(_q)).normalize();
    const strength = pulseStrength(i);
    const beat = this.lastBeat;
    beat.origin.copy(at);
    beat.held = false;
    beat.strength = strength;
    beat.velocities.length = 0;
    beat.jets = 0;
    if (strength <= 0) return;
    const jets = i < p.twoJets ? p.jets.length : 1;
    const floor = this.floorUnder(at);
    const elevation = Math.atan2(s.dir.y, Math.hypot(s.dir.x, s.dir.z));
    const speed = launchSpeed(p.reach, at.y - floor, elevation) * Math.sqrt(strength);
    // Each jet a squirt: a tight stream of drops along one line at the beat's own speed (a spread of speeds strings them out
    // along the arc), not the fast streaks of `fx.bloodJet`. The second jet off to alternate sides beat to beat.
    for (let j = 0; j < jets; j++) {
      const angle = p.jets[j]! * (i % 2 === 0 ? 1 : -1);
      const share = j === 0 ? 1 : p.second;
      const drops = Math.max(3, Math.round(p.drops * share * Math.sqrt(strength)));
      for (let k = 0; k < drops; k++) {
        const v = fanDrop(s.dir, angle + rand(-p.stray, p.stray), rand(-p.stray, p.stray), speed * share ** 0.25 * (0.55 + (0.45 * (k + 1)) / drops), new THREE.Vector3());
        beat.velocities.push(v);
        this.blood.droplet(at.x, at.y, at.z, v.x, v.y, v.z, rand(0.035, 0.06) * (0.6 + 0.4 * strength));
      }
      beat.jets++;
    }
    if (i === 0) {
      // The rope: the artery on the neck's own bone, pushed on each beat after this one (`SpurtField.pulse`).
      neck.getWorldQuaternion(_q).invert();
      const offset = neck.worldToLocal(_v2.copy(at));
      s.spurt = this.spurts.start(neck, offset, _v3.copy(s.dir).applyQuaternion(_q), char.root, p.rope, p.ropePower * strength, 0.15);
    } else {
      if (s.spurt > 0) this.spurts.pulse(s.spurt, p.ropePower * strength);
      this.onPulse?.(char);
    }
  }

  private floorUnder(at: THREE.Vector3): number {
    const hit = this.ctx.physics.raycastInto?.(_v2.copy(at), _down, 4, CG.World, _ray as never);
    return hit ? _ray.point.y : at.y - 1.45;
  }

  /** A pumping throat stopped (the Y-split takes the neck it pumps from). */
  quiet(char: CharacterInstance): void {
    this.forgetSprays(char);
  }

  /** Every spray on `char` stops, its rope too. */
  private forgetSprays(char: CharacterInstance): void {
    for (let i = this.sprays.length - 1; i >= 0; i--) if (this.sprays[i]!.char === char) this.stopSpray(i);
  }

  private stopSpray(i: number): void {
    const s = this.sprays[i]!;
    if (s.spurt > 0) this.spurts.stop(s.spurt);
    this.sprays.splice(i, 1);
  }

  /**
   * The blood shake: a line of drops `length` metres along `dir` on the floor under `from`, starting under it, and six
   * drops thrown into the air off the point. `scorch`: a thin burnt line in its place that glows, cools and is gone in 2 s,
   * throwing sparks.
   */
  flickLine(from: THREE.Vector3, dir: THREE.Vector3, length: number, kind: 'blood' | 'scorch'): void {
    const t = KatanaGoreTuning.flick;
    const along = _v.set(dir.x, 0, dir.z);
    if (along.lengthSq() < 1e-6) along.set(1, 0, 0);
    along.normalize();
    const mid = _v2.copy(from).addScaledVector(along, length / 2);
    if (kind === 'scorch') {
      this.scorch(mid, along, length);
      for (let k = 0; k < 4; k++) {
        _v3.copy(from).addScaledVector(along, (length * (k + 0.5)) / 4);
        this.ctx.fx.sparks(_v3, _up, 4, 0xffb060);
      }
      return;
    }
    this.blood.castOff(mid, along, length, _down, 3);
    // The line itself, first drop under the point to the last `length` on: drops down the line, smaller as it goes.
    const side = _v3.set(-along.z, 0, along.x);
    for (let k = 0; k < t.lineDrops; k++) {
      const f = k / (t.lineDrops - 1);
      _drop.copy(from).addScaledVector(along, f * length).addScaledVector(side, rand(-0.012, 0.012));
      this.blood.splatRay(_drop, _down, 3, THREE.MathUtils.lerp(t.dropSize[0], t.dropSize[1], f) * rand(0.8, 1.2));
    }
    for (let k = 0; k < t.airDrops; k++) {
      const speed = rand(2.2, 4.2);
      this.blood.droplet(from.x, from.y, from.z,
        along.x * speed + rand(-0.4, 0.4), rand(0.2, 1.4), along.z * speed + rand(-0.4, 0.4), rand(0.025, 0.05));
    }
  }

  private scorch(mid: THREE.Vector3, along: THREE.Vector3, length: number): void {
    const t = KatanaGoreTuning.flick;
    const hit = this.ctx.physics.raycastInto?.(_v3.copy(mid).setY(mid.y + 0.05), _down, 4, CG.World, _ray as never);
    if (!hit) return;
    while (this.scorches.length >= t.max) this.removeScorch(0);
    const g = new THREE.PlaneGeometry(length, t.scorchWidth);
    g.rotateX(-Math.PI / 2);
    const material = new THREE.MeshBasicMaterial({
      color: HOT.clone(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    });
    const mesh = new THREE.Mesh(g, material);
    mesh.position.copy(_ray.point).addScaledVector(_ray.normal, 0.003);
    mesh.rotation.y = Math.atan2(-along.z, along.x);
    mesh.renderOrder = 2;
    this.ctx.render.scene.add(mesh);
    this.scorches.push({ mesh, material, born: this.ctx.time.elapsed });
  }

  private removeScorch(i: number): void {
    const s = this.scorches[i]!;
    s.mesh.removeFromParent();
    s.mesh.geometry.dispose();
    s.material.dispose();
    this.scorches.splice(i, 1);
  }

  update(): void {
    const now = this.ctx.time.elapsed;
    const t = KatanaGoreTuning;
    for (let i = this.lines.length - 1; i >= 0; i--) {
      const line = this.lines[i]!;
      // Gone with him: a man given back to the pool takes his lines with him, even if he is spawned again at once.
      if (!line.char.root.parent || epochOf(line.char) !== line.epoch) {
        this.removeLine(i);
        continue;
      }
      for (const p of line.parts) if (!p.mesh.matrixAutoUpdate) follow(p.mesh, p.bone);
    }
    for (let i = this.sprays.length - 1; i >= 0; i--) {
      const s = this.sprays[i]!;
      if (!s.char.root.parent || epochOf(s.char) !== s.epoch) {
        this.stopSpray(i);
        continue;
      }
      if (s.pulse) {
        while (s.next < s.beats && now >= s.started + pulseAt(s.next)) this.beat(s);
        if (s.next >= s.beats && now >= s.started + t.pulse.rope) this.sprays.splice(i, 1);
        continue;
      }
      while (s.next < s.beats && now >= s.started + s.next * t.throat.period) this.beat(s);
      // Kept until its rope has run out, so a body given back before then stops it.
      if (s.next >= s.beats && now >= s.started + t.throat.rope) this.sprays.splice(i, 1);
    }
    for (let i = this.scorches.length - 1; i >= 0; i--) {
      const s = this.scorches[i]!;
      const k = (now - s.born) / t.flick.scorchSeconds;
      if (k >= 1) {
        this.removeScorch(i);
        continue;
      }
      // Glows for a moment, cools to a dark burn, and is gone.
      s.material.color.copy(HOT).lerp(COOL, Math.min(1, k / 0.35));
      s.material.opacity = 1 - THREE.MathUtils.smoothstep(k, 0.5, 1);
    }
  }

  /** Every line and spray on `char` goes: he has been cut up, burnt away or given back. */
  forget(char: CharacterInstance): void {
    for (let i = this.lines.length - 1; i >= 0; i--) if (this.lines[i]!.char === char) this.removeLine(i);
    this.forgetSprays(char);
  }

  clear(): void {
    while (this.lines.length) this.removeLine(this.lines.length - 1);
    while (this.sprays.length) this.stopSpray(this.sprays.length - 1);
    while (this.scorches.length) this.removeScorch(this.scorches.length - 1);
  }
}

/** A mesh kept in its bone's frame, placed where the bone is now. */
function follow(mesh: THREE.Mesh, bone: THREE.Object3D): void {
  mesh.matrix.copy(bone.matrixWorld);
  mesh.matrixWorld.copy(bone.matrixWorld);
}

/** His front (+Z of his root), level. */
function frontOf(char: CharacterInstance, out: THREE.Vector3): THREE.Vector3 {
  char.root.getWorldQuaternion(_q);
  out.set(0, 0, 1).applyQuaternion(_q);
  out.y = 0;
  if (out.lengthSq() < 1e-6) out.set(0, 0, 1);
  return out.normalize();
}

/** Where a segment's middle lies round the line, as an angle in the plane: for ordering segments along it. */
function sideOf(segs: readonly number[], i: number, n: THREE.Vector3): number {
  const o = i * 9;
  // A fixed basis in the plane.
  const ux = Math.abs(n.x) < 0.9 ? 1 : 0, uy = Math.abs(n.x) < 0.9 ? 0 : 1;
  const u = _v.set(ux, uy, 0).cross(n).normalize();
  const w = _v2.crossVectors(n, u);
  const x = (segs[o]! + segs[o + 3]!) / 2, y = (segs[o + 1]! + segs[o + 4]!) / 2, z = (segs[o + 2]! + segs[o + 5]!) / 2;
  return Math.atan2(x * w.x + y * w.y + z * w.z, x * u.x + y * u.y + z * u.z);
}

/** For each segment, the bone whose line (joint to child joint) its middle lies nearest. */
function nearestBones(char: CharacterInstance, segs: readonly number[], count: number): Int32Array {
  const info = rigInfo(char.rig);
  const ends: number[] = [];
  const owner: number[] = [];
  for (let i = 0; i < info.count; i++) {
    if (char.severed.has(char.rig.bones[i]!.region)) continue;
    char.bones[i]!.updateWorldMatrix(true, false);
    const a = new THREE.Vector3().setFromMatrixPosition(char.bones[i]!.matrixWorld);
    const kids = info.children[i]!;
    if (kids.length === 0) {
      ends.push(a.x, a.y, a.z, a.x, a.y, a.z);
      owner.push(i);
    }
    for (const k of kids) {
      const b = _v.setFromMatrixPosition(char.bones[k]!.matrixWorld);
      ends.push(a.x, a.y, a.z, b.x, b.y, b.z);
      owner.push(i);
    }
  }
  const out = new Int32Array(count);
  for (let s = 0; s < count; s++) {
    const o = s * 9;
    const px = (segs[o]! + segs[o + 3]!) / 2, py = (segs[o + 1]! + segs[o + 4]!) / 2, pz = (segs[o + 2]! + segs[o + 5]!) / 2;
    let best = Infinity;
    let pick = 0;
    for (let e = 0; e < owner.length; e++) {
      const q = e * 6;
      const ax = ends[q]!, ay = ends[q + 1]!, az = ends[q + 2]!;
      const dx = ends[q + 3]! - ax, dy = ends[q + 4]! - ay, dz = ends[q + 5]! - az;
      const l2 = dx * dx + dy * dy + dz * dz;
      const k = l2 > 1e-10 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy + (pz - az) * dz) / l2)) : 0;
      const d = (px - ax - dx * k) ** 2 + (py - ay - dy * k) ** 2 + (pz - az - dz * k) ** 2;
      if (d < best) {
        best = d;
        pick = owner[e]!;
      }
    }
    out[s] = pick;
  }
  return out;
}
