/** Transfer the film on a body or its equipment, never the underlying injury.
 * Read contacts after Rapier's step. Nothing here drives a bone, a collider
 * or a foot plant. A dry imprint stays in the ordinary decal buffer. */
import type RAPIER from '@dimforge/rapier3d-compat';
import { Matrix4, Quaternion, Vector3 } from 'three';
import { HumanoidBone as H } from '../characters/rig';
import type { CharacterInstance, Ctx, SeveredLimb } from '../core/contracts';
import { Gore6 } from '../core/gore6';
import { wetFields } from './wetBindings';
import { WetWorld } from './wetWorld';
import type { Rag } from './rag';
import type { SurfaceBloodField } from './surfaceBlood';
import { WetPairs, type ContactArea, type ContactHost } from './wetPairs';

const UP = new Vector3(0, 1, 0);
const hand = (b: number) => b === H.handL || b === H.handR;
const broad = (b: number) => b === H.chest || b === H.hips || b === H.spine;
const delta = new Vector3(), axis = new Vector3(), middle = new Vector3(), previous = new Vector3();
const pos = new Vector3(), rotation = new Quaternion(), unit = new Vector3(1, 1, 1);
const local = new Vector3(), face = new Vector3(), inverse = new Matrix4(), pose = new Matrix4();
const atBone = new Vector3(), fromBone = new Vector3(), onBone = new Vector3();
const trail = new Vector3();
const pools = 40, impressions = 48, sheets = 32;
const carrySeconds = 12;
const floorSkin = 0.036;

type Collider = RAPIER.Collider;

/** A few world batches publish their instance transform before the
 * physics step. Carry the drawing on that transform while sampling the
 * actual solver pose. Hinges use a stable pivot even after a mesh cut. */
interface DisplayPose {
  p: Vector3;
  q: Quaternion;
  height: number;
  hinge: boolean;
}

/** Doors in the office can translate and turn even though their colliders
 * have no parent rigid body. Keep both pickup coordinates and ink local. */
export class Support {
  readonly matrixWorld = new Matrix4();
  readonly inverse = new Matrix4();
  live = true;
  parked = false;
  revision = 0;
  display?: Matrix4;
  constructor(public collider: Collider, public view?: DisplayPose) { this.update(); }
  update(): void {
    if (this.parked) return;
    if (!this.collider.isValid() || !this.collider.isEnabled()) {
      this.live = false;
      return;
    }
    const view = this.view;
    if (view && !view.hinge) {
      this.display ??= new Matrix4();
      pos.set(0, view.height, 0).applyQuaternion(view.q).add(view.p);
      pose.compose(pos, view.q, unit);
      if (!pose.equals(this.display)) {
        this.display.copy(pose);
        this.revision++;
      }
    } else this.display = undefined;
    if (view?.hinge) pose.compose(view.p, view.q, unit);
    else {
      this.collider.translation(pos);
      this.collider.rotation(rotation);
      pose.compose(pos, rotation, unit);
    }
    if (pose.equals(this.matrixWorld)) return;
    this.revision++;
    this.matrixWorld.copy(pose);
    this.inverse.copy(this.matrixWorld).invert();
  }
}

export class Film {
  constructor(readonly secondary: boolean) {}
  readonly p = new Vector3();
  readonly n = new Vector3();
  readonly axis = new Vector3();
  half = 0;
  radius = 0;
  until = -1;
  // Units of liquid a clean glove could lift. A report of the same
  // growing pool contributes only the newly wetted area.
  private ink = 0;
  dose: {
    remaining: number;
    covers?(local: Vector3): boolean | undefined;
    plant?(p: Vector3, fx: number, fz: number): number;
  } | null = null;
  get remaining(): number { return this.dose ? this.dose.remaining : this.ink; }
  set remaining(v: number) {
    if (this.dose) this.dose.remaining = v;
    else this.ink = v;
  }
  serial = 0;
  generation = 0;
  born = -1;
  /** Source identity survives ring reuse. Never let a lifted patch
   * immediately stamp back into the very patch it came from. */
  origin = 0;
  strokes?: WeakMap<Collider, { last: Vector3; touched: number }>;
  world(out: Vector3): Vector3 {
    out.copy(this.p);
    if (this.support) out.applyMatrix4(this.support.matrixWorld);
    return out;
  }
  reset(serial: number, now: number): void {
    this.serial = serial;
    this.generation = this.origin = 0;
    this.dose = null;
    this.born = now;
    this.strokes = undefined;
    this.support = null;
  }
  owner = 0;
  support: Support | null = null;

