import type RAPIER from '@dimforge/rapier3d-compat';
import { Vector3 } from 'three';
import { HEAD_REGION, regionOfBone } from '../characters/anatomy/volumeShape';
import { CG, type Ctx } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { Gore12 } from '../core/gore12';
import { Gore6 } from '../core/gore6';
import type { Rag } from './rag';
import { WetPairs, type ContactArea, type ContactHost } from './wetPairs';

const RETRIGGER = 0.055;
const ground = new Vector3(), incoming = new Vector3(), supportSpeed = new Vector3();
const point = new Vector3(), normal = new Vector3(), drag = new Vector3();

class Counterpart {
  readonly point = new Vector3();
  readonly normal = new Vector3();
  readonly drag = new Vector3();
  shape: RAPIER.Collider | null = null;
  source: ContactArea | null = null;
  impulse = 0;
  support: Support | null = null;
  seconds = 0;
}

interface Support {
  source: ContactArea;
  shape: RAPIER.Collider;
  target: Rag;
  bone: number;
  acceleration: number;
  last: number;
}

/** A measured stop is a cheap invitation to inspect the contact patch.
 * Never infer a surface from an impulse alone. Animation motors, a direct
 * shove and a joint snapping to its limit can all mimic a collision. */
export class TissueLandings {
  private readonly pairs = new WetPairs(true);
  private readonly next = new WeakMap<Rag, Float64Array>();
  private at = -1;
  private probes = 0;
  private checks = 0;
  private remaining = 0;
  private readonly contacts = [new Counterpart(), new Counterpart(), new Counterpart()];
  private count = 0;
  private readonly supports: Support[] = [];

  private begin(now: number): void {
    if (this.at === now) return;
    this.end();
    this.at = now;
    this.probes = 10;
    this.checks = 40;
    this.remaining = Math.min(3, DevFlags.insideCap);
  }

  update(host: ContactHost, rag: Rag, ctx: Ctx, dry: number): void {
    const part = rag.thudPart;
    if (!Gore6.landing || !part || !host.pressTissue || !rag.active || rag.muscle?.standing ||
        !(rag.thudVector > rag.mass * 0.18 * rag.throwScale) || !(part.dv > 1.35 * rag.throwScale) ||
        !DevFlags.underSkin || DevFlags.cavitation <= 0 || DevFlags.insideCap <= 0 ||
        ctx.render?.qualityLevel === 0 || ctx.render?.dynamicResolution?.starved) return;
    const eye = ctx.render?.camera?.position ?? ctx.player?.eye;
    const now = ctx.time.elapsed;
    if (!eye || part.p.distanceToSquared(eye) > 8 ** 2) return;
    const next = this.next.get(rag);
    this.begin(now);
    if (!this.remaining || !this.probes || !this.checks) return;
    this.pairs.register(host, rag, rag.uid, now, true);
    const chain = this.pairs.pending[0];
    if (!chain) return;
    let bone = -1, best = 0;
    let target: RAPIER.Collider | null = null;
    const peer = Gore6.bearing && this.contacts[this.count];
    // A heel and a shin can share a rigid body. Ask the collider which
    // one landed. A nearby heavy part may have stopped via its joint.
    for (const area of chain.areas) {
      const p = rag.partFor(area.bone);
      if ((p !== part && p !== rag.thudPart2) || p.dv < 1.35 * rag.throwScale) continue;
      // Dampen chatter per region. A hand may catch a fall a few frames
      // before the chest or face reaches the floor.
      const region = regionOfBone(area.bone);
      if (region < 0 || (next && now < next[region])) continue;
      if (!this.probes || !this.checks) break;
      this.probes--;
      // A crosswise landing can overlap most of the lower body's rig.
      // Lend that patch more reads from the same total budget.
      this.pairs.probe(area, false, Gore6.bearing ? Math.min(this.checks, 12) : 4);
      this.checks -= this.pairs.checked;
      const hit = this.pairs.world;
      if (!hit.other) continue;
      const along = p.dvDir.dot(hit.normal);
      const speed = Math.min(p.dv * along, hit.load / p.mass) / rag.throwScale;
      if (!(speed > Math.max(best, 1.05))) continue;
      best = speed;
      bone = area.bone;
      point.copy(hit.a);
      target = hit.other;
      ground.copy(hit.b);
      normal.copy(hit.normal);
      drag.copy(p.dvDir).addScaledVector(normal, -along);
      if (peer) {
        peer.shape = hit.other;
        peer.source = area;
        peer.impulse = hit.load;
        peer.point.copy(hit.b);
      }
    }
    this.pairs.end();
    if (bone < 0) return;
    if (peer && peer.shape) {
      if ((peer.shape.collisionGroups() >>> 16) & CG.World) peer.source = peer.shape = null;
      else {
        peer.normal.copy(normal).negate();
        peer.drag.copy(drag).negate();
        this.count++;
      }
    }
    if (Gore12.wake && target && best >= 1.65 && normal.y >= 0.82 && ctx.fx?.wetLanding &&
        (target.collisionGroups() >>> 16 & CG.World)) {
      const p = rag.partFor(bone);
      incoming.copy(p.v).addScaledVector(p.dvDir, -p.dv);
      const body = target.parent();
      if (body) {
        body.velocityAtPoint(ground, supportSpeed);
        incoming.sub(supportSpeed);
      }
      incoming.projectOnPlane(normal);
      ctx.fx.wetLanding(target, ground, normal, incoming, best, 0.062 + Math.min(0.066, p.mass * 0.006), rag);
    }
    this.press(host, rag, dry, bone, best, point, normal, drag);
  }

