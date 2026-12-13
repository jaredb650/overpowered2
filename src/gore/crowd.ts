/** Shoulder to shoulder. Sample after every body has been measured. The two
 * owners keep steering their feet. Only the measured contact can transmit a
 * load, and only a character still balancing can try to catch it. */
import type RAPIER from '@dimforge/rapier3d-compat';
import { Vector3 } from 'three';
import { HumanoidBone as H } from '../characters/rig';
import type { CharacterInstance } from '../core/contracts';
import { clamp } from '../core/math';
import type { KnockdownOptions } from './muscles';
import type { Rag, RagPart } from './rag';
import { HUMAN_HEIGHT } from './rigInfo';

declare module '../core/contracts' {
  interface CharacterAnimation {
    canBraceCollision?(): boolean;
  }
}

interface Body {
  readonly char: CharacterInstance;
  readonly rag: Rag | null;
  readonly down: { readonly landed: boolean } | null;
  readonly stakes: readonly unknown[];
  readonly sinking: number;
  readonly vapor: number;
}

class Transfer {
  at = -1;
  carried = 0;
  readonly dir = new Vector3();
}

const trunk = [H.chest, H.upperArmL, H.upperArmR, H.hips, H.head];
const normal = new Vector3(), point = new Vector3(), push = new Vector3();
const shape = { distance: 0, point1: new Vector3(), point2: new Vector3(), normal1: new Vector3(), normal2: new Vector3() };
const velocity = new Vector3(), other = new Vector3();
const reaction: NonNullable<KnockdownOptions['react']> = {
  bone: 0, dir: new Vector3(), point: new Vector3(), flinch: 0, hold: 0, guard: 0, kind: 'crush',
};

// Rapier has already resolved a falling body against a standing one. Take
// the load once and never add a second impulse to a pair it simulated.
let load = 0;
function measured(m: RAPIER.TempContactManifold, flipped: boolean): void {
  if (!m.numSolverContacts()) return;
  let total = 0;
  for (let i = 0; i < m.numContacts(); i++) {
    if (m.contactDist(i) <= 0.005) total += m.contactImpulse(i);
  }
  if (total <= load || !m.solverContactPoint(0, point)) return;
  m.normal(normal);
  if (flipped) normal.negate();
  load = total;
}

/** Only the leading frame of a real overlap. Walking bodies have filtered
 * collision groups, so contactCollider queries their exact capsules without
 * turning collision on for the crowd or modifying a single collider. */
function overlap(a: RagPart, b: RagPart, reduced: number, relay: boolean): number {
  const hit = a.body.collider(0).contactCollider(b.body.collider(0), 0, shape);
  if (!hit || hit.distance > 0 || hit.distance < -0.13) return 0;
  normal.copy(hit.normal1);
  point.copy(hit.point1).lerp(shape.point2, 0.5);
  a.body.velocityAtPoint(point, velocity);
  b.body.velocityAtPoint(point, other);
  const closing = velocity.sub(other).dot(normal);
  if (closing < (relay ? 0.33 : 0.72)) return 0;
  // Shoulders yield more readily than the trunk.
  const arm = a.muscle?.role === 'arm' || b.muscle?.role === 'arm';
  return Math.min(2, closing) * reduced * (arm ? 0.48 : 0.68);
}

function resolved(from: Rag, a: RagPart, b: RagPart, dt: number): number {
  load = 0;
  from.physics.world.contactPair(a.body.collider(0), b.body.collider(0), measured);
  if (load <= 0) return 0;
  // Reconstruct the approach before the solver arrested it. A slow body can
  // also bear down on a shoulder under a substantial share of its weight.
  const closing = velocity.subVectors(a.v, b.v).addScaledVector(a.dvDir, -a.dv).addScaledVector(b.dvDir, b.dv).dot(normal);
  const bearing = -normal.y * load / (dt * from.mass);
  return closing >= 0.45 || bearing >= 2.5 ? load : 0;
}

function respond(rag: Rag, bone: number, impulse: number, filtered: boolean): void {
  const drive = rag.muscle?.collapse;
  if (!drive?.alive || !drive.stand) return;
  if (filtered) {
    // Most momentum goes into the whole chain. The offset remainder turns
    // the actual shoulder without launching a light arm away from the torso.
    const local = Math.min(impulse * 0.32, rag.partFor(bone).mass * 0.9);
    rag.shove(push.copy(reaction.dir).multiplyScalar(impulse - local));
    rag.applyImpulse(bone, reaction.point, push.copy(reaction.dir).multiplyScalar(local));
  }
  const dv = Math.min(0.82, impulse / rag.mass);
  drive.stand.hit(dv, 0);
  rag.muscle!.slacken(bone, clamp(0.18 + dv * 0.68, 0, 0.64));
  reaction.bone = bone;
  reaction.flinch = clamp(0.42 + dv * 1.45, 0, 1.05);
  drive.react(reaction);
}