  contains(p: Vector3, n: Vector3, collider: Collider | null): boolean {
    if (this.support) {
      if (!this.support.live || this.support.parked) return false;
      // Boots report a planted world point, without a collider.
      if (this.support.collider !== collider && (collider || !Gore6.transfer)) return false;
      local.copy(p).applyMatrix4(this.support.inverse);
      face.copy(n).transformDirection(this.support.inverse);
      p = local; n = face;
    }
    if (n.dot(this.n) < 0.94) return false;
    delta.subVectors(p, this.p);
    const depth = delta.dot(this.n);
    if (Math.abs(depth) > floorSkin) return false;
    const wet = this.support && this.dose?.covers?.(p);
    if (wet != null) return wet;
    delta.addScaledVector(this.n, -depth);
    if (this.half) delta.addScaledVector(this.axis, -Math.max(-this.half, Math.min(this.half, this.axis.dot(delta))));
    return delta.lengthSq() < this.radius ** 2;
  }
}

class Carrier {
  readonly last = new Vector3();
  readonly normal = new Vector3();
  readonly localNormal = new Vector3();
  readonly localHit = new Vector3();
  reach = 0;
  // Track relative slip on the other body separately from world travel.
  readonly peerHit = new Vector3();
  readonly peerNormal = new Vector3();
  peer = 0;
  peerBone = -1;
  peerAt = -1;
  receivedFrom = 0;
  receivedAt = -1;
  repaint = false;
  support: Collider | null = null;
  touched = -1;
  wet = 0;
  until = -1;
  borrowed = false;
  origin: Film | null = null;
  anchor: Support | null = null;

  /** In donor bone space. A clutch can wet a glove all round, while
   * a wet cuff or shoulder cannot print with the other side of the arm. */
  covers(point: Vector3, n: Vector3): boolean {
    return !this.reach || (this.localHit.distanceToSquared(point) <= this.reach ** 2 &&
      (!this.localNormal.lengthSq() || this.localNormal.dot(n) > 0.38));
  }
}

export class WetContacts {
  private readonly films = Array.from({ length: pools + impressions + (Gore6.transfer ? sheets : 0) }, (_, i) => new Film(i >= pools));
  readonly motion: WetWorld | null;
  private serial = 0;
  private sheetAt = 0;
  private readonly reported = new WeakSet<object>();
  private poolAt = 0;
  private markAt = 0;
  private carries = new WeakMap<object, Carrier>();
  private owners = new WeakMap<object, number>();
  private ownerAt = 0;
  private readonly supports = new Map<Collider, Support>();
  private parked = new WeakMap<object, Support>();
  private readonly poses = new WeakMap<Collider, DisplayPose>();
  private readonly pairs = new WetPairs();
  private surface: SurfaceBloodField | null = null;
  /** Flight queries run in FX, outside the short ragdoll contact pass. */
  walker: SurfaceBloodField | null = null;
  private activeUntil = -1;
  private pickupUntil = -1;
  private frame = -1;
  private placed = 0;
  private paints = 0;
  pickups = 0;
  deposits = 0;
  relays = 0;
  exchanges = 0;
  slides = 0;
  constructor(private readonly ctx: Ctx) {
    this.motion = Gore6.transfer ? new WetWorld(ctx, this, this.films) : null;
    if (this.motion && ctx.physics) wetFields.set(ctx.physics, this);
  }

