import { type Mesh, Quaternion, Vector3 } from 'three';
import { Limb } from '../../characters/animation/ik';
import { HumanoidBone as B } from '../../characters/rig';
import type { CorpseHit, DamageInfo } from '../../core/contracts';
import { clamp, smoothstep as ease } from '../../core/math';
import { HelmetCloseup } from '../../gore/stumps/helmet';
import { NeckChain } from '../../gore/stumps/neckChain';
import { HANDS } from '../../weapons/viewmodels/poses';
import type { AiWorld } from '../aiWorld';
import type { Enemy } from '../Enemy';
import { OpenBack } from './back';
import { Ligaments } from './ligaments';
import { serviceHatch } from './rupture';
import { BREAK, contactTime, FIRST, FirstPerson, GRAB, HAMMER, LAND, PEEL, PLANT, RECOVER, RIP, SECOND, SNAP, SPIKE } from './direction';

export type Kind = 'deadWeight' | 'backBreaker';
const UP = new Vector3(0, 1, 0);
const windowed = (t: number, a: number, b: number, c: number, d: number) => ease(a, b, t) * (1 - ease(c, d, t));
// Accelerate all the way into a hard stop. The load that follows the hit moves
// through the other joints with a short delay, without pausing the world.
const drive = (a: number, b: number, t: number) => {
  const u = clamp((t - a) / (b - a));
  return u * u * (1.72 - 0.72 * u);
};
const recoil = (t: number, hit: number, recovery: number) => windowed(t, hit, hit + 0.054, hit + 0.092, hit + recovery);
const chamber = (t: number, a: number, hit: number) =>
  ease(a, hit - 0.135, t) * (1 - drive(hit - 0.101, hit, t));
const knee = (t: number) => chamber(t, 0.16, FIRST) + ease(0.63, 0.94, t) * (1 - drive(0.978, SECOND, t));
const spray = new Vector3();
const v = new Vector3(), q = new Quaternion(), pole = new Vector3(), target = new Vector3();
const sole = new Vector3(), hip = new Vector3(), toe = new Vector3(), soleUp = new Vector3();
const palm = new Vector3(), fingers = new Vector3(), offset = new Vector3();

/** All camera, body and planted fist tracks share the crawler's starting axes. +Z is his crawl direction. */
export class JuggernautScene {
  private elapsed = 0;
  t = 0;
  killed = false;
  readonly killAt: number;
  readonly end: number;
  private readonly back?: OpenBack;
  private readonly cover?: Mesh;
  private readonly throat?: Ligaments;
  private readonly spine?: NeckChain;
  private readonly socketAt = new Vector3();
  private readonly mask: HelmetCloseup;
  private readonly view: FirstPerson;
  private readonly base: Vector3;
  private readonly rotation: Quaternion;
  private readonly feet: Vector3;
  private readonly helmet = new Quaternion();
  private readonly arms: Limb[];
  private readonly initial: { pos: Vector3; rot: Quaternion; size: Vector3 }[];
  private readonly head = new Vector3();
  private readonly atRip = new Vector3();
  private readonly held = new Vector3();
  private readonly ripRotation = new Quaternion();
  private limb?: CorpseHit;
  private drag = 0;

  constructor(private readonly w: AiWorld, readonly e: Enemy, readonly kind: Kind, private readonly side: number) {
    const { player } = w.ctx;
    this.killAt = kind === 'deadWeight' ? RIP : SNAP;
    this.base = e.position.clone();
    this.rotation = e.char.root.quaternion.clone();
    this.end = this.killAt + RECOVER;
    this.feet = player.position.clone();
    this.view = new FirstPerson(w, this.base, this.rotation, kind === 'backBreaker', kind === 'backBreaker' ? 1 : side, this.end);
    const b = e.char.bones;
    this.initial = b.map(bone => ({ pos: bone.position.clone(), rot: bone.quaternion.clone(), size: bone.scale.clone() }));
    this.arms = [B.upperArmL, B.upperArmR].map(i => new Limb(b[i]!, b[i+1]!, b[i+2]!, new Vector3(0, 0, -1)));
    if (kind === 'backBreaker') {
      this.back = new OpenBack(e.char);
      this.back.root.visible = false;
      b[B.chest]!.add(this.back.root);
    } else {
      this.spine = new NeckChain(side);
      b[B.head]!.add(this.spine);
      this.throat = new Ligaments('neck');
      e.char.root.add(this.throat.mesh);
    }
    const plate = e.plates.find(p => p.hp > 0 && p.spec.facing === 'back' && !p.worn);
    if (plate) {
      this.cover = serviceHatch();
      // Clear the raised louvers on the current Juggernaut shell.
      this.cover.position.z = 0.055;
      plate.mesh.add(this.cover);
    }
    this.mask = new HelmetCloseup(e.char, this.back ? 1 : side);
  }

  moved(): boolean {
    return this.w.ctx.player.position.distanceToSquared(this.feet) > 0.25;
  }

  private world(out: Vector3, x: number, y: number, z: number): Vector3 {
    return out.set(x, y, z).applyQuaternion(this.rotation).add(this.base);
  }

