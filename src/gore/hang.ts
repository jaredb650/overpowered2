/**
 * A head cut half off (the katana's face thrust, `executions/scenes/katanaFace.ts`): it is severed as any head is, then
 * held to him by the side of the neck the blade did not reach, with one ball joint there. So both cut faces are real, the
 * wound opens as the head's weight swings it over, and it stays on him as he falls.
 *
 * Until his death makes him a ragdoll (a scene holds him on his feet for a beat after the cut) the joint is to the world at
 * the same spot. A chain that freezes takes its Rapier bodies, and the joint with them; gore freezes and wakes the pair
 * together (`index.ts`), and this makes the joint again when both are awake. Single player only: nothing is sent.
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { CharacterInstance, Ctx } from '../core/contracts';
import type { Rag } from './rag';

export const HangTuning = {
  /** Where the neck still holds, from the neck's own line: toward the side left whole and up, metres on a 1.85 m man. */
  side: 0.062,
  up: 0.065,
  /** Joined again after a sleep only if the two sides are still this near; further and the last strip has torn. */
  tear: 0.3,
  /** Seconds a head waits for his death before the world's joint is given up (a scene that never killed him). */
  patience: 4,
  /**
   * Where the head comes to rest: this far over toward the side still holding it, from how it sat when cut (radians), so it
   * lies on that shoulder with the cut gaping. Further over and it sinks out of sight inside the shoulder armour. Its own weight would swing it down inside his chest, where nothing is seen
   * of it, so it is driven there: `spring` pulls (rad/s2 per radian) and `damping` stops it (per second), one soft bounce.
   * The drive holds for `hold` seconds, then fades over `fade`; from then on it is only the joint and its weight.
   */
  rest: (66 * Math.PI) / 180,
  spring: 170,
  damping: 12,
  hold: 1.5,
  fade: 0.5,
  linearDamping: 0.4,
  /** Hanging heads at once; the oldest is let go. */
  max: 4,
} as const;

/** What a hanging head's trunk and its own piece must say of themselves (gore's `DeadBody` and `LooseLimb`). */
export interface HangBody { readonly rag: Rag | null | undefined; readonly sinking: number; readonly vapor?: number }
export interface HangLimb { readonly rag: Rag; readonly sinking: number; readonly piece: { readonly bones: readonly THREE.Object3D[] } }

export interface Tether<L extends HangLimb = HangLimb> {
  readonly char: CharacterInstance;
  readonly limb: L;
  readonly chest: number;
  readonly neck: number;
  /** The spot that still holds, in the chest bone's frame and in the neck bone's (the same point as cut). */
  readonly onChest: THREE.Vector3;
  readonly onNeck: THREE.Vector3;
  /** The line it tips over about, in the chest bone's frame. */
  readonly axis: THREE.Vector3;
  /** The head's turn as first joined, in the chest bone's frame; null until then. */
  rel: THREE.Quaternion | null;
  /** The drive's own turning, rad/s in the world (the body's is cut about by the joint's solver), and seconds it has run. */
  readonly spin: THREE.Vector3;
  driven: number;
  joint: RAPIER.ImpulseJoint | null;
  /** Extra no-contact joints suppressing head-vs-upperArm shoulder collisions when joined to a trunk. */
  readonly noContact: RAPIER.ImpulseJoint[];
  /** World anchor position when joined to `'world'` so swaying standing victims trigger re-join. */
  readonly anchorAt: THREE.Vector3;
  /** What the joint is to: the world (before his death), or his trunk. */
  to: 'world' | 'body' | null;
  /** It has been on his trunk once: from then on a gap past `tear` is a tear, not a first fit. */
  joined: boolean;
  readonly born: number;
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _chest = new THREE.Quaternion();
const _now = new THREE.Quaternion();
const _want = new THREE.Quaternion();
const _com = new THREE.Vector3();
const _v = new THREE.Vector3();
const _zero = { x: 0, y: 0, z: 0 };
const _yAxis = { x: 0, y: 1, z: 0 };

export class HangingParts<L extends HangLimb = HangLimb> {
  private readonly list: Tether<L>[] = [];

  constructor(private readonly ctx: Ctx) {}

  get count(): number {
    return this.list.length;
  }

