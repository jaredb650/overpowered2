/**
 * The legs of a man on his muscles, in the in-between (`DevFlags.recovery` 'between'). `Footwork` says where his weight, his
 * feet and his hips go; this gives it the animation's legs when he is knocked off balance, writes its answer into the pose
 * his body follows (`CollapseDrive.local`), and has his place in the game follow his feet (`travel`). Nothing on a drive
 * without one changes.
 */
import * as THREE from 'three';
import { HumanoidBone as H } from '../characters/rig';
import { CG, type RayHit } from '../core/contracts';
import { clamp, damp, lerp, smoothstep } from '../core/math';
import { bendArm, Brace, layPalm } from './brace';
import { Carriage } from './carriage';
import { bendLeg, Footwork, FootworkTuning, type Ground } from './footwork';
import type { CollapseDrive } from './muscles';
import type { Rag } from './rag';
import { StandTuning, type Stand } from './stand';

export const LegsTuning = {
  /** Seconds his legs take to become his own, and to be the animation's again. */
  take: 0.1,
  give: 0.3,
  /** How fast the steps learn where his real hips got to, 1/s, and the speed that says he was pushed, 1/s². */
  seen: 3,
  seenSpeed: 9,
  /** The body leans the way it is falling: radians per metre his weight is off his feet, and the most, hips and spine each. */
  lean: 0.5,
  leanMost: 0.24,
  /** Going over backward or sideways he folds at the hips to keep his weight over his feet: this much of the lean, the other way. */
  leanBack: -0.8,
  leanSide: 0.25,
  /** The furthest a shin leans forward over a flat boot, radians: past it the heel comes up, that far at most, over the toe. */
  ankle: 0.6,
  heel: 0.9,
  toe: 0.16,
  /** A foot out ahead of him comes down on its heel: the furthest the toe is up. */
  strike: 0.45,
  /** His arms go out: from this far off his feet, in metres, all the way at that far. */
  armsFrom: 0.09,
  armsFull: 0.34,
  /** How much of that the free arm does, fresh, and badly hurt, when it has a wound to mind; and concussed, how far they are out all the while. */
  free: 0.85,
  freeHurt: 0.3,
  woozy: 0.55,
  /** The arm with the gun goes in instead: the elbow by his ribs, bent this far, the gun up across him, this much of it. */
  gun: 0.8,
  gunBend: 1.5,
  /** A round in a leg: how much of it goes at once, and seconds to have it back. */
  struck: 0.6,
  struckSeconds: 0.9,
  /** And how fast he drops onto it, m/s, before his legs take him again. */
  buckle: 1.2,
  /** And toward that side. */
  tip: 0.5,
  /** A shove that sent him faster than this sends him over an edge, if he still goes this fast as he gets there, m/s. */
  thrown: 1.1,
  still: 1.5,
  /** He sees an edge this many seconds before he is on it. */
  sees: 0.35,
  /** The most a stagger adds to the push of the round that set it off, m/s. */
  over: 0.3,
  /** How long a hit's push and the stagger it sets off count as one, s. */
  hitSeconds: 0.12,
};

const LEGS = [[H.thighL, H.shinL, H.footL], [H.thighR, H.shinR, H.footR]] as const;
const WRITES = [H.hips, H.spine, H.chest, H.neck, H.head, H.upperArmL, H.foreArmL, H.handL, H.upperArmR, H.foreArmR, ...LEGS[0], ...LEGS[1]];

export class Legs implements Ground {
  readonly walk: Footwork;
  readonly carriage: Carriage;
  readonly brace: Brace;
  /** What the animation had where this wrote, for its next frame to go on from. */
  private readonly own = WRITES.map(() => new THREE.Quaternion());
  private readonly ownHips = new THREE.Vector3();
  private wrote = false;
  /** The animation's standing pose, in the root's own axes: from the middle of its feet to its hips, and its ankles' height. */
  private readonly hips = new THREE.Vector3();
  private readonly mid = new THREE.Vector3();
  private readonly flat = [new THREE.Quaternion(), new THREE.Quaternion()] as const;
  private ankle = 0;
  private known = false;
  /** Where it asked his owner to go this frame. */
  private readonly ask = new THREE.Vector3();
  private asked = false;
  /** What rounds have given his whole body just now, m/s. */
  private hitX = 0;
  private hitZ = 0;
  private pushX = 0;
  private pushZ = 0;
  private goX = 0;
  private goZ = 0;
  private arms = 0;
  /** Where the free arm has got to in its paddling, radians. */
  private reachClock = 0;
  private readonly hurt = [0, 0];
  /** How tall he stands, in leg lengths, and how far up on its ball each boot was when it last stood. */
  private tall = 0;
  private readonly heel = [0, 0];