  step(dt: number): void {
    const prev = this.t;
    this.elapsed += dt;
    const t = this.t = contactTime(this.elapsed, !!this.back);
    const { ctx } = this.w;
    const { e } = this;
    const due = (at: number) => prev < at && t >= at;
    if (!this.killed || (e.dying > 0 && t < this.killAt + 0.45)) this.body();
    this.view.step(t, this.feet, this.drag);
    if (this.killed && e.dying <= ctx.time.dt) {
      this.cover?.removeFromParent();
      this.back?.detach();
      this.throat?.mesh.removeFromParent();
      this.mask.dispose();
    }
    const air = (pitch: number) => ctx.audio.play('katana_whoosh_low', { pitch, volume: 0.72 });
    if (this.back) {
      if (due(FIRST - 0.12)) air(1.04);
      if (due(FIRST)) {
        this.shear(this.head, 1, 0.63);
        this.shatter(false);
        ctx.fx.phosSpit?.(this.head, UP, 5, this.base.y);
        this.impact('stomp_hit', 0.34, this.head, 1.02);
      }
      if (due(SECOND - 0.15)) air(0.8);
      if (due(SECOND)) {
        this.impact('stomp_hit', 0.46, this.head, 0.78);
        ctx.audio.play('stomp_snap', { pitch: 0.82 });
        this.shear(this.head, -1, 1.25);
        ctx.fx.boneFlecks?.(this.head, UP, 11);
        ctx.audio.play('exec_skull_puncture', { volume: 0.65, pitch: 0.77 });
      }
      if (due(1.31) || due(1.94)) ctx.audio.play('gear_rustle');
      if (due(LAND)) this.impact('juggernaut_step', 0.2, e.center);
      if (due(BREAK - 0.14)) air(0.84);
      if (due(BREAK)) {
        this.shatter(true);
        ctx.audio.play('stomp_sub', { pitch: 0.86 });
        ctx.audio.play('metal_plate_destroyed', { volume: 0.66, pitch: 1.17 });
        ctx.fx.phosSpit?.(this.back.root.getWorldPosition(v), UP, 7, this.base.y);
        this.impact('armour_crunch', 0.43, this.back.root.getWorldPosition(v));
        ctx.audio.play('hit_punch', { pitch: 0.6 });
      }
      if (due(BREAK + 0.071)) {
        this.shear(this.back.grip(true, v), 1, 0.71);
        ctx.audio.play('exec_skull_puncture', { pitch: 0.87, volume: 0.6 });
      }
      if (due(2.54)) {
        this.back.rim(true, -0.045, v);
        ctx.fx.sparks(v, spray.set(1, 0.54, -0.2).applyQuaternion(this.rotation), 6, 0xffc369);
        ctx.audio.play('armour_crunch', { volume: 0.52, pitch: 1.13 });
      }
      if (due(PEEL)) {
        ctx.audio.play('exec_head_rip', { pitch: 0.89 });
        ctx.audio.play('sheet_metal_destroyed', { volume: 0.73, pitch: 1.27 });
        this.shear(this.back.grip(true, v), 1, 1.08);
        this.shear(this.back.grip(false, v), -1, 0.83);
      }
      if (due(3.11)) ctx.audio.play('exec_head_strain', { pitch: 1.04 });
      if (due(3.19)) {
        this.shear(this.back.grip(false, v), -1, 0.58);
        ctx.audio.play('exec_takedown_pull', { pitch: 1.08, volume: 0.78 });
      }
      if (due(3.67)) {
        ctx.audio.play('exec_chop_break', { volume: 0.6, pitch: 0.81 });
        this.shear(this.back.grip(true, v), 1, 0.93);
      }
      if (due(SNAP - 0.21)) ctx.audio.play('exec_head_strain', { pitch: 1.36, volume: 0.56 });
      if (due(SNAP + 0.061)) {
        this.shear(this.back.grip(false, v), -1, 1.27);
        this.shear(this.back.grip(true, v), 1, 1.05);
        ctx.fx.boneFlecks?.(this.back.grip(false, v), UP, 12);
        ctx.audio.play('exec_bleed_gush', { pitch: 0.85 });
      }
      if (due(SNAP + 0.152)) ctx.audio.play('exec_knife_rip', { pitch: 0.71, volume: 0.69 });
      if (due(SNAP + 0.29)) air(0.82);
      if (due(SNAP + 0.70)) {
        ctx.fx.dust?.(this.feet, UP, 1.2);
        ctx.audio.play('juggernaut_step', { pitch: 0.85 });
        ctx.camera.addTrauma(0.22);
      }
    } else {
      if (due(GRAB + this.view.reachDelay)) ctx.audio.play('armour_crunch', { volume: 0.53, pitch: 1.24 });
      if (due(0.68)) ctx.audio.play('vox_juggernaut_roar', { pitch: 0.92 });
      if (due(0.8) && (this.side > 0 ? e.maim.gunArm : e.maim.offArm)) {
        ctx.audio.play('club_plate', { pitch: 0.84, volume: 0.79 });
        ctx.camera.addTrauma(0.16);
      }
      if (due(0.94) || due(2.4)) this.impact('juggernaut_step', 0.23, e.center);
      if (due(1.03) || due(2.48)) ctx.fx.dust?.(this.feet, UP, 0.7);
      if (due(HAMMER - 0.13)) air(1.12);
      if (due(HAMMER)) {
        this.shatter(false);
        this.impact('armour_crunch', 0.43, this.head, 0.81);
        this.shear(this.head, -this.side, 0.76);
        ctx.audio.play('plate_destroyed', { pitch: 0.79, volume: 0.72 });
        ctx.audio.play('hit_punch', { pitch: 0.68 });
      }
      if (due(PLANT)) this.impact('stomp_hit', 0.27, this.shoulder(v));
      if (due(1.86)) ctx.audio.play('gear_rustle', { pitch: 0.76 });
      if (due(1.98)) ctx.audio.play('exec_head_strain', { pitch: 0.84 });
      if (due(2.65) || due(3.02)) ctx.audio.play('armour_crunch', { pitch: 0.84, volume: 0.55 });
      if (due(2.677)) {
        this.shear(e.char.bones[B.neck]!.getWorldPosition(v), this.side, 0.84);
        ctx.fx.sparks(e.char.bones[B.neck]!.getWorldPosition(v), spray.set(this.side, 0.32, 0.3).applyQuaternion(this.rotation), 7);
        ctx.audio.play('exec_chop_break', { pitch: 0.71, volume: 0.6 });
      }
      if (due(3.075)) {
        this.shear(this.socketAt, -this.side, 0.62);
        ctx.audio.play('exec_takedown_pull', { pitch: 0.78, volume: 0.65 });
      }
      if (due(3.29)) ctx.audio.play('exec_head_strain', { pitch: 0.93, volume: 0.78 });
      if (due(3.56)) {
        this.shear(this.socketAt, this.side, 0.5);
        ctx.audio.play('exec_chop_break', { pitch: 1.18, volume: 0.42 });
      }
      if (due(RIP - 0.09)) air(0.82);
      if (due(RIP + 0.05)) {
        this.shear(this.socketAt, -this.side, 1.09);
        ctx.audio.play('exec_bleed_gush', { pitch: 0.83 });
      }
      if (due(SPIKE - 0.14)) air(0.72);
    }
    if (due(this.killAt + 0.84)) {
      const core = this.world(v, 0, 0.68, this.drag);
      ctx.render.lights?.flash(core, 0xff4814, 25, 3.6, 0.39);
      ctx.fx.sparks(core, UP, 18, 0xff7219);
    }
    if (this.limb) {
      const age = t - RIP;
      // Drive the loose helmet down into the collapsing collar. The eye
      // stays above the shoulder, so the swing passes beside the sightline.
      const lift = ease(0, 0.13, age);
      const wind = ease(0.35, 0.585, age);
      const drop = drive(SPIKE - 0.15, SPIKE, t);
      this.held.copy(this.atRip).lerp(this.world(v, -this.side * 0.052, 1.47, 1.66), lift);
      this.held.y += 0.17 * Math.sin(Math.PI * lift) - 0.045 * recoil(age, 0.161, 0.18);
      this.held.lerp(this.world(v, this.side * 0.48, 1.64, 1.64), wind);
      this.held.y -= 0.12 * Math.sin(Math.PI * wind);
      this.held.lerp(this.socket(v), drop);
      this.held.y += 0.093 * Math.sin(Math.PI * drop);
      if (due(SPIKE)) {
        ctx.gore.damageCorpse?.(this.limb, { amount: 1, source: 'execute_deadWeight', type: 'melee', region: 'head',
          point: this.held.clone(), dir: new Vector3(0, -1, 0), force: 32 });
        this.impact('metal_plate_destroyed', 0.48, this.held, 0.81);
        this.shear(this.held, -this.side, 1.4);
        ctx.fx.boneFlecks?.(this.held, UP, 17);
        ctx.audio.play('exec_skull_puncture', { pitch: 0.72 });
        ctx.audio.play('stomp_sub', { pitch: 0.76 });
      }
      if (t < SPIKE + 0.068) {
        ctx.gore.holdPart?.(this.limb, this.held);
        if (due(RIP + 0.1) || due(RIP + 0.27) || due(RIP + 0.46)) {
          ctx.fx.gibTrail?.(v.copy(this.held).addScaledVector(UP, -0.15),
            spray.set(-this.side * wind * 2, -1.25, -0.45).applyQuaternion(this.rotation), 0.77);
        }
      } else this.releaseHead();
    }
  }

