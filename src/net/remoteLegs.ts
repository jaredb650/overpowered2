/** Layer travel poses and the transmitted boot strike over the Bailiff's planted gait. */
import * as THREE from 'three';
import type { MoveBody } from '../characters/animation/moveClip';
import { HumanoidBone as H } from '../characters/rig';
import type { KickMove } from '../core/gameplay';
import { MOVE } from '../player/tuning';
import { KICK_RULES, timesOf } from '../weapons/melee/kickData';
import type { Pose } from './pose';

const { smoothstep, damp } = THREE.MathUtils;
const target = new THREE.Vector3(), pole = new THREE.Vector3(), pivot = new THREE.Vector3();
const thigh = new THREE.Quaternion(), shin = new THREE.Quaternion(), boot = new THREE.Quaternion();
const q = new THREE.Quaternion(), angles = new THREE.Euler();

export class RemoteLegs {
  private slide = 0;
  private air = 0;
  private strike: KickMove = 'kick';
  private clock = Infinity;
  /** Seconds into a landing roll, and how much of the body is in it. */
  private rollT = 0;
  private tuck = 0;

  kick(move: string): void {
    if (!Object.hasOwn(KICK_RULES.corpse.throws, move)) return;
    this.strike = move as KickMove;
    this.clock = 0;
  }

  reset(): void {
    this.clock = Infinity;
    this.slide = this.air = this.tuck = this.rollT = 0;
  }

  /** How far the body is curled up in a roll, 0..1: the arms fold in with it. */
  get rolling(): number {
    return this.tuck;
  }

  pose(body: MoveBody, p: Pose, dt: number): void {
    const m = p.move, k = this.strike;
    const wall = m === 'wallrun' || m === 'wallrunR';
    const climbing = m === 'hang' || m === 'peek' || m === 'pipe' || m === 'mantle';
    const air = wall || climbing || m === 'jet' || m === 'airborne';
    this.slide = damp(this.slide, m === 'slide' ? 1 : 0, 21, dt);
    this.air = damp(this.air, air ? 1 : 0, 16, dt);
    // The kick event is emitted at contact. Compress the chamber so even a long flying kick lands promptly.
    const timing = timesOf(k);
    const impact = Math.min(0.105, timing.impactAt);
    const end = timing.duration - timing.impactAt + impact;
    const t = this.clock += dt;
    const kick = smoothstep(t, 0, impact * 0.65) * (1 - smoothstep(t, end * 0.64, end));
    const extension = smoothstep(t, impact * 0.48, impact) * (1 - smoothstep(t, end * 0.52, end * 0.86));
    const slide = Math.max(this.slide, k === 'slideTackle' ? kick : 0);
    this.rollT = m === 'roll' ? this.rollT + dt : 0;
    this.tuck = damp(this.tuck, m === 'roll' ? 1 : 0, m === 'roll' ? 26 : 16, dt);
    if (this.tuck > 0.01) {
      this.roll(body);
      return;
    }
    if (slide + this.air + kick < 0.001) return;

    const s = body.height / 1.85, bones = body.bones, hips = bones[H.hips]!;
    const side = k.endsWith('L') ? 1 : -1;
    const back = k === 'backKick';
    const sweep = k.startsWith('legSweep');
    const round = sweep || k.startsWith('roundhouse') || k.startsWith('tornado');
    const knee = k === 'flyingKnee' || k === 'groundKnee';
    const lean = slide * -0.45 + kick * (back ? 0.48 : -0.29);
    hips.position.lerp(target.set(0.04, 0.29, -0.14).multiplyScalar(s), slide);
    hips.quaternion.slerp(q.setFromEuler(angles.set(-0.25, -0.28, 0.09)), slide);
    bones[H.spine]!.quaternion.premultiply(q.setFromEuler(angles.set(lean, side * kick * 0.32, side * kick * -0.22)));
    bones[H.neck]!.quaternion.premultiply(q.setFromEuler(angles.set(-lean * 0.8, -side * kick * 0.25, 0)));

    this.limbs(body, p, slide, kick, extension, climbing, wall, round, sweep, knee, back, side);
  }