  id(who: object): number {
    let id = this.owners.get(who);
    if (!id) this.owners.set(who, id = ++this.ownerAt);
    return id;
  }

  /** A genuine deposit, already drawn by the pool, sheet or drag path. */
  source(x: number, y: number, z: number, radius: number, normal = UP, seconds = 75, along?: Vector3, half = 0, owner = 0): void {
    if (!(radius > 0.025)) return;
    const now = this.ctx.time.elapsed;
    this.activeUntil = Math.max(this.activeUntil, now + seconds);
    this.pickupUntil = Math.max(this.pickupUntil, now + seconds);
    const volume = Math.min(4, 0.32 + radius ** 2 * 10 + half * radius * 2);
    for (let i = 0; i < pools; i++) {
      const f = this.films[i]!;
      if (f.owner !== owner || f.until <= now || f.n.dot(normal) < 0.98 || (f.p.x - x) ** 2 + (f.p.y - y) ** 2 + (f.p.z - z) ** 2 > 0.015 ** 2) continue;
      if (radius > f.radius) {
        f.remaining += Math.max(0, volume - Math.min(4, 0.32 + f.radius ** 2 * 10 + f.half * f.radius * 2));
        f.radius = radius;
        f.until = now + seconds;
      }
      return;
    }
    const f = this.films[this.poolAt]!;
    this.poolAt = (this.poolAt + 1) % pools;
    f.reset(++this.serial, now);
    f.owner = owner;
    f.p.set(x, y, z);
    f.n.copy(normal);
    if (along) f.axis.copy(along).projectOnPlane(normal).normalize();
    f.half = along ? half : 0;
    f.radius = radius;
    f.until = now + seconds;
    f.remaining = volume;
  }

  /** The stamp is a much smaller reservoir. Once another body lifts
   * it, that body's subsequent stamps are terminal. */
  impression(owner: number, p: Vector3, n: Vector3, along: Vector3, half: number, radius: number, ink: number,
    support: Support | null = null, source?: Film): Film | null {
    if (ink < (source ? 0.035 : 0.08) || !owner) return null;
    const now = this.ctx.time.elapsed;
    // Do not overwrite a carrier while debiting its last available dose.
    if (source === this.films[pools + this.markAt]) this.markAt = (this.markAt + 1) % impressions;
    const f = this.films[pools + this.markAt]!;
    this.markAt = (this.markAt + 1) % impressions;
    // A pressure mark cannot gain a lifetime, or ink, on each bounce.
    const until = Math.min(now + 3 + ink * 14, source?.until ?? Infinity);
    const origin = source?.serial ?? 0;
    const generation = (source?.generation ?? 0) + 1;
    f.reset(++this.serial, now);
    f.owner = owner;
    f.generation = generation;
    f.origin = origin;
    this.place(f, p, n, along, half, radius, support, until);
    f.remaining = ink;
    return f;
  }

  /** Runoff reports the same finite dose while the stain grows, moves
   * or drains. It remains the authority on volume after a pickup. */
  sheet(owner: number, p: Vector3, n: Vector3, radius: number, ink: number, collider?: Collider | null,
    dose?: { remaining: number }): void {
    if (!this.motion || !dose) {
      if (dose) {
        if (this.reported.has(dose)) return;
        this.reported.add(dose);
      }
      const f = this.impression(owner, p, n, axis.set(1, 0, 0), 0, radius, ink);
      // A legacy pickup must still drain the source before pressure
      // can release that same liquid into a new stream.
      if (f && dose) f.dose = dose;
      return;
    }
    if (!(radius > 0) || !(dose.remaining > 0)) return;
    const now = this.ctx.time.elapsed;
    let f: Film | undefined;
    for (let i = pools + impressions; i < this.films.length; i++) {
      if (this.films[i]!.dose === dose) { f = this.films[i]; break; }
    }
    if (!f) {
      f = this.films[pools + impressions + this.sheetAt]!;
      this.sheetAt = (this.sheetAt + 1) % sheets;
      f.reset(++this.serial, now);
      f.owner = owner;
      f.dose = dose;
    }
    const support = collider ? this.anchor(collider) : null;
    support?.update();
    this.place(f, p, n, axis.set(1, 0, 0), 0, radius, support, now + 3 + Math.min(1, dose.remaining) * 14);
  }