  private socket(out: Vector3): Vector3 {
    this.e.char.bones[B.neck]!.getWorldPosition(out);
    return out.add(offset.set(-this.side * 0.055, 0.19, 0.107).applyQuaternion(this.rotation));
  }

  private body(): void {
    const { e, t, side } = this;
    const b = e.char.bones;
    const settle = ease(0, 0.33, t);
    const first = this.back ? recoil(t, FIRST, 0.32) : 0;
    const second = this.back ? recoil(t, SECOND, 0.28) : 0;
    const slam = 0.74 * first + 0.94 * second;
    const blow = this.back ? 0 : recoil(t, HAMMER + 0.006, 0.39);
    const limp = this.back ? ease(SECOND + 0.028, SECOND + 0.26, t) : 0;
    const fall = this.back ? 0 : ease(RIP + 0.028, RIP + 0.22, t);
    const catchAt = GRAB + this.view.reachDelay;
    const heave = this.back ? 0 : windowed(t, 0.65, 0.86, 0.91, 1.16) + windowed(t, 2.10, 2.34, 2.4, 2.59);
    // Momentum changes hands. His first lunge knocks the grip sideways. The second
    // stalls against the boot, winds the shoulders back and gives at the collar.
    const extension = this.back ? 0 : 0.43 * drive(2.83, 3.09, t) - 0.16 * ease(3.1, 3.28, t)
      + 0.65 * ease(3.31, 3.72, t) + 0.08 * drive(RIP - 0.077, RIP, t);
    const wrench = this.back ? 0 : 0.82 * recoil(t, catchAt, 0.4) - windowed(t, 0.87, 1.08, 1.32, HAMMER) + 0.96 * blow
      + 1.18 * windowed(t, 1.83, 2.02, 2.17, 2.36) - 1.32 * windowed(t, 2.31, 2.52, 2.63, 2.73)
      + 0.86 * recoil(t, 2.65, 0.28) - 0.84 * windowed(t, 2.87, 3.055, 3.12, 3.32) + 0.28 * extension - 0.12 * drive(RIP - 0.09, RIP, t);
    const strain = this.back ? 0 : 0.42 * ease(1.85, 2.18, t) - 0.2 * ease(2.24, 2.5, t)
      + 0.55 * drive(2.52, 2.65, t) - 0.12 * ease(2.73, 2.91, t) + 0.35 * extension;
    const resist = this.back ? 0 : recoil(t, PLANT, 0.32) + 0.55 * recoil(t, 2.65, 0.24) + 0.32 * recoil(t, 3.02, 0.19);
    const tug = this.back ? 0.52 * recoil(t, 3.15, 0.32) + recoil(t, 3.63, 0.32)
      + 0.6 * windowed(t, 3.94, SNAP, SNAP + 0.044, SNAP + 0.19) - 0.34 * recoil(t, SNAP + 0.13, 0.26) : 0;
    const buckle = this.back ? recoil(t, BREAK + 0.015, 0.29) : 0;
    this.drag = this.back ? 0 : 0.57 * ease(0.92, 1.24, t) + 0.34 * ease(2.39, 2.61, t) + 0.1 * ease(2.73, RIP, t) + 0.22 * fall;
    this.world(e.position, 0, 0, this.drag);
    e.center.copy(e.position);
    e.center.y += e.def.chest * 0.4;
    e.char.root.position.copy(e.position);
    const hips = b[B.hips]!, neck = b[B.neck]!, head = b[B.head]!;
    const rollShift = side * (wrench + 0.12 * strain) + 0.65 * second - 0.81 * first;
    hips.position.lerpVectors(this.initial[B.hips]!.pos,
      v.set(-0.064 * rollShift, 0.34 + 0.083 * heave - 0.05 * resist + 0.068 * tug - 0.034 * buckle, -0.64 - 0.05 * blow), settle);
    const arch = this.back ? 0.54 * limp + 0.21 * slam * (1 - limp) + 0.105 * buckle + 0.05 * recoil(t, LAND, 0.21)
      - 0.14 * tug : -0.14 * heave + 0.56 * fall + 0.14 * resist + 0.19 * blow - 0.085 * strain * (1 - fall);
    const rotate = (i: number, x: number, y = 0, z = 0) => {
      const bone = b[i]!;
      bone.rotation.set(x, y, z);
      bone.quaternion.slerp(this.initial[i]!.rot, 1 - settle);
    };
    const roll = this.back ? -0.13 * first + 0.15 * second + 0.13 * buckle - 0.08 * recoil(t, PEEL, 0.25) + 0.13 * tug
      : side * (0.11 * wrench - 0.08 * resist + 0.1 * strain * (1 - fall));
    rotate(B.hips, 1.42, 0.12 * heave * side - 0.07 * rollShift, -0.28 * roll);
    rotate(B.spine, -0.27 + arch * 0.4, 0, 0.53 * roll);
    rotate(B.chest, -0.34 + arch * 0.6, -0.14 * side * heave + 0.12 * rollShift, 0.8 * roll);
    if (!this.killed) {
      const flinch = this.back ? 0.17 * chamber(t, 0.17, FIRST) - 0.26 * chamber(t, 0.63, SECOND) : 0;
      const twist = side * (0.58 * wrench + 0.67 * strain - 0.94 * blow);
      const tilt = side * (0.36 * wrench + 0.4 * strain + 0.35 * blow);
      // Rotate the steel mask as one. Most of the twist comes from the collar,
      // keeping the jaw rigid even at full extension.
      rotate(B.neck, (this.back ? -0.28 : -0.89) + limp * 0.17 + slam * 0.12 + 0.12 * resist + 0.055 * blow, 0.78 * twist, 0.76 * tilt);
      rotate(B.head, (this.back ? -0.86 : -0.25) + 0.45 * limp + 0.19 * slam - 0.09 * strain + 0.08 * wrench,
        flinch + 0.22 * twist + 0.38 * first - 0.51 * second, -0.47 * limp - 0.17 * first + 0.22 * second + 0.24 * tilt);
      if (this.back) {
        const dent = 0.31 * ease(FIRST, FIRST + 0.06, t) + 0.38 * ease(SECOND, SECOND + 0.06, t);
        head.scale.set(1 + 0.4 * dent, 1 - dent, 1 - dent * 0.32);
        head.position.copy(this.initial[B.head]!.pos).y -= 0.07 * dent;
      } else {
        neck.position.copy(this.initial[B.neck]!.pos).y += -0.062 * settle + 0.133 * strain - 0.027 * blow - 0.024 * resist;
        // Pull on the rigid helmet along the player's backward lean. Keep
        // the collar fixed to the chest so the distance opens below the jaw.
        if (extension > 0) {
          b[B.chest]!.getWorldQuaternion(q).invert();
          const tremor = 0.004 * Math.sin(63 * t) * extension;
          neck.position.add(v.set(side * (-0.037 * extension + tremor), 0.224 * extension + tremor, 0.094 * extension)
            .applyQuaternion(this.rotation).applyQuaternion(q));
        }
      }
    }
    e.char.root.updateMatrixWorld(true);
    // Each stroke reaches out, then leaves the knuckles planted while the torso advances.
    for (const [i, arm] of this.arms.entries()) {
      const s = i === 0 ? 1 : -1;
      if (!(i === 0 ? e.maim.offArm : e.maim.gunArm)) continue;
      const lead = s === -side;
      const firstReach = e.maim.arms === 1 ? t < 1.86 : lead;
      const reach = firstReach ? windowed(t, 0.6, 0.94, 1.32, 1.81) : windowed(t, 1.95, 2.4, RIP, RIP + 0.19);
      const plant = firstReach ? 1.08 : 1.64;
      // The free gauntlet swings in from outside the player's guard, then
      // catches his weight against the floor. The pinned arm can't swing as far.
      const swipe = this.back ? 0 : firstReach ? windowed(t, 0.651, 0.796, 0.841, 0.977)
        : windowed(t, 2.08, 2.27, 2.30, 2.45);
      const lift = this.back ? 0 : (firstReach ? windowed(t, 0.612, 0.797, 0.846, 0.998) : windowed(t, 1.94, 2.21, 2.28, 2.455));
      const z = 0.69 + this.drag;
      const flail = this.back ? recoil(t, (i ? FIRST : SECOND) + 0.03, 0.33) + 0.38 * recoil(t, BREAK + (i ? 0.065 : 0.025), 0.28) : 0;
      this.world(target, s * (this.back ? 0.78 + limp * 0.15 + 0.13 * flail : 0.58 - swipe * (firstReach ? 0.207 : 0.09) + 0.21 * fall),
        0.2 + (firstReach ? 0.96 : 0.72) * lift + 0.23 * flail, z + (this.back ? -0.18 * flail : (plant - z) * reach - 0.51 * swipe));
      arm.solve(arm.a.getWorldPosition(v), b[B.chest]!.getWorldQuaternion(q), target,
        pole.set(s, 0.14 - limp * 0.52 - 0.88 * swipe, -0.64).applyQuaternion(this.rotation));
      // Roll the shoulder guards clear of the helmet as he braces.
      // Counter-rotate at the elbow to keep the planted fist in place.
      const brace = this.back ? 1.98 * windowed(t, 0.08, 0.445, 1.56, 2.17) + (i ? 0.55 * windowed(t, 0.31, FIRST, 0.7, 1) : 0)
        : (lead ? -0.27 : 0.46) * windowed(t, 1.27, 1.49, 1.69, 1.98);
      q.setFromAxisAngle(v.copy(arm.b.position).normalize(), brace * s);
      arm.a.quaternion.multiply(q);
      arm.b.quaternion.premultiply(q.invert());
      for (const bone of [arm.a, arm.b]) bone.quaternion.slerp(this.initial[b.indexOf(bone)]!.rot, 1 - settle);
    }
    e.char.root.updateMatrixWorld(true);
    if (!this.killed) {
      head.localToWorld(this.head.set(0, 0.15, 0.04));
      head.getWorldQuaternion(this.helmet);
      const damage = this.back
        ? t >= SECOND ? 'crushed' : t >= FIRST ? 'struck' : undefined
        : t >= RIP - 0.05 ? 'torn' : t >= HAMMER ? 'struck' : undefined;
      this.mask.pose(this.back ? limp : ease(2.65, 2.79, t), damage, extension);
      if (this.spine) {
        this.mask.socket(this.socketAt);
        this.spine.extract(this.socketAt, extension);
      }
    }
    if (this.back) {
      const open = 0.44 * ease(BREAK, BREAK + 0.054, t) - 0.21 * ease(2.32, 2.42, t)
        + 0.25 * drive(2.44, 2.54, t) - 0.14 * ease(2.54, 2.63, t) + 0.66 * drive(2.625, PEEL, t);
      const pull = 0.68 * drive(3.09, 3.19, t) - 0.44 * ease(3.23, 3.43, t)
        + 0.78 * drive(3.534, 3.655, t) - 0.34 * ease(3.695, 3.9, t) + 0.32 * ease(3.93, 4.14, t)
        - 0.89 * ease(SNAP + 0.16, SNAP + 0.4, t);
      const split = ease(SNAP - 0.012, SNAP + 0.071, t);
      const torn = 0.33 * ease(3.14, 3.23, t) + 0.4 * ease(3.58, 3.705, t) + 0.27 * split;
      const spring = recoil(t, PEEL - 0.035, 0.19) - 0.33 * recoil(t, PEEL + 0.084, 0.15);
      this.back.pose(open, pull, split, this.torque(), torn, spring, (t - SNAP) / 0.2);
    }
  }

