import type RAPIER from '@dimforge/rapier3d-compat';
import { Vector3 } from 'three';
import { HEAD_REGION, regionOfBone } from '../characters/anatomy/volumeShape';
import { CG, type Ctx } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { Gore6 } from '../core/gore6';
import type { Rag } from './rag';
import { WetPairs, type ContactHost } from './wetPairs';

const point = new Vector3(), normal = new Vector3(), drag = new Vector3();

class Counterpart {
  readonly point = new Vector3();
  readonly normal = new Vector3();
  readonly drag = new Vector3();
  shape: RAPIER.Collider | null = null;
  impulse = 0;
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
    if (this.at !== now) {
      this.end();
      this.at = now;
      this.probes = 10;
      this.checks = 40;
      this.remaining = Math.min(3, DevFlags.insideCap);
    }
    if (!this.remaining || !this.probes || !this.checks) return;
    this.pairs.register(host, rag, rag.uid, now, true);
    const chain = this.pairs.pending[0];
    if (!chain) return;
    let bone = -1, best = 0;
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
      normal.copy(hit.normal);
      drag.copy(p.dvDir).addScaledVector(normal, -along);
      if (peer) {
        peer.shape = hit.other;
        peer.impulse = hit.load;
        peer.point.copy(hit.b);
      }
    }
    this.pairs.end();
    if (bone < 0) return;
    if (peer && peer.shape) {
      if ((peer.shape.collisionGroups() >>> 16) & CG.World) peer.shape = null;
      else {
        peer.normal.copy(normal).negate();
        peer.drag.copy(drag).negate();
        this.count++;
      }
    }
    this.press(host, rag, dry, bone, best, point, normal, drag);
  }

  private press(host: ContactHost, rag: Rag, dry: number, bone: number, speed: number,
      at: Vector3, inward: Vector3, slip: Vector3): void {
    const load = Math.min(1, (speed - 0.8) / 5.5) * (1 - 0.55 * dry);
    if (host.pressTissue?.(bone, at, inward, slip, load)) {
      let next = this.next.get(rag);
      if (!next) this.next.set(rag, next = new Float64Array(HEAD_REGION + 1));
      next[regionOfBone(bone)] = this.at + 0.055;
      this.remaining--;
    }
  }

  get pending(): boolean { return this.count > 0 && this.remaining > 0; }

  /** Run after all direct landings. A sleeping body has no velocity to
   * measure. Its own point and local mass still belong to the loaded
   * pair. Never wake it or count the same region twice on a moving one. */
  receive(host: ContactHost, rag: Rag, dry: number): void {
    if (!this.pending || !host.pressTissue || !(rag.active || rag.resting)) return;
    for (let i = 0; i < this.count && this.remaining; i++) {
      const hit = this.contacts[i]!;
      if (!hit.shape) continue;
      const bone = rag.contactBone(hit.shape);
      if (bone < 0) continue;
      hit.shape = null;
      const region = regionOfBone(bone);
      if (region < 0 || this.at < (this.next.get(rag)?.[region] ?? 0)) continue;
      const part = rag.partFor(bone);
      const speed = hit.impulse / (part.mass * rag.throwScale);
      if (speed > 1.05) this.press(host, rag, dry, bone, speed, hit.point, hit.normal, hit.drag);
    }
  }

  end(): void {
    while (this.count) this.contacts[--this.count]!.shape = null;
  }
}