  private place(f: Film, p: Vector3, n: Vector3, along: Vector3, half: number, radius: number, support: Support | null,
    until: number): void {
    f.support = support;
    f.p.copy(p);
    f.n.copy(n);
    f.axis.copy(along).projectOnPlane(n).normalize();
    if (support) {
      f.p.applyMatrix4(support.inverse);
      f.n.transformDirection(support.inverse);
      f.axis.transformDirection(support.inverse);
    }
    f.half = half;
    f.radius = radius;
    f.until = until;
    this.activeUntil = Math.max(this.activeUntil, until);
    this.pickupUntil = Math.max(this.pickupUntil, until);
  }

  find(owner: number, p: Vector3, n: Vector3, collider: Collider | null, start = 0, minimum = 0.08): Film | null {
    const now = this.ctx.time.elapsed;
    if (now >= this.pickupUntil) return null;
    let best: Film | null = null;
    for (let i = start; i < this.films.length; i++) {
      const f = this.films[i]!;
      if (f.remaining < minimum || f.until <= now || (owner && owner === f.owner) || (best && best.remaining >= f.remaining)) continue;
      if (f.contains(p, n, collider)) best = f;
    }
    return best;
  }

  /** The timed footprint and splash visuals keep their original clock.
   * Only ink lifted from a real primary deposit can leave another
   * transferable print. Another walker, a hand and a tire share it. */
  sole(who: object, x: number, y: number, z: number, held: number): number {
    if (held >= 0.95 || this.ctx.time.elapsed >= this.pickupUntil) return held;
    const owner = this.owners.get(who) ?? 0;
    const f = this.find(owner, pos.set(x, y, z), UP, null);
    if (!f || f.secondary) return held;
    const take = Math.min(f.remaining, (0.95 - held) / 0.8);
    f.remaining -= take;
    return held + take * 0.8;
  }

  /** Only for clean feet. Never expose secondary films to wetAt(), so
   * neither splashes nor slides nor the same walker can reset themselves. */
  boot(who: object, x: number, y: number, z: number, fx = 0, fz = 0): number {
    if (this.ctx.time.elapsed >= this.activeUntil) return 0;
    const f = this.find(this.owners.get(who) ?? 0, pos.set(x, y, z), UP, null, pools, this.motion ? 0.035 : 0.08);
    if (!f) return 0;
    const fresh = Math.min(1, (f.until - this.ctx.time.elapsed) / 2);
    const take = this.motion ? f.dose?.plant?.(pos, fx, fz) ?? f.remaining : f.remaining;
    const steps = Math.max(1, Math.min(4, Math.floor(12 * take * fresh)));
    f.remaining -= take;
    this.relays++;
    return steps;
  }

  private charge(joint: object, amount: number, seconds: number): Carrier {
    const c = this.carries.get(joint) ?? new Carrier();
    this.carries.set(joint, c);
    c.wet = Math.min(1, amount);
    c.until = this.ctx.time.elapsed + seconds;
    c.peer = c.receivedFrom = 0;
    c.receivedAt = -1;
    c.repaint = false;
    c.touched = -1;
    c.borrowed = false;
    c.origin = null;
    c.reach = 0;
    c.localHit.setScalar(0);
    c.localNormal.setScalar(0);
    this.activeUntil = Math.max(this.activeUntil, c.until);
    return c;
  }

  /** A wound already touched and stained this glove in the body atlas. */
  glove(char: CharacterInstance, bone: number, amount: number): void {
    const joint = char.bones[bone];
    if (joint && hand(bone)) this.charge(joint, amount, carrySeconds);
  }