  private torque(): number {
    return -0.72 * recoil(this.t, 3.18, 0.31) + 0.86 * recoil(this.t, 3.61, 0.36)
      - windowed(this.t, 3.89, 4.13, SNAP, SNAP + 0.095);
  }

  /** Throw the spray along the tear, out past the hands. The boss's
   * regular jet, aimed straight up, would follow the eye on the climb. */
  private shear(at: Vector3, side: number, pressure: number): void {
    const { fx, viewmodel } = this.w.ctx;
    spray.set(side, 0.61, -0.41).normalize().applyQuaternion(this.rotation);
    fx.bloodJetMist?.(at, spray, pressure);
    fx.bloodPuff?.(at, spray, 0.66 * pressure, 0.53);
    for (let i = 0; i < 12; i++) {
      const speed = (2.1 + i * 0.34) * pressure;
      spray.set(side * speed, 0.82 + Math.sin(i * 3.69) * 1.2 + speed * 0.35, Math.cos(i * 1.7) * 1.8 - 0.98);
      fx.bloodJetDrop?.(at, spray.applyQuaternion(this.rotation), 0.53 + 0.27 * Math.sin(i), this.base.y);
    }
    viewmodel.spatter?.(at, pressure * 0.115);
  }

  private impact(sound: string, force: number, at: Vector3, pitch = 0.83): void {
    const { audio, camera, fx } = this.w.ctx;
    audio.play(sound, { pitch });
    camera.addTrauma(force * 0.65);
    const hard = force > 0.3;
    spray.set(this.back ? 0.78 : -this.side, 0.61, -0.66).normalize().applyQuaternion(this.rotation);
    fx.sparks(at, spray, hard ? 12 : 5, 0xff9944);
    if (hard) {
      const { render } = this.w.ctx;
      render.lights?.flash(at, 0xff9148, 10, 2.2, 0.09);
      render.post.radialBlur(0.29 * force, 0.086);
    }
  }

