/** Teammate animation over the live humanoid rig. All targets are in body space (+X left, +Z ahead). */
import * as THREE from 'three';
import { basisQuat, type Limb } from '../characters/animation/ik';
import type { MoveBody } from '../characters/animation/moveClip';
import type { Socket } from '../characters/format';
import { HumanoidBone as H } from '../characters/rig';
import type { ModId, WeaponId } from '../core/gameplay';
import { heldModel } from '../weapons/heldModel';
import type { Gesture, GestureDetails } from '../weapons/watch';
import { DOING, type Pose } from './pose';
import { RemoteLegs } from './remoteLegs';

type Held = NonNullable<ReturnType<typeof heldModel>>;
const { damp, smoothstep, lerp, clamp } = THREE.MathUtils;
const flip = new THREE.Quaternion(0, 1, 0, 0); // model -Z to body +Z
const angles = new THREE.Euler(0, 0, 0, 'YXZ'), q = new THREE.Quaternion();
const chest = new THREE.Vector3(), chestQ = new THREE.Quaternion();
const a = new THREE.Vector3(), b = new THREE.Vector3(), pole = new THREE.Vector3();
const bore = new THREE.Quaternion(), off = new THREE.Vector3();
const up = new THREE.Vector3(0, 1, 0);

class Palm {
  readonly target = new THREE.Vector3();
  readonly shoulder = new THREE.Vector3();
  private readonly rest = new THREE.Quaternion();
  private readonly length: number;
  readonly reach: number;
  recoil = 0;
  held: Held | null = null;

  constructor(readonly arm: Limb, readonly side: number, socket: Socket) {
    // Same extension as SupportGrip, with each hand's own baked palm and thumb axes.
    this.length = a.fromArray(socket.pos).length();
    basisQuat(this.rest, a, b.copy(up).applyQuaternion(q.fromArray(socket.rot))).invert();
    this.reach = (arm.l1 + arm.l2 + this.length) * 0.982;
  }

  solve(thumb: THREE.Vector3, opening = 0): void {
    const side = this.side;
    pole.set(side * (0.69 + opening), -0.92 + opening, 0.16).applyQuaternion(chestQ);
    const arm = this.arm;
    arm.solve(this.shoulder, chestQ, this.target, pole, this.length);
    a.subVectors(arm.end, arm.joint).normalize();
    // Close to the vertical (a guard), keep a stable bend plane for the thumb.
    if (Math.abs(a.dot(thumb)) > 0.975) thumb = Math.abs(a.y) < 0.9 ? up : b.set(0, 0, 1);
    arm.setHand(basisQuat(q, a, thumb).multiply(this.rest));
    if (this.held) this.held.root.position.copy(arm.end).addScaledVector(a, this.length);
  }

  clear(): void {
    this.held?.root.removeFromParent();
    this.held = null;
    this.recoil = 0;
  }
}

export class RemoteMotion {
  private readonly legs = new RemoteLegs();
  private readonly left: Palm;
  private readonly right: Palm;
  private id = '';
  private blade = false;
  private ads = 0;
  private guard = 0;
  private action: Gesture | null = null;
  private move = '';
  private clock = 0;
  private duration = 1;
  private shells = 0;
  private chain = 0;

  constructor(private readonly body: MoveBody, r: Socket, l: Socket) {
    this.right = new Palm(body.hands.find(h => h.side < 0)!.limb!, -1, r);
    this.left = new Palm(body.hands.find(h => h.side > 0)!.limb!, 1, l);
  }

  clear(): void {
    this.left.clear();
    this.right.clear();
    this.id = '';
    this.blade = false;
    this.action = null;
    this.chain = this.guard = this.ads = 0;
  }

  equip(viewmodel: unknown, id: string, mods: readonly ModId[] | undefined, two: boolean, blade: boolean): boolean {
    const held = id === 'fists' ? null : heldModel(viewmodel, id as WeaponId, mods);
    if (!held && id !== 'fists') { this.clear(); return false; }
    this.bind(id, blade, held, two ? heldModel(viewmodel, id as WeaponId, mods) : null);
    return true;
  }

  /** PvP can attach lightweight grip anchors in place of detailed guns at long range. */
  bind(id: string, blade: boolean, right: Held | null, left: Held | null): void {
    this.clear();
    this.id = id;
    this.blade = blade && id !== 'fists';
    this.right.held = right;
    this.left.held = left;
    if (right) this.body.root.add(right.root);
    if (left) this.body.root.add(left.root);
  }