  constructor(private readonly drive: CollapseDrive, private readonly rag: Rag, private readonly stand: Stand, seed: number, private readonly scale: number) {
    this.walk = new Footwork(seed, scale);
    this.carriage = new Carriage(seed);
    this.brace = new Brace(rag.physics, seed, scale);
    const bind = rag.info.bind;
    for (let i = 0; i < 2; i++) this.flat[i]!.identity();
    this.ankle = 0.11 * scale;
    this.mid.set(0, 0, 0);
    for (let i = 0; i < 2; i++) {
      const f = this.walk.feet[i]!;
      f.homeX = bind[LEGS[i]![0] * 3]! * 1.35;
      f.homeZ = (i === 0 ? 0.1 : -0.1) * scale;
    }
  }

  /** How much of his legs is his own, 0..1. */
  get on(): number {
    return this.walk.on;
  }

  /** They carry him, and only they can let him down. */
  get carrying(): boolean {
    return this.walk.active;
  }

  /** A hit gives his whole body `dx`, `dz` m/s. */
  hit(dx: number, dz: number): void {
    this.hitX += dx;
    this.hitZ += dz;
    this.walk.shove(dx, dz);
    this.carriage.hit(this.stand.between?.condition.hurt ?? 0);
    this.brace.hit();
  }

  /** A round struck one of his legs. */
  struck(bone: number, dv: number): void {
    const t = LegsTuning;
    for (let i = 0; i < 2; i++) {
      if (!LEGS[i]!.includes(bone as never)) continue;
      this.hurt[i] = Math.max(this.hurt[i]!, clamp(t.struck + dv * 0.4, 0, 0.9));
      this.walk.buckle(t.buckle * this.hurt[i]!);
      // What stood on that side comes down on it.
      const side = (i === 0 ? t.tip : -t.tip) * this.hurt[i]!;
      this.walk.shove(Math.cos(this.walk.yaw) * side, -Math.sin(this.walk.yaw) * side);
    }
  }

  /**
   * His owner is about to move him by `step`: `pushed` of it, in m/s, is a stagger or a shove, the rest is where he wants to
   * go. While the legs are his own he goes where they take him. `edge`: a floor that far down there that he would drop.
   */
  travel(dt: number, pushedX: number, pushedZ: number, step: THREE.Vector3, edge?: (x: number, y: number, z: number) => boolean): boolean {
    const t = FootworkTuning;
    if (dt <= 0) return false;
    this.goX = step.x / dt - pushedX;
    this.goZ = step.z / dt - pushedZ;
    // A stagger grew: that much is a shove he has to catch.
    const dx = pushedX - this.pushX;
    const dz = pushedZ - this.pushZ;
    if (Math.hypot(pushedX, pushedZ) > Math.hypot(this.pushX, this.pushZ) + t.towFrom) {
      // The round that staggered him has pushed his body already: the stagger is only what it is over that, and little.
      const d = Math.hypot(dx, dz);
      const got = Math.max(0, (dx * this.hitX + dz * this.hitZ) / d);
      const more = Math.min(Math.max(0, d * t.tow - got), got > 0.05 ? LegsTuning.over : Infinity);
      this.walk.shove((dx / d) * more, (dz / d) * more);
    }
    const k = Math.exp(-dt / LegsTuning.hitSeconds);
    this.hitX *= k;
    this.hitZ *= k;
    this.pushX = pushedX;
    this.pushZ = pushedZ;
    const w = this.walk;
    if (!w.active) {
      if (w.shoved < t.from) return false;
      // They take over this frame: the push is theirs already.
      step.x = this.goX * dt;
      step.z = this.goZ * dt;
      return true;
    }
    _v.copy(this.mid).applyQuaternion(this.drive.facing);
    this.ask.set(w.x + w.vx * dt - _v.x, 0, w.z + w.vz * dt - _v.z);
    const { x, y, z } = this.drive.leadAt;
    const thrown = w.hurled > LegsTuning.thrown && Math.hypot(w.vx, w.vz) > LegsTuning.still;
    const ahead = thrown ? 0 : LegsTuning.sees;
    const nx = this.ask.x + w.vx * ahead;
    const nz = this.ask.z + w.vz * ahead;
    // The nav's edge is up to a cell off the real one: where it has him over it already, the floor itself says.
    if (edge && (edge(x, y, z) ? Number.isNaN(this.floor(nx, y, nz)) && !Number.isNaN(this.floor(x, y, z)) : edge(nx, y, nz))) {
      // An edge. Thrown over it, his body goes; staggering, he stops himself short of it.
      if (thrown) w.lost = 'momentum';
      else {
        w.x += x - this.ask.x;
        w.z += z - this.ask.z;
        w.vx *= -0.3;
        w.vz *= -0.3;
      }
      this.ask.set(x, 0, z);
    }
    step.x = this.ask.x - this.drive.leadAt.x;
    step.z = this.ask.z - this.drive.leadAt.z;
    this.asked = true;
    return true;
  }

