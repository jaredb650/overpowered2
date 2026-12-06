/**
 * Breaks a script deals to a man by hand (the bone spear execution, enemies/outpost/executions/scenes/boneSpear.ts), as
 * pieces any later scene can call. Owned by `Gore` as `gore.breaks`. Single player only: nothing here is sent.
 *
 * - `arm(char, side)`: his arm taken over while the rest of him is still animated (limpArm.ts): held by the wrist, broken
 *   in the upper arm so it sags, stretches and swings, let go to hang.
 * - `compound(char, side)`: the elbow broken open, a jagged bone end out through the skin on the end of the forearm
 *   (a mesh on the forearm bone until the body is reset), the skin torn open round it on the layer under the skin, a
 *   splinter, flecks and blood.
 * - `tunnel(char, from, dir, radius)`: a clean tunnel through his head, front to back, on the same layer bores use
 *   (`Character.boreThrough`, with a clean edge and a steep wall so there is daylight nearly as wide as the hole). What he
 *   wears on his head is knocked off and flies. Blood, brain and skull out of the far side. The head is not burst and
 *   not cut off. A head shot in play still bursts a head: only this call makes a tunnel.
 * - `thread(char, side, depth)`: his forearm stays in that tunnel and goes with his head, alive or as a ragdoll, until
 *   the head or the arm comes off or the body is reused.
 *
 * No sounds here: the scene's cues carry them.
 */
import * as THREE from 'three';
import { CG, type CharacterInstance, type Ctx, type RayHit } from '../core/contracts';
import { HumanoidBone as B } from '../characters/rig';
import { OpenDepth } from '../characters/anatomy/open';
import { rand, randomInCone } from '../core/math';
import type { BloodField } from './blood';
import { buildBoneKit } from './bonekit';
import type { ChunkField } from './chunks';
import { cookable } from './cooked';
import { LimpArm, type ArmSide } from './limpArm';
import { epochOf } from './sliced';

export const BreakTuning = {
  /** Arms taken at once; a fifth takes the oldest. */
  arms: 4,
  spike: {
    /** Metres the bone end stands out past the elbow on a 1.85 m body, and how far its root sits inside the joint. */
    length: 0.13,
    root: 0.03,
    /** The skin torn open round it: radius on a 1.85 m body. */
    torn: 0.042,
  },
  tunnel: {
    /** Radius on a 1.85 m body: 13 cm across, in a head 20 cm wide. */
    radius: 0.065,
    /** How clean its edge is (0 clean, 1 torn: a bore's is 0.6). */
    ragged: 0.22,
    /** Over 1: the wall is steep, so the hole is open nearly to its edge (`OpenBook.write`). */
    depth: 1.8,
    /** Metres from the face to the back of the skull at 1.85 m. */
    through: 0.22,
  },
  /** Things knocked off a head that are in the air or lying at once, and seconds one lies before it goes. */
  loose: 4,
  looseSeconds: 14,
} as const;

/** One thing knocked off a head: a copy of its mesh, thrown. */
class Loose {
  readonly mesh = new THREE.Mesh();
  readonly vel = new THREE.Vector3();
  readonly spin = new THREE.Vector3();
  born = -1;
  floor = 0;
  rest = false;
}

/** A forearm kept in a tunnel through his own head: the three points in the head bone's own frame. */
class Thread {
  char: CharacterInstance | null = null;
  epoch = 0;
  arm: LimpArm | null = null;
  region: 'armL' | 'armR' = 'armL';
  readonly elbow = new THREE.Vector3();
  readonly wrist = new THREE.Vector3();
  readonly via = new THREE.Vector3();
  /** The upper arm is drawn to `via` (the mouth of the hole); false, to the elbow. */
  mouth = true;
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _down = new THREE.Vector3(0, -1, 0);
const _up = new THREE.Vector3(0, 1, 0);
const _gear: THREE.Object3D[] = [];
const _hit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0 } as RayHit;