  private shatter(back: boolean): void {
    if (back) this.cover?.removeFromParent();
    for (const plate of this.e.plates) {
      if (plate.hp <= 0 || !(back ? plate.spec.facing === 'back' : plate.spec.bone === B.head)) continue;
      this.e.armor = Math.max(0, this.e.armor - plate.hp);
      plate.hp = 0;
      // Kick the shards away from the player's eye, especially on the close armour punch.
      this.w.enemies.debris.launch(plate, v.set(0, 0.22, -1).normalize().applyQuaternion(this.rotation), 1);
    }
  }

  fatal(): DamageInfo {
    const { ctx } = this.w;
    const point = this.back ? this.back.grip(true, new Vector3()).lerp(this.back.grip(false, v), 0.5) : this.head.clone();
    const hit: DamageInfo = { amount: this.e.maxHealth, source: 'execute_' + this.kind, type: 'melee',
      region: this.back ? 'chest' : 'head', point, dir: UP.clone(), force: 32 };
    if (!this.back) {
      this.e.char.bones[B.head]!.getWorldQuaternion(this.ripRotation);
      this.atRip.copy(this.head);
      this.held.copy(this.head);
      // A slow frame may span both the blackout and the rip.
      this.mask.apply();
      this.limb = ctx.gore.sever(this.e.char, 'head', hit, new Vector3())?.limb ?? undefined;
      if (this.limb) {
        this.limb.bone = B.head;
        ctx.gore.holdPart?.(this.limb, this.held);
      }
      ctx.audio.play('exec_head_rip', { pitch: 0.88 });
      ctx.audio.play('exec_neck_snap', { pitch: 0.76, volume: 0.84 });
    }
    const out = spray.set(this.back ? 0.85 : -this.side, 1, -0.48).normalize().applyQuaternion(this.rotation);
    ctx.fx.bloodJet(point, out, 1.32);
    ctx.render.post.radialBlur(0.092, 0.075);
    ctx.fx.boneFlecks?.(point, UP, 10);
    ctx.audio.play('stomp_sub', { pitch: 0.65 });
    ctx.audio.play(this.back ? 'exec_neck_snap' : 'exec_head_pop', { pitch: 0.74 });
    ctx.camera.addTrauma(0.23);
    return hit;
  }

  private releaseHead(): void {
    if (!this.limb) return;
    this.w.ctx.gore.holdPart?.(this.limb, null, v.set(-4.6 * this.side, 2.7, 0.73).applyQuaternion(this.rotation));
    this.limb = undefined;
  }