  endReload(): void {
    if (this.action === 'reload') this.action = null;
  }

  muzzle(out: THREE.Vector3, left: boolean): boolean {
    const model = (left && this.left.held) || this.right.held;
    if (!model?.root.visible) return false;
    out.copy(model.muzzle).applyMatrix4(model.root.matrixWorld);
    return true;
  }

  gesture(kind: Gesture, details?: GestureDetails): void {
    if (kind === 'kick') {
      this.legs.kick(details?.move ?? 'kick');
      return;
    }
    if (kind === 'shoot') {
      (details?.left && this.left.held ? this.left : this.right).recoil = 1;
      this.action = null;
      return;
    }
    this.action = kind;
    this.clock = 0;
    this.shells = clamp(details?.shells ?? 0, 0, 32);
    const duration = details?.duration;
    this.duration = duration && Number.isFinite(duration) ? clamp(duration, 0.08, 15)
      : kind === 'reload' ? 1.4 : kind === 'swing' ? 0.24 : 0.48;
    this.move = details?.move ?? '';
    if (!this.move && kind === 'heavy') this.move = 'heavyUp';
    if (!this.move && kind === 'swing') this.move = this.id === 'fists' ? 'light1' : 'light' + (1 + this.chain++ % 3);
  }

  reset(): void {
    this.legs.reset();
    this.action = null;
    this.left.recoil = this.right.recoil = this.guard = this.ads = 0;
  }

  update(p: Pose, dt: number, down: boolean, draw = 0): void {
    const body = this.body, bones = body.bones;
    const r = this.right, l = this.left;
    const climb = p.move === 'hang' || p.move === 'pipe' || p.move === 'mantle';
    const busy = down || p.move === 'revive';
    const roll = p.move === 'roll';
    if (r.held) r.held.root.visible = !busy && !climb && !roll;
    if (l.held) l.held.root.visible = !busy && !climb && !roll;
    if (busy) { this.reset(); return; }
    this.legs.pose(body, p, dt);
    if (!this.id) return;

    const flags = p.flags ?? 0;
    this.ads = damp(this.ads, flags & DOING.ads ? 1 : 0, 18, dt);
    this.guard = damp(this.guard, flags & DOING.guard ? 1 : 0, 26, dt);
    const t = Math.min(1, (this.clock += dt) / this.duration);
    if (t >= 1) this.action = null;
    const swing = this.action === 'swing' || this.action === 'heavy';
    const u = swing ? t : 0;
    const fists = this.id === 'fists';
    const move = this.move;
    const reverse = move === 'light2' || move === 'heavyLeft';
    const side = fists ? (move === 'light1' || move === 'heavyLeft' ? 1 : -1) : (reverse ? 1 : -1);
    const turn = (smoothstep(u, 0.08, 0.4) * 0.55 - smoothstep(u, 0, 0.1) * 0.15) * (1 - smoothstep(u, 0.47, 1));
    const twist = -side * turn;
    bones[H.chest]!.quaternion.multiply(q.setFromEuler(angles.set(turn * 0.23, twist, 0)));
    bones[H.neck]!.quaternion.multiply(q.setFromEuler(angles.set(0, -twist * 0.7, 0)));
    const hips = bones[H.hips]!, spine = bones[H.spine]!, ribs = bones[H.chest]!;
    chestQ.copy(hips.quaternion).multiply(spine.quaternion);
    chest.copy(spine.position).applyQuaternion(hips.quaternion).add(hips.position);
    chest.add(a.copy(ribs.position).applyQuaternion(chestQ));
    chestQ.multiply(ribs.quaternion);
    // No clavicle bones. Let the sleeve follow the reaching shoulder, as the ally carry does.
    if (r.held?.support && !l.held) l.arm.a.position.z += 0.065;
    r.shoulder.copy(r.arm.a.position).applyQuaternion(chestQ).add(chest);
    l.shoulder.copy(l.arm.a.position).applyQuaternion(chestQ).add(chest);
    const pitch = clamp(p.pitch, -Math.PI / 2, Math.PI / 2);
    if (this.legs.rolling > 0.3) {
      // Arms round the knees, turning with the chest.
      l.target.set(0.13, -0.16, 0.34).applyQuaternion(chestQ).add(chest);
      r.target.set(-0.13, -0.1, 0.36).applyQuaternion(chestQ).add(chest);
      bore.identity();
    } else if (climb) {
      const y = p.move === 'mantle' ? 0.1 : p.move === 'pipe' ? 0.41 : 0.72;
      l.target.set(0.23, y, 0.32).add(chest);
      r.target.set(-0.23, y, 0.32).add(chest);
    } else if (fists) this.punch(side, u, pitch);
    else if (this.blade) this.cut(side, u, pitch);
    else this.gun(body.moving, t, u, pitch);

    // Follow the replicated holster and draw clock. Lower both hands before solving the support grip.
    if (draw > 0 && !climb) {
      const low = smoothstep(draw, 0, 1);
      r.target.add(a.set(-0.07, -0.29, -0.12).multiplyScalar(low));
      if (fists || this.blade || l.held) l.target.add(a.set(0.07, -0.29, -0.12).multiplyScalar(low));
      if (r.held) {
        q.setFromEuler(angles.set(low * (this.blade ? 1.27 : 0.76), 0, 0));
        bore.multiply(q);
        l.held?.root.quaternion.multiply(q);
      }
    }

    // A single rigid transform drives both contacts. Clamp the grip to each arm's reach
    // before the solve, so the front hand stays attached through a long thrust or steep look.
    if (r.held && !climb) {
      const root = r.held.root;
      root.quaternion.copy(bore).multiply(flip);
      if (r.held.support && !l.held) {
        off.copy(r.held.support).applyQuaternion(root.quaternion);
        a.copy(l.shoulder).sub(off);
        b.subVectors(r.target, r.shoulder).clampLength(0, r.reach).add(r.shoulder);
        r.target.subVectors(b, a).clampLength(0, l.reach).add(a);
        l.target.copy(r.target).add(off);
      }
      if (l.held) l.held.root.quaternion.multiply(flip);
    }
    const free = this.action === 'reload' || this.action === 'stim' || this.action === 'throw';
    if (free && !climb) this.offhand(t);
    const open = (move === 'heavyLeft' || move === 'heavyRight') ? Math.sin(Math.PI * u) : 0;
    const thumb = this.blade && !climb ? off.set(0, 0, 1).applyQuaternion(bore) : up;
    r.solve(thumb, side < 0 ? open : 0);
    l.solve(thumb, side > 0 ? open : 0);
    r.recoil *= Math.exp(-dt * 18);
    l.recoil *= Math.exp(-dt * 18);
  }