  /** The bones back as the animation left them, before it goes on from there. */
  restore(): void {
    if (!this.wrote) return;
    this.wrote = false;
    const { local, hipsLocal } = this.drive;
    for (let i = 0; i < WRITES.length; i++) local[WRITES[i]!]!.copy(this.own[i]!);
    hipsLocal.copy(this.ownHips);
  }

  /** Once a frame, on the pose the animation has just written. */
  pose(dt: number): void {
    const { drive, stand, walk, rag } = this;
    const between = stand.between;
    const anim = drive.anim as { prone?: boolean; low?: boolean };
    const able = between !== null && drive.stand === stand && !anim.prone && !anim.low && !drive.teleported;
    const owner = Math.hypot(this.goX, this.goZ);
    const gait = between?.temper.gait;
    walk.yaw = 2 * Math.atan2(drive.facing.y, drive.facing.w);
    this.readHome(!walk.active && walk.on <= 0 && owner < 0.15 && !stand.reeling && !anim.low && drive.drift.lengthSq() < 0.04);
    this.readLegs(dt);

    if (!able || !gait) {
      walk.release();
    } else if (!walk.active) {
      const moving = owner > 0.5;
      const knocked = walk.shoved > (moving ? FootworkTuning.fromMoving : FootworkTuning.from) || stand.budget < 0.3 || walk.buckling;
      if (knocked || (gait.roll > 0.2 && owner < 2.5) || (!moving && this.known && gait.search > 0)) this.takeLegs();
      else walk.settleShove(dt);
    } else if (walk.caught && gait.roll <= 0.2 && stand.budget >= 0.3 && (owner > 0.4 ? !stand.reeling : walk.still && gait.search <= 0)) {
      walk.release();
    }
    walk.on = clamp(walk.on + (walk.active ? dt / LegsTuning.take : -dt / LegsTuning.give));
    if (!walk.active || !able) this.letGo(dt);
    this.keep();
    if (able) this.carry(dt);
    if (walk.on <= 0) {
      this.asked = false;
      return;
    }

    _mid.copy(this.mid).applyQuaternion(drive.facing);
    const atX = drive.ghost.x + _mid.x;
    const atZ = drive.ghost.z + _mid.z;
    if (walk.active && gait) {
      this.follow(dt, atX, atZ);
      const pace = Math.min(1, (FootworkTuning.walk * (1 - gait.late)) / Math.max(owner, 1e-3));
      const go = owner < 0.15 ? 0 : pace;
      walk.wantX = damp(walk.wantX, this.goX * go, 4, dt);
      walk.wantZ = damp(walk.wantZ, this.goZ * go, 4, dt);
      const { upper, lower } = this.lengths();
      this.tall = this.tall > 0 ? damp(this.tall, gait.tall, 4, dt) : gait.tall;
      this.steady(dt, owner);
      walk.update(dt, gait, stand.budget, this, drive.ghost.y, (upper + lower) * 0.995, (upper + lower) * this.tall);
      if (stand.told) walk.lost = null;
    } else {
      // Handed back: he goes with his owner again, his feet let go of the floor one after the other as the animation has them.
      walk.x = atX;
      walk.z = atZ;
      walk.vx = drive.drift.x;
      walk.vz = drive.drift.z;
    }
    this.asked = false;
    this.write(dt, rag);
  }

  /** A wall, a corner or cover near him: a hand out to it, his shoulder or his back on it (`brace.ts`). */
  private steady(dt: number, owner: number): void {
    const { brace, walk, rag, drive } = this;
    const upper = rag.partFor(H.upperArmL);
    const fore = rag.partFor(H.foreArmL);
    const whole = upper.bone === H.upperArmL && fore.bone === H.foreArmL && !upper.muscle!.broken && !fore.muscle!.broken && rag.mask[H.handL];
    const arm = whole && drive.anim.freeHand !== false ? Math.min(upper.muscle!.strength, fore.muscle!.strength) : 0;
    const bind = rag.info.bind;
    const long = offset(bind, H.foreArmL, H.upperArmL, _o).length() + offset(bind, H.handL, H.foreArmL, _o).length();
    brace.update(dt, walk.x, drive.ghost.y, walk.z, walk.vx, walk.vz, walk.yaw, Math.hypot(walk.offX, walk.offZ), owner > 0.35, this.stand.between!.condition, arm, upper.p, long);
    walk.prop = brace.kind ? brace.prop : null;
    walk.resting = brace.resting && brace.on > 0.5;
    walk.seekX = brace.goX;
    walk.seekZ = brace.goZ;
  }

  private letGo(dt: number): void {
    this.brace.clear(dt);
    this.walk.prop = null;
    this.walk.resting = false;
    this.walk.seekX = this.walk.seekZ = 0;
  }