  /** A new load cannot displace an existing wound or replenish a borrowed
   * print. Unclaimed liquid stays on the garment and runs down it. */
  receive(char: CharacterInstance, bone: number, point: Vector3, normal: Vector3, ink: number): number {
    const joint = char.bones[bone];
    if (!joint || ink < 0.06) return 0;
    const current = this.carries.get(joint);
    if (current && current.until > this.ctx.time.elapsed && current.wet >= 0.06) return 0;
    const amount = Math.min(ink, 0.42);
    const c = this.charge(joint, amount, Math.min(6, carrySeconds));
    inverse.copy(joint.matrixWorld).invert();
    c.localHit.copy(point).applyMatrix4(inverse);
    c.localNormal.copy(normal).negate().transformDirection(inverse);
    c.reach = broad(bone) ? 0.14 : 0.075;
    return amount;
  }

  /** Called once when a real surface bleed opens or increases in tier.
   * Repainting a growing collar or a transfer never feeds this source. */
  wound(char: CharacterInstance, bone: number, localPoint: Vector3, tier: number, seconds: number, outward?: Vector3): void {
    const joint = char.bones[bone];
    if (!joint || seconds <= 0 || char.rig.bones[H.handL]?.name !== 'handL') return;
    const c = this.charge(joint, 0.18 + 0.26 * tier, Math.min(carrySeconds, seconds));
    c.localHit.copy(localPoint);
    if (outward) c.localNormal.copy(outward).negate().transformDirection(inverse.copy(joint.matrixWorld).invert());
    c.reach = (broad(bone) ? 0.115 : 0.06) + 0.025 * tier;
  }

  /** A detached chain keeps its maker's identity and takes the film
   * off the old bones. A fresh exposed end has one short-lived dose. */
  split(char: CharacterInstance, piece: SeveredLimb, rag: Rag, fresh: boolean): void {
    if (rag.source.rig.bones[H.handL]?.name !== 'handL') return;
    this.owners.set(piece, this.id(char));
    const now = this.ctx.time.elapsed;
    for (const bone of rag.boneOrder) {
      const to = piece.bones[bone], from = char.bones?.[bone];
      if (!to) continue;
      this.carries.delete(to);
      const c = from && this.carries.get(from);
      if (from) this.carries.delete(from);
      if (c && now < c.until && c.wet >= 0.06) {
        // The piece cannot sample the old character's pooled UV layer.
        c.repaint = true;
        this.carries.set(to, c);
      } else if (fresh && bone === rag.build.chainRoot) {
        this.charge(to, 0.78, 6).reach = broad(bone) ? 0.185 : 0.14;
      }
    }
  }

  /** Register all eligible chains before querying any pair. A character
   * driven late this frame may already have moved since the last step. */
  body(char: ContactHost, rag: Rag, blood: SurfaceBloodField): void {
    const now = this.ctx.time.elapsed;
    if (now >= this.activeUntil || rag.source.rig.bones[H.handL]?.name !== 'handL') return;
    const eye = this.ctx.player?.position;
    const d2 = eye ? rag.center.distanceToSquared(eye) : 0;
    if (d2 > 18 ** 2) return;
    if (this.frame !== now) {
      this.frame = now;
      this.pairs.pending.length = 0;
      this.placed = this.paints = 0;
    }
    this.surface = blood;
    this.pairs.register(char, rag, this.id(char), now, d2 <= 7 ** 2);
  }