  /** The player rig has placed the eye. All four points of contact use that same frame. */
  draw(): void {
    const { render, viewmodel, time } = this.w.ctx;
    const { t, back } = this;
    // The recess is cut into the helmet's copy of the skin. Rebuild the
    // two layers in order only when the character swaps to another LOD.
    if (!back?.applied) {
      if (!this.killed) this.mask.apply();
      back?.apply();
    }
    if (this.limb) {
      const lift = ease(RIP, RIP + 0.155, t);
      const wind = ease(RIP + 0.34, RIP + 0.575, t);
      const drop = drive(SPIKE - 0.175, SPIKE, t);
      this.helmet.copy(this.ripRotation).slerp(this.rotation, lift);
      this.helmet.multiply(q.setFromAxisAngle(UP, this.side * (0.39 * lift - 0.92 * wind + 0.81 * drop)));
      this.helmet.multiply(q.setFromAxisAngle(offset.set(1, 0, 0), -0.36 * lift + 0.57 * wind + 0.42 * drop));
      this.helmet.multiply(q.setFromAxisAngle(offset.set(0, 0, 1), this.side * (-0.36 * lift + 0.59 * wind - 0.61 * drop)));
      v.set(0, -0.15, -0.04).applyQuaternion(this.helmet).add(this.held);
      this.w.ctx.gore.poseHeldPart?.(this.limb, v, this.helmet);
      this.spine?.swing(this.helmet, this.rotation, t - RIP, drop);
    } else if (this.spine && t > SPIKE && t < SPIKE + 0.30) {
      // The loose piece is spinning now. Let the tail come back down
      // in world space after it folds against the shoulder at contact.
      this.spine.swing(this.spine.getWorldQuaternion(q), this.rotation, t - RIP, 1 - ease(SPIKE + 0.068, SPIKE + 0.28, t));
    }
    if (this.throat && t > 2.65 && (t < RIP + 0.125 || this.throat.mesh.visible)) {
      const { root } = this.e.char;
      this.mask.socket(this.socketAt);
      const start = root.worldToLocal(v.copy(this.socketAt));
      const end = root.worldToLocal(offset.set(0, -0.15, 0.023).applyQuaternion(this.helmet).add(this.killed ? this.held : this.head));
      // The short fibres tear first. The last, load-bearing bundle recoils
      // to the two ends in the same few frames as the pop.
      const tension = 0.14 * ease(2.65, 3.09, t) + 0.29 * ease(3.34, RIP, t) + 0.57 * ease(RIP, RIP + 0.115, t);
      this.throat.pose(start, end, 0.11, tension);
    }
    const active = t >= 0.12 && t < this.end - 0.045;
    this.view.draw(active);
    render.setViewOccluder?.(active && (!this.killed || this.e.dying > 0) ? this.e.char.root : null);
    const hands = viewmodel.execHands!;
    this.boot();
    for (const s of [-1, 1]) {
      const side = s < 0 ? 'L' : 'R';
      const h = hands[side];
      const age = t - this.killAt;
      const cover = s < 0 ? windowed(age, 0.845, 1.078, 1.17, 1.48) : 0;
      const high = s === this.side;
      const delay = this.view.reachDelay;
      const reach = back ? windowed(t, s < 0 ? 1.15 : 1.31, s < 0 ? 1.48 : 1.65, SNAP + 0.21, SNAP + (s < 0 ? 0.57 : 0.48))
        : windowed(t, (high ? 0.21 : 0.13) + delay, GRAB + delay - (high ? 0 : 0.1),
          SPIKE + (high ? 0.045 : -0.37), SPIKE + (high ? 0.33 : -0.035));
      const balance = back && s < 0 ? windowed(t, 0.14, 0.36, 1.17, 1.47) : 0;
      h.shown = active && reach + cover + balance > 0;
      if (!h.shown) continue;
      palm.set(s * 0.33, -0.55, -0.34);
      fingers.set(-s * 0.25, 0.31, -1);
      pole.set(-s, -0.32, -0.24);
      let curl = 0.23;
      if (balance) {
        const up = knee(t - 0.038);
        const sweep = ease(0.52, 0.93, t);
        palm.lerp(v.set(-0.46 + up * (0.08 + 0.14 * sweep), -0.31 + up * 0.2, -0.51 + up * 0.07), balance);
        fingers.lerp(v.set(0.22, 0.49, -0.72), balance);
        pole.lerp(v.set(0.58, -0.79, -0.25), balance);
        curl = 0.35 - 0.29 * up;
      }
      if (reach > 0) {
        if (back) curl = this.backHand(back, s, reach);
        else curl = this.helmetHand(s, reach);
      }
      if (cover) {
        // The blast catches the raised forearm. Leave the centre of the frame open.
        const blast = recoil(age, 1.12, 0.26);
        palm.lerp(v.set(0.105 + blast * 0.054, -0.045 + blast * 0.063, -0.32 + blast * 0.041), cover);
        pole.lerp(v.set(0, -0.27, -1), cover);
        fingers.lerp(v.set(0.88, 0.35, -0.23), cover);
        curl += (0.14 - curl) * cover;
      }
      h.anchorSleeve = true;
      h.relief = 0.73;
      // Keep the elbows wide enough to lever against the boss. Bring them
      // back under the fists as the shoulders drive forward.
      const load = back ? windowed(t, 2.54, 3.14, SNAP, SNAP + 0.22)
        : windowed(t, 1.61, 1.91, RIP, RIP + 0.22);
      const elbow = h.forearm ??= new Vector3();
      elbow.set(-s * (0.46 + 0.35 * load), 0.38 + (back ? -0.3 : high ? -0.075 : -0.13) * load,
        -0.84 + (back ? -0.12 : 0.14) * load).setLength((0.36 + load * 0.34) * reach);
      hands.setHand(side, palm, pole.normalize(), fingers.normalize());
      const fist = back ? (s > 0 ? windowed(t, 1.91, 2.06, 2.324, 2.414) : 0)
        : (high ? windowed(t, 1.07, 1.31, HAMMER + 0.05, 1.648) : 0);
      const hook = back ? windowed(t, 2.89, 3.09, SNAP, SNAP + 0.135)
        : windowed(t, high ? 1.7 : 2.32, high ? 1.92 : 2.51, high ? SPIKE : RIP + 0.215, high ? SPIKE + 0.07 : RIP + 0.326);
      for (let i = 0; i < h.pose.length; i++) {
        // Close from the little finger in. Keep the index free until the grip catches.
        const finger = Math.floor(i / 4);
        const close = clamp(curl + (finger === 0 ? 0.09 : 0.045 * (finger - 2.6)) * Math.sin(Math.PI * curl));
        const rest = HANDS.open[i]!, curlJoint = HANDS.hilt[i]!;
        const curlAngle = rest + (curlJoint - rest) * close;
        // Bend the two outer joints first around a ledge. A strike instead
        // tucks the thumb and presents the flat row of knuckles.
        const joint = i % 4;
        const gripDelta = !finger ? HANDS.ball[i]! - curlAngle
          : joint === 0 ? -0.21 : joint === 1 ? 0.13 : joint === 2 ? 0.15 : (finger - 2.5) * 0.036;
        const clench = !finger ? HANDS.foregrip[i]! : joint === 0 ? 1.47 : joint === 1 ? 1.61 : joint === 2 ? 1.12 : 0;
        h.pose[i] = curlAngle + hook * gripDelta + fist * (clench - curlAngle);
      }
    }
    hands.solve(time.playerElapsed);
  }