  /** What his body and his owner did with the last frame's answer. */
  private follow(dt: number, atX: number, atZ: number): void {
    const { drive, walk, rag } = this;
    if (this.asked) {
      // A wall, a rail, a man in the way: he goes no further that way either. Thrown at an open edge, he does.
      const bx = drive.ghost.x - this.ask.x;
      const bz = drive.ghost.z - this.ask.z;
      const b = Math.hypot(bx, bz);
      if (b > 0.002) {
        const into = -(walk.vx * bx + walk.vz * bz) / b;
        const open = walk.hurled > LegsTuning.thrown && this.way(walk.x, walk.z, walk.x - (bx / b) * 0.7, walk.z - (bz / b) * 0.7, drive.ghost.y + 0.25) >= 1;
        if (!open) {
          walk.x += bx;
          walk.z += bz;
          if (into > 0) {
            walk.vx += (bx / b) * into;
            walk.vz += (bz / b) * into;
          }
        }
      }
    } else {
      // Nobody asked his legs (a co-op guest's copy, a man his owner moves some other way): they keep under his place.
      const k = 1 - Math.exp(-10 * dt);
      walk.x += (atX - walk.x) * k;
      walk.z += (atZ - walk.z) * k;
      walk.vx += (drive.drift.x - walk.vx) * k;
      walk.vz += (drive.drift.z - walk.vz) * k;
    }
    // Whatever else pushed his real body (a wall at his back, a blast) moves his weight.
    if (!drive.pinned) return;
    const at = rag.parts[0]!.p;
    const dx = clamp(at.x - drive.hipsAt.x, -0.4, 0.4);
    const dz = clamp(at.z - drive.hipsAt.z, -0.4, 0.4);
    const t = LegsTuning;
    walk.x += dx * t.seen * dt;
    walk.z += dz * t.seen * dt;
    walk.vx += dx * t.seenSpeed * dt;
    walk.vz += dz * t.seenSpeed * dt;
  }

  /** From the feet and the hips as they are now, wherever the animation had got to. */
  private takeLegs(): void {
    const { drive, walk } = this;
    const gait = this.stand.between!.temper.gait;
    let lifted = -1;
    // Still on their way back to the animation, they go on from where they were.
    const own = smoothstep(0, 1, walk.on);
    for (let i = 0; i < 2; i++) {
      const f = walk.feet[i]!;
      this.ankleOf(i, _v, _q);
      _v.applyQuaternion(drive.facing).add(drive.ghost);
      f.x = lerp(_v.x, f.x, own);
      f.z = lerp(_v.z, f.z, own);
      const y = this.floor(f.x, drive.ghost.y, f.z);
      f.y = Number.isNaN(y) ? drive.ghost.y : y;
      const turn = turnOf(_q.multiply(_q2.copy(this.flat[i]!).conjugate()));
      f.yaw = walk.yaw + lerp(turn, Math.atan2(Math.sin(f.yaw - walk.yaw), Math.cos(f.yaw - walk.yaw)), own);
      if (_v.y - drive.ghost.y > this.ankle + 0.05 * this.scale && lifted < 0) lifted = i;
    }
    _v.copy(this.hips).applyQuaternion(drive.facing);
    // The hips the pose was going to have, and the walk they were on.
    _hip.copy(drive.hipsLocal).applyQuaternion(drive.facing).add(drive.ghost);
    // His own walk, without what the hit has already done to his place: that is in the shove. A guest's copy knows only its place.
    const told = this.stand.told;
    walk.take(_hip.x - _v.x, _hip.z - _v.z, told ? drive.drift.x : this.goX, told ? drive.drift.z : this.goZ, lifted, gait);
  }

  /** The animation's own ankle, in the root's axes, and its foot's turn there. */
  private ankleOf(i: number, at: THREE.Vector3, turn: THREE.Quaternion): void {
    const { local, hipsLocal } = this.drive;
    const bind = this.rag.info.bind;
    at.copy(hipsLocal);
    turn.copy(local[H.hips]!);
    let up: number = H.hips;
    for (const b of LEGS[i]!) {
      at.add(offset(bind, b, up, _o).applyQuaternion(turn));
      turn.multiply(local[b]!);
      up = b;
    }
  }

  /** How the animation stands when nothing is going on, eased, so a sway does not move where the feet belong. */
  private readHome(calm: boolean): void {
    if (!calm) return;
    const k = this.known ? 0.1 : 1;
    this.known = true;
    this.ankleOf(0, _v, _q);
    this.ankleOf(1, _hip, _q2);
    this.ankle = lerp(this.ankle, Math.min(_v.y, _hip.y), k);
    _mid.addVectors(_v, _hip).multiplyScalar(0.5).setY(0);
    this.mid.lerp(_mid, k);
    this.flat[0]!.slerp(_q, k);
    this.flat[1]!.slerp(_q2, k);
    for (let i = 0; i < 2; i++) {
      const f = this.walk.feet[i]!;
      const at = i === 0 ? _v : _hip;
      f.homeX = lerp(f.homeX, at.x - _mid.x, k);
      f.homeZ = lerp(f.homeZ, at.z - _mid.z, k);
    }
    _o.copy(this.drive.hipsLocal).sub(_mid).setY(0);
    this.hips.lerp(_o, k);
  }