  /** After the last rag.drive and before the surface upload. Inspect
   * loaded areas first, then hands, chest and one rotating pickup area. */
  resolve(): void {
    const blood = this.surface;
    this.surface = null;
    if (!blood || this.frame !== this.ctx.time.elapsed) return;
    const now = this.frame;
    let budget = 24;
    const pending = this.pairs.pending;
    const passes = now < this.pickupUntil ? 2 : 1;
    for (let pass = 0; pass < passes && budget; pass++) {
      for (const chain of pending) {
        if (!budget) break;
        if (!chain.rag.active || (!chain.near && budget < 10)) continue;
        const extra = chain.areas[chain.cursor];
        for (const area of chain.areas) {
          if (!chain.near && budget < 10) break;
          const { bone } = area;
          const joint = chain.host.bones[bone]!;
          const c = this.carries.get(joint);
          if (area.probed === now || c?.receivedAt === now) continue;
          const loaded = c && c.until > now && c.wet >= 0.06;
          if (pass === 0 ? !loaded : loaded || (!hand(bone) && bone !== H.chest && area !== extra)) continue;
          if (loaded && c.repaint && this.paints < 6) {
            c.repaint = false;
            this.paints++;
            blood.paintContact(chain.host, bone, atBone.copy(c.localHit).applyMatrix4(joint.matrixWorld), c.wet);
          }
          this.pairs.probe(area, !!loaded && !c.borrowed && this.paints < 6);
          const { actor, world } = this.pairs;
          if (actor.target && c) this.exchange(area, c, actor.target, blood);
          if (world.other) this.touch(chain.host, bone, world.b, world.normal, world.other, blood, world.a);
          chain.next = now + (chain.near ? 0.029 : 0.115);
          if (--budget === 0) break;
        }
        if (pass === 1 && ++chain.cursor >= chain.areas.length) chain.cursor = 0;
      }
    }
    this.pairs.end();
  }

  private exchange(area: ContactArea, c: Carrier, target: ContactArea, blood: SurfaceBloodField): void {
    const { a, b, normal, load } = this.pairs.actor;
    const donor = area.chain.host.bones[area.bone]!;
    inverse.copy(donor.matrixWorld).invert();
    if (!c.covers(atBone.copy(a).applyMatrix4(inverse), face.copy(normal).transformDirection(inverse))) return;
    const now = this.frame, { host, owner } = target.chain;
    const joint = host.bones[target.bone]!;
    const old = this.carries.get(joint);
    // A second-generation film may leave a final world mark but cannot
    // pass back, jump to a third actor, or mix with a different donor.
    const occupied = old && old.until > now && old.wet >= 0.06;
    if (c.receivedFrom === owner || (occupied && (!old.borrowed || old.receivedFrom !== area.chain.owner))) return;
    inverse.copy(joint.matrixWorld).invert();
    onBone.copy(b).applyMatrix4(inverse);
    face.copy(normal).negate().transformDirection(inverse);
    const same = c.peer === owner && c.peerBone === target.bone && c.peerNormal.dot(face) > 0.84;
    const gap = now - c.peerAt;
    const travel = onBone.distanceTo(c.peerHit);
    if (same) {
      c.peerAt = now;
      if (travel < 0.043) return;
    }
    const slide = same && gap < 0.17 && travel < 0.24;
    const pressure = Math.min(1, load / 1.2);
    const spent = Math.min(c.wet, c.wet * (0.39 + 0.22 * pressure) + 0.025);
    const ink = spent * Math.min(1, (c.until - now) / 3);
    if (ink < 0.05) return;
    const from = slide ? fromBone.copy(c.peerHit).applyMatrix4(joint.matrixWorld) : undefined;
    const fingers = !slide && hand(area.bone)
      ? axis.set(0, -1, 0).transformDirection(donor.matrixWorld).projectOnPlane(normal).normalize() : undefined;
    if (blood.paintContact(host, target.bone, b, ink, from, fingers) === false) return;
    c.peer = owner;
    c.peerBone = target.bone;
    c.peerAt = now;
    c.peerHit.copy(onBone);
    c.peerNormal.copy(face);
    c.wet -= spent;
    const next = old ?? new Carrier();
    if (!old) this.carries.set(joint, next);
    // Most stays in the fabric. Only the remainder can print, on this
    // face, during what remains of the original drying clock.
    next.wet = Math.min(1, (occupied && slide ? next.wet : 0) + ink * 0.68);
    next.until = Math.min(c.until, now + 6);
    next.origin = c.origin;
    next.borrowed = true;
    next.receivedFrom = area.chain.owner;
    next.receivedAt = now;
    next.localNormal.copy(face);
    next.localHit.copy(onBone);
    next.reach = broad(target.bone) ? 0.16 : 0.115;
    next.touched = -1;
    this.paints++;
    this.exchanges++;
    if (slide) this.slides++;
  }

