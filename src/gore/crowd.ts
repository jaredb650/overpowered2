/** Shoulder to shoulder. Sample after every body has been measured. The two
 * owners keep steering their feet. Only the measured contact can transmit a
 * load, and only a character still balancing can try to catch it. */
import type RAPIER from '@dimforge/rapier3d-compat';
import { Vector3 } from 'three';
import { HumanoidBone as H } from '../characters/rig';
import type { CharacterInstance } from '../core/contracts';
import { Gore6 } from '../core/gore6';
import { Recovery } from '../core/recovery';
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
  readonly down: { readonly landed: boolean; readonly roused: boolean } | null;
  readonly stakes: readonly unknown[];
  readonly sinking: number;
  readonly vapor: number;
}

class Transfer {
  at = -1;
  carried = 0;
  readonly dir = new Vector3();
  bearing?: Bearing;
  seen = -1;
}

class Bearing {
  readonly normal = reaction.dir.clone();
  readonly parts: number[];

  constructor(readonly from: Rag, source: number, receiver: number, readonly filtered: boolean,
    readonly at: number, public total: number) {
    // Follow the contacted limbs and the chests or hips they can roll
    // onto. Build this list once per collision, not once per frame.
    const parts = this.parts = [source, receiver];
    if (receiver !== H.chest) parts.push(source, H.chest);
    if (source !== H.chest) parts.push(H.chest, receiver);
    if (source !== H.chest && receiver !== H.chest) parts.push(H.chest, H.chest);
    if (source !== H.hips) parts.push(H.hips, H.chest);
  }
}