  /** How good each leg is: its wounds, and a round that just went in. */
  private readLegs(dt: number): void {
    for (let i = 0; i < 2; i++) {
      let leg = 1;
      for (const part of this.rag.parts) {
        const m = part.muscle;
        if (m?.role === 'leg' && m.limb === (i === 0 ? 'legL' : 'legR')) leg = Math.min(leg, m.strength);
      }
      this.hurt[i] = Math.max(0, this.hurt[i]! - dt / LegsTuning.struckSeconds);
      this.walk.feet[i]!.leg = clamp(leg * (1 - this.hurt[i]!));
    }
  }

  private lengths(): { upper: number; lower: number } {
    const bind = this.rag.info.bind;
    _len.upper = offset(bind, H.shinL, H.thighL, _o).length();
    _len.lower = offset(bind, H.footL, H.shinL, _o).length();
    return _len;
  }

  /** What the animation wrote, for `restore`. */
  private keep(): void {
    const { local, hipsLocal } = this.drive;
    for (let i = 0; i < WRITES.length; i++) this.own[i]!.copy(local[WRITES[i]!]!);
    this.ownHips.copy(hipsLocal);
    this.wrote = true;
  }

  /** His trunk and his head, over whatever his animation has them do (`carriage.ts`). His hips and legs are not in it. */
  private carry(dt: number): void {
    const { local } = this.drive;
    const { condition } = this.stand.between!;
    const c = this.carriage;
    _hipsQ.copy(local[H.hips]!);
    _q3.copy(_hipsQ).multiply(local[H.spine]!).multiply(local[H.chest]!);
    _o.copy(UP).applyQuaternion(_q3);
    c.update(dt, condition, Math.atan2(_o.z, _o.y), this.stand.budget);
    // Half at the waist, half at the ribs, then the neck and the head: each turned about his own axes, on what is under it.
    _q3.copy(_hipsQ);
    this.turn(H.spine, c.pitch / 2, c.roll / 2);
    this.turn(H.chest, c.pitch / 2, c.roll / 2);
    this.turn(H.neck, c.headPitch / 2, c.headRoll / 2);
    this.turn(H.head, c.headPitch / 2, c.headRoll / 2);
  }

  /** Turns a bone in the root's axes. `_q3` holds the turn of the one it hangs from, and is left holding its own. */
  private turn(bone: number, pitch: number, roll: number): void {
    const at = this.drive.local[bone]!;
    _tilt.setFromAxisAngle(X, pitch).multiply(_q.setFromAxisAngle(Z, -roll));
    _q.copy(_q3).conjugate().multiply(_tilt).multiply(_q3);
    at.premultiply(_q);
    _q3.multiply(at);
  }