  /** Over the shoulder: the hips go round low over the floor with the knees held in against the chest. */
  private roll(body: MoveBody): void {
    const s = body.height / 1.85, bones = body.bones, hips = bones[H.hips]!, w = this.tuck;
    const u = Math.min(1, this.rollT / (MOVE.rollTime * 0.92));
    const turn = this.rollT > 0 ? u * u * (3 - 2 * u) * Math.PI * 2 : 0;
    hips.position.lerp(target.set(0, 0.42, 0).multiplyScalar(s), w);
    // Forward is +Z, so over the head is +X round. A little off square: it goes over one shoulder.
    hips.quaternion.slerp(q.setFromEuler(angles.set(turn + 0.35, 0.22 * Math.sin(turn / 2), 0.3 * Math.sin(turn / 2))), w);
    bones[H.spine]!.quaternion.premultiply(q.setFromEuler(angles.set(0.75 * w, 0, 0)));
    bones[H.neck]!.quaternion.premultiply(q.setFromEuler(angles.set(0.55 * w, 0, 0)));
    for (const f of body.feet) {
      const leg = f.limb;
      if (!leg) continue;
      target.set(f.side * 0.13, -0.3, 0.2 + f.side * 0.04).multiplyScalar(s).applyQuaternion(hips.quaternion).add(hips.position);
      pivot.copy(f.hipOffset).applyQuaternion(hips.quaternion).add(hips.position);
      pole.set(f.side * 0.25, 0.4, 1).applyQuaternion(hips.quaternion);
      leg.solve(pivot, hips.quaternion, target, pole);
      leg.setEnd(boot.copy(hips.quaternion).multiply(q.setFromEuler(angles.set(0.4, f.side * 0.1, 0))));
    }
  }

  private limbs(
    body: MoveBody, p: Pose, slide: number, kick: number, extension: number, climbing: boolean, wall: boolean, round: boolean,
    sweep: boolean, knee: boolean, back: boolean, side: number,
  ): void {
    const m = p.move, k = this.strike;
    const s = body.height / 1.85, hips = body.bones[H.hips]!;
    for (const f of body.feet) {
      const leg = f.limb;
      if (!leg) continue;
      const a = f.side, left = a > 0;
      const strike = a === side && k !== 'slideTackle' ? kick : 0;
      const weight = Math.max(strike, this.air, slide);
      if (weight < 0.001) continue;
      // Rising tucks one knee, falling extends for landing. Wall-side boot pushes against the wall.
      const rise = smoothstep(p.velocity[1], -6, 5);
      const lead = wall ? (m === 'wallrun') === left : left;
      const lift = climbing ? 0.46 : m === 'jet' ? 0.14 : 0.06 + rise * 0.34;
      target.set(a * (wall && lead ? 0.38 : 0.15), 0.13 + lift * (lead ? 1 : 0.56),
        lead ? 0.12 + lift * 0.45 : -0.32);
      let pitch = lead ? 0.08 : 0.68;
      if (slide > 0) {
        target.lerp(pole.set(left ? 0.23 : -0.18, 0.115, left ? 0.23 : 0.68), slide / weight);
        pitch += ((left ? -0.17 : -1.12) - pitch) * slide / weight;
      }
      target.multiplyScalar(s);
      if (strike > 0) {
        const arc = round ? (1 - extension) * 0.46 : 0;
        const height = sweep ? 0.21 : k === 'diveKick' ? 0.48 : knee ? 0.81 : 1.16;
        const depth = knee ? 0.28 : back ? -0.86 : 0.87;
        pivot.set(a * (0.14 + arc), 0.68 + extension * (height - 0.68), 0.13 + extension * (depth - 0.13));
        target.lerp(pivot.multiplyScalar(s), strike / weight);
        pitch += ((knee ? 0.74 : -1.18 * extension) - pitch) * strike / weight;
      }
      pivot.copy(f.hipOffset).applyQuaternion(hips.quaternion).add(hips.position);
      pole.set(a * (round && strike ? 0.85 : 0.18), slide + strike, 1);
      thigh.copy(leg.a.quaternion);
      shin.copy(leg.b.quaternion);
      boot.copy(leg.c.quaternion);
      leg.solve(pivot, hips.quaternion, target, pole);
      leg.setEnd(q.setFromEuler(angles.set(pitch, a * 0.13, 0)));
      leg.a.quaternion.slerp(thigh, 1 - weight);
      leg.b.quaternion.slerp(shin, 1 - weight);
      leg.c.quaternion.slerp(boot, 1 - weight);
    }
  }
}