  /** One loaded point, facing out of the receiving surface. */
  touch(char: ContactHost, bone: number, p: Vector3, n: Vector3, collider: Collider | null, blood: SurfaceBloodField, skin = p): void {
    const now = this.ctx.time.elapsed, joint = char.bones[bone]!;
    const old = this.carries.get(joint);
    const chest = broad(bone);
    const owner = this.id(char);
    // The receiver may have moved since the last render. In particular,
    // a hand riding a moving door without slipping leaves just one mark.
    if (collider) this.supports.get(collider)?.update();
    const source = now < this.pickupUntil ? this.find(owner, p, n, collider, 0) : null;
    if (!source && !old) return;
    const c = old ?? new Carrier();
    if (!old) this.carries.set(joint, c);
    if (now >= c.until) c.wet = 0;
    previous.copy(c.last);
    face.copy(c.normal);
    if (c.anchor) {
      previous.applyMatrix4(c.anchor.matrixWorld);
      face.transformDirection(c.anchor.matrixWorld);
    }
    const continuous = c.support === collider && face.dot(n) > 0.96 && now - c.touched < 0.165;
    const travel = delta.subVectors(p, previous).projectOnPlane(n).length();
    c.touched = now;
    if (continuous && travel < (chest ? 0.125 : 0.078)) return;
    const drag = continuous && travel < 0.35 && Math.abs(face.dot(middle.subVectors(p, previous))) < 0.025;
    middle.copy(p);
    if (drag) middle.lerp(previous, 0.5);
    c.last.copy(p);
    c.normal.copy(n);
    c.support = collider;
    c.anchor = null;
    face.copy(n).transformDirection(inverse.copy(joint.matrixWorld).invert());
    atBone.copy(skin).applyMatrix4(inverse);
    if (source) {
      if (c.wet > 0.08 || this.paints >= 6) return;
      const fraction = Math.min(1, (source.until - now) / 3);
      c.wet = Math.min(1, source.remaining) * fraction;
      source.remaining -= c.wet;
      c.until = Math.min(source.until, now + carrySeconds);
      c.localNormal.copy(face);
      c.localHit.copy(atBone);
      c.reach = hand(bone) ? 0 : chest ? 0.17 : 0.115;
      c.receivedFrom = source.owner;
      c.peer = 0;
      c.borrowed = source.secondary;
      c.origin = source;
      if (c.borrowed) this.relays++;
      this.pickups++;
      this.paints++;
      blood.paintContact(char, bone, skin, c.wet);
      if (n.y > 0.7 && !source.secondary) this.ctx.render?.decals?.disturbPool?.(p.x, p.y, p.z, delta.x, delta.z, true);
      return;
    }
    if (c.wet < 0.06 || !c.covers(atBone, face) || this.placed >= 6) return;
    // Lifting the last available dose does not turn its wet source
    // into a clean destination. Wait until the carrier has left it.
    axis.copy(delta);
    if (c.origin && c.origin.until > now && c.origin.contains(p, n, collider)) return;
    if (drag) axis.normalize();
    else {
      axis.set(0, chest ? 1 : -1, 0).transformDirection(joint.matrixWorld).projectOnPlane(n);
      if (axis.lengthSq() < 0.01) axis.set(0, Math.abs(n.y) > 0.9 ? 0 : 1, Math.abs(n.y) > 0.9 ? 1 : 0).projectOnPlane(n);
      axis.normalize();
    }
    const ink = c.wet * Math.min(1, (c.until - now) / 3);
    if (ink < 0.055 || !this.ctx.render?.decals?.contact) return;
    const support = collider && (Math.abs(n.y) < 0.8 || collider.parent()) ? this.anchor(collider) : null;
    if (support) {
      c.anchor = support;
      c.last.applyMatrix4(support.inverse);
      c.normal.transformDirection(support.inverse);
    }
    const span = drag ? travel : 0;
    this.ctx.render.decals.contact(middle, n, axis, span, ink, !hand(bone) ? 0 : bone === H.handL ? 1 : -1, support);
    this.deposits++;
    this.placed++;
    // A heavy slipping vest drags a shorter, thinner edge alongside
    // the main wipe. Both lanes draw from the same finite load.
    const edge = chest && span > 0.14 && ink > 0.25 && this.placed < 6;
    if (edge) {
      const side = c.localHit.x < 0 ? -1 : 1;
      trail.crossVectors(n, axis).multiplyScalar(0.085 * side).add(middle).addScaledVector(axis, -span * 0.12);
      this.ctx.render.decals.contact(trail, n, axis, span * 0.62, ink * 0.53, side, support);
      this.placed++;
    }
    const spent = Math.min(c.wet, c.wet * (edge ? 0.46 : 0.36) + 0.05);
    c.wet -= spent;
    if (!c.borrowed) this.impression(owner, middle, n, axis, span * 0.4, chest ? 0.093 : 0.056, Math.min(ink, spent) * 0.7, support);
  }