  private helmetHand(s: number, reach: number): number {
    const { t, side } = this;
    const high = s === side;
    // Meet the gauntlet with the outside of the glove and knock it down.
    const canParry = side > 0 ? this.e.maim.gunArm : this.e.maim.offArm;
    const parry = !high && canParry ? windowed(t, 0.62, 0.771, 0.86, 1.028) : 0;
    const hammer = high ? windowed(t, 1.04, 1.31, HAMMER + 0.055, 1.73) : 0;
    const wind = high ? ease(1.035, 1.30, t) * (1 - drive(1.372, HAMMER, t)) : 0;
    const regrip = high ? windowed(t, 1.565, 1.69, 1.71, 1.86) : windowed(t, 2.13, 2.26, 2.30, 2.43);
    const cinch = high ? ease(1.58, 1.83, t) : ease(2.24, 2.43, t);
    const release = high ? ease(SPIKE + 0.018, SPIKE + 0.135, t) : ease(RIP + 0.19, RIP + 0.34, t);
    const crush = high ? ease(1.72, 1.92, t) : ease(2.3, 2.51, t);
    // Cup the jaw, then walk one hand over the crown. Rotate the palms with
    // the steel so the player is turning the helmet, not sliding past it.
    target.set(s * (0.16 - (high ? 0.036 : 0.052) * cinch + regrip * 0.043),
      (high ? 1 : -1) * (0.034 + (high ? 0.108 : 0.081) * cinch), 0.099 + 0.023 * cinch + 0.052 * regrip);
    if (hammer) target.lerp(v.set(s * 0.059, 0.085, 0.194), hammer);
    // Fold the fingertips over the crown and hook the other thumb below
    // the chin. Keep the palms on steel when the head goes past vertical.
    target.x -= s * (high ? 0.019 : 0.04) * crush;
    target.y += (high ? 0.009 : -0.013) * crush;
    target.applyQuaternion(this.helmet).add(this.killed ? this.held : this.head);
    if (parry) {
      const wrist = this.arms[side > 0 ? 1 : 0]!.c;
      wrist.getWorldPosition(v).add(offset.set(s * 0.023, 0.094, 0.321).applyQuaternion(this.rotation));
      target.lerp(v, parry);
    }
    const { viewmodel, render } = this.w.ctx;
    viewmodel.toView!(target, v);
    palm.lerp(v, reach);
    const sweep = Math.sin(Math.PI * reach) * (1 - release);
    palm.x += s * (high ? 0.15 : 0.094) * sweep;
    palm.y += (high ? 0.19 : 0.05) * sweep;
    if (high) {
      palm.lerp(v.set(s * 0.218, -0.025 + 0.108 * ease(1.23, 1.42, t), -0.337), wind);
      palm.x += s * (0.072 * Math.sin(Math.PI * wind) + 0.07 * regrip);
      palm.y += 0.081 * Math.sin(Math.PI * wind) + 0.105 * regrip;
      palm.z += 0.06 * regrip;
    } else {
      palm.lerp(v.set(s * 0.28, -0.09, -0.37), regrip);
    }
    // The bracing hand comes off first. The striking hand stays on top
    // through contact, then skids off the side as the helmet ricochets.
    palm.lerp(v.set(s * (high ? 0.37 : 0.34), high ? -0.18 : -0.19, -0.48), release * reach);
    const brace = windowed(t, 2.82, 3.09, 3.11, 3.3) + windowed(t, 3.32, 3.75, RIP, RIP + 0.148);
    const roll = (high ? -1.19 : 0.54) * cinch + (high ? -0.12 : 0.18) * brace;
    v.set(-s * (1 - 0.23 * cinch), roll, -0.19).applyQuaternion(this.helmet)
      .transformDirection(render.camera.matrixWorldInverse).transformDirection(render.viewCamera.matrixWorld);
    v.lerp(offset.set(-s, roll, -0.24), 0.41 + 0.59 * Math.max(regrip, release));
    v.lerp(offset.set(-s * (0.34 + 0.42 * wind), -0.94 + 0.46 * wind, -0.2), hammer);
    v.lerp(offset.set(-0.54 * s, -0.15, -0.9), parry);
    pole.lerp(v, reach);
    v.set(-s * (0.24 + 0.46 * cinch + 0.2 * regrip), 0.29 - roll * 0.07 + 0.09 * release, -0.97);
    if (high) v.lerp(offset.set(-s * 0.2, -0.24, -1), 0.8 * ease(RIP + 0.22, SPIKE, t));
    v.lerp(offset.set(-s * (0.52 + 0.17 * wind), -0.16 + 0.75 * wind, -0.88), hammer);
    v.lerp(offset.set(-s * 0.24, 0.82, -0.61), parry);
    fingers.lerp(v, reach);
    const grip = ease(GRAB - (high ? 0.04 : 0.12), GRAB + (high ? 0.065 : -0.025), t - this.view.reachDelay);
    return 0.08 + 0.36 * grip - 0.39 * regrip - 0.38 * parry + 0.55 * hammer + 0.08 * cinch + 0.11 * ease(2.48, RIP, t) + 0.125 * brace - 0.66 * release;
  }