export class CrowdContacts {
  private readonly recent = new WeakMap<Rag, Transfer>();
  private readonly moving: Rag[] = [];
  private readonly upright: Rag[] = [];
  private remaining = 0;

  private record(rag: Rag, now: number, carried: number): void {
    let entry = this.recent.get(rag);
    if (!entry) this.recent.set(rag, entry = new Transfer());
    entry.at = now;
    entry.carried = carried;
    if (carried) entry.dir.copy(reaction.dir);
  }

  update(bodies: readonly Body[], now: number, dt: number): void {
    if (dt <= 0 || dt > 0.06) return;
    for (const b of bodies) {
      const r = b.rag;
      if (!r?.active || b.vapor >= 0 || b.sinking >= 0 || b.stakes.length || b.down?.landed) continue;
      const drive = r.muscle?.collapse;
      const stand = drive?.stand;
      const standing = b.down && drive?.alive && stand;
      if (drive?.balancer || stand?.told || stand?.caught || (!b.down && r.age > 1.2)) continue;
      const last = this.recent.get(r);
      if (!b.char.anim.canBraceCollision?.() || r.info.rig.bones[H.chest]?.name !== 'chest') {
        if (last) last.carried = 0;
        continue;
      }
      if (last && now - last.at < 0.38) {
        // One further neighbour, on a later step, only while the receiver
        // still carries the first impact. No ping-pong or standing pileup.
        if (last.carried && standing && now > last.at && now - last.at < 0.19 && standing.since > 0) this.moving.push(r);
        continue;
      }
      if (standing) this.upright.push(r);
      if (!standing || standing.reeling) this.moving.push(r);
    }
    this.remaining = 60;
    for (const from of this.moving) {
      const last = this.recent.get(from);
      if (last?.at === now || this.remaining <= 0) continue;
      const relay = last && now - last.at < 0.19 ? last : undefined;
      for (const to of this.upright) {
        if (from === to || this.recent.get(to)?.at === now) continue;
        const scale = (from.info.rig.height + to.info.rig.height) / (2 * HUMAN_HEIGHT);
        if (from.center.distanceToSquared(to.center) > (1.25 * scale) ** 2) continue;
        const impulse = this.contact(from, to, dt, scale, relay);
        if (impulse > 0) {
          this.record(from, now, 0);
          this.record(to, now, relay ? 0 : impulse * 0.72);
          break;
        }
        if (this.remaining <= 0) break;
      }
    }
    this.moving.length = this.upright.length = 0;
  }

  private contact(from: Rag, to: Rag, dt: number, scale: number, relay?: Transfer): number {
    const filtered = from.livingLegs && to.livingLegs;
    if (filtered && !from.muscle?.collapse?.stand) return 0;
    const reduced = 1 / (1 / from.mass + 1 / to.mass);
    let best = 0;
    let source = -1, receiver = -1;
    for (const i of trunk) {
      const a = from.partFor(i);
      if (a.bone !== i) continue;
      for (const j of trunk) {
        const b = to.partFor(j);
        if (b.bone !== j || a.p.distanceToSquared(b.p) > (0.78 * scale) ** 2) continue;
        if (this.remaining <= 0) break;
        this.remaining--;
        let impulse = filtered ? overlap(a, b, reduced, !!relay) : resolved(from, a, b, dt);
        if (relay) impulse = Math.min(impulse, relay.carried * normal.dot(relay.dir));
        if (impulse <= best || impulse < 0.066 * reduced) continue;
        // Require the stumbling body to be travelling into the contact.
        if (filtered && from.partFor(H.chest).v.dot(normal) < (relay ? 0.18 : 0.36)) continue;
        best = impulse;
        source = i;
        receiver = j;
        reaction.dir.copy(normal);
        reaction.point.copy(point);
      }
    }
    if (source < 0) return 0;
    reaction.dir.negate();
    respond(from, source, best, filtered);
    reaction.dir.negate();
    respond(to, receiver, best, filtered);
    return best;
  }
}