  bind(c: Collider, p: Vector3, q: Quaternion, height = 0, hinge = false): void {
    this.poses.set(c, { p, q, height, hinge });
  }

  /** Instanced debris drops its body while asleep. Keep its picture,
   * but suspend pickup until the same piece gets a collider again. */
  park(piece: object, c: Collider): void {
    const a = this.supports.get(c);
    if (!a) return;
    a.update();
    a.parked = true;
    this.parked.set(piece, a);
  }

  release(piece: object, c?: Collider): void {
    const a = this.parked.get(piece);
    if (!a) return;
    this.parked.delete(piece);
    if (!a.live) return;
    a.parked = false;
    if (c) this.replace(a.collider, c);
    else {
      a.live = false;
      this.supports.delete(a.collider);
    }
  }

  /** Furniture swaps static and dynamic colliders in place when knocked
   * loose or put to rest. Its local coordinates and its stains survive. */
  replace(previous: Collider, next: Collider): void {
    const support = this.supports.get(previous);
    if (!support) return;
    this.supports.delete(previous);
    support.collider = next;
    support.view = this.poses.get(next);
    support.revision++;
    support.update();
    this.supports.set(next, support);
    const id = this.owners.get(previous);
    if (id) this.owners.set(next, id);
  }

  anchor(collider: Collider): Support {
    let a = this.supports.get(collider);
    if (!a) {
      if (this.supports.size >= (this.motion ? 32 : 16)) {
        const oldest = this.supports.values().next().value!;
        oldest.live = false;
        this.supports.delete(oldest.collider);
      }
      this.supports.set(collider, a = new Support(collider, this.poses.get(collider)));
    }
    return a;
  }

  update(): void {
    for (const a of this.supports.values()) {
      a.update();
      if (!a.live) this.supports.delete(a.collider);
    }
    if (this.motion && this.ctx.time.elapsed < this.pickupUntil) this.motion.update();
  }

  forget(char: CharacterInstance, mask?: Uint8Array): void {
    for (let b = 0; b < char.bones.length; b++) if (char.bones[b] && (!mask || mask[b])) this.carries.delete(char.bones[b]!);
    if (!mask) this.owners.delete(char);
  }

  clear(): void {
    this.owners = new WeakMap();
    this.carries = new WeakMap();
    this.pairs.clear();
    this.motion?.clear();
    this.sheetAt = 0;
    this.surface = null;
    for (const f of this.films) { f.until = -1; f.reset(0, -1); }
    for (const a of this.supports.values()) a.live = false;
    this.supports.clear();
    this.parked = new WeakMap();
    this.activeUntil = this.pickupUntil = this.frame = -1;
    this.pickups = this.deposits = this.relays = this.poolAt = this.markAt = this.placed = 0;
    this.exchanges = this.slides = this.paints = 0;
  }
}