let spikeGeometry: THREE.BufferGeometry | null = null;

/**
 * The bone end: a broken shaft, hollow and spongy in the break, with a long sharp splinter beside it, built from the bone
 * kit's own pieces (bonekit.ts). Along +Y from its root at the origin, about 1 long: scaled by the spike's length.
 */
export function buildSpike(): THREE.BufferGeometry {
  if (spikeGeometry) return spikeGeometry;
  const kit = buildBoneKit();
  const parts: { g: THREE.BufferGeometry; m: THREE.Matrix4 }[] = [];
  const place = (kind: 'boneShaft' | 'boneSliver', scale: THREE.Vector3, at: THREE.Vector3, tilt: THREE.Euler) => {
    const g = kit.get(kind)!;
    parts.push({ g, m: new THREE.Matrix4().compose(at, new THREE.Quaternion().setFromEuler(tilt), scale) });
  };
  // The shaft is 3 long and 0.68 across in the kit's units; the sliver 2.8 long.
  place('boneShaft', new THREE.Vector3(0.44, 0.27, 0.44), new THREE.Vector3(0, 0.38, 0), new THREE.Euler(0, 0.4, 0));
  place('boneSliver', new THREE.Vector3(0.34, 0.3, 0.34), new THREE.Vector3(0.05, 0.58, 0.03), new THREE.Euler(0.05, 1.1, -0.1));
  place('boneSliver', new THREE.Vector3(0.24, 0.18, 0.24), new THREE.Vector3(-0.08, 0.3, -0.06), new THREE.Euler(-0.2, 3.6, 0.22));
  let verts = 0, tris = 0;
  for (const p of parts) { verts += p.g.getAttribute('position').count; tris += p.g.getIndex()!.count; }
  const pos = new Float32Array(verts * 3), nor = new Float32Array(verts * 3), col = new Float32Array(verts * 3);
  const idx = new Uint32Array(tris);
  let vo = 0, io = 0;
  const n3 = new THREE.Matrix3();
  for (const p of parts) {
    const gp = p.g.getAttribute('position'), gn = p.g.getAttribute('normal'), gc = p.g.getAttribute('color');
    n3.getNormalMatrix(p.m);
    for (let i = 0; i < gp.count; i++) {
      _a.fromBufferAttribute(gp, i).applyMatrix4(p.m);
      _b.fromBufferAttribute(gn, i).applyMatrix3(n3).normalize();
      // Wet with his blood toward the root, where it came through him.
      const wet = Math.min(1, Math.max(0, (0.34 - _a.y) / 0.3)) * 0.8;
      const o = (vo + i) * 3;
      pos[o] = _a.x; pos[o + 1] = _a.y; pos[o + 2] = _a.z;
      nor[o] = _b.x; nor[o + 1] = _b.y; nor[o + 2] = _b.z;
      col[o] = gc.getX(i) + (0.3 - gc.getX(i)) * wet;
      col[o + 1] = gc.getY(i) + (0.012 - gc.getY(i)) * wet;
      col[o + 2] = gc.getZ(i) + (0.014 - gc.getZ(i)) * wet;
    }
    const gi = p.g.getIndex()!;
    for (let i = 0; i < gi.count; i++) idx[io + i] = gi.getX(i) + vo;
    vo += gp.count;
    io += gi.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  spikeGeometry = g;
  return g;
}

export class BreakGore {
  private readonly arms: LimpArm[] = [];
  private readonly armEpoch = new Map<LimpArm, number>();
  private readonly threads: Thread[] = [];
  private readonly spikes: THREE.Mesh[] = [];
  private readonly loose: Loose[] = [];
  private spikeMaterial: THREE.Material | null = null;
  private nextArm = 0;
  private nextSpike = 0;
  private nextLoose = 0;
  /** For tests and the scene's numbers: tunnels made, bone ends put out, things knocked off heads. */
  readonly made = { tunnels: 0, spikes: 0, knocked: 0 };

  constructor(private readonly ctx: Ctx, private readonly blood: BloodField, private readonly chunks: ChunkField) {
    for (let i = 0; i < BreakTuning.arms; i++) {
      this.arms.push(new LimpArm());
      this.threads.push(new Thread());
    }
    for (let i = 0; i < BreakTuning.loose; i++) this.loose.push(new Loose());
  }

  // -------------------------------------------------------------------------------------------
  // (a) The arm
  // -------------------------------------------------------------------------------------------

  /** Takes over `side`'s arm of a man from the pose he is in. The caller poses it (`grip`, `update`) and gives it back (`drop`). */
  arm(char: CharacterInstance, side: ArmSide): LimpArm {
    for (const a of this.arms) if (a.body === char && a.side === side) return a;
    let arm = this.arms.find(a => !a.body);
    if (!arm) {
      arm = this.arms[this.nextArm]!;
      this.nextArm = (this.nextArm + 1) % this.arms.length;
      this.drop(arm);
    }
    arm.take(char, side);
    this.armEpoch.set(arm, epochOf(char));
    return arm;
  }

  /** Gives an arm back to his animation or his ragdoll, and takes it out of any tunnel. */
  drop(arm: LimpArm): void {
    for (const t of this.threads) if (t.arm === arm) { t.arm = null; t.char = null; }
    arm.release();
  }

  // -------------------------------------------------------------------------------------------
  // (b) The elbow
  // -------------------------------------------------------------------------------------------

  /**
   * Breaks `side`'s elbow open: the joint is marked broken (his ragdoll's elbow then has no limit), a jagged bone end is
   * put on the end of the forearm pointing away from the hand, the skin round it is torn open to the bone, and a
   * splinter, flecks and blood leave along `dir` (world). Returns how far the bone end stands out past the elbow, metres
   * (0 if this body cannot have one).
   */
  compound(char: CharacterInstance, side: ArmSide, dir: THREE.Vector3): number {
    const fore = side === 'L' ? B.foreArmL : B.foreArmR;
    const bone = char.bones[fore];
    if (!bone || char.severed.has(side === 'L' ? 'armL' : 'armR') || char.severed.has(side === 'L' ? 'forearmL' : 'forearmR')) return 0;
    const scale = char.rig.height / 1.85;
    const T = BreakTuning.spike;
    char.fracture(fore, 'hyper', 0);
    // The bone end, on the forearm bone: along the forearm's own line, away from the hand.
    const off = char.rig.bones[fore + 1]!.offset;
    // The mesh first: building its shape the first time uses the scratch vectors.
    const mesh = this.spike();
    const away = _a.set(-off[0], -off[1], -off[2]).normalize();
    mesh.quaternion.setFromUnitVectors(_up, away);
    mesh.position.copy(away).multiplyScalar(-T.root * scale);
    mesh.scale.setScalar((T.length + T.root) * scale);
    mesh.visible = true;
    char.attachProp(fore, mesh, true);
    this.made.spikes++;
    bone.updateWorldMatrix(true, false);
    const at = _b.setFromMatrixPosition(bone.matrixWorld);
    const out = _c.copy(away).transformDirection(bone.matrixWorld);
    // The skin it came through, torn to the bone a little past the joint.
    const mouth = _d.copy(at).addScaledVector(out, 0.025 * scale);
    char.openPatch?.(fore, mouth, T.torn * scale, OpenDepth.toBone, 0);
    const { fx } = this.ctx;
    fx.bloodHit(mouth, dir, 1.3);
    fx.bloodSpray?.(mouth, dir, 0.6);
    fx.boneFlecks?.(mouth, dir, 9);
    this.blood.spray(mouth, dir, 8, 5, 0.5, 0.1);
    this.blood.stainBelow(mouth, 0.5);
    this.blood.bleed(bone, mouth, 6, 0.3, char.root);
    randomInCone(dir, 0.6, _v).multiplyScalar(rand(2.5, 4.5));
    _v.y += rand(0.8, 1.8);
    this.chunks.spawn('boneSliver', mouth.x, mouth.y, mouth.z, _v.x, _v.y, _v.z, 0.016 * scale);
    for (let i = 0; i < 2; i++) {
      randomInCone(dir, 0.8, _v).multiplyScalar(rand(1.5, 3.5));
      _v.y += rand(0.4, 1.4);
      this.chunks.spawn('meat', mouth.x, mouth.y, mouth.z, _v.x, _v.y, _v.z, rand(0.018, 0.03) * scale);
    }
    char.setBloodiness(Math.max((char as { bloodiness?: number }).bloodiness ?? 0, 0.25));
    return T.length * scale;
  }

  private spike(): THREE.Mesh {
    if (!this.spikeMaterial) {
      const m = new THREE.MeshPhysicalMaterial({
        vertexColors: true, roughness: 0.42, metalness: 0, clearcoat: 0.4, clearcoatRoughness: 0.25, emissive: new THREE.Color(0x1c1812),
      });
      cookable(m);
      this.spikeMaterial = this.ctx.render.materials?.patch ? this.ctx.render.materials.patch(m) ?? m : m;
    }
    let mesh = this.spikes.find(s => !s.parent);
    if (!mesh && this.spikes.length < BreakTuning.arms) {
      mesh = new THREE.Mesh(buildSpike(), this.spikeMaterial);
      mesh.castShadow = true;
      this.spikes.push(mesh);
    }
    if (!mesh) {
      mesh = this.spikes[this.nextSpike]!;
      this.nextSpike = (this.nextSpike + 1) % this.spikes.length;
      mesh.removeFromParent();
    }
    return mesh;
  }

  // -------------------------------------------------------------------------------------------
  // (c) The head
  // -------------------------------------------------------------------------------------------

  /**
   * A tunnel through his head from `from` (world, on his face) along `dir` (world, of length 1), `radius` metres (the
   * tuned 6.5 cm at his height if left out). Whatever he wears on his head (his headgear, and `also`: plates the caller
   * knows are fitted there) flies off the way the blow went. Blood, brain
   * and skull leave by the far side. False, and nothing done, on a body that cannot be opened or a head already gone.
   */
  tunnel(char: CharacterInstance, from: THREE.Vector3, dir: THREE.Vector3, radius?: number, also?: readonly THREE.Object3D[]): boolean {
    const head = char.bones[B.head];
    if (!head || char.severed.has('head') || !char.boreThrough) return false;
    const scale = char.rig.height / 1.85;
    const T = BreakTuning.tunnel;
    char.root.updateMatrixWorld(true);
    this.knockOff(char, dir, also);
    const r = radius ?? T.radius * scale;
    if (!char.boreThrough(B.head, from, dir, r, 0, T.depth, T.ragged)) return false;
    this.made.tunnels++;
    const out = _a.copy(from).addScaledVector(dir, T.through * scale);
    const { fx } = this.ctx;
    // Out of the back of his skull, the way the blow went.
    fx.bloodHit(out, dir, 2);
    fx.bloodSpray?.(out, dir, 1.3);
    fx.bloodMist(out, 0.5, 'headburst');
    fx.boneFlecks?.(out, dir, 12);
    this.blood.fan(out, dir, 1.7);
    this.blood.sheetBehind(out, dir, 1.5);
    this.blood.splatterAlong(out, dir, 7, 7, 0.6);
    this.blood.spray(out, dir, 16, 7, 0.38, 0.13);
    const pieces: readonly (readonly ['cranium' | 'brain' | 'meat', number])[] = [
      ['cranium', 0.05], ['cranium', 0.036], ['brain', 0.05], ['brain', 0.036], ['meat', 0.03], ['meat', 0.024],
    ];
    for (const [kind, size] of pieces) {
      randomInCone(dir, 0.45, _v).multiplyScalar(rand(3, 6.5));
      _v.y += rand(0.3, 1.6);
      this.chunks.spawn(kind, out.x, out.y, out.z, _v.x, _v.y, _v.z, size * scale);
    }
    // And a little back at whoever did it, out of his face.
    _b.copy(dir).negate();
    fx.bloodHit(from, _b, 1.1);
    this.blood.spray(from, _b, 6, 3.5, 0.6, 0.1);
    this.blood.stainBelow(from, 0.8);
    // It runs out of both ends for a while.
    this.blood.bleed(head, out, 9, 0.22, char.root);
    this.blood.bleed(head, from, 7, 0.3, char.root);
    char.setBloodiness(Math.max((char as { bloodiness?: number }).bloodiness ?? 0, 0.5));
    return true;
  }

  /** Everything he wears on his head comes off and is thrown along `dir`: a copy flies, his own is hidden until he is reset. */
  private knockOff(char: CharacterInstance, dir: THREE.Vector3, also?: readonly THREE.Object3D[]): void {
    const head = char.bones[B.head]!;
    const c = char as { shedHeadgear?(out: THREE.Object3D[]): number };
    _gear.length = 0;
    if (c.shedHeadgear) c.shedHeadgear(_gear);
    // What the caller knows he wears there besides (an armour plate fitted on his head): hidden as a shot-off plate is.
    if (also) {
      for (const o of also) {
        if (!o.visible || o.parent !== head || _gear.includes(o)) continue;
        o.visible = false;
        _gear.push(o);
      }
    }
    const now = this.ctx.time.elapsed;
    for (const o of _gear) {
      const src = o as THREE.Mesh;
      if (!src.isMesh) continue;
      const l = this.loose[this.nextLoose]!;
      this.nextLoose = (this.nextLoose + 1) % this.loose.length;
      // Shown for the copy only: it was hidden with his own.
      src.updateWorldMatrix(true, false);
      src.matrixWorld.decompose(l.mesh.position, l.mesh.quaternion, l.mesh.scale);
      l.mesh.geometry = src.geometry;
      l.mesh.material = src.material;
      l.mesh.castShadow = true;
      l.mesh.visible = true;
      this.ctx.render.scene.add(l.mesh);
      randomInCone(dir, 0.35, l.vel).multiplyScalar(rand(4.5, 6.5));
      l.vel.y += rand(2.6, 3.8);
      l.spin.set(rand(-9, 9), rand(-5, 5), rand(-9, 9));
      l.born = now;
      l.rest = false;
      l.floor = this.ctx.physics.raycastInto(_b.copy(l.mesh.position), _down, 6, CG.World, _hit) ? _hit.point.y : l.mesh.position.y - 2;
      this.made.knocked++;
    }
    _gear.length = 0;
  }

  /**
   * His forearm stays in the tunnel through his head from here on: the elbow `depth` metres in from where the tunnel
   * starts at his face (past the back of his skull for a bone end that shows behind him), the wrist out in front, the
   * upper arm drawn into the mouth of the hole. `from` and `dir` as given to `tunnel`. It goes with his head, alive or as a
   * ragdoll, until the head or that arm comes off or the body is reused. `mouth` false: the upper arm goes to the elbow
   * where it is, inside his head, and not round to the mouth of the hole (the end of a broken upper arm shows its bone, and
   * at the mouth that bone stands in front of his face).
   */
  thread(char: CharacterInstance, arm: LimpArm, from: THREE.Vector3, dir: THREE.Vector3, depth: number, mouth = true): void {
    const head = char.bones[B.head];
    if (!head || arm.body !== char) return;
    let t = this.threads.find(x => x.arm === arm) ?? this.threads.find(x => !x.char);
    if (!t) t = this.threads[0]!;
    head.updateWorldMatrix(true, false);
    _m.copy(head.matrixWorld).invert();
    const scale = char.rig.height / 1.85;
    t.char = char;
    t.epoch = epochOf(char);
    t.arm = arm;
    t.region = arm.side === 'L' ? 'armL' : 'armR';
    t.elbow.copy(from).addScaledVector(dir, depth).applyMatrix4(_m);
    t.wrist.copy(from).addScaledVector(dir, depth - arm.foreLength).applyMatrix4(_m);
    // The mouth of the hole, on the side his shoulder is: where the broken upper arm goes in.
    const side = _c.setFromMatrixColumn(head.matrixWorld, 0).multiplyScalar(arm.side === 'L' ? 1 : -1);
    t.via.copy(from).addScaledVector(dir, 0.015 * scale).addScaledVector(side, 0.03 * scale).addScaledVector(_up, -0.03 * scale).applyMatrix4(_m);
    t.mouth = mouth;
    this.pose(t);
  }

  /** Lays a threaded arm in its hole again now: for a man still animated, whose head moves after gore's own update. */
  lay(arm: LimpArm): void {
    for (const t of this.threads) if (t.arm === arm && t.char) this.pose(t);
  }

  private pose(t: Thread): void {
    const head = t.char!.bones[B.head]!;
    head.updateWorldMatrix(true, false);
    _a.copy(t.wrist).applyMatrix4(head.matrixWorld);
    _b.copy(t.elbow).applyMatrix4(head.matrixWorld);
    _c.copy(t.via).applyMatrix4(head.matrixWorld);
    const arm = t.arm!;
    arm.shaft = true;
    arm.grip(_a, _b, t.mouth ? _c : null);
    arm.update(0);
  }

  // -------------------------------------------------------------------------------------------
  // Each frame, and letting go
  // -------------------------------------------------------------------------------------------

  /** After the bodies are posed: arms in tunnels follow their heads, what was knocked off flies, reused bodies are let go. */
  update(dt: number): void {
    for (const arm of this.arms) {
      const body = arm.body as CharacterInstance | null;
      if (body && (epochOf(body) !== this.armEpoch.get(arm) || !body.root.parent)) this.drop(arm);
    }
    for (const t of this.threads) {
      const char = t.char;
      if (!char || !t.arm) continue;
      const fore = t.region === 'armL' ? 'forearmL' : 'forearmR';
      if (epochOf(char) !== t.epoch || !char.root.parent || char.severed.has('head') || char.severed.has(t.region) || char.severed.has(fore)) {
        this.drop(t.arm);
        continue;
      }
      this.pose(t);
    }
    const now = this.ctx.time.elapsed;
    for (const l of this.loose) {
      if (l.born < 0) continue;
      if (now - l.born > BreakTuning.looseSeconds) {
        l.mesh.removeFromParent();
        l.born = -1;
        continue;
      }
      if (l.rest || dt <= 0) continue;
      const m = l.mesh;
      l.vel.y -= 19 * dt;
      m.position.addScaledVector(l.vel, dt);
      _q.setFromAxisAngle(_s.copy(l.spin).normalize(), l.spin.length() * dt);
      m.quaternion.premultiply(_q);
      const low = l.floor + 0.09 * m.scale.y;
      if (m.position.y <= low && l.vel.y < 0) {
        m.position.y = low;
        if (Math.abs(l.vel.y) < 1.4) {
          l.rest = true;
        } else {
          l.vel.y *= -0.32;
          l.vel.x *= 0.55;
          l.vel.z *= 0.55;
          l.spin.multiplyScalar(0.45);
        }
      }
    }
  }

  /** A body going back to its pool: its arm and its place in a tunnel are let go at once. */
  forget(char: CharacterInstance): void {
    for (const arm of this.arms) if (arm.body === char) this.drop(arm);
  }

  clear(): void {
    for (const arm of this.arms) this.drop(arm);
    for (const s of this.spikes) s.removeFromParent();
    for (const l of this.loose) {
      l.mesh.removeFromParent();
      l.born = -1;
    }
  }
}