  private backHand(back: OpenBack, s: number, reach: number): number {
    const { t } = this;
    const right = s > 0;
    const wind = right ? ease(1.83, 2.08, t) * (1 - drive(2.127, BREAK, t)) : 0;
    const close = right ? windowed(t, 1.88, 2.054, 2.326, 2.435) : 0;
    const edge = right ? ease(2.33, 2.444, t) : ease(2.28, 2.47, t);
    const grip = right ? ease(2.865, 3.072, t) : ease(2.735, 2.971, t);
    const release = ease(SNAP + (right ? 0.061 : 0.121), SNAP + (right ? 0.196 : 0.266), t);
    const hook = windowed(t, 2.395, 2.512, 2.75, 2.9);
    const replant = Math.sin(Math.PI * grip);
    // Lead with the knuckles, just proud of the hatch. Only after the
    // hatch goes does the fist sink between the two halves of the pack.
    const y = 0.12 * (1 - ease(1.46, LAND, t)) + (right ? -0.015 : 0.088);
    const sink = right ? ease(BREAK, BREAK + 0.072, t) : 0;
    back.root.localToWorld(target.set(s * (right ? 0.25 - 0.215 * close : 0.212), y,
      -0.19 - 0.107 * close + 0.245 * sink));
    if (edge > 0) {
      target.lerp(back.rim(right, right ? -0.057 : 0.052, v), edge);
      target.y += 0.068 * Math.sin(Math.PI * edge);
    }
    const { viewmodel } = this.w.ctx;
    viewmodel.toView!(target, v);
    if (grip > 0) {
      // Resolve the two bone anchors through the same projection as the
      // player. Roll the palms around the joint, keeping the thumb on its
      // near surface even as the eye crosses from one shoulder to the other.
      viewmodel.toView!(back.grip(right, target), offset);
      const turn = this.torque();
      offset.x += s * (0.039 + 0.01 * turn);
      offset.y += 0.02 + s * turn * 0.011;
      offset.z += 0.061 - 0.008 * s * turn;
      v.lerp(offset, grip);
      v.y += 0.068 * replant;
      v.z += 0.099 * replant;
    }
    palm.lerp(v, reach);
    const swing = Math.sin(Math.PI * wind);
    palm.lerp(v.set(0.206, -0.041 + 0.079 * ease(1.98, 2.138, t), -0.284), wind);
    palm.x += 0.081 * swing;
    palm.y += 0.062 * swing;
    // On the snap, the far hand punches down while the near one flies up.
    // Catch the rim once more on the way off the body.
    palm.lerp(v.set(s * 0.383, right ? -0.238 : 0.075, right ? -0.48 : -0.422), release * reach);
    const push = right ? windowed(t, SNAP + 0.17, SNAP + 0.26, SNAP + 0.285, SNAP + 0.43) : 0;
    if (push) palm.lerp(this.w.ctx.viewmodel.toView!(back.rim(true, 0.043, target), v), push * reach);
    const twist = this.torque() * grip;
    const fist = close * (1 - wind);
    pole.lerp(v.set(-s * (0.3 + 0.66 * grip + 0.56 * hook + 0.38 * wind),
      -0.9 + 0.48 * grip + s * 0.43 * twist, -0.39 + 0.29 * close), reach);
    fingers.lerp(v.set(-s * (0.28 + 0.2 * grip + 0.19 * wind),
      0.32 - 0.19 * grip + s * 0.28 * twist - 0.39 * fist + 0.21 * wind, -0.94), reach);
    return 0.14 + 0.89 * close + 0.62 * hook + 0.54 * grip - 0.39 * replant - 0.74 * release;
  }

  private shoulder(out: Vector3): Vector3 {
    const joint = this.e.char.bones[this.side > 0 ? B.upperArmL : B.upperArmR]!;
    joint.getWorldPosition(out);
    return out.add(offset.set(-this.side * 0.035, 0.275, 0.17).applyQuaternion(this.rotation));
  }

  private boot(): void {
    const { viewmodel } = this.w.ctx;
    const t = this.t;
    const stomp = this.back && t < 1.385;
    const show = stomp ? windowed(t, 0.128, 0.335, 1.174, 1.385)
      : this.back ? windowed(t, 1.4, 1.69, LAND, 2.02) : windowed(t, 1.38, PLANT, RIP, RIP + 0.25);
    if (!show) { viewmodel.clearExecLeg?.(); return; }
    const s = this.back ? 1 : this.side;
    const up = stomp ? knee(t) : 0;
    if (stomp) {
      const dent = 0.07 * ease(FIRST, FIRST + 0.06, t) + 0.06 * ease(SECOND, SECOND + 0.06, t);
      target.set(0.014, 0.203 - dent, 0.036).applyQuaternion(this.helmet).add(this.head);
      viewmodel.toView!(target, sole);
      // Fold the knee close to the player. On the second swing draw the heel
      // higher and further back, then drive the sole through a shallow arc.
      const second = ease(0.62, 0.83, t);
      sole.lerp(v.set(0.217 + 0.023 * second, -0.038 + 0.11 * second, -0.528 + 0.117 * second), up);
      sole.x += (0.071 + 0.044 * second) * Math.sin(Math.PI * up);
    } else {
      if (this.back) this.world(target, 0.33, 1.07, 0.22);
      else this.shoulder(target);
      viewmodel.toView!(target, sole);
    }
    sole.lerp(v.set(s * 0.43, -0.79, -0.53), 1 - show);
    hip.set(s * (0.31 - up * 0.038), -0.62 + up * 0.095, -0.17);
    pole.set(s * 0.86, -0.12, -0.53);
    const { camera, viewCamera } = this.w.ctx.render;
    soleUp.copy(UP).transformDirection(camera.matrixWorldInverse).transformDirection(viewCamera.matrixWorld);
    toe.set(-s * (0.2 + up * (0.21 + 0.46 * ease(0.62, 0.91, t))), 0.56 * up - 0.17 * Math.sin(Math.PI * up), -1).applyQuaternion(this.rotation)
      .transformDirection(camera.matrixWorldInverse).transformDirection(viewCamera.matrixWorld);
    viewmodel.poseExecLeg?.(s > 0 ? 'R' : 'L', hip, sole, pole, toe, undefined, soleUp);
  }

  dispose(): void {
    this.releaseHead();
    this.throat?.dispose();
    // After severing, the loose piece owns this chain until the pool takes it back.
    if (this.spine && this.spine.parent === this.e.char.bones[B.head]) this.spine.removeFromParent();
    this.cover?.removeFromParent();
    this.view.dispose();
    this.back?.dispose();
    this.mask.dispose();
    if (this.e.alive) {
      const { e } = this;
      e.position.copy(this.base);
      e.center.copy(this.base);
      e.center.y += e.def.chest * 0.4;
      e.char.root.position.copy(this.base);
      e.char.bones.forEach((b, i) => {
        const base = this.initial[i]!;
        b.position.copy(base.pos);
        b.quaternion.copy(base.rot);
        b.scale.copy(base.size);
      });
      e.char.root.updateMatrixWorld(true);
    }
  }
}