  private punch(side: number, u: number, pitch: number): void {
    const hook = this.move === 'heavyLeft' || this.move === 'heavyRight';
    const upper = this.move === 'heavyThrust', over = this.move === 'heavyOverhead';
    const drive = smoothstep(u, 0.08, 0.38), coast = smoothstep(u, 0.36, 0.58);
    const w = smoothstep(u, 0, 0.12) * (1 - smoothstep(u, 0.52, 1));
    const arc = Math.sin(Math.PI * drive);
    this.left.target.set(0.16, 0.31, 0.36);
    this.right.target.set(-0.16, 0.28, 0.29);
    const fist = side > 0 ? this.left : this.right;
    fist.target.lerp(a.set(
      side * (0.23 - 0.18 * drive + (hook ? 0.22 * arc - 0.25 * coast : 0)),
      upper ? -0.13 + drive * 0.39 + coast * 0.19 : 0.29 + (over ? 0.23 * arc - 0.15 * coast : 0.04 * drive),
      0.22 + (hook || upper ? 0.34 : 0.51) * drive - 0.05 * coast), w);
    q.setFromEuler(angles.set(-pitch * 0.65, 0, 0));
    this.left.target.applyQuaternion(q).add(chest);
    this.right.target.applyQuaternion(q).add(chest);
  }