  private write(dt: number, rag: Rag): void {
    const { drive, walk } = this;
    const { local, bones, hipsLocal, facing, ghost } = drive;
    const bind = rag.info.bind;
    const w = smoothstep(0, 1, walk.on);

    // Which way his weight is going, in his own axes.
    _off.set(walk.offX, 0, walk.offZ).applyQuaternion(_q.copy(facing).conjugate());
    this.leanX = damp(this.leanX, _off.x, 9, dt);
    this.leanZ = damp(this.leanZ, _off.z, 9, dt);
    const off = Math.hypot(this.leanX, this.leanZ);
    const lean = Math.min(off * LegsTuning.lean, LegsTuning.leanMost) * w;
    if (off > 1e-4) {
      const z = (this.leanZ / off) * (this.leanZ < 0 ? LegsTuning.leanBack : 1);
      const x = (this.leanX / off) * LegsTuning.leanSide;
      const much = Math.hypot(z, x);
      _tilt.setFromAxisAngle(_o.set(z, 0, -x).multiplyScalar(1 / Math.max(much, 1e-4)), lean * much);
      // The spine as much again, on the hips as they were.
      _q.copy(local[H.hips]!).conjugate().multiply(_tilt).multiply(local[H.hips]!);
      local[H.spine]!.premultiply(_q);
      local[H.hips]!.premultiply(_tilt);
    }
    this.over = damp(this.over, this.brace.kind ? this.brace.tilt(this.hunch()) * w : 0, 7, dt);
    const over = this.over;
    if (this.brace.kind) this.toward.set(-this.brace.prop.nx, 0, -this.brace.prop.nz);
    if (over > 1e-3) {
      // Onto the wall with his trunk, the way it is from him.
      _o.copy(this.toward).applyQuaternion(_q.copy(facing).conjugate());
      _q3.copy(local[H.hips]!);
      this.turn(H.spine, _o.z * over * 0.5, _o.x * over * 0.5);
      this.turn(H.chest, _o.z * over * 0.5, _o.x * over * 0.5);
      _q3.multiply(local[H.neck]!);
      // His head stays where it was, and hangs if it hung.
      this.turn(H.head, -_o.z * over * 0.6, -_o.x * over * 0.5);
    }
    this.fling(dt, off, w);

    _v.copy(this.hips).applyQuaternion(facing);
    const { prop } = this.brace;
    this.press = damp(this.press, this.brace.kind ? this.brace.press(walk.x * prop.nx + walk.z * prop.nz - prop.c) : 0, 8, dt);
    _v.x += this.toward.x * this.press;
    _v.z += this.toward.z * this.press;
    _hip.set(walk.x + _v.x - ghost.x, 0, walk.z + _v.z - ghost.z).applyQuaternion(_q.copy(facing).conjugate());
    hipsLocal.x = lerp(hipsLocal.x, _hip.x, w);
    hipsLocal.z = lerp(hipsLocal.z, _hip.z, w);
    const { upper, lower } = this.lengths();
    const stood = FootworkTuning.sole * this.scale + (upper + lower) * this.tall + bind[1]! - bind[H.thighL * 3 + 1]!;
    hipsLocal.y = lerp(hipsLocal.y, stood - walk.drop - walk.sink, w);

    _hipsQ.copy(facing).multiply(local[H.hips]!);
    _hipsAt.copy(hipsLocal).applyQuaternion(facing).add(ghost);
    this.plant(w, (bone, q, k) => local[bone]!.slerp(q, k));
    if (this.brace.grab > 0) {
      _hipsQ.copy(facing).multiply(local[H.hips]!);
      _chestAt.copy(hipsLocal).applyQuaternion(facing).add(ghost);
      _chestQ.copy(_hipsQ);
      _chestAt.add(offset(bind, H.spine, H.hips, _o).applyQuaternion(_chestQ));
      _chestQ.multiply(local[H.spine]!);
      _chestAt.add(offset(bind, H.chest, H.spine, _o).applyQuaternion(_chestQ));
      _chestQ.multiply(local[H.chest]!);
      this.reachOut(w, (bone, q, k) => local[bone]!.slerp(q, k));
      bones[H.handL]!.quaternion.copy(local[H.handL]!);
    }
    // No part of the ragdoll is a foot: the bone keeps what it is given here.
    for (let i = 0; i < 2; i++) bones[LEGS[i]![2]]!.quaternion.copy(local[LEGS[i]![2]]!);
  }

  /**
   * On the body as physics left it, before it is drawn: its real hips sway off the pose, and a leg hung from them would drag
   * its boot along and push it through the floor. The knees take that up; a boot stays where it was put down.
   */
  draw(): void {
    if (!this.wrote || this.walk.on <= 0) return;
    const { bones } = this.drive;
    bones[H.hips]!.matrixWorld.decompose(_hipsAt, _hipsQ, _to);
    this.plant(smoothstep(0, 1, this.walk.on), (bone, q, k) => bones[bone]!.quaternion.slerp(q, k));
    bones[H.thighL]!.updateMatrixWorld(true);
    bones[H.thighR]!.updateMatrixWorld(true);
    if (this.brace.grab <= 0) return;
    // And his hand is on the wall where he put it, wherever the ragdoll's shoulder has got to.
    bones[H.chest]!.matrixWorld.decompose(_chestAt, _chestQ, _to);
    this.reachOut(smoothstep(0, 1, this.walk.on), (bone, q, k) => bones[bone]!.quaternion.slerp(q, k));
    bones[H.upperArmL]!.updateMatrixWorld(true);
  }

  /** The free arm from the chest at `_chestAt`, `_chestQ` to its hold: gives each bone's turn on the one above. */
  private reachOut(w: number, give: (bone: number, q: THREE.Quaternion, w: number) => void): void {
    const { brace } = this;
    const bind = this.rag.info.bind;
    const s = this.scale;
    const k = w * smoothstep(0, 1, brace.grab);
    const n = brace.normal;
    // Fingers up a wall ahead or beside him, down one at his back, and over the top of cover.
    if (n.y > 0.5) _fingers.set(-brace.prop.nx, 0, -brace.prop.nz);
    else if (brace.kind === 'back') _fingers.set(n.z * 0.75, -0.66, -n.x * 0.75);
    else _fingers.set(0, 1, 0);
    // The wrist: off the face by a palm's thickness, and the length of a palm behind the fingers.
    _to.copy(brace.palm).addScaledVector(n, 0.035 * s).addScaledVector(_fingers, -0.07 * s);
    _qInv.copy(_chestQ).conjugate();
    // The animation shrugs his shoulder: from where the joint is, not from where it rests.
    _to.sub(_v.copy(this.drive.bones[H.upperArmL]!.position).applyQuaternion(_chestQ).add(_chestAt)).applyQuaternion(_qInv);
    // Elbow down and out, and back.
    _pole.set(0.7, -0.75, -0.35);
    bendArm(offset(bind, H.foreArmL, H.upperArmL, _v), offset(bind, H.handL, H.foreArmL, _hip), _to, _pole, _thigh, _shin);
    give(H.upperArmL, _thigh, k);
    give(H.foreArmL, _shin, k);
    _q2.copy(_chestQ).multiply(_thigh).multiply(_shin).conjugate();
    layPalm(_q3, _hip, 1, _fingers, _v.copy(n).negate());
    give(H.handL, _q2.multiply(_q3), k);
  }