const trunk = [H.chest, H.upperArmL, H.upperArmR, H.hips, H.head];
// The abdomen belongs to the hips but has a separate collider. A body
// landing across a push-up can load only this second shape.
const prone = [H.chest, H.spine, H.hips, H.upperArmL, H.upperArmR, H.head];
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
  contactLoad(m, flipped, false);
}
function measuredFall(m: RAPIER.TempContactManifold, flipped: boolean): void {
  contactLoad(m, flipped, true);
}
function contactLoad(m: RAPIER.TempContactManifold, flipped: boolean, rising: boolean): void {
  if (!m.numSolverContacts()) return;
  let total = 0;
  for (let i = 0; i < m.numContacts(); i++) {
    // Rapier also resolves fast contacts across the distance crossed in
    // a substep. Only a positive solver impulse transfers that load.
    if (rising || m.contactDist(i) <= 0.005) total += m.contactImpulse(i);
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

function patch(rag: Rag, part: RagPart, bone: number): RAPIER.Collider | undefined {
  if (part.bone === bone) return part.body.collider(0);
  return bone === H.spine ? rag.contactShape(bone) : undefined;
}

function resolved(from: Rag, to: Rag, a: RagPart, b: RagPart, dt: number, i: number, j: number, rising: boolean): number {
  const ca = patch(from, a, i), cb = patch(to, b, j);
  if (!ca || !cb) return 0;
  load = 0;
  from.physics.world.contactPair(ca, cb, rising ? measuredFall : measured);
  if (load <= 0) return 0;
  // Reconstruct the approach before the solver arrested it. A slow body can
  // also bear down on a shoulder under a substantial share of its weight.
  const closing = velocity.subVectors(a.v, b.v).addScaledVector(a.dvDir, -a.dv).addScaledVector(b.dvDir, b.dv).dot(normal);
  const bearing = -normal.y * load / (dt * from.mass);
  return closing >= 0.45 || bearing >= 2.5 ? load : 0;
}

function rock(rag: Rag, impulse: number): void {
  const reflex = rag.muscle?.reflex;
  if (!reflex || (reflex.phase !== 'struggle' && reflex.phase !== 'gather')) return;
  // During a push-up the hips and feet still rest on the floor. The
  // upper body, roughly two fifths of the chain, takes the incoming load.
  reflex.struck(clamp(impulse / (0.4 * rag.mass)));
}

function respond(rag: Rag, bone: number, impulse: number, filtered: boolean, support: boolean): void {
  const drive = rag.muscle?.collapse;
  if (!drive?.alive || !drive.stand) {
    if (support) rock(rag, impulse);
    return;
  }
  if (filtered) {
    // Most momentum goes into the whole chain. The offset remainder turns
    // the actual shoulder without launching a light arm away from the torso.
    const local = Math.min(impulse * 0.32, rag.partFor(bone).mass * 0.9);
    rag.shove(push.copy(reaction.dir).multiplyScalar(impulse - local));
    rag.applyImpulse(bone, reaction.point, push.copy(reaction.dir).multiplyScalar(local));
  }
  const dv = Math.min(support && !filtered ? 1 : 0.82, impulse / rag.mass);
  if (support && !filtered && dv >= 0.7) rag.carryFall();
  drive.stand.hit(dv, 0);
  // Only the first contact seeds travel. Continued pressure goes through
  // bear() below and cannot restart the same catch every solver step.
  drive.stance?.hit(reaction.dir, dv);
  rag.muscle!.slacken(bone, clamp(0.18 + dv * 0.68, 0, 0.64));
  reaction.bone = bone;
  reaction.flinch = clamp(0.42 + dv * 1.45, 0, 1.05);
  drive.react(reaction);
}

function bear(rag: Rag, previous: number, total: number): void {
  const drive = rag.muscle?.collapse;
  if (!drive?.alive || !drive.stand) {
    rock(rag, total - previous);
    return;
  }
  drive.stand.bear(previous / rag.mass, total / rag.mass);
  // Fold over the knee under the actual contact. The animator retains
  // control of the step, including which leg was already giving way.
  const across = push.set(1, 0, 0).applyQuaternion(drive.facing);
  const side = velocity.subVectors(reaction.point, rag.center).dot(across);
  const load = clamp((total / rag.mass - 0.2) * 0.8, 0, 0.64);
  if (load > 0) drive.anim.buckleLeg?.(side >= 0 ? 1 : -1, load);
}

export class CrowdContacts {
  private readonly recent = new WeakMap<Rag, Transfer>();
  private readonly moving: Rag[] = [];
  private readonly upright: Rag[] = [];
  private readonly loaded: Rag[] = [];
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
    const support = Gore6.support;
    for (const b of bodies) {
      const r = b.rag;
      if (!r?.active || b.vapor >= 0 || b.sinking >= 0 || b.stakes.length) continue;
      const reflex = r.muscle?.reflex;
      const rising = support && b.down?.landed && !b.down.roused && reflex && !reflex.seize &&
        (reflex.phase === 'struggle' || reflex.phase === 'gather');
      if (b.down?.landed && !rising) continue;
      const drive = r.muscle?.collapse;
      const stand = drive?.stand;
      const standing = b.down && drive?.alive && stand;
      if (drive?.balancer || stand?.told || stand?.caught || (!b.down && r.age > 1.2)) continue;
      const last = this.recent.get(r);
      if (!b.char.anim.canBraceCollision?.() || r.info.rig.bones[H.chest]?.name !== 'chest') {
        if (last) {
          last.carried = 0;
          last.bearing = undefined;
        }
        continue;
      }
      if (support && last) {
        last.seen = now;
        if (last.bearing) {
          if (now - last.bearing.at < 0.245 && (standing || rising)) this.loaded.push(r);
          else last.bearing = undefined;
        }
      }
      if (last && now - last.at < 0.38) {
        // One further neighbour, on a later step, only while the receiver
        // still carries the first impact. No ping-pong or standing pileup.
        if (last.carried && standing && now > last.at && now - last.at < 0.19 && standing.since > 0) this.moving.push(r);
        continue;
      }
      if (standing || rising) this.upright.push(r);
      if (!rising && (!standing || standing.reeling)) this.moving.push(r);
    }
    this.remaining = 60;
    for (const to of this.loaded) {
      const entry = this.recent.get(to)!;
      const bearing = entry.bearing!;
      if (this.recent.get(bearing.from)?.seen !== now || !bearing.from.active || bearing.from === to ||
          bearing.filtered !== (bearing.from.livingLegs && to.livingLegs)) entry.bearing = undefined;
      else if (this.remaining >= 48) this.sustain(bearing, to, dt);
    }
    this.loaded.length = 0;
    for (const from of this.moving) {
      const last = this.recent.get(from);
      if (last?.at === now || this.remaining <= 0) continue;
      const relay = last && now - last.at < 0.19 ? last : undefined;
      for (const to of this.upright) {
        if (from === to || this.recent.get(to)?.at === now) continue;
        const scale = (from.info.rig.height + to.info.rig.height) / (2 * HUMAN_HEIGHT);
        if (from.center.distanceToSquared(to.center) > (1.25 * scale) ** 2) continue;
        const impulse = this.contact(from, to, dt, scale, support, relay);
        if (impulse > 0) {
          this.record(from, now, 0);
          this.record(to, now, relay || !to.muscle?.collapse?.stand ? 0 : impulse * 0.72);
          if (support && !relay) this.recent.get(to)!.bearing = new Bearing(from, this.source, this.receiver,
            from.livingLegs && to.livingLegs, now, impulse);
          break;
        }
        if (this.remaining <= 0) break;
      }
    }
    this.moving.length = this.upright.length = 0;
  }

  private source = -1;
  private receiver = -1;

  /** Recheck the contacted parts and adjacent trunk. Transfer pressure
   * only during actual contact. Rapier has already moved a falling pair.
   * For filtered walking bodies, oppose continued closing symmetrically. */
  private sustain(pair: Bearing, to: Rag, dt: number): void {
    const { from, filtered, parts } = pair;
    const aDrive = from.muscle?.collapse;
    const bDrive = to.muscle?.collapse;
    // The feet of two led actors continue to follow their owners. Do
    // not let them feed unbounded energy into one another in a doorway.
    const room = filtered ? 0.72 * Math.min(from.mass, to.mass) - pair.total : Infinity;
    if (room <= 0) return;
    if (filtered && (!aDrive?.stand?.reeling || !bDrive?.stand ||
        velocity.subVectors(aDrive.drift, bDrive.drift).dot(pair.normal) < 1.35)) return;
    const reduced = 1 / (1 / from.mass + 1 / to.mass);
    let best = 0;
    for (let i = 0; i < parts.length; i += 2) {
      const aBone = parts[i]!, bBone = parts[i + 1]!;
      const a = from.partFor(aBone), b = to.partFor(bBone);
      if ((a.bone !== aBone && aBone !== H.spine) || (b.bone !== bBone && bBone !== H.spine)) continue;
      this.remaining--;
      let impulse = 0;
      if (filtered) {
        impulse = Math.min(room, reduced * dt * 5.5, 0.16 * overlap(a, b, reduced, true));
        if (normal.dot(pair.normal) < 0.5) continue;
      } else {
        const ca = patch(from, a, aBone), cb = patch(to, b, bBone);
        if (!ca || !cb) continue;
        load = 0;
        from.physics.world.contactPair(ca, cb, Recovery.rise && to.muscle?.reflex ? measuredFall : measured);
        impulse = load;
      }
      if (impulse <= best) continue;
      best = impulse;
      reaction.dir.copy(normal);
      reaction.point.copy(point);
    }
    if (best <= 0) return;
    if (filtered) {
      from.shove(push.copy(reaction.dir).multiplyScalar(-best));
      to.shove(push.negate());
    }
    const previous = pair.total;
    pair.total += best;
    if (!filtered && previous < to.mass * 0.7 && pair.total >= to.mass * 0.7) to.carryFall();
    if (aDrive?.stand) bear(from, previous, pair.total);
    bear(to, previous, pair.total);
  }

  private contact(from: Rag, to: Rag, dt: number, scale: number, support: boolean, relay?: Transfer): number {
    const filtered = from.livingLegs && to.livingLegs;
    if (filtered && !from.muscle?.collapse?.stand) return 0;
    const reduced = 1 / (1 / from.mass + 1 / to.mass);
    let best = 0;
    let source = -1, receiver = -1;
    const candidates = Recovery.rise && support && !filtered && to.muscle?.reflex ? prone : trunk;
    for (const i of candidates) {
      const a = from.partFor(i);
      if (a.bone !== i && i !== H.spine) continue;
      for (const j of candidates) {
        const b = to.partFor(j);
        if ((b.bone !== j && j !== H.spine) || a.p.distanceToSquared(b.p) > (0.78 * scale) ** 2) continue;
        if (this.remaining <= 0) break;
        this.remaining--;
        let impulse = filtered ? overlap(a, b, reduced, !!relay) : resolved(from, to, a, b, dt, i, j, candidates === prone);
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
    this.source = source;
    this.receiver = receiver;
    reaction.dir.negate();
    respond(from, source, best, filtered, support);
    reaction.dir.negate();
    respond(to, receiver, best, filtered, support);
    return best;
  }
}