  private cut(side: number, u: number, pitch: number): void {
    const m = this.move, guard = this.guard;
    const thrust = m.startsWith('stab') || m === 'heavyThrust' || m === 'flurry' ||
      (m === 'heavy' && (this.id === 'knife' || this.id === 'baton'));
    const chop = m === 'heavyOverhead' || m === 'heavy' || m === 'cleave' || m === 'groundSlam' || m === 'claymoreFlip';
    const rise = m === 'heavyUp' || m === 'light2';
    const w = smoothstep(u, 0, 0.1) * (1 - smoothstep(u, 0.58, 1));
    const sweep = smoothstep(u, 0.09, this.action === 'heavy' ? 0.55 : 0.44);
    const arc = 1 - 2 * sweep;
    const forward = Math.sin(sweep * Math.PI);
    const stab = m === 'flurry' ? Math.sin(u * Math.PI * 5) ** 2 : smoothstep(u, 0.08, 0.26);
    const level = m === 'stab2' ? 0.06 : m === 'stab3' ? 0.34 : 0.21;
    const tilt = chop ? 1.42 : rise ? -0.91 : m === 'light1' ? 0.76 : 0.14;
    const yaw = (m === 'spin' ? 1.94 : m === 'wave' ? 1.54 : 1.26) * side * arc;
    this.right.target.set(-0.13, 0.09 + guard * 0.22, 0.41);
    if (thrust) a.set(-0.09, level, 0.31 + 0.37 * stab);
    else a.set(chop ? -0.07 : side * 0.29 * arc, 0.17 + tilt * arc * 0.22, 0.35 + forward * 0.21);
    this.right.target.lerp(a, w).applyQuaternion(q.setFromEuler(angles.set(-pitch * 0.53, 0, 0))).add(chest);
    bore.setFromEuler(angles.set(-pitch * 0.63 - lerp(0.76 - guard * 0.53, thrust ? 0 : tilt * arc, w),
      lerp(0.16 + guard * 1.13, thrust || chop ? 0 : yaw, w), 0));
    this.left.target.set(0.24, 0.14 + guard * 0.15, 0.29).add(chest);
  }

  private gun(moving: number, t: number, u: number, pitch: number): void {
    const r = this.right, l = this.left;
    const reload = this.action === 'reload' ? smoothstep(t, 0, 0.19) * (1 - smoothstep(t, 0.78, 1)) : 0;
    const ads = this.ads * (1 - reload);
    const thrust = Math.sin(u * Math.PI);
    const dual = !!l.held;
    const distance = dual || !r.held?.support ? 0.51 : 0.37;
    const y = 0.12 + 0.16 * ads - 0.055 * moving * (1 - ads) + 0.045 * reload;
    const z = distance + 0.04 * ads - 0.065 * reload + 0.19 * thrust;
    q.setFromEuler(angles.set(-pitch, 0, 0));
    r.target.set(dual ? -0.22 : -0.105 + ads * 0.05, y - 0.2, z - 0.075 * r.recoil).applyQuaternion(q).add(chest);
    r.target.y += 0.2;
    bore.setFromEuler(angles.set(-pitch - 0.14 * r.recoil - 0.48 * reload, 0, 0));
    if (l.held) {
      l.target.set(0.22, y - 0.2, z - 0.075 * l.recoil).applyQuaternion(q).add(chest);
      l.target.y += 0.2;
      l.held.root.quaternion.setFromEuler(angles.set(-pitch - 0.14 * l.recoil - 0.48 * reload, 0, 0));
    } else l.target.set(0.28, -0.24, 0.16).add(chest);
  }

  private offhand(t: number): void {
    const w = smoothstep(t, 0.04, 0.23) * (1 - smoothstep(t, 0.76, 0.98));
    if (this.action === 'stim') a.set(0.05, 0.15, 0.21).add(chest);
    else if (this.action === 'throw') {
      const release = smoothstep(t, 0.25, 0.58);
      a.set(0.29, 0.56 - 0.29 * release, -0.13 + 0.78 * release).add(chest);
    } else {
      // Lift a magazine from the belt, seat it, then return to the grip. Tube loads repeat the lift.
      const cycle = this.shells > 1 ? (smoothstep(t, 0.12, 0.82) * this.shells) % 1 : t;
      const seat = this.shells > 1 ? Math.sin(Math.PI * cycle) ** 2 : smoothstep(t, 0.32, 0.62);
      a.set(0.29, -0.32, 0.14).add(chest);
      b.set(0.055, -0.09, 0.055).applyQuaternion(bore).add(this.right.target);
      a.lerp(b, seat);
    }
    this.left.target.lerp(a, w);
  }
}