  /** Both legs from the hips in `_hipsAt` and `_hipsQ` to their boots: gives each bone's turn on the one above. */
  private plant(w: number, give: (bone: number, q: THREE.Quaternion, w: number) => void): void {
    const { walk } = this;
    const bind = this.rag.info.bind;
    const { upper, lower } = this.lengths();
    const t = FootworkTuning;
    const sole = t.sole * this.scale;
    for (let i = 0; i < 2; i++) {
      const f = walk.feet[i]!;
      const [thigh, shin, foot] = LEGS[i]!;
      _v.copy(offset(bind, thigh, H.hips, _o)).applyQuaternion(_hipsQ).add(_hipsAt);
      const yaw = f.yaw + turnOf(this.flat[i]!);
      const fx = Math.sin(yaw);
      const fz = Math.cos(yaw);
      // The knee points between where his hips and his foot do, a little out.
      const turn = walk.yaw + Math.atan2(Math.sin(f.yaw - walk.yaw), Math.cos(f.yaw - walk.yaw)) * 0.5 + (i === 0 ? 0.12 : -0.12);
      _pole.set(Math.sin(turn), 0, Math.cos(turn));
      // The boot tipped over its toe, or under nothing over its heel: how far the leg then falls short of it.
      const tip = (pitch: number): number => {
        const arm = (pitch >= 0 ? LegsTuning.toe : -t.heel) * this.scale;
        const along = arm + sole * Math.sin(pitch) - arm * Math.cos(pitch);
        _to.set(f.x + fx * along, f.y + f.up + sole * Math.cos(pitch) + arm * Math.sin(pitch), f.z + fz * along);
        return bendLeg(_v, _to, _pole, upper, lower, _thigh, _shin);
      };
      // As far as the leg needs to reach the floor: up on the toe of a foot behind him, on the heel of one ahead.
      let need = 0;
      if (tip(0) > 0) {
        need = (_v.x - f.x) * fx + (_v.z - f.z) * fz > 0 ? LegsTuning.heel : -LegsTuning.strike;
        let low = 0;
        for (let n = 0; n < 6; n++) {
          const mid = (low + need) / 2;
          if (tip(mid) > 0) low = mid;
          else need = mid;
        }
      }
      const u = f.air ? clamp(f.t / f.T) : 1;
      const from = f.air ? lerp(this.heel[i]!, f.dip, smoothstep(0, 0.45, u)) + need * smoothstep(0.7, 1, u) : need;
      let pitch = from;
      // And its heel is up as far as the shin leans more than an ankle does.
      for (let n = 0; n < 4; n++) {
        tip(pitch);
        _o.set(0, 1, 0).applyQuaternion(_shin);
        const lean = Math.atan2(_o.x * fx + _o.z * fz, _o.y);
        pitch = lerp(pitch, Math.max(from, Math.min(lean - LegsTuning.ankle, LegsTuning.heel)), 0.7);
      }
      tip(pitch);
      if (!f.air) this.heel[i] = pitch;
      give(thigh, _q.copy(_hipsQ).conjugate().multiply(_thigh), w);
      give(shin, _q.copy(_thigh).conjugate().multiply(_shin), w);
      _q2.setFromAxisAngle(UP, yaw).multiply(_q3.setFromAxisAngle(X, pitch));
      give(foot, _q.copy(_shin).conjugate().multiply(_q2), w);
    }
  }

  /** How far his trunk is over onto a wall, and which way that is. */
  private over = 0;
  /** And how far his hips have gone over to it, metres. */
  private press = 0;
  private readonly toward = new THREE.Vector3(0, 0, 1);

  /** How far forward his trunk is bent as the pose has it, radians. */
  private hunch(): number {
    const { local } = this.drive;
    _o.copy(UP).applyQuaternion(_q3.copy(local[H.hips]!).multiply(local[H.spine]!).multiply(local[H.chest]!));
    return Math.atan2(_o.z, _o.y);
  }

  private leanX = 0;
  private leanZ = 0;