  private press(host: ContactHost, rag: Rag, dry: number, bone: number, speed: number,
      at: Vector3, inward: Vector3, slip: Vector3): boolean {
    const load = Math.min(1, (speed - 0.8) / 5.5) * (1 - 0.55 * dry);
    if (host.pressTissue?.(bone, at, inward, slip, load)) {
      let next = this.next.get(rag);
      if (!next) this.next.set(rag, next = new Float64Array(HEAD_REGION + 1));
      next[regionOfBone(bone)] = this.at + RETRIGGER;
      this.remaining--;
      return true;
    }
    return false;
  }

  get pending(): boolean { return this.count > 0 && this.remaining > 0; }

  /** Let the same point move along the contacting capsules under load.
   * Reserve capacity for new contacts first. Expire a lost pair even
   * if its shape IDs are subsequently reused. */
  weigh(ctx: Ctx): void {
    if (!this.supports.length) return;
    const dt = ctx.time.dt;
    if (!(dt > 0)) return;
    const eye = ctx.render?.camera?.position ?? ctx.player?.eye;
    if (!Gore6.weight || !Gore6.bearing || !Gore6.landing || !DevFlags.underSkin ||
        DevFlags.cavitation <= 0 || DevFlags.insideCap <= 0 || !eye ||
        (ctx.render?.qualityLevel ?? 2) < 2 || ctx.render?.dynamicResolution?.starved) {
      this.supports.length = 0;
      return;
    }
    const now = ctx.time.elapsed;
    this.begin(now);
    for (let i = this.supports.length - 1; i >= 0; i--) {
      const record = this.supports[i]!;
      const { source, target, bone, shape } = record;
      const top = source.chain.rag;
      if (now < record.last || now - record.last > RETRIGGER || !top.active ||
          top.contactShape(source.bone) !== source.collider || target.contactShape(bone) !== shape ||
          top.partFor(source.bone).p.distanceToSquared(eye) > 8 ** 2) {
        this.supports.splice(i, 1);
        continue;
      }
      if (this.count >= this.remaining || !this.checks || now === record.last) continue;
      this.checks--;
      if (!this.pairs.loaded(source, shape)) continue;
      const hit = this.pairs.world;
      const queued = this.contacts[this.count++]!;
      queued.shape = shape;
      queued.support = record;
      queued.point.copy(hit.b);
      queued.normal.copy(hit.normal).negate();
      queued.drag.copy(top.partFor(source.bone).v);
      const part = target.partFor(bone);
      if (target.active) queued.drag.sub(part.v);
      queued.drag.addScaledVector(queued.normal, -queued.drag.dot(queued.normal)).multiplyScalar(0.5).clampLength(0, 1);
      // Filter pressure, not velocity change, so a low render rate does
      // not make the support stiffer. A missing contact delivers no force.
      const acceleration = Math.min(38, hit.load / (dt * part.mass * target.throwScale ** 2));
      record.acceleration += (acceleration - record.acceleration) * (1 - Math.exp(-dt / 0.024));
      queued.impulse = record.acceleration * dt;
      queued.seconds = dt;
    }
    this.pairs.end();
  }

  /** Run after all direct landings. A sleeping body has no velocity to
   * measure. Its own point and local mass still belong to the loaded
   * pair. Never wake it or count the same region twice on a moving one. */
  receive(host: ContactHost, rag: Rag, dry: number): void {
    if (!this.pending || !host.pressTissue || !(rag.active || rag.resting)) return;
    for (let i = 0; i < this.count && this.remaining; i++) {
      const hit = this.contacts[i]!;
      if (!hit.shape) continue;
      const shape = hit.shape;
      const bone = rag.contactBone(shape);
      if (bone < 0) continue;
      hit.shape = null;
      const region = regionOfBone(bone);
      if (region < 0) continue;
      const next = this.next.get(rag)?.[region] ?? 0;
      if (hit.support) {
        if (next < this.at + RETRIGGER && hit.impulse > 0 &&
            host.pressTissue(bone, hit.point, hit.normal, hit.drag, hit.impulse * (1 - 0.55 * dry), hit.seconds)) {
          hit.support.last = this.at;
          this.remaining--;
        }
        continue;
      }
      if (this.at < next) continue;
      const part = rag.partFor(bone);
      const speed = hit.impulse / (part.mass * rag.throwScale);
      if (speed > 1.05 && this.press(host, rag, dry, bone, speed, hit.point, hit.normal, hit.drag) &&
          Gore6.weight && hit.source && this.supports.length < 2 && !this.supports.some(s => s.target === rag)) {
        this.supports.push({ source: hit.source, shape, target: rag, bone, last: this.at, acceleration: 0 });
      }
    }
  }

  end(): void {
    while (this.count) {
      const hit = this.contacts[--this.count]!;
      hit.source = hit.shape = hit.support = null;
    }
  }

  clear(): void {
    this.end();
    this.pairs.clear();
    this.supports.length = 0;
    this.at = -1;
  }
}