  /** `axis`: in the chest bone's frame, the line the head tips about (a positive turn takes its crown to the held side). */
  add(
    char: CharacterInstance,
    limb: L,
    chest: number,
    neck: number,
    onChest: THREE.Vector3,
    onNeck: THREE.Vector3,
    axis: THREE.Vector3,
    trunk?: Rag | null,
  ): void {
    while (this.list.length >= HangTuning.max) this.removeAt(0);
    const t: Tether<L> = {
      char, limb, chest, neck, onChest: onChest.clone(), onNeck: onNeck.clone(), axis: axis.clone().normalize(), rel: null,
      spin: new THREE.Vector3(), driven: 0,
      joint: null, noContact: [], anchorAt: new THREE.Vector3(NaN, NaN, NaN),
      to: null, joined: false, born: this.ctx.time.elapsed,
    };
    this.list.push(t);
    if (limb.rag.active) {
      const targetTrunk = trunk?.active ? trunk : null;
      if (!this.join(t, limb.rag, targetTrunk)) {
        this.removeAt(this.list.length - 1);
      }
    }
  }

  /** Explicitly joins a hanging piece for `char` if its ragdoll is active and not yet joined to `trunk`. */
  joinIfReady(char: CharacterInstance, trunk: Rag | null): boolean {
    const t = this.list.find(o => o.char === char);
    if (!t || !t.limb.rag.active) return false;
    const targetTrunk = trunk?.active ? trunk : null;
    const want: Tether['to'] = targetTrunk ? 'body' : 'world';
    if (t.joint && t.to === want) return true;
    return this.join(t, t.limb.rag, targetTrunk);
  }

  /** The piece hanging off this body, if one is. */
  limbOn(char: CharacterInstance): L | null {
    for (const t of this.list) if (t.char === char) return t.limb;
    return null;
  }

  /** The body this piece hangs from, if it hangs. */
  charOf(limb: L): CharacterInstance | null {
    for (const t of this.list) if (t.limb === limb) return t.char;
    return null;
  }

  /** Metres between the two sides of the cut at the spot that holds; NaN when nothing hangs off `char`. */
  gap(char: CharacterInstance): number {
    for (const t of this.list) {
      if (t.char !== char) continue;
      const chest = t.char.bones[t.chest];
      const neck = t.limb.piece.bones[t.neck];
      if (!chest || !neck) return NaN;
      chest.updateWorldMatrix(true, false);
      neck.updateWorldMatrix(true, false);
      return _a.copy(t.onChest).applyMatrix4(chest.matrixWorld).distanceTo(_b.copy(t.onNeck).applyMatrix4(neck.matrixWorld));
    }
    return NaN;
  }

  /** The piece or the body is going away: let go of it. */
  drop(what: L | CharacterInstance): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const t = this.list[i]!;
      if (t.limb === what || t.char === what) this.removeAt(i);
    }
  }

  /** A chain of the pair froze: its bodies are gone and Rapier took the joint with them. */
  slept(what: L | CharacterInstance): void {
    for (const t of this.list) {
      if (t.limb === what || t.char === what) {
        t.joint = null;
        t.noContact.length = 0;
        t.to = null;
      }
    }
  }

  /** Every frame: the joint made, or moved from the world to his trunk, as the two stand. */
  update(bodyOf: (char: CharacterInstance) => HangBody | undefined, alive: (limb: L) => boolean): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const t = this.list[i]!;
      const body = bodyOf(t.char);
      if (!alive(t.limb) || t.limb.sinking >= 0 || (body && (body.sinking >= 0 || (body.vapor ?? -1) >= 0))) {
        this.removeAt(i);
        continue;
      }
      if (!body && !t.joined && this.ctx.time.elapsed - t.born > HangTuning.patience) {
        this.removeAt(i);
        continue;
      }
      const head = t.limb.rag;
      if (!head.active) { t.joint = null; t.noContact.length = 0; t.to = null; continue; }
      const trunk = body?.rag?.active ? body.rag : null;
      // He had a trunk to hang from and it sleeps: the pair sleeps together (gore freezes the head with him).
      if (!trunk && t.joined) { t.joint = null; t.noContact.length = 0; t.to = null; continue; }
      const want: Tether['to'] = trunk ? 'body' : 'world';
      let needsRejoin = !(t.joint && t.to === want);
      if (!needsRejoin && want === 'world') {
        const chest = t.char.bones[t.chest];
        if (chest) {
          chest.updateWorldMatrix(true, false);
          _a.copy(t.onChest).applyMatrix4(chest.matrixWorld);
          if (_a.distanceToSquared(t.anchorAt) > 0.03 * 0.03) needsRejoin = true;
        }
      }
      if (needsRejoin && !this.join(t, head, trunk)) {
        this.removeAt(i);
        continue;
      }
      this.loll(t, head, trunk);
    }
  }

  /**
   * The drive that lays the head over onto the side still holding it, riding the chest as he sways and falls. It sets the
   * head's turning and the matching travel of its weight about the joint, so the solver has nothing to take away.
   */
  private loll(t: Tether<L>, head: Rag, trunk: Rag | null): void {
    const chest = t.char.bones[t.chest];
    const dt = Math.min(this.ctx.time.dt, 1 / 30);
    if (!chest || dt <= 0 || !t.joint) return;
    const body = head.partFor(t.neck).body;
    t.driven += dt;
    const strength = 1 - Math.min(1, Math.max(0, (t.driven - HangTuning.hold) / HangTuning.fade));
    body.setGravityScale((1 - strength) * head.gravity, true);
    if (strength <= 0) return;

    // Read live trunk body transform when active (never 1-frame-stale `chest.matrixWorld`).
    if (trunk) {
      const chestPart = trunk.partFor(t.chest);
      if (chestPart.bone === t.chest) {
        const cp = chestPart.body.translation();
        const cr = chestPart.body.rotation();
        _chest.set(cr.x, cr.y, cr.z, cr.w);
        _a.copy(t.onChest).applyQuaternion(_chest).add(_p.set(cp.x, cp.y, cp.z));
      } else {
        chest.updateWorldMatrix(true, false);
        chest.getWorldQuaternion(_chest);
        _a.copy(t.onChest).applyMatrix4(chest.matrixWorld);
      }
    } else {
      chest.updateWorldMatrix(true, false);
      chest.getWorldQuaternion(_chest);
      _a.copy(t.onChest).applyMatrix4(chest.matrixWorld);
    }

    const r = body.rotation();
    _now.set(r.x, r.y, r.z, r.w);
    t.rel ??= _chest.clone().invert().multiply(_now);
    // Where it should be: the way it sat on him, tipped over about the line, on the chest as it is now.
    _want.copy(_chest).multiply(_q.setFromAxisAngle(t.axis, HangTuning.rest)).multiply(t.rel);
    // The turn still to make, as a rotation vector in the world.
    _want.multiply(_now.invert());
    if (_want.w < 0) _want.set(-_want.x, -_want.y, -_want.z, -_want.w);
    const s = Math.hypot(_want.x, _want.y, _want.z);
    const k = s > 1e-6 ? (2 * Math.atan2(s, _want.w)) / s : 2;
    t.spin.multiplyScalar(Math.max(0, 1 - HangTuning.damping * dt));
    const springAcc = HangTuning.spring * strength * dt;
    t.spin.x += _want.x * k * springAcc;
    t.spin.y += _want.y * k * springAcc;
    t.spin.z += _want.z * k * springAcc;
    const spinLenSq = t.spin.lengthSq();
    if (spinLenSq > 16 * 16) t.spin.multiplyScalar(16 / Math.sqrt(spinLenSq));

    // The joint's spot, and how fast the trunk is carrying it.
    const at = _a;
    _b.set(0, 0, 0);
    if (trunk) {
      const other = trunk.partFor(t.chest).body;
      const v = other.linvel();
      const w = other.angvel();
      const com = other.worldCom();
      _b.set(w.x, w.y, w.z).cross(_p.copy(at).sub(_com.set(com.x, com.y, com.z))).add(_com.set(v.x, v.y, v.z));
    }
    const c = body.worldCom();
    _p.set(c.x, c.y, c.z).sub(at);
    _v.copy(t.spin).cross(_p).add(_b);
    const blend = Math.min(0.85, strength);
    const keep = 1 - blend;
    const w = body.angvel();
    body.setAngvel({ x: w.x * keep + t.spin.x * blend, y: w.y * keep + t.spin.y * blend, z: w.z * keep + t.spin.z * blend }, true);
    const v = body.linvel();
    body.setLinvel({ x: v.x * keep + _v.x * blend, y: v.y * keep + _v.y * blend, z: v.z * keep + _v.z * blend }, true);
  }

  clear(): void {
    while (this.list.length > 0) this.removeAt(0);
  }

  /** Makes the ball joint at the spot that holds. False when the two have come apart too far to be one neck. */
  private join(t: Tether<L>, head: Rag, trunk: Rag | null): boolean {
    const { physics } = this.ctx;
    const chest = t.char.bones[t.chest];
    const neck = t.limb.piece.bones[t.neck];
    if (!chest || !neck) return false;
    this.unjoin(t);

    if (trunk) {
      const chestPart = trunk.partFor(t.chest);
      if (chestPart.bone === t.chest) {
        const cp = chestPart.body.translation();
        const cr = chestPart.body.rotation();
        _a.copy(t.onChest).applyQuaternion(_q.set(cr.x, cr.y, cr.z, cr.w)).add(_p.set(cp.x, cp.y, cp.z));
      } else {
        chest.updateWorldMatrix(true, false);
        _a.copy(t.onChest).applyMatrix4(chest.matrixWorld);
      }
    } else {
      chest.updateWorldMatrix(true, false);
      _a.copy(t.onChest).applyMatrix4(chest.matrixWorld);
    }

    const part = head.partFor(t.neck);
    if (part.bone === t.neck) {
      const np = part.body.translation();
      const nr = part.body.rotation();
      _b.copy(t.onNeck).applyQuaternion(_q.set(nr.x, nr.y, nr.z, nr.w)).add(_p.set(np.x, np.y, np.z));
    } else {
      neck.updateWorldMatrix(true, false);
      _b.copy(t.onNeck).applyMatrix4(neck.matrixWorld);
    }

    const at = _a;
    const own = _b;
    if (t.joined && at.distanceTo(own) > HangTuning.tear) return false;
    const local = (body: RAPIER.RigidBody, world: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 => {
      const p = body.translation();
      const q = body.rotation();
      return out.copy(world).sub(_p.set(p.x, p.y, p.z)).applyQuaternion(_q.set(q.x, q.y, q.z, q.w).conjugate());
    };
    const onHead = local(part.body, own, new THREE.Vector3());
    let other: RAPIER.RigidBody = physics.anchorBody;
    let onOther = at.clone();
    if (trunk) {
      other = trunk.partFor(t.chest).body;
      onOther = local(other, at, new THREE.Vector3());
    }
    const joint = physics.world.createImpulseJoint(physics.R.JointData.spherical(onHead, onOther), part.body, other, true);
    joint.setContactsEnabled(false);

    // Suppress head-vs-upperArm shoulder collisions matching `Rag.passes` when hanging off a trunk.
    if (trunk) {
      const bones = trunk.source.rig.bones;
      for (const tp of trunk.parts) {
        const def = bones[tp.bone];
        if (!def) continue;
        if (def.name.startsWith('upperArm') || (def.joint?.role === 'arm' && !tp.hinge)) {
          const free = physics.world.createImpulseJoint(
            physics.R.JointData.generic(_zero, _zero, _yAxis, 0 as RAPIER.JointAxesMask),
            part.body,
            tp.body,
            false,
          );
          free.setContactsEnabled(false);
          t.noContact.push(free);
        }
      }
      t.anchorAt.set(NaN, NaN, NaN);
    } else {
      t.anchorAt.copy(at);
    }

    part.body.setLinearDamping(HangTuning.linearDamping);
    part.body.wakeUp();
    t.joint = joint;
    t.to = trunk ? 'body' : 'world';
    if (trunk) t.joined = true;
    return true;
  }

  private unjoin(t: Tether<L>): void {
    const world = this.ctx.physics.world;
    if (t.joint) {
      // Gone already if either side's bodies went (a freeze, a removal): removing it again would be of nothing.
      try {
        if (t.joint.isValid()) world.removeImpulseJoint(t.joint, true);
      } catch { /* its body went first */ }
      t.joint = null;
    }
    for (let j = 0; j < t.noContact.length; j++) {
      const fj = t.noContact[j]!;
      try {
        if (fj.isValid()) world.removeImpulseJoint(fj, true);
      } catch { /* its body went first */ }
    }
    t.noContact.length = 0;
    t.to = null;
    if (t.limb.rag.active) {
      try {
        t.limb.rag.partFor(t.neck).body.setGravityScale(t.limb.rag.gravity, true);
      } catch { /* body already removed */ }
    }
  }

  private removeAt(i: number): void {
    this.unjoin(this.list[i]!);
    this.list.splice(i, 1);
  }
}