  /** His arms go out, and against the way he is falling. */
  private fling(dt: number, off: number, w: number): void {
    const t = LegsTuning;
    const { hurt = 0, woozy = 0 } = this.stand.between?.condition ?? {};
    let want = Math.max(smoothstep(t.armsFrom * this.scale, t.armsFull * this.scale, off), t.woozy * woozy);
    // Leaning on something he lets them hang.
    if (this.brace.resting) want *= 1 - 0.85 * this.brace.on;
    this.arms = damp(this.arms, want, want > this.arms ? lerp(3.5, 11, smoothstep(0.05, 0.25, off)) : 2.6, dt);
    // Quicker the further gone his balance is.
    this.reachClock += dt * lerp(1.4, 6.5, smoothstep(0, t.armsFull * this.scale, off));
    const reach = this.drive.handSupport?.phase;
    if (this.arms < 0.01 || reach === 'reach' || reach === 'hold') return;
    const { local } = this.drive;
    const bind = this.rag.info.bind;
    const d = Math.max(off, 1e-4);
    const lx = this.leanX / d;
    const lz = this.leanZ / d;
    _q.copy(local[H.hips]!).multiply(local[H.spine]!).multiply(local[H.chest]!).conjugate();
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? 1 : -1;
      const upper = i === 0 ? H.upperArmL : H.upperArmR;
      const fore = i === 0 ? H.foreArmL : H.foreArmR;
      const part = this.rag.partFor(upper);
      const whole = this.arms * w * (part.bone === upper ? part.muscle!.strength : 0);
      const gun = i === 1 && this.armed;
      const k = whole * (gun ? t.gun : lerp(t.free, t.freeHurt, hurt));
      if (k < 0.01) continue;
      // Up and out on the far side, lower and wider on the side he goes to. A gun is kept in, whatever the other arm does.
      if (gun) _o.set(side * 0.32, -0.9, 0.12 - lz * 0.12);
      else {
        // It paddles for his balance and never points: up and down, in and out, the elbow with it.
        const at = this.reachClock;
        _o.set(side * 0.8 - lx * 0.3, 0.3 * this.arms - 0.3 * side * lx - 0.55 * (1 - want) + 0.4 * Math.sin(at), 0.3 - lz * 0.5 + 0.4 * Math.sin(at * 0.73 + 1));
      }
      _o.normalize().applyQuaternion(_q);
      _q2.setFromUnitVectors(offset(bind, fore, upper, _v).normalize(), _o);
      local[upper]!.slerp(_q2, k);
      local[fore]!.slerp(_q2.setFromAxisAngle(X, gun ? -t.gunBend : -0.85 - 0.45 * Math.sin(this.reachClock * 0.87 + 2)), k * (gun ? 1 : 0.95));
    }
  }

  private get armed(): boolean {
    return !!(this.rag.source as { muzzle?: unknown }).muzzle;
  }

  /** How much his arms are his own to throw about, 0..1: they are not loose then. */
  get flung(): number {
    return Math.max(this.arms, this.brace.grab) * this.walk.on;
  }

  floor(x: number, y: number, z: number): number {
    const step = StandTuning.floorStep;
    _from.set(x, y + step + 0.2, z);
    return this.rag.physics.raycastInto(_from, DOWN, 2 * step + 0.2, CG.World, _hit) ? _hit.point.y : NaN;
  }

  way(x0: number, z0: number, x1: number, z1: number, y: number): number {
    const d = Math.hypot(x1 - x0, z1 - z0);
    if (d < 0.02) return 1;
    _from.set(x0, y + 0.32 * this.scale, z0);
    _dir.set((x1 - x0) / d, 0, (z1 - z0) / d);
    const reach = d + 0.12 * this.scale;
    return this.rag.physics.raycastInto(_from, _dir, reach, CG.World, _hit) ? Math.min(1, _hit.distance / reach) * 0.999 : 1;
  }
}

function offset(bind: ArrayLike<number>, bone: number, up: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(bind[bone * 3]! - bind[up * 3]!, bind[bone * 3 + 1]! - bind[up * 3 + 1]!, bind[bone * 3 + 2]! - bind[up * 3 + 2]!);
}

const turnOf = (q: THREE.Quaternion): number => 2 * Math.atan2(q.y, q.w);

const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);
const X = new THREE.Vector3(1, 0, 0);
const Z = new THREE.Vector3(0, 0, 1);
const _len = { upper: 0, lower: 0 };
const _v = new THREE.Vector3();
const _o = new THREE.Vector3();
const _to = new THREE.Vector3();
const _off = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _hip = new THREE.Vector3();
const _hipsAt = new THREE.Vector3();
const _chestAt = new THREE.Vector3();
const _chestQ = new THREE.Quaternion();
const _qInv = new THREE.Quaternion();
const _fingers = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _from = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _q3 = new THREE.Quaternion();
const _tilt = new THREE.Quaternion();
const _hipsQ = new THREE.Quaternion();
const _thigh = new THREE.Quaternion();
const _shin = new THREE.Quaternion();
const _hit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };
